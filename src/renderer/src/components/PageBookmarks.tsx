import { api } from '../lib/api'
import { readChapter } from '../lib/read'
import { BookmarkIcon, CloseIcon } from './icons'
import { useTranslation } from 'react-i18next'

interface PageBookmarksProps {
  chapterId: number
  /** Absolute path of the chapter file; page bookmarks are keyed by it. */
  file: string
  /** 0-based pages. */
  pages: number[]
}

/**
 * The pages bookmarked inside a chapter, made in the reader. Each opens the
 * chapter at that page and can be removed here; the list itself refreshes
 * through the page's own reload when bookmarks change.
 */
export default function PageBookmarks({
  chapterId,
  file,
  pages
}: PageBookmarksProps): React.JSX.Element | null {
  const { t } = useTranslation()
  if (pages.length === 0) return null

  return (
    <div className="flex items-center gap-1 flex-wrap">
      {pages.map((page) => (
        <span
          key={page}
          className="inline-flex items-center rounded-full border border-[var(--border)] text-xs text-[var(--muted-foreground)]"
        >
          <button
            type="button"
            onClick={() => void readChapter(chapterId, page)}
            title={t('bookmarks.openAtPage', { page: page + 1 })}
            className="flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-l-full hover:text-[var(--foreground)] transition-colors cursor-pointer"
          >
            <BookmarkIcon className="w-3 h-3" filled />
            {t('bookmarks.page', { page: page + 1 })}
          </button>
          <button
            type="button"
            onClick={() => void api.removePageBookmark(file, page)}
            title={t('common.removeBookmark')}
            aria-label={t('bookmarks.removeOnPage', { page: page + 1 })}
            className="pl-0.5 pr-1.5 py-0.5 rounded-r-full hover:text-[var(--foreground)] transition-colors cursor-pointer"
          >
            <CloseIcon className="w-3 h-3" />
          </button>
        </span>
      ))}
    </div>
  )
}
