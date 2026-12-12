import { useState, useRef, useEffect } from 'react'
import type { ComicSort, ComicSortBy, SortDir } from '../types'
import { ArrowDownIcon, ArrowUpIcon, SortIcon } from './icons'
import { useTranslation } from 'react-i18next'

const OPTIONS: ComicSortBy[] = ['added', 'name', 'author']

function ArrowIcon({ dir }: { dir: SortDir }): React.JSX.Element {
  return dir === 'asc' ? <ArrowUpIcon /> : <ArrowDownIcon />
}

interface SortMenuProps {
  value: ComicSort
  onChange: (next: ComicSort) => void
  /** Restrict the menu to a subset of the sort keys. */
  options?: ComicSortBy[]
}

export default function SortMenu({ value, onChange, options }: SortMenuProps): React.JSX.Element {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  // Dismiss on outside click or Escape, so the popover behaves like a menu.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const shown = options ? OPTIONS.filter((by) => options.includes(by)) : OPTIONS
  const activeLabel = t(`sort.${shown.find((by) => by === value.by) ?? shown[0]}`)

  // Picking a different key starts at descending; picking the active key flips it.
  const select = (by: ComicSortBy): void => {
    onChange(by === value.by ? { by, dir: value.dir === 'desc' ? 'asc' : 'desc' } : { by, dir: 'desc' })
  }

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`flex items-center gap-1.5 px-3 py-1 text-sm rounded border transition-colors ${
          open
            ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)]'
            : 'border-[var(--border)] hover:bg-[var(--secondary)]'
        }`}
      >
        <SortIcon />
        {activeLabel}
        <ArrowIcon dir={value.dir} />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute left-0 top-full mt-1 z-20 min-w-[11rem] p-1 rounded-lg border border-[var(--border)] bg-[var(--card)] shadow-lg"
        >
          {shown.map((by) => {
            const active = by === value.by
            return (
              <button
                key={by}
                type="button"
                role="menuitem"
                onClick={() => select(by)}
                className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 text-sm rounded transition-colors ${
                  active
                    ? 'bg-[var(--secondary)] font-medium'
                    : 'hover:bg-[var(--secondary)] text-[var(--muted-foreground)]'
                }`}
              >
                {t(`sort.${by}`)}
                {active && <ArrowIcon dir={value.dir} />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
