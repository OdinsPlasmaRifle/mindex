import { BrowserWindow } from 'electron'
import { relative, sep } from 'path'
import { toggleFlag } from './comics'
import { getDb } from './db'
import { notifyClients } from './server'

// Bookmarks that the reader (minlay) can see and change through the local API.
//
// Two kinds:
//   - a chapter's pageless bookmark flag, which the reader sees as a
//     "whole-file" bookmark ({ file, page: null }) on the chapter's first page
//   - page bookmarks ({ file, page: n }), kept in the page_bookmark table
//
// Volume and comic flags are not exposed: neither is a file the reader opens.
// The reader only knows absolute paths, so everything here is addressed by
// path and matched back to the relative paths the library stores.

/** Tells every window, and every API client, that bookmarks changed. */
function bookmarksChanged(): void {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send('bookmarks-updated')
  notifyClients('bookmarks.changed')
}

export interface FileBookmark {
  file: string
  page: number | null
}

/** Everything the library knows about one file on disk. */
export interface ResolvedFile {
  comicId: number
  comicName: string
  comicAuthor: string
  volumeId: number
  volumeNumber: number
  /** Null when the file is a whole-volume archive rather than a chapter. */
  chapter: { id: number; number: number; increment: string; type: 'chapter' | 'extra' } | null
  libraryIsHidden: boolean
}

interface ResolvedRow {
  comic_id: number
  comic_name: string
  comic_author: string
  volume_id: number
  volume_number: number
  chapter_id: number | null
  chapter_number: number | null
  chapter_increment: string | null
  chapter_type: 'chapter' | 'extra' | null
  is_hidden: number
}

/** Finds the chapter (or whole-volume archive) stored for an absolute path. */
export function resolveFile(file: string): ResolvedFile | null {
  const db = getDb()
  const sources = db.prepare('SELECT id, path FROM source').all() as Array<{ id: number; path: string }>
  for (const source of sources) {
    const root = source.path.endsWith(sep) ? source.path : source.path + sep
    if (!file.startsWith(root)) continue
    const rel = relative(source.path, file)
    const row =
      (db
        .prepare(
          `SELECT c.id comic_id, c.name comic_name, c.author comic_author, v.id volume_id, v.number volume_number,
                  ch.id chapter_id, ch.number chapter_number, ch.increment chapter_increment,
                  ch.type chapter_type, l.is_hidden
           FROM chapter ch
           JOIN volume v ON v.id = ch.volume_id
           JOIN comic c ON c.id = v.comic_id
           JOIN library l ON l.id = c.library_id
           WHERE c.source_id = ? AND ch.file = ?`
        )
        .get(source.id, rel) as ResolvedRow | undefined) ??
      (db
        .prepare(
          `SELECT c.id comic_id, c.name comic_name, c.author comic_author, v.id volume_id, v.number volume_number,
                  NULL chapter_id, NULL chapter_number, NULL chapter_increment,
                  NULL chapter_type, l.is_hidden
           FROM volume v
           JOIN comic c ON c.id = v.comic_id
           JOIN library l ON l.id = c.library_id
           WHERE c.source_id = ? AND v.file = ?`
        )
        .get(source.id, rel) as ResolvedRow | undefined)
    if (!row) continue
    return {
      comicId: row.comic_id,
      comicName: row.comic_name,
      comicAuthor: row.comic_author,
      volumeId: row.volume_id,
      volumeNumber: row.volume_number,
      chapter:
        row.chapter_id === null
          ? null
          : {
              id: row.chapter_id,
              number: row.chapter_number!,
              increment: row.chapter_increment ?? '',
              type: row.chapter_type!
            },
      libraryIsHidden: row.is_hidden === 1
    }
  }
  return null
}

/** Page bookmarks and chapter flags for a set of absolute paths. */
export function listBookmarks(files: string[]): FileBookmark[] {
  if (files.length === 0) return []
  const db = getDb()
  const result: FileBookmark[] = []

  const chapterFlag = db.prepare('SELECT bookmark FROM chapter WHERE id = ?')
  for (const file of files) {
    const chapterId = resolveFile(file)?.chapter?.id
    if (chapterId === undefined) continue
    const row = chapterFlag.get(chapterId) as { bookmark: number } | undefined
    if (row?.bookmark === 1) result.push({ file, page: null })
  }

  const placeholders = files.map(() => '?').join(',')
  const rows = db
    .prepare(`SELECT file, page FROM page_bookmark WHERE file IN (${placeholders}) ORDER BY file, page`)
    .all(...files) as Array<{ file: string; page: number }>
  result.push(...rows)
  return result
}

/**
 * Sets or clears one bookmark. A null page is the chapter's own flag, which
 * only exists for files the library has scanned. Returns true on a change.
 */
export function setBookmark(file: string, page: number | null, on: boolean): boolean {
  const db = getDb()
  let changed: boolean
  if (page === null) {
    const chapterId = resolveFile(file)?.chapter?.id
    if (chapterId === undefined) return false
    changed =
      db
        .prepare('UPDATE chapter SET bookmark = ? WHERE id = ? AND bookmark != ?')
        .run(on ? 1 : 0, chapterId, on ? 1 : 0).changes > 0
  } else {
    // Page bookmarks are kept by path even for files not scanned yet, so they
    // are already there when the file is added to a library later.
    const statement = on
      ? 'INSERT OR IGNORE INTO page_bookmark (file, page) VALUES (?, ?)'
      : 'DELETE FROM page_bookmark WHERE file = ? AND page = ?'
    changed = db.prepare(statement).run(file, page).changes > 0
  }
  if (changed) bookmarksChanged()
  return changed
}

/** Flips a chapter's bookmark flag from the library UI. */
export function toggleChapterBookmark(id: number): boolean | null {
  const result = toggleFlag('chapter', 'bookmark', id)
  if (result !== null) bookmarksChanged()
  return result
}

export function removePageBookmark(file: string, page: number): boolean {
  return setBookmark(file, page, false)
}
