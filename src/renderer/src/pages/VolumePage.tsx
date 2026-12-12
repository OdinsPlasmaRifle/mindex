import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { api } from '../lib/api'
import { readChapter, readVolume } from '../lib/read'
import TagPool from '../components/TagPool'
import type { VolumeWithChapters } from '../types'
import { BookmarkToggle, HeartToggle } from '../components/icons'
import PageMessage from '../components/PageMessage'
import PageBookmarks from '../components/PageBookmarks'
import { onBookmarksUpdated } from '../lib/ipcEvents'
import { useTranslation } from 'react-i18next'

export default function VolumePage(): React.JSX.Element {
  const { t } = useTranslation()
  const { id } = useParams<{ id: string }>()
  const [volume, setVolume] = useState<VolumeWithChapters | null>(null)
  const [loading, setLoading] = useState(true)
  const [volFavorite, setVolFavorite] = useState(0)
  const [volBookmark, setVolBookmark] = useState(0)
  const [chapterFavorites, setChapterFavorites] = useState<Record<number, number>>({})
  const [chapterBookmarks, setChapterBookmarks] = useState<Record<number, number>>({})

  // Bumped when bookmarks change elsewhere (the reader, or a removal here).
  const [bookmarksVersion, setBookmarksVersion] = useState(0)
  useEffect(() => onBookmarksUpdated(() => setBookmarksVersion((n) => n + 1)), [])

  useEffect(() => {
    if (!id) return
    api.getVolume(parseInt(id, 10)).then((result) => {
      setVolume(result)
      if (result) {
        setVolFavorite(result.favorite)
        setVolBookmark(result.bookmark)
        setChapterFavorites(Object.fromEntries(result.chapters.map((ch) => [ch.id, ch.favorite])))
        setChapterBookmarks(Object.fromEntries(result.chapters.map((ch) => [ch.id, ch.bookmark])))
      }
      setLoading(false)
    })
  }, [id, bookmarksVersion])

  if (loading) {
    return <PageMessage>{t('common.loading')}</PageMessage>
  }

  if (!volume) {
    return <PageMessage>{t('error.volumeNotFound')}</PageMessage>
  }

  const chapters = volume.chapters.filter((c) => c.type === 'chapter')
  const extras = volume.chapters.filter((c) => c.type === 'extra')

  const handleToggleVolFavorite = async (e: React.MouseEvent): Promise<void> => {
    e.stopPropagation()
    const result = await api.toggleVolumeFavorite(volume.id)
    if (result !== null) setVolFavorite(result ? 1 : 0)
  }

  const handleToggleChFavorite = async (e: React.MouseEvent, chId: number): Promise<void> => {
    e.stopPropagation()
    const result = await api.toggleChapterFavorite(chId)
    if (result !== null) setChapterFavorites((prev) => ({ ...prev, [chId]: result ? 1 : 0 }))
  }

  const handleToggleVolBookmark = async (e: React.MouseEvent): Promise<void> => {
    e.stopPropagation()
    const result = await api.toggleVolumeBookmark(volume.id)
    if (result !== null) setVolBookmark(result ? 1 : 0)
  }

  const handleToggleChBookmark = async (e: React.MouseEvent, chId: number): Promise<void> => {
    e.stopPropagation()
    const result = await api.toggleChapterBookmark(chId)
    if (result !== null) setChapterBookmarks((prev) => ({ ...prev, [chId]: result ? 1 : 0 }))
  }

  return (
    <div className="min-h-screen p-6">
      <div className="max-w-4xl mx-auto">
        <Link
          to={`/comic/${volume.comic_id}`}
          className="inline-block mb-6 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors"
        >
          {t('common.backToComic')}
        </Link>

        <div className="mb-8">
          <h1 className="text-3xl font-bold mb-2">{t('label.volume', { number: volume.number })}</h1>
          <div className="flex items-center gap-2 mt-2">
            {(volume.file || volume.chapters.length > 0) && (
              <button
                onClick={() => void readVolume(volume.id)}
                className="px-4 py-2 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] text-sm font-medium hover:opacity-90 transition-opacity"
              >
                {t('volume.readAll')}
              </button>
            )}
            <BookmarkToggle filled={volBookmark === 1} onClick={handleToggleVolBookmark} />
            <HeartToggle filled={volFavorite === 1} onClick={handleToggleVolFavorite} />
          </div>
          <div className="mt-3">
            <TagPool level="volume" entityId={volume.id} resource="comics" libraryIsHidden={volume.library_is_hidden === 1} />
          </div>
        </div>

        {chapters.length > 0 && (
          <div className="mb-8">
            <h2 className="text-xl font-semibold mb-4">{t('volume.chapters')}</h2>
            <div className="space-y-2">
              {chapters.map((ch) => (
                <div
                  key={ch.id}
                  className="flex items-center justify-between gap-3 p-3 rounded-lg border border-[var(--border)] bg-[var(--card)]"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-wrap">
                    <span className="font-medium">{t('label.chapter', { number: `${ch.number}${ch.increment}` })}</span>
                    <TagPool level="chapter" entityId={ch.id} resource="comics" size="compact" libraryIsHidden={volume.library_is_hidden === 1} />
                    <PageBookmarks chapterId={ch.id} file={ch.file} pages={ch.page_bookmarks} />
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <BookmarkToggle filled={chapterBookmarks[ch.id] === 1} onClick={(e) => handleToggleChBookmark(e, ch.id)} />
                    <HeartToggle filled={chapterFavorites[ch.id] === 1} onClick={(e) => handleToggleChFavorite(e, ch.id)} />
                    <button
                      onClick={() => void readChapter(ch.id)}
                      className="px-3 py-1 text-sm rounded border border-[var(--border)] hover:bg-[var(--secondary)] transition-colors"
                    >
                      {t('common.read')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {extras.length > 0 && (
          <div>
            <h2 className="text-xl font-semibold mb-4">{t('volume.extras')}</h2>
            <div className="space-y-2">
              {extras.map((ex) => (
                <div
                  key={ex.id}
                  className="flex items-center justify-between gap-3 p-3 rounded-lg border border-[var(--border)] bg-[var(--card)]"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-wrap">
                    <span className="font-medium">{t('label.extra', { number: ex.number })}</span>
                    <TagPool level="chapter" entityId={ex.id} resource="comics" size="compact" libraryIsHidden={volume.library_is_hidden === 1} />
                    <PageBookmarks chapterId={ex.id} file={ex.file} pages={ex.page_bookmarks} />
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <BookmarkToggle filled={chapterBookmarks[ex.id] === 1} onClick={(e) => handleToggleChBookmark(e, ex.id)} />
                    <HeartToggle filled={chapterFavorites[ex.id] === 1} onClick={(e) => handleToggleChFavorite(e, ex.id)} />
                    <button
                      onClick={() => void readChapter(ex.id)}
                      className="px-3 py-1 text-sm rounded border border-[var(--border)] hover:bg-[var(--secondary)] transition-colors"
                    >
                      {t('common.read')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {chapters.length === 0 && extras.length === 0 && (
          <div className="text-center py-10 text-[var(--muted-foreground)]">
            {t('volume.empty')}
          </div>
        )}
      </div>
    </div>
  )
}
