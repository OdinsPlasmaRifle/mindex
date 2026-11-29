import { useEffect, useId, useState } from 'react'
import { api } from '../lib/api'
import type { ReaderConfig, ReaderKind } from '../types'

/** A choice in progress: nothing selected yet, or a kind still missing its path. */
export interface ReaderDraft {
  kind: ReaderKind | null
  path: string | null
}

interface ReaderOptionsProps {
  value: ReaderDraft
  onChange(next: ReaderDraft): void
}

const OPTIONS: Array<{ kind: ReaderKind; title: string; description?: string }> = [
  { kind: 'minlay', title: 'Minlay' },
  { kind: 'custom', title: 'Another application' },
  {
    kind: 'system',
    title: 'System default',
    description: 'Whatever your computer already uses to open comic files.'
  }
]

/** True when the config can be saved as it stands. */
export function isReaderComplete(draft: ReaderDraft): draft is ReaderConfig {
  return draft.kind === 'system' || (draft.kind !== null && !!draft.path)
}

/** The three ways to open a comic, with a path picker for the two that need one. */
export default function ReaderOptions({ value, onChange }: ReaderOptionsProps): React.JSX.Element {
  // Each kind remembers its own path, so switching between options and back
  // does not lose what was picked.
  const [paths, setPaths] = useState<Record<'minlay' | 'custom', string | null>>({
    minlay: value.kind === 'minlay' ? value.path : null,
    custom: value.kind === 'custom' ? value.path : null
  })

  useEffect(() => {
    if (paths.minlay) return
    let cancelled = false
    api.detectMinlay().then((found) => {
      if (cancelled || !found) return
      setPaths((prev) => (prev.minlay ? prev : { ...prev, minlay: found }))
      if (value.kind === 'minlay' && !value.path) onChange({ kind: 'minlay', path: found })
    })
    return () => {
      cancelled = true
    }
    // Detection runs once, for the initial state.
  }, [])

  // Unique per instance: the dialog and the settings page can both be mounted.
  const groupName = useId()

  const select = (kind: ReaderKind): void => {
    onChange({ kind, path: kind === 'system' ? null : paths[kind] })
  }

  const browse = async (kind: 'minlay' | 'custom'): Promise<void> => {
    const picked = await api.pickReaderExecutable()
    if (!picked) return
    setPaths((prev) => ({ ...prev, [kind]: picked }))
    onChange({ kind, path: picked })
  }

  return (
    <div className="space-y-2">
      {OPTIONS.map((option) => {
        const selected = value.kind === option.kind
        const needsPath = option.kind !== 'system'
        const path = needsPath ? paths[option.kind as 'minlay' | 'custom'] : null
        return (
          <label
            key={option.kind}
            className={`block rounded-lg border p-3 cursor-pointer transition-colors ${selected ? 'border-[var(--primary)] bg-[var(--secondary)]' : 'border-[var(--border)] hover:bg-[var(--secondary)]'}`}
          >
            <div className="flex items-start gap-3">
              <input
                type="radio"
                name={groupName}
                className="mt-1"
                checked={selected}
                onChange={() => select(option.kind)}
              />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{option.title}</div>
                {option.description && (
                  <p className="text-xs text-[var(--muted-foreground)]">{option.description}</p>
                )}
                {selected && needsPath && (
                  <div className="mt-2 flex items-center gap-2">
                    <span
                      className="min-w-0 flex-1 truncate text-xs text-[var(--muted-foreground)]"
                      title={path ?? undefined}
                    >
                      {path ?? 'No application chosen'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void browse(option.kind as 'minlay' | 'custom')}
                      className="shrink-0 px-2 py-1 text-xs rounded border border-[var(--border)] hover:bg-[var(--card)] transition-colors"
                    >
                      {path ? 'Change…' : 'Browse…'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </label>
        )
      })}
    </div>
  )
}
