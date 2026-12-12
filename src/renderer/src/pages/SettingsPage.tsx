import { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { onHiddenContentToggled, onHiddenContentVisibilityChanged, onTagsUpdated } from '../lib/ipcEvents'
import { showError, showSuccess } from '../components/StatusToast'
import ConfirmModal from '../components/ConfirmModal'
import PinSettings from '../components/PinSettings'
import ReaderSettings from '../components/ReaderSettings'
import { HiddenIcon } from '../components/icons'
import { Trans, useTranslation } from 'react-i18next'

interface TagRow {
  id: number
  name: string
  resource: string
  is_hidden: number
  comic_count: number
  groups: string[]
}

interface GroupRow {
  id: number
  name: string
  is_hidden: number
  tag_count: number
}

const TAG_PREVIEW_COUNT = 10

function TagManagementSection({ hiddenEnabled }: { hiddenEnabled: boolean }): React.JSX.Element {
  const { t } = useTranslation()
  const [tags, setTags] = useState<TagRow[]>([])
  const [search, setSearch] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editName, setEditName] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)

  const load = useCallback(async () => {
    const result = await api.getAllTags(search)
    setTags(result)
  }, [search])

  useEffect(() => {
    load()
  }, [load])

  // A new search means a new result set, so start from the preview again.
  useEffect(() => {
    setShowAll(false)
  }, [search])

  // Revealing/concealing hidden content changes which tags the query returns.
  useEffect(() => onHiddenContentVisibilityChanged(() => load()), [load])

  useEffect(() => onTagsUpdated(() => load()), [load])

  const beginEdit = (tag: TagRow): void => {
    setEditingId(tag.id)
    setEditName(tag.name)
  }

  const cancelEdit = (): void => {
    setEditingId(null)
    setEditName('')
  }

  const saveEdit = async (id: number): Promise<void> => {
    const trimmed = editName.trim()
    if (!trimmed) return
    await api.updateTag(id, { name: trimmed })
    setEditingId(null)
    setEditName('')
  }

  const toggleHidden = async (tag: TagRow): Promise<void> => {
    await api.updateTag(tag.id, { isHidden: tag.is_hidden !== 1 })
  }

  const handleDelete = async (id: number): Promise<void> => {
    await api.deleteTag(id)
    setConfirmDeleteId(null)
  }

  const hiddenCount = tags.length - TAG_PREVIEW_COUNT
  const visibleTags = showAll ? tags : tags.slice(0, TAG_PREVIEW_COUNT)

  return (
    <section className="mt-10">
      <h2 className="text-lg font-semibold mb-3">{t('settings.tags.title')}</h2>

      <div className="p-4 rounded-lg border border-[var(--border)] bg-[var(--card)]">
        <div className="flex items-center gap-2 mb-4">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('settings.tags.search')}
            className="flex-1 text-sm px-2 py-1 rounded border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:outline-none focus:ring-1 focus:ring-[var(--ring)]"
          />
        </div>

        {tags.length === 0 ? (
          <p className="text-sm text-[var(--muted-foreground)] py-4 text-center">
            {search ? t('settings.tags.noMatch') : t('settings.tags.empty')}
          </p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {visibleTags.map((tag) => {
              const isEditing = editingId === tag.id
              const isConfirming = confirmDeleteId === tag.id
              return (
                <li key={tag.id} className="flex items-center gap-2 py-2">
                  <div className="flex-1 min-w-0 flex items-center gap-2 flex-wrap">
                    {isEditing ? (
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') saveEdit(tag.id)
                          else if (e.key === 'Escape') cancelEdit()
                        }}
                        autoFocus
                        className="text-sm px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] focus:outline-none focus:ring-1 focus:ring-[var(--ring)]"
                      />
                    ) : (
                      <span className="flex items-center gap-1.5 text-sm">
                        {tag.is_hidden === 1 && <HiddenIcon className="w-3 h-3 text-[var(--muted-foreground)]" />}
                        {tag.name}
                      </span>
                    )}
                    <span className="text-[11px] uppercase tracking-wider px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--muted-foreground)]">
                      {tag.resource}
                    </span>
                    <span
                      className="text-[11px] px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--muted-foreground)]"
                      title={t('settings.tags.comicCountTitle', { count: tag.comic_count })}
                    >
                      {t('library.comicCount', { count: tag.comic_count })}
                    </span>
                    {tag.groups.map((group) => (
                      <span
                        key={group}
                        className="text-[11px] px-1.5 py-0.5 rounded bg-[var(--secondary)] text-[var(--secondary-foreground)]"
                        title={t('settings.tags.filedUnder', { group })}
                      >
                        {group}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isEditing ? (
                      <>
                        <button
                          type="button"
                          onClick={() => saveEdit(tag.id)}
                          disabled={!editName.trim()}
                          className="px-2 py-0.5 text-xs rounded border border-[var(--border)] hover:bg-[var(--secondary)] transition-colors disabled:opacity-50"
                        >
                          {t('common.save')}
                        </button>
                        <button
                          type="button"
                          onClick={cancelEdit}
                          className="px-2 py-0.5 text-xs rounded border border-[var(--border)] hover:bg-[var(--secondary)] transition-colors"
                        >
                          {t('common.cancel')}
                        </button>
                      </>
                    ) : (
                      <>
                        {hiddenEnabled && (
                          <label className="flex items-center gap-1 text-xs text-[var(--muted-foreground)] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={tag.is_hidden === 1}
                              onChange={() => toggleHidden(tag)}
                              className="cursor-pointer"
                            />
                            {t('common.hidden')}
                          </label>
                        )}
                        <button
                          type="button"
                          onClick={() => beginEdit(tag)}
                          className="px-2 py-0.5 text-xs rounded border border-[var(--border)] hover:bg-[var(--secondary)] transition-colors"
                        >
                          {t('common.edit')}
                        </button>
                        {isConfirming ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleDelete(tag.id)}
                              className="px-2 py-0.5 text-xs rounded bg-red-500 text-white hover:bg-red-600 transition-colors"
                            >
                              {t('common.confirm')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-0.5 text-xs rounded border border-[var(--border)] hover:bg-[var(--secondary)] transition-colors"
                            >
                              {t('common.cancel')}
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(tag.id)}
                            className="px-2 py-0.5 text-xs rounded text-red-500 border border-red-500/30 hover:bg-red-500/10 transition-colors"
                          >
                            {t('common.delete')}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        {hiddenCount > 0 && (
          <div className="pt-3 mt-1 border-t border-[var(--border)] flex items-center justify-between gap-2">
            <span className="text-xs text-[var(--muted-foreground)]">
              {showAll
                ? t('settings.tags.showingAll', { count: tags.length })
                : t('settings.tags.showingSome', { shown: TAG_PREVIEW_COUNT, count: tags.length })}
            </span>
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="px-2 py-0.5 text-xs rounded border border-[var(--border)] hover:bg-[var(--secondary)] transition-colors"
            >
              {showAll ? t('settings.tags.showLess') : t('settings.tags.seeAll', { more: hiddenCount })}
            </button>
          </div>
        )}
      </div>
    </section>
  )
}

/** The tag groups in use: rename one, or remove it and leave its tags ungrouped. */
function TagGroupSection({ hiddenEnabled }: { hiddenEnabled: boolean }): React.JSX.Element | null {
  const { t } = useTranslation()
  const [groups, setGroups] = useState<GroupRow[]>([])
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editName, setEditName] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)

  const load = useCallback(async () => {
    setGroups(await api.getAllTagGroups())
  }, [])

  useEffect(() => {
    load()
  }, [load])
  useEffect(() => onHiddenContentVisibilityChanged(() => load()), [load])
  useEffect(() => onTagsUpdated(() => load()), [load])

  const saveEdit = async (id: number): Promise<void> => {
    const trimmed = editName.trim()
    if (!trimmed) return
    try {
      await api.renameTagGroup(id, trimmed)
      setEditingId(null)
    } catch (err) {
      // Electron prefixes the message with the name of the call that failed.
      showError(err instanceof Error ? err.message.replace(/^.*?Error: /, '') : t('settings.groups.renameFailed'))
    }
  }

  // Groups only exist while something is filed under them, so with none
  // there is nothing to manage and nothing to explain.
  if (groups.length === 0) return null

  const small =
    'px-2 py-0.5 text-xs rounded border border-[var(--border)] hover:bg-[var(--secondary)] transition-colors'

  return (
    <section className="mt-10">
      <h2 className="text-lg font-semibold mb-3">{t('settings.groups.title')}</h2>
      <div className="p-4 rounded-lg border border-[var(--border)] bg-[var(--card)]">
        <ul className="divide-y divide-[var(--border)]">
          {groups.map((group) => {
            const isEditing = editingId === group.id
            return (
              <li key={group.id} className="flex items-center gap-2 py-2">
                <div className="flex-1 min-w-0 flex items-center gap-2 flex-wrap">
                  {isEditing ? (
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') saveEdit(group.id)
                        else if (e.key === 'Escape') setEditingId(null)
                      }}
                      autoFocus
                      className="text-sm px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] focus:outline-none focus:ring-1 focus:ring-[var(--ring)]"
                    />
                  ) : (
                    <span className="flex items-center gap-1.5 text-sm">
                      {group.is_hidden === 1 && (
                        <HiddenIcon className="w-3 h-3 text-[var(--muted-foreground)]" />
                      )}
                      {group.name}
                    </span>
                  )}
                  <span className="text-[11px] px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--muted-foreground)]">
                    {t('settings.groups.tagCount', { count: group.tag_count })}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isEditing ? (
                    <>
                      <button type="button" onClick={() => saveEdit(group.id)} disabled={!editName.trim()} className={`${small} disabled:opacity-50`}>
                        {t('common.save')}
                      </button>
                      <button type="button" onClick={() => setEditingId(null)} className={small}>
                        {t('common.cancel')}
                      </button>
                    </>
                  ) : confirmDeleteId === group.id ? (
                    <>
                      <span className="text-xs text-[var(--muted-foreground)]">{t('settings.groups.deleteNote')}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.deleteTagGroup(group.id)
                          setConfirmDeleteId(null)
                        }}
                        className="px-2 py-0.5 text-xs rounded bg-red-500 text-white hover:bg-red-600 transition-colors"
                      >
                        {t('common.confirm')}
                      </button>
                      <button type="button" onClick={() => setConfirmDeleteId(null)} className={small}>
                        {t('common.cancel')}
                      </button>
                    </>
                  ) : (
                    <>
                      {hiddenEnabled && (
                        <label
                          className="flex items-center gap-1 text-xs text-[var(--muted-foreground)] cursor-pointer"
                          title={t('settings.groups.hiddenTitle')}
                        >
                          <input
                            type="checkbox"
                            checked={group.is_hidden === 1}
                            onChange={() => api.setTagGroupHidden(group.id, group.is_hidden !== 1)}
                            className="cursor-pointer"
                          />
                          {t('common.hidden')}
                        </label>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(group.id)
                          setEditName(group.name)
                        }}
                        className={small}
                      >
                        {t('common.edit')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(group.id)}
                        className="px-2 py-0.5 text-xs rounded text-red-500 border border-red-500/30 hover:bg-red-500/10 transition-colors"
                      >
                        {t('common.delete')}
                      </button>
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}

export default function SettingsPage(): React.JSX.Element {
  const { t } = useTranslation()
  const [hiddenEnabled, setHiddenEnabled] = useState(false)
  const [clearAllConfirm, setClearAllConfirm] = useState(false)
  const [backupBusy, setBackupBusy] = useState<'export' | 'import' | null>(null)

  const handleExport = async (): Promise<void> => {
    setBackupBusy('export')
    try {
      const result = await api.exportBackup()
      if (result.error) {
        showError(t('settings.backup.exportFailed', { reason: result.error }))
      } else if (!result.canceled) {
        showSuccess(t('settings.backup.exported'))
      }
    } finally {
      setBackupBusy(null)
    }
  }

  const handleImport = async (): Promise<void> => {
    setBackupBusy('import')
    try {
      const result = await api.importBackup()
      if (result.error) {
        showError(t('error.importFailed', { reason: result.error }))
      } else if (!result.canceled) {
        showSuccess(t('settings.backup.imported'))
      }
    } finally {
      setBackupBusy(null)
    }
  }

  useEffect(() => {
    api.getHiddenContentEnabled().then(setHiddenEnabled)
  }, [])

  useEffect(() => {
    return onHiddenContentToggled((enabled) => {
      setHiddenEnabled(enabled)
    })
  }, [])

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <Link to="/" className="text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)] mb-4 inline-block">
        {t('settings.back')}
      </Link>

      <h1 className="text-2xl font-bold mb-6">{t('common.settings')}</h1>

      <section>
        <h2 className="text-lg font-semibold mb-3">{t('common.display')}</h2>

        <div className="p-4 rounded-lg border border-[var(--border)] bg-[var(--card)]">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-medium">{t('settings.hidden.title')}</h3>
              <p className="text-sm text-[var(--muted-foreground)]">
                {t('settings.hidden.description')}
              </p>
            </div>
            <button
              onClick={async () => {
                const next = !hiddenEnabled
                await api.setHiddenContentEnabled(next)
              }}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${hiddenEnabled ? 'bg-[var(--primary)]' : 'bg-[var(--muted)]'}`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform ${hiddenEnabled ? 'translate-x-5' : 'translate-x-0'}`}
              />
            </button>
          </div>
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-lg font-semibold mb-3">{t('settings.reading.title')}</h2>

        <div className="p-4 rounded-lg border border-[var(--border)] bg-[var(--card)]">
          <h3 className="text-sm font-medium">{t('reader.chooserTitle')}</h3>
          <p className="text-sm text-[var(--muted-foreground)] mb-3">
            {t('settings.reading.description')}
          </p>
          <ReaderSettings />
        </div>
      </section>

      {hiddenEnabled && (
        <section className="mt-10">
          <h2 className="text-lg font-semibold mb-3">{t('settings.security')}</h2>

          <div className="p-4 rounded-lg border border-[var(--border)] bg-[var(--card)]">
            <PinSettings />
          </div>
        </section>
      )}

      <TagManagementSection hiddenEnabled={hiddenEnabled} />
      <TagGroupSection hiddenEnabled={hiddenEnabled} />

      <section className="mt-10">
        <h2 className="text-lg font-semibold mb-3">{t('settings.data')}</h2>

        <div className="p-4 rounded-lg border border-[var(--border)] bg-[var(--card)] mb-3">
          <h3 className="text-sm font-medium mb-1">{t('settings.backup.title')}</h3>
          <p className="text-sm text-[var(--muted-foreground)] mb-3">
            <Trans
              i18nKey="settings.backup.description"
              values={{ extension: '.mndx.bkp' }}
              components={{ file: <span className="font-mono" /> }}
            />
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={handleExport}
              disabled={backupBusy !== null}
              className="px-3 py-1.5 text-sm rounded-md border border-[var(--border)] hover:bg-[var(--secondary)] disabled:opacity-50 transition-colors"
            >
              {backupBusy === 'export' ? t('settings.backup.exporting') : t('settings.backup.export')}
            </button>
            <button
              onClick={handleImport}
              disabled={backupBusy !== null}
              className="px-3 py-1.5 text-sm rounded-md border border-[var(--border)] hover:bg-[var(--secondary)] disabled:opacity-50 transition-colors"
            >
              {backupBusy === 'import' ? t('status.importing') : t('settings.backup.import')}
            </button>
          </div>
          <div className="mt-3 p-3 rounded-md border border-amber-500/30 bg-amber-500/5">
            <p className="text-xs font-medium text-amber-500 mb-1">{t('settings.backup.notEncrypted')}</p>
            <p className="text-xs text-[var(--muted-foreground)]">
              <Trans
                i18nKey="settings.backup.notEncryptedNote"
                components={{ strong: <span className="font-medium" /> }}
              />
            </p>
          </div>

          <p className="text-xs text-[var(--muted-foreground)] mt-3">
            {t('settings.backup.importNote')}
          </p>
        </div>

        <div className="p-4 rounded-lg border border-[var(--border)] bg-[var(--card)]">
          <h3 className="text-sm font-medium mb-1">{t('settings.clear.title')}</h3>
          <p className="text-sm text-[var(--muted-foreground)] mb-3">
            {t('settings.clear.note')}
          </p>

          <button
            onClick={() => setClearAllConfirm(true)}
            className="px-3 py-1.5 text-sm rounded-md text-red-500 border border-red-500/30 hover:bg-red-500/10 transition-colors"
          >
            {t('settings.clear.title')}
          </button>
        </div>

        <ConfirmModal
          open={clearAllConfirm}
          onClose={() => setClearAllConfirm(false)}
          title={t('settings.clear.title')}
          description={t('settings.clear.description')}
          confirmLabel={t('settings.clear.title')}
          busyLabel={t('settings.clear.busy')}
          requireText={t('confirm.deleteWord')}
          onConfirm={async () => {
            await api.clearAllData()
            setClearAllConfirm(false)
            showSuccess(t('settings.clear.done'))
          }}
        />
      </section>
    </div>
  )
}
