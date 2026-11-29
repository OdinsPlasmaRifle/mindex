import { app } from 'electron'
import { listBookmarks, resolveFile, setBookmark, type ResolvedFile } from './bookmarks'
import { getDb } from './db'
import { getHiddenContentEnabled, getHiddenContentVisible } from './hiddenContent'
import { PROTOCOL_VERSION, RemoteError, type RemoteHandler } from './server'
import { attachTag, createTag, detachTag, type TagLevel } from './tags'

// What the local API does. Every method applies the same visibility rule as
// the app's own windows: hidden libraries and hidden tags are left out unless
// hidden content is currently revealed. When something is being left out the
// reply says so (`locked`) without saying what, so the client can offer to
// unlock. The PIN itself is only ever typed into a mindex window.

/** Supplied by index.ts: brings up the window and asks to reveal hidden content. */
let requestUnlock: () => Promise<void> = async () => {}

export function setUnlockHandler(handler: () => Promise<void>): void {
  requestUnlock = handler
}

function stringParam(params: Record<string, unknown>, key: string): string {
  const value = params[key]
  if (typeof value !== 'string' || !value) throw new RemoteError(`Missing "${key}"`)
  return value
}

function filesParam(params: Record<string, unknown>): string[] {
  const files = params.files
  if (!Array.isArray(files) || !files.every((file) => typeof file === 'string')) {
    throw new RemoteError('Missing "files"')
  }
  return files as string[]
}

function pageParam(params: Record<string, unknown>): number | null {
  const page = params.page
  if (page === null || page === undefined) return null
  if (typeof page !== 'number' || !Number.isInteger(page) || page < 0) {
    throw new RemoteError('Invalid "page"')
  }
  return page
}

function levelParam(params: Record<string, unknown>): TagLevel {
  const level = params.level
  if (level !== 'comic' && level !== 'volume' && level !== 'chapter') {
    throw new RemoteError('Invalid "level"')
  }
  return level
}

function chapterLabel(chapter: NonNullable<ResolvedFile['chapter']>): string {
  return chapter.type === 'extra'
    ? `Extra ${chapter.number}`
    : `Chapter ${chapter.number}${chapter.increment}`
}

/** A file in a hidden library is off limits while hidden content is concealed. */
function isLocked(resolved: ResolvedFile): boolean {
  return resolved.libraryIsHidden && !getHiddenContentVisible()
}

/** The library item a tag request addresses, checked against the lock. */
function entityFor(file: string, level: TagLevel): { resolved: ResolvedFile; id: number } {
  const resolved = resolveFile(file)
  if (!resolved) throw new RemoteError('This file is not in a library.')
  if (isLocked(resolved)) throw new RemoteError('Locked.')
  const id =
    level === 'comic' ? resolved.comicId : level === 'volume' ? resolved.volumeId : resolved.chapter?.id
  if (id === undefined) throw new RemoteError('This file has no chapter.')
  return { resolved, id }
}

const TAG_TABLES: Record<TagLevel, { table: string; column: string }> = {
  comic: { table: 'comic_tag', column: 'comic_id' },
  volume: { table: 'volume_tag', column: 'volume_id' },
  chapter: { table: 'chapter_tag', column: 'chapter_id' }
}

/** Tags attached directly at one level, and how many were left out as hidden. */
function directTags(level: TagLevel, id: number): { tags: Array<{ id: number; name: string; hidden: boolean }>; withheld: number } {
  const { table, column } = TAG_TABLES[level]
  const rows = getDb()
    .prepare(
      `SELECT t.id, t.name, t.is_hidden FROM ${table} x JOIN tag t ON t.id = x.tag_id
       WHERE x.${column} = ? ORDER BY t.name COLLATE NOCASE ASC`
    )
    .all(id) as Array<{ id: number; name: string; is_hidden: number }>
  const visible = getHiddenContentVisible()
  const shown = rows.filter((row) => visible || row.is_hidden === 0)
  return {
    tags: shown.map((row) => ({ id: row.id, name: row.name, hidden: row.is_hidden === 1 })),
    withheld: rows.length - shown.length
  }
}

export const remoteHandlers: Record<string, RemoteHandler> = {
  hello: () => ({ app: 'mindex', version: app.getVersion(), protocol: PROTOCOL_VERSION }),

  /** Which of these files are in a library, and which are off limits right now. */
  resolve: (params) => ({
    files: filesParam(params).map((file) => {
      const resolved = resolveFile(file)
      if (!resolved) return { file, known: false, locked: false, hidden: false }
      // A locked file gives away nothing beyond the fact that it is locked.
      if (isLocked(resolved)) return { file, known: true, locked: true, hidden: true }
      return { file, known: true, locked: false, hidden: resolved.libraryIsHidden }
    })
  }),

  'bookmarks.list': (params) => ({ bookmarks: listBookmarks(filesParam(params)) }),

  'bookmarks.add': (params) => ({
    changed: setBookmark(stringParam(params, 'file'), pageParam(params), true)
  }),

  'bookmarks.remove': (params) => ({
    changed: setBookmark(stringParam(params, 'file'), pageParam(params), false)
  }),

  /** The tags on a file's comic, volume and chapter, each level separately. */
  'tags.get': (params) => {
    const resolved = resolveFile(stringParam(params, 'file'))
    const canUnlock = getHiddenContentEnabled() && !getHiddenContentVisible()
    if (!resolved) return { known: false, locked: false, canUnlock, levels: [] }
    if (isLocked(resolved)) return { known: true, locked: true, canUnlock, levels: [] }

    const entities: Array<{ level: TagLevel; id: number; label: string }> = [
      { level: 'comic', id: resolved.comicId, label: resolved.comicName },
      { level: 'volume', id: resolved.volumeId, label: `Volume ${resolved.volumeNumber}` }
    ]
    if (resolved.chapter) {
      entities.push({ level: 'chapter', id: resolved.chapter.id, label: chapterLabel(resolved.chapter) })
    }

    let withheld = 0
    const levels = entities.map((entity) => {
      const direct = directTags(entity.level, entity.id)
      withheld += direct.withheld
      return { level: entity.level, label: entity.label, tags: direct.tags }
    })
    return { known: true, locked: withheld > 0, canUnlock, levels }
  },

  /** Existing tags matching some text, for picking rather than retyping. */
  'tags.search': (params) => {
    const query = typeof params.query === 'string' ? params.query : ''
    const hiddenClause = getHiddenContentVisible() ? '' : ' AND is_hidden = 0'
    const rows = getDb()
      .prepare(
        `SELECT id, name, is_hidden FROM tag WHERE resource = 'comics' AND name LIKE ?${hiddenClause}
         ORDER BY name COLLATE NOCASE ASC LIMIT 20`
      )
      .all(`%${query}%`) as Array<{ id: number; name: string; is_hidden: number }>
    return { tags: rows.map((row) => ({ id: row.id, name: row.name, hidden: row.is_hidden === 1 })) }
  },

  /** Attaches a tag by name, creating it if it does not exist yet. */
  'tags.add': (params) => {
    const level = levelParam(params)
    const { resolved, id } = entityFor(stringParam(params, 'file'), level)
    const name = stringParam(params, 'name').trim()
    if (!name) throw new RemoteError('Tag name cannot be empty')

    const existing = getDb()
      .prepare("SELECT id, is_hidden FROM tag WHERE resource = 'comics' AND name = ? COLLATE NOCASE")
      .get(name) as { id: number; is_hidden: number } | undefined
    // A concealed hidden tag must not be attachable by guessing its name.
    if (existing?.is_hidden === 1 && !getHiddenContentVisible()) throw new RemoteError('Locked.')

    // New tags follow the library, as they do in the app: hidden in a hidden library.
    const tagId =
      existing?.id ?? createTag(name, 'comics', getHiddenContentEnabled() && resolved.libraryIsHidden).id
    attachTag(level, id, tagId)
    return { tagId }
  },

  'tags.remove': (params) => {
    const level = levelParam(params)
    const { id } = entityFor(stringParam(params, 'file'), level)
    const tagId = params.tagId
    if (typeof tagId !== 'number') throw new RemoteError('Missing "tagId"')
    detachTag(level, id, tagId)
    return {}
  },

  /** Asks the user, in a mindex window, to reveal hidden content. */
  'unlock.request': async () => {
    if (!getHiddenContentEnabled()) return { requested: false }
    if (getHiddenContentVisible()) return { requested: false }
    await requestUnlock()
    return { requested: true }
  }
}
