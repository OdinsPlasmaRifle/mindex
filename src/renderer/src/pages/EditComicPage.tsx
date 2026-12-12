import { useState, useEffect } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import { openFile } from '../lib/openFile'
import { showStatus } from '../components/StatusToast'
import type { ComicWithVolumes } from '../types'
import PageMessage from '../components/PageMessage'
import ConfirmModal from '../components/ConfirmModal'
import { useTranslation } from 'react-i18next'

export default function EditComicPage(): React.JSX.Element {
  const { t } = useTranslation()
  const { id } = useParams<{ id: string }>()
  const comicId = parseInt(id!, 10)
  const navigate = useNavigate()

  const [comic, setComic] = useState<ComicWithVolumes | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  const loadComic = async (): Promise<void> => {
    const result = await api.getComic(comicId)
    setComic(result)
    setLoading(false)
  }

  useEffect(() => {
    loadComic()
  }, [comicId])

  const handleRefresh = async (): Promise<void> => {
    if (!comic) return
    setRefreshing(true)
    const dismiss = showStatus(t('common.refreshing'))
    try {
      await api.refreshComic(comic.id)
      await loadComic()
    } finally {
      setRefreshing(false)
      dismiss()
    }
  }

  if (loading) {
    return <PageMessage>{t('common.loading')}</PageMessage>
  }

  if (!comic) {
    return <PageMessage>{t('comic.notFound')}</PageMessage>
  }

  return (
    <div className="min-h-screen p-6">
      <div className="max-w-xl mx-auto">
        <Link
          to={`/comic/${comicId}`}
          className="inline-block mb-4 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors"
        >
          {t('common.backToComic')}
        </Link>

        <h1 className="text-2xl font-bold mb-6">{t('editComic.title')}</h1>

        <div className="space-y-6">
          <section>
            <h2 className="text-lg font-semibold mb-4">{t('common.settings')}</h2>
            <div className="space-y-5">
              <div>
                <label className="block text-sm font-medium mb-1">{t('editComic.source')}</label>
                <div className="p-3 rounded-md border border-[var(--border)] bg-[var(--card)]">
                  <div className="flex items-center gap-2 mb-2">
                    <p className="text-sm font-mono truncate flex-1" title={comic.directory}>{comic.directory}</p>
                    <button
                      type="button"
                      onClick={() => void openFile(comic.directory)}
                      className="shrink-0 text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors"
                      title={t('common.openInFileExplorer')}
                    >
                      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
                      </svg>
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleRefresh}
                      disabled={refreshing}
                      className="px-3 py-1 text-sm rounded-md border border-[var(--border)] hover:bg-[var(--secondary)] disabled:opacity-50 transition-colors"
                    >
                      {refreshing ? t('common.refreshing') : t('common.refresh')}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>

        <hr className="border-[var(--border)] my-6" />

        <section className="mb-6">
          <h2 className="text-lg font-semibold mb-2 text-red-500">{t('common.dangerZone')}</h2>
          <p className="text-sm text-[var(--muted-foreground)] mb-4">
            {t('editComic.deleteNote')}
          </p>
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            className="px-4 py-2 text-sm rounded-md border border-red-500 text-red-500 hover:bg-red-500/10 transition-colors"
          >
            {t('editComic.delete')}
          </button>
        </section>

        <ConfirmModal
          open={confirmingDelete}
          onClose={() => setConfirmingDelete(false)}
          title={t('editComic.delete')}
          description={t('editComic.deleteDescription')}
          confirmLabel={t('editComic.delete')}
          onConfirm={async () => {
            await api.deleteComic(comic.id)
            navigate(`/library/${comic.library_id}`)
          }}
        />
      </div>
    </div>
  )
}
