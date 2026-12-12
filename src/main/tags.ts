import { BrowserWindow, ipcMain } from 'electron'
import { getDb } from './db'
import { getHiddenContentEnabled, getHiddenContentVisible } from './hiddenContent'
import { notifyClients } from './server'
import { t } from './i18n'

// Tags can be attached at the comic, volume or chapter level, each time under
// a group or under none. Hidden tags are filtered out of every read path
// unless hidden content is currently revealed.

export type TagLevel = 'comic' | 'volume' | 'chapter'

/** Tells every window, and every API client, that tags changed. */
function tagsChanged(): void {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send('tags-updated')
  notifyClients('tags.changed')
}

/** Returns the tag with this name, creating it if needed. */
export function createTag(
  name: string,
  resource: string,
  isHidden: boolean
): { id: number; name: string; resource: string; is_hidden: number } {
  const trimmed = name.trim()
  if (!trimmed) throw new Error(t('error.tagNameEmpty'))
  const row = getDb()
    .prepare(
      'INSERT INTO tag (name, resource, is_hidden) VALUES (?, ?, ?) ON CONFLICT(name, resource) DO UPDATE SET name = excluded.name RETURNING id, name, resource, is_hidden'
    )
    .get(trimmed, resource, isHidden ? 1 : 0) as {
    id: number
    name: string
    resource: string
    is_hidden: number
  }
  tagsChanged()
  return row
}

const LINKS: Record<TagLevel, { table: string; column: string }> = {
  comic: { table: 'comic_tag', column: 'comic_id' },
  volume: { table: 'volume_tag', column: 'volume_id' },
  chapter: { table: 'chapter_tag', column: 'chapter_id' }
}

// --- Groups --------------------------------------------------------------------
//
// A group is a heading a tag is filed under where it is attached. It is a
// property of the attachment, not of the tag: see the schema in db.ts.

/**
 * A group named by id, by name (made if it does not exist yet), or none. The
 * object form also says whether a group made by this should be hidden; an
 * existing group keeps the setting it has.
 */
export type GroupRef = number | string | { name: string; hidden: boolean } | null

/**
 * SQL that leaves out attachments filed under a hidden group while hidden
 * content is concealed: to every read path they are then simply not there.
 * `alias` is the link table (or `tag_attachment`) in the surrounding query.
 */
export function concealedGroups(alias: string): string {
  if (getHiddenContentVisible()) return ''
  return ` AND (${alias}.group_id IS NULL OR ${alias}.group_id NOT IN (SELECT id FROM tag_group WHERE is_hidden = 1))`
}

/** Refuses to touch a hidden group while hidden content is concealed. */
function assertGroupReachable(group: { is_hidden: number } | undefined): void {
  if (group?.is_hidden === 1 && !getHiddenContentVisible()) throw new Error(t('api.locked'))
}

export interface TagGroup {
  id: number
  name: string
}

/** Throws if this names a hidden group while hidden content is concealed. */
export function checkGroup(group: GroupRef, resource: string = 'comics'): void {
  if (group === null) return
  const row =
    typeof group === 'number'
      ? getDb().prepare('SELECT is_hidden FROM tag_group WHERE id = ?').get(group)
      : getDb()
          .prepare('SELECT is_hidden FROM tag_group WHERE name = ? AND resource = ?')
          .get((typeof group === 'string' ? group : group.name).trim(), resource)
  assertGroupReachable(row as { is_hidden: number } | undefined)
}

function resolveGroup(group: GroupRef, resource: string): number | null {
  if (group === null) return null
  // A concealed group must not be reachable by id or by guessing its name.
  checkGroup(group, resource)
  if (typeof group === 'number') return group
  const name = (typeof group === 'string' ? group : group.name).trim()
  if (!name) return null
  const hidden = typeof group === 'object' && group.hidden && getHiddenContentEnabled()
  // An existing group keeps the spelling it was first given.
  const row = getDb()
    .prepare(
      `INSERT INTO tag_group (name, resource, is_hidden) VALUES (?, ?, ?)
       ON CONFLICT(name, resource) DO UPDATE SET name = tag_group.name RETURNING id`
    )
    .get(name, resource, hidden ? 1 : 0) as { id: number }
  return row.id
}

/** Groups exist only while something is filed under them. */
function pruneGroups(): void {
  getDb().exec(
    'DELETE FROM tag_group WHERE id NOT IN (SELECT group_id FROM tag_attachment WHERE group_id IS NOT NULL)'
  )
}

/**
 * The groups in use, for choosing one. Those this tag has been filed under
 * before come first, flagged `used`, so "english" offers "language" straight
 * away. A group that only holds concealed hidden tags is left out.
 */
export function listGroups(
  resource: string,
  tagId: number | null
): Array<TagGroup & { used: boolean; hidden: boolean }> {
  const visible = getHiddenContentVisible()
  const rows = getDb()
    .prepare(
      `SELECT g.id, g.name, g.is_hidden,
         EXISTS (SELECT 1 FROM tag_attachment a WHERE a.group_id = g.id AND a.tag_id = ?) AS used
       FROM tag_group g
       WHERE g.resource = ?${visible ? '' : ' AND g.is_hidden = 0'} AND EXISTS (
         SELECT 1 FROM tag_attachment a JOIN tag t ON t.id = a.tag_id
         WHERE a.group_id = g.id${visible ? '' : ' AND t.is_hidden = 0'}
       )
       ORDER BY used DESC, g.name ASC`
    )
    .all(tagId, resource) as Array<{ id: number; name: string; is_hidden: number; used: number }>
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    used: row.used === 1,
    hidden: row.is_hidden === 1
  }))
}

// --- Attaching -----------------------------------------------------------------

/** Files a tag under a group (or none). Doing it twice changes nothing. */
export function attachTag(level: TagLevel, entityId: number, tagId: number, group: GroupRef = null): void {
  const { table, column } = LINKS[level]
  const db = getDb()
  db.transaction(() => {
    const groupId = resolveGroup(group, 'comics')
    db.prepare(`INSERT OR IGNORE INTO ${table} (${column}, tag_id, group_id) VALUES (?, ?, ?)`).run(
      entityId,
      tagId,
      groupId
    )
    pruneGroups()
  })()
  tagsChanged()
}

export function detachTag(
  level: TagLevel,
  entityId: number,
  tagId: number,
  groupId: number | null = null
): void {
  const { table, column } = LINKS[level]
  const db = getDb()
  db.transaction(() => {
    resolveGroup(groupId, 'comics')
    db.prepare(
      `DELETE FROM ${table} WHERE ${column} = ? AND tag_id = ? AND COALESCE(group_id, 0) = ?`
    ).run(entityId, tagId, groupId ?? 0)
    pruneGroups()
  })()
  tagsChanged()
}

/** Moves a tag from one group to another. If it is already there, the two merge. */
export function moveTag(
  level: TagLevel,
  entityId: number,
  tagId: number,
  fromGroupId: number | null,
  to: GroupRef
): void {
  const { table, column } = LINKS[level]
  const db = getDb()
  db.transaction(() => {
    resolveGroup(fromGroupId, 'comics')
    const toGroupId = resolveGroup(to, 'comics')
    if (toGroupId !== fromGroupId) {
      db.prepare(
        `INSERT OR IGNORE INTO ${table} (${column}, tag_id, group_id, created_at)
         SELECT ${column}, tag_id, ?, created_at FROM ${table}
         WHERE ${column} = ? AND tag_id = ? AND COALESCE(group_id, 0) = ?`
      ).run(toGroupId, entityId, tagId, fromGroupId ?? 0)
      db.prepare(
        `DELETE FROM ${table} WHERE ${column} = ? AND tag_id = ? AND COALESCE(group_id, 0) = ?`
      ).run(entityId, tagId, fromGroupId ?? 0)
    }
    pruneGroups()
  })()
  tagsChanged()
}

/** Every group with how much is filed under it, for the settings page. */
function allGroups(): Array<TagGroup & { is_hidden: number; tag_count: number }> {
  const visible = getHiddenContentVisible()
  return getDb()
    .prepare(
      `SELECT g.id, g.name, g.is_hidden, COUNT(DISTINCT a.tag_id) AS tag_count
       FROM tag_group g JOIN tag_attachment a ON a.group_id = g.id JOIN tag t ON t.id = a.tag_id
       ${visible ? '' : 'WHERE t.is_hidden = 0 AND g.is_hidden = 0'}
       GROUP BY g.id, g.name, g.is_hidden ORDER BY g.name ASC`
    )
    .all() as Array<TagGroup & { is_hidden: number; tag_count: number }>
}

function setGroupHidden(id: number, hidden: boolean): void {
  getDb().prepare('UPDATE tag_group SET is_hidden = ? WHERE id = ?').run(hidden ? 1 : 0, id)
  tagsChanged()
}

function renameGroup(id: number, name: string): void {
  const trimmed = name.trim()
  if (!trimmed) throw new Error(t('error.groupNameEmpty'))
  const db = getDb()
  const taken = db
    .prepare('SELECT id FROM tag_group WHERE name = ? AND id != ? AND resource = (SELECT resource FROM tag_group WHERE id = ?)')
    .get(trimmed, id, id)
  if (taken) throw new Error(t('error.groupNameTaken', { name: trimmed }))
  db.prepare('UPDATE tag_group SET name = ? WHERE id = ?').run(trimmed, id)
  tagsChanged()
}

/** Removes a group. Its tags stay attached, outside any group. */
function deleteGroup(id: number): void {
  const db = getDb()
  db.transaction(() => {
    for (const { table, column } of Object.values(LINKS)) {
      db.prepare(
        `INSERT OR IGNORE INTO ${table} (${column}, tag_id, group_id, created_at)
         SELECT ${column}, tag_id, NULL, created_at FROM ${table} WHERE group_id = ?`
      ).run(id)
    }
    // The grouped attachments go with it.
    db.prepare('DELETE FROM tag_group WHERE id = ?').run(id)
  })()
  tagsChanged()
}

/**
 * Tags on one item, one row per tag and group. `direct` is set when it is
 * attached to the item itself; otherwise it is only on something beneath it.
 */
const TAGS_SELECT = `
  SELECT t.id, t.name, t.is_hidden, a.group_id, g.name AS group_name,
    COALESCE(g.is_hidden, 0) AS group_is_hidden,
    MAX(a.direct) AS direct, COUNT(*) AS count
  FROM attachments a JOIN tag t ON t.id = a.tag_id LEFT JOIN tag_group g ON g.id = a.group_id`
const TAGS_ORDER = `
  GROUP BY t.id, t.name, t.is_hidden, a.group_id, g.name, g.is_hidden
  ORDER BY g.name IS NOT NULL, g.name ASC, t.name COLLATE NOCASE ASC`

interface TagRow {
  id: number
  name: string
  is_hidden: number
  group_id: number | null
  group_name: string | null
  group_is_hidden: number
  direct: 0 | 1
  count: number
}

/** The WHERE for a tags-on-an-item query: nothing concealed gets through. */
function shownTags(): string {
  return getHiddenContentVisible() ? '' : ` WHERE t.is_hidden = 0${concealedGroups('a')}`
}

export function registerTagHandlers(): void {
  ipcMain.handle(
    'list-tags',
    (
      _event,
      resource: string,
      search: string,
      limit: number = 20,
      includeHidden: boolean = false
    ) => {
      const db = getDb()
      const hiddenClause = includeHidden && getHiddenContentVisible() ? '' : ' AND is_hidden = 0'
      return db
        .prepare(
          `SELECT id, name, is_hidden FROM tag WHERE resource = ? AND name LIKE ?${hiddenClause} ORDER BY name COLLATE NOCASE ASC LIMIT ?`
        )
        .all(resource, `%${search}%`, limit) as Array<{ id: number; name: string; is_hidden: number }>
    }
  )

  ipcMain.handle(
    'create-tag',
    (_event, name: string, resource: string, isHidden: boolean = false) =>
      createTag(name, resource, isHidden)
  )

  ipcMain.handle('get-comic-tags', (_event, comicId: number) => {
    const hiddenClause = shownTags()
    return getDb()
      .prepare(
        `WITH attachments AS (
          SELECT tag_id, group_id, 1 AS direct FROM comic_tag WHERE comic_id = ?
          UNION ALL
          SELECT tag_id, group_id, 0 FROM volume_tag WHERE volume_id IN (SELECT id FROM volume WHERE comic_id = ?)
          UNION ALL
          SELECT tag_id, group_id, 0 FROM chapter_tag WHERE chapter_id IN (
            SELECT ch.id FROM chapter ch JOIN volume v ON v.id = ch.volume_id WHERE v.comic_id = ?
          )
        )${TAGS_SELECT}${hiddenClause}${TAGS_ORDER}`
      )
      .all(comicId, comicId, comicId) as TagRow[]
  })

  ipcMain.handle('get-volume-tags', (_event, volumeId: number) => {
    const hiddenClause = shownTags()
    return getDb()
      .prepare(
        `WITH attachments AS (
          SELECT tag_id, group_id, 1 AS direct FROM volume_tag WHERE volume_id = ?
          UNION ALL
          SELECT tag_id, group_id, 0 FROM chapter_tag WHERE chapter_id IN (SELECT id FROM chapter WHERE volume_id = ?)
        )${TAGS_SELECT}${hiddenClause}${TAGS_ORDER}`
      )
      .all(volumeId, volumeId) as TagRow[]
  })

  ipcMain.handle('get-chapter-tags', (_event, chapterId: number) => {
    const hiddenClause = shownTags()
    return getDb()
      .prepare(
        `WITH attachments AS (
          SELECT tag_id, group_id, 1 AS direct FROM chapter_tag WHERE chapter_id = ?
        )${TAGS_SELECT}${hiddenClause}${TAGS_ORDER}`
      )
      .all(chapterId) as TagRow[]
  })

  ipcMain.handle(
    'attach-tag',
    (_event, level: TagLevel, entityId: number, tagId: number, group: GroupRef = null) =>
      attachTag(level, entityId, tagId, group)
  )

  ipcMain.handle(
    'detach-tag',
    (_event, level: TagLevel, entityId: number, tagId: number, groupId: number | null = null) =>
      detachTag(level, entityId, tagId, groupId)
  )

  ipcMain.handle(
    'move-tag',
    (_event, level: TagLevel, entityId: number, tagId: number, fromGroupId: number | null, to: GroupRef) =>
      moveTag(level, entityId, tagId, fromGroupId, to)
  )

  ipcMain.handle('list-tag-groups', (_event, resource: string, tagId: number | null = null) =>
    listGroups(resource, tagId)
  )

  ipcMain.handle('get-all-tag-groups', () => allGroups())

  ipcMain.handle('rename-tag-group', (_event, id: number, name: string) => renameGroup(id, name))

  ipcMain.handle('set-tag-group-hidden', (_event, id: number, hidden: boolean) =>
    setGroupHidden(id, hidden)
  )

  ipcMain.handle('delete-tag-group', (_event, id: number) => deleteGroup(id))

  ipcMain.handle(
    'get-all-tags',
    (_event, search: string = '') => {
      const db = getDb()
      const visible = getHiddenContentVisible()
      const hiddenClause = visible ? '' : ' AND t.is_hidden = 0'
      // Comics in hidden libraries are unreachable while hidden content is concealed,
      // so they must not be counted either.
      const comicScope = visible
        ? 'comic c'
        : 'comic c JOIN library l ON l.id = c.library_id AND l.is_hidden = 0'
      return db
        .prepare(
          `SELECT t.id, t.name, t.resource, t.is_hidden,
             (SELECT json_group_array(name) FROM (
               SELECT DISTINCT g.name FROM tag_attachment a JOIN tag_group g ON g.id = a.group_id
               WHERE a.tag_id = t.id${visible ? '' : ' AND g.is_hidden = 0'} ORDER BY g.name
             )) AS groups,
             (SELECT COUNT(*) FROM ${comicScope} WHERE
               EXISTS (SELECT 1 FROM comic_tag ct WHERE ct.comic_id = c.id AND ct.tag_id = t.id${concealedGroups('ct')})
               OR EXISTS (SELECT 1 FROM volume v JOIN volume_tag vt ON vt.volume_id = v.id WHERE v.comic_id = c.id AND vt.tag_id = t.id${concealedGroups('vt')})
               OR EXISTS (SELECT 1 FROM volume v JOIN chapter ch ON ch.volume_id = v.id JOIN chapter_tag cht ON cht.chapter_id = ch.id WHERE v.comic_id = c.id AND cht.tag_id = t.id${concealedGroups('cht')})
             ) AS comic_count
           FROM tag t WHERE t.name LIKE ?${hiddenClause}
           ORDER BY t.name COLLATE NOCASE ASC, t.resource ASC`
        )
        .all(`%${search}%`)
        // Which groups each tag has been filed under, anywhere.
        .map((row) => {
          const tag = row as { groups: string }
          return { ...tag, groups: JSON.parse(tag.groups) as string[] }
        }) as Array<{
        id: number
        name: string
        resource: string
        is_hidden: number
        groups: string[]
        comic_count: number
      }>
    }
  )

  ipcMain.handle(
    'update-tag',
    (_event, id: number, opts: { name?: string; isHidden?: boolean }) => {
      const db = getDb()
      const sets: string[] = []
      const params: unknown[] = []
      if (opts.name !== undefined) {
        const trimmed = opts.name.trim()
        if (!trimmed) throw new Error(t('error.tagNameEmpty'))
        sets.push('name = ?')
        params.push(trimmed)
      }
      if (opts.isHidden !== undefined) {
        sets.push('is_hidden = ?')
        params.push(opts.isHidden ? 1 : 0)
      }
      if (sets.length === 0) return false
      params.push(id)
      const result = db.prepare(`UPDATE tag SET ${sets.join(', ')} WHERE id = ?`).run(...params)
      if (result.changes > 0) tagsChanged()
      return result.changes > 0
    }
  )

  ipcMain.handle('delete-tag', (_event, id: number) => {
    const db = getDb()
    const result = db.prepare('DELETE FROM tag WHERE id = ?').run(id)
    pruneGroups()
    if (result.changes > 0) tagsChanged()
    return result.changes > 0
  })

  ipcMain.handle('get-library-tags', (_event, libraryId: number) => {
    const db = getDb()
    const hiddenClause = getHiddenContentVisible() ? '' : ' AND t.is_hidden = 0'
    return db
      .prepare(
        `SELECT DISTINCT t.id, t.name, t.is_hidden FROM tag t
        WHERE t.id IN (
          SELECT ct.tag_id FROM comic_tag ct JOIN comic c ON c.id = ct.comic_id WHERE c.library_id = ?${concealedGroups('ct')}
          UNION
          SELECT vt.tag_id FROM volume_tag vt JOIN volume v ON v.id = vt.volume_id JOIN comic c ON c.id = v.comic_id WHERE c.library_id = ?${concealedGroups('vt')}
          UNION
          SELECT cht.tag_id FROM chapter_tag cht JOIN chapter ch ON ch.id = cht.chapter_id JOIN volume v ON v.id = ch.volume_id JOIN comic c ON c.id = v.comic_id WHERE c.library_id = ?${concealedGroups('cht')}
        )${hiddenClause}
        ORDER BY t.name COLLATE NOCASE ASC`
      )
      .all(libraryId, libraryId, libraryId) as Array<{ id: number; name: string; is_hidden: number }>
  })
}
