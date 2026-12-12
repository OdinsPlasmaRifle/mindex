import { app, BrowserWindow } from 'electron'
import { listBookmarks, resolveFile, setBookmark, type ResolvedFile } from './bookmarks'
import { getDb } from './db'
import { getHiddenContentEnabled, getHiddenContentVisible } from './hiddenContent'
import { notifyClients, PROTOCOL_VERSION, RemoteError, type RemoteHandler } from './server'
import { attachTag, checkGroup, createTag, detachTag, listGroups, moveTag, type TagLevel } from './tags'
import { t } from './i18n'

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
    throw new RemoteError(t('api.missing', { name: 'files' }))
  }
  return files as string[]
}

function pageParam(params: Record<string, unknown>): number | null {
  const page = params.page
  if (page === null || page === undefined) return null
  if (typeof page !== 'number' || !Number.isInteger(page) || page < 0) {
    throw new RemoteError(t('api.invalid', { name: 'page' }))
  }
  return page
}

function levelParam(params: Record<string, unknown>): TagLevel {
  const level = params.level
  if (level !== 'comic' && level !== 'volume' && level !== 'chapter') {
    throw new RemoteError(t('api.invalid', { name: 'level' }))
  }
  return level
}

function chapterLabel(chapter: NonNullable<ResolvedFile['chapter']>): string {
  return chapter.type === 'extra'
    ? t('label.extra', { number: chapter.number })
    : t('label.chapter', { number: `${chapter.number}${chapter.increment}` })
}

/** A file in a hidden library is off limits while hidden content is concealed. */
function isLocked(resolved: ResolvedFile): boolean {
  return resolved.libraryIsHidden && !getHiddenContentVisible()
}

/** The library item a tag request addresses, checked against the lock. */
function entityFor(file: string, level: TagLevel): { resolved: ResolvedFile; id: number } {
  const resolved = resolveFile(file)
  if (!resolved) throw new RemoteError(t('api.notInLibrary'))
  if (isLocked(resolved)) throw new RemoteError(t('api.locked'))
  const id =
    level === 'comic' ? resolved.comicId : level === 'volume' ? resolved.volumeId : resolved.chapter?.id
  if (id === undefined) throw new RemoteError(t('api.noChapter'))
  return { resolved, id }
}

const TAG_TABLES: Record<TagLevel, { table: string; column: string }> = {
  comic: { table: 'comic_tag', column: 'comic_id' },
  volume: { table: 'volume_tag', column: 'volume_id' },
  chapter: { table: 'chapter_tag', column: 'chapter_id' }
}

interface RemoteTag {
  id: number
  name: string
  hidden: boolean
  /** The group it is filed under here, if any. */
  group: { id: number; name: string; hidden: boolean } | null
}

/** Tags attached directly at one level, and how many were left out as hidden. */
function directTags(level: TagLevel, id: number): { tags: RemoteTag[]; withheld: number } {
  const { table, column } = TAG_TABLES[level]
  const rows = getDb()
    .prepare(
      `SELECT t.id, t.name, t.is_hidden, g.id AS group_id, g.name AS group_name,
         COALESCE(g.is_hidden, 0) AS group_is_hidden
       FROM ${table} x JOIN tag t ON t.id = x.tag_id LEFT JOIN tag_group g ON g.id = x.group_id
       WHERE x.${column} = ?
       ORDER BY g.name IS NOT NULL, g.name ASC, t.name COLLATE NOCASE ASC`
    )
    .all(id) as Array<{
    id: number
    name: string
    is_hidden: number
    group_id: number | null
    group_name: string | null
    group_is_hidden: number
  }>
  const visible = getHiddenContentVisible()
  // A hidden group conceals whatever is filed under it, hidden tag or not.
  const shown = rows.filter((row) => visible || (row.is_hidden === 0 && row.group_is_hidden === 0))
  return {
    tags: shown.map((row) => ({
      id: row.id,
      name: row.name,
      hidden: row.is_hidden === 1,
      group:
        row.group_id === null
          ? null
          : { id: row.group_id, name: row.group_name!, hidden: row.group_is_hidden === 1 }
    })),
    withheld: rows.length - shown.length
  }
}

/** An optional group name: absent, null or blank all mean "no group". */
function groupNameParam(params: Record<string, unknown>): string | null {
  const group = params.group
  if (group === undefined || group === null) return null
  if (typeof group !== 'string') throw new RemoteError('"group" must be a name')
  return group.trim() || null
}

/**
 * The group to file under, by name. "groupHidden" only matters when the
 * group is new: it is then made hidden. An existing group keeps its setting.
 */
function groupParam(params: Record<string, unknown>): { name: string; hidden: boolean } | null {
  const name = groupNameParam(params)
  return name === null ? null : { name, hidden: params.groupHidden === true }
}

/** An optional group id; absent or null is "no group". */
function groupIdParam(params: Record<string, unknown>, key: string): number | null {
  const id = params[key]
  if (id === undefined || id === null) return null
  if (typeof id !== 'number') throw new RemoteError(t('api.groupId', { name: key }))
  return id
}

/** The tag a request names by id, refused while it is concealed. */
function tagIdParam(params: Record<string, unknown>): number {
  const tagId = params.tagId
  if (typeof tagId !== 'number') throw new RemoteError(t('api.missing', { name: 'tagId' }))
  const tag = getDb().prepare('SELECT is_hidden FROM tag WHERE id = ?').get(tagId) as
    | { is_hidden: number }
    | undefined
  if (!tag) throw new RemoteError(t('api.noSuchTag'))
  if (tag.is_hidden === 1 && !getHiddenContentVisible()) throw new RemoteError(t('api.locked'))
  return tagId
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

  /**
   * What each file is in the library, for a client to show: the comic and
   * volume it belongs to and its chapter, with their favourite and bookmark
   * flags. Files that are not in a library, or are locked, are left out.
   * "chapter" is null for a whole-volume archive, which has no chapter; a
   * chapter's own bookmark is its whole-file bookmark (see bookmarks.list).
   */
  'details.list': (params) => {
    const db = getDb()
    const flags = (table: string, id: number): { favorite: boolean; bookmark: boolean } => {
      const row = db.prepare(`SELECT favorite, bookmark FROM ${table} WHERE id = ?`).get(id) as {
        favorite: number
        bookmark: number
      }
      return { favorite: row.favorite === 1, bookmark: row.bookmark === 1 }
    }
    const details: unknown[] = []
    for (const file of filesParam(params)) {
      const resolved = resolveFile(file)
      if (!resolved || isLocked(resolved)) continue
      details.push({
        file,
        comic: {
          label: resolved.comicName,
          author: resolved.comicAuthor,
          ...(db
            .prepare(
              `SELECT COUNT(DISTINCT v.id) AS volumes, COUNT(ch.id) AS chapters
               FROM volume v LEFT JOIN chapter ch ON ch.volume_id = v.id WHERE v.comic_id = ?`
            )
            .get(resolved.comicId) as { volumes: number; chapters: number }),
          ...flags('comic', resolved.comicId)
        },
        volume: { label: t('label.volume', { number: resolved.volumeNumber }), ...flags('volume', resolved.volumeId) },
        chapter: resolved.chapter
          ? { label: chapterLabel(resolved.chapter), favorite: flags('chapter', resolved.chapter.id).favorite }
          : null
      })
    }
    return { details }
  },

  /**
   * Bookmarks the comic or volume a file belongs to, or clears that. These
   * are flags on the comic and volume themselves, not on any file; a chapter
   * is bookmarked through bookmarks.add with a null page.
   */
  'bookmarks.flag': (params) => {
    const level = levelParam(params)
    if (level === 'chapter') throw new RemoteError(t('api.chapterBookmark'))
    const { id } = entityFor(stringParam(params, 'file'), level)
    if (typeof params.on !== 'boolean') throw new RemoteError(t('api.missing', { name: 'on' }))
    const changed =
      getDb().prepare(`UPDATE ${level} SET bookmark = ? WHERE id = ? AND bookmark != ?`).run(
        params.on ? 1 : 0,
        id,
        params.on ? 1 : 0
      ).changes > 0
    if (changed) {
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send('comics-updated')
        win.webContents.send('bookmarks-updated')
      }
      notifyClients('bookmarks.changed')
    }
    return { changed }
  },

  /** Marks the comic, volume or chapter a file belongs to as a favourite, or not. */
  'favorites.set': (params) => {
    const level = levelParam(params)
    const { id } = entityFor(stringParam(params, 'file'), level)
    if (typeof params.on !== 'boolean') throw new RemoteError(t('api.missing', { name: 'on' }))
    // `level` is one of three fixed names (levelParam), so it is safe as a table name.
    const changed =
      getDb().prepare(`UPDATE ${level} SET favorite = ? WHERE id = ? AND favorite != ?`).run(
        params.on ? 1 : 0,
        id,
        params.on ? 1 : 0
      ).changes > 0
    if (changed) {
      // Windows reload what they show; other clients are told as well. The
      // comic and volume pages reload on 'bookmarks-updated', which here just
      // means "a flag was changed from outside this window".
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send('comics-updated')
        win.webContents.send('bookmarks-updated')
      }
      notifyClients('favorites.changed')
    }
    return { changed }
  },

  /** The tags on a file's comic, volume and chapter, each level separately. */
  'tags.get': (params) => {
    const resolved = resolveFile(stringParam(params, 'file'))
    const canUnlock = getHiddenContentEnabled() && !getHiddenContentVisible()
    // What a client needs to offer the same "hidden" choices the app does:
    // whether there is such a thing here, and what a new tag defaults to.
    const hiding = {
      hiddenEnabled: getHiddenContentEnabled(),
      libraryHidden: resolved?.libraryIsHidden ?? false
    }
    if (!resolved) return { known: false, locked: false, canUnlock, ...hiding, levels: [] }
    if (isLocked(resolved)) {
      return { known: true, locked: true, canUnlock, hiddenEnabled: hiding.hiddenEnabled, libraryHidden: true, levels: [] }
    }

    const entities: Array<{ level: TagLevel; id: number; label: string }> = [
      { level: 'comic', id: resolved.comicId, label: resolved.comicName },
      { level: 'volume', id: resolved.volumeId, label: t('label.volume', { number: resolved.volumeNumber }) }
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
    return { known: true, locked: withheld > 0, canUnlock, ...hiding, levels }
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

  /**
   * The groups in use, for filing a tag under one. Given a tag name, the
   * groups that tag has been filed under before come first, flagged `used`.
   */
  'tags.groups': (params) => {
    const name = typeof params.name === 'string' ? params.name.trim() : ''
    const tag = name
      ? (getDb()
          .prepare("SELECT id, is_hidden FROM tag WHERE resource = 'comics' AND name = ? COLLATE NOCASE")
          .get(name) as { id: number; is_hidden: number } | undefined)
      : undefined
    // Which groups a concealed tag sits in is not for telling.
    const tagId = tag && (tag.is_hidden === 0 || getHiddenContentVisible()) ? tag.id : null
    return { groups: listGroups('comics', tagId) }
  },

  /**
   * Attaches a tag by name, creating it if it does not exist yet, under the
   * group named in "group" (also created if new) or under none. "hidden" and
   * "groupHidden" say whether a tag or group made by this is hidden; left
   * out, a new tag follows its library and a new group is not hidden.
   */
  'tags.add': (params) => {
    const level = levelParam(params)
    const { resolved, id } = entityFor(stringParam(params, 'file'), level)
    const name = stringParam(params, 'name').trim()
    if (!name) throw new RemoteError(t('error.tagNameEmpty'))

    const existing = getDb()
      .prepare("SELECT id, is_hidden FROM tag WHERE resource = 'comics' AND name = ? COLLATE NOCASE")
      .get(name) as { id: number; is_hidden: number } | undefined
    // A concealed hidden tag must not be attachable by guessing its name.
    if (existing?.is_hidden === 1 && !getHiddenContentVisible()) throw new RemoteError(t('api.locked'))

    // Checked before anything is created, so a refusal leaves no stray tag.
    const group = groupParam(params)
    try {
      checkGroup(group)
    } catch {
      throw new RemoteError(t('api.locked'))
    }

    // Unless told otherwise new tags follow the library, as they do in the
    // app: hidden in a hidden library.
    const hidden = typeof params.hidden === 'boolean' ? params.hidden : resolved.libraryIsHidden
    const tagId = existing?.id ?? createTag(name, 'comics', getHiddenContentEnabled() && hidden).id
    attachTag(level, id, tagId, group)
    return { tagId }
  },

  'tags.remove': (params) => {
    const level = levelParam(params)
    const { id } = entityFor(stringParam(params, 'file'), level)
    detachTag(level, id, tagIdParam(params), groupIdParam(params, 'groupId'))
    return {}
  },

  /** Moves a tag on one item from one group ("fromGroupId") to another ("group", by name). */
  'tags.move': (params) => {
    const level = levelParam(params)
    const { id } = entityFor(stringParam(params, 'file'), level)
    moveTag(level, id, tagIdParam(params), groupIdParam(params, 'fromGroupId'), groupParam(params))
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
