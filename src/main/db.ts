import Database from 'better-sqlite3'
import { app } from 'electron'
import { join, relative } from 'path'

let db: Database.Database

export const SCHEMA_VERSION = 11

const SCHEMA = `
  CREATE TABLE schema_version (
    version INTEGER NOT NULL
  );

  INSERT INTO schema_version (version) VALUES (${SCHEMA_VERSION});

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE library (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT,
    media_type TEXT NOT NULL DEFAULT 'comics' CHECK(media_type IN ('comics')),
    image_path TEXT,
    is_hidden INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE source (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    path TEXT NOT NULL UNIQUE,
    type TEXT NOT NULL DEFAULT 'directory',
    library_id INTEGER REFERENCES library(id) ON DELETE SET NULL
  );

  CREATE TABLE comic (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    author TEXT NOT NULL,
    image_path TEXT,
    directory TEXT NOT NULL UNIQUE,
    favorite INTEGER NOT NULL DEFAULT 0,
    bookmark INTEGER NOT NULL DEFAULT 0,
    library_id INTEGER NOT NULL REFERENCES library(id) ON DELETE CASCADE,
    source_id INTEGER REFERENCES source(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE volume (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    comic_id INTEGER NOT NULL REFERENCES comic(id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    directory TEXT NOT NULL,
    file TEXT,
    favorite INTEGER NOT NULL DEFAULT 0,
    bookmark INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(comic_id, number)
  );

  CREATE TABLE chapter (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    volume_id INTEGER NOT NULL REFERENCES volume(id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    increment TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL CHECK(type IN ('chapter', 'extra')),
    file TEXT NOT NULL,
    favorite INTEGER NOT NULL DEFAULT 0,
    bookmark INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(volume_id, number, increment, type)
  );

  CREATE TABLE tag (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    resource TEXT NOT NULL CHECK(resource IN ('comics')),
    is_hidden INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(name, resource)
  );

  -- A heading tags are filed under on a comic, volume or chapter ("language",
  -- "type"). A tag does not belong to a group: each attachment says which
  -- group, if any, the tag sits in there. So the same tag can be in several
  -- groups on one comic, and in different groups on different comics.
  CREATE TABLE tag_group (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE,
    resource TEXT NOT NULL CHECK(resource IN ('comics')),
    -- A hidden group, and everything filed under it, is only shown while
    -- hidden content is revealed, whether or not its tags are hidden too.
    is_hidden INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(name, resource)
  );

  CREATE TABLE comic_tag (
    comic_id INTEGER NOT NULL REFERENCES comic(id) ON DELETE CASCADE,
    tag_id INTEGER NOT NULL REFERENCES tag(id) ON DELETE CASCADE,
    group_id INTEGER REFERENCES tag_group(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE volume_tag (
    volume_id INTEGER NOT NULL REFERENCES volume(id) ON DELETE CASCADE,
    tag_id INTEGER NOT NULL REFERENCES tag(id) ON DELETE CASCADE,
    group_id INTEGER REFERENCES tag_group(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE chapter_tag (
    chapter_id INTEGER NOT NULL REFERENCES chapter(id) ON DELETE CASCADE,
    tag_id INTEGER NOT NULL REFERENCES tag(id) ON DELETE CASCADE,
    group_id INTEGER REFERENCES tag_group(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- A NULL group_id is "not in a group". NULLs are distinct in a plain unique
  -- index, so the index is on an expression: one of each tag per group, and
  -- one outside any group.
  CREATE UNIQUE INDEX idx_comic_tag_unique ON comic_tag(comic_id, tag_id, COALESCE(group_id, 0));
  CREATE UNIQUE INDEX idx_volume_tag_unique ON volume_tag(volume_id, tag_id, COALESCE(group_id, 0));
  CREATE UNIQUE INDEX idx_chapter_tag_unique ON chapter_tag(chapter_id, tag_id, COALESCE(group_id, 0));
  CREATE INDEX idx_comic_tag_tag ON comic_tag(tag_id, comic_id);
  CREATE INDEX idx_volume_tag_tag ON volume_tag(tag_id, volume_id);
  CREATE INDEX idx_chapter_tag_tag ON chapter_tag(tag_id, chapter_id);
  CREATE INDEX idx_comic_tag_group ON comic_tag(group_id);
  CREATE INDEX idx_volume_tag_group ON volume_tag(group_id);
  CREATE INDEX idx_chapter_tag_group ON chapter_tag(group_id);

  -- Every tag attachment, whatever it is attached to.
  CREATE VIEW tag_attachment AS
    SELECT 'comic' AS level, comic_id AS entity_id, tag_id, group_id FROM comic_tag
    UNION ALL
    SELECT 'volume', volume_id, tag_id, group_id FROM volume_tag
    UNION ALL
    SELECT 'chapter', chapter_id, tag_id, group_id FROM chapter_tag;
  CREATE INDEX idx_tag_resource_name ON tag(resource, name);

  -- Bookmarks on a specific page, made in the reader (minlay) through the local API.
  -- Keyed by absolute path: that is all the two apps have in common, and it
  -- keeps bookmarks for files that have not been scanned yet.
  CREATE TABLE page_bookmark (
    file TEXT NOT NULL,
    page INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (file, page)
  );
`

function migrateV1toV2(): void {
  db.exec('ALTER TABLE comic ADD COLUMN source_id INTEGER REFERENCES source(id) ON DELETE CASCADE')

  const sources = db.prepare('SELECT id, path FROM source').all() as Array<{ id: number; path: string }>

  for (const source of sources) {
    const sourcePath = source.path.replace(/[/\\]+$/, '')

    // Find comics belonging to this source
    const comics = db.prepare("SELECT id, directory, image_path FROM comic WHERE directory LIKE ? ESCAPE '\\'").all(
      sourcePath.replace(/[%_]/g, '\\$&') + '/%'
    ) as Array<{ id: number; directory: string; image_path: string | null }>

    for (const comic of comics) {
      const relDir = relative(sourcePath, comic.directory)
      const relImage = comic.image_path ? relative(sourcePath, comic.image_path) : null

      db.prepare('UPDATE comic SET source_id = ?, directory = ?, image_path = ? WHERE id = ?').run(
        source.id, relDir, relImage, comic.id
      )

      // Update volumes
      const volumes = db.prepare('SELECT id, directory, file FROM volume WHERE comic_id = ?').all(comic.id) as Array<{ id: number; directory: string; file: string | null }>

      for (const vol of volumes) {
        const relVolDir = relative(sourcePath, vol.directory)
        const relVolFile = vol.file ? relative(sourcePath, vol.file) : null
        db.prepare('UPDATE volume SET directory = ?, file = ? WHERE id = ?').run(relVolDir, relVolFile, vol.id)

        // Update chapters
        const chapters = db.prepare('SELECT id, file FROM chapter WHERE volume_id = ?').all(vol.id) as Array<{ id: number; file: string }>

        for (const ch of chapters) {
          const relChFile = relative(sourcePath, ch.file)
          db.prepare('UPDATE chapter SET file = ? WHERE id = ?').run(relChFile, ch.id)
        }
      }
    }
  }

  db.prepare('UPDATE schema_version SET version = 2').run()
}

function migrateV2toV3(): void {
  db.exec('ALTER TABLE volume ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0')
  db.exec('ALTER TABLE chapter ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0')
  db.prepare('UPDATE schema_version SET version = 3').run()
}

function migrateV4toV5(): void {
  db.exec(`
    CREATE TABLE tag (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      resource TEXT NOT NULL CHECK(resource IN ('comics')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(name, resource)
    );

    CREATE TABLE comic_tag (
      comic_id INTEGER NOT NULL REFERENCES comic(id) ON DELETE CASCADE,
      tag_id INTEGER NOT NULL REFERENCES tag(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (comic_id, tag_id)
    );

    CREATE TABLE volume_tag (
      volume_id INTEGER NOT NULL REFERENCES volume(id) ON DELETE CASCADE,
      tag_id INTEGER NOT NULL REFERENCES tag(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (volume_id, tag_id)
    );

    CREATE TABLE chapter_tag (
      chapter_id INTEGER NOT NULL REFERENCES chapter(id) ON DELETE CASCADE,
      tag_id INTEGER NOT NULL REFERENCES tag(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (chapter_id, tag_id)
    );

    CREATE INDEX idx_comic_tag_tag ON comic_tag(tag_id, comic_id);
    CREATE INDEX idx_volume_tag_tag ON volume_tag(tag_id, volume_id);
    CREATE INDEX idx_chapter_tag_tag ON chapter_tag(tag_id, chapter_id);
    CREATE INDEX idx_tag_resource_name ON tag(resource, name);
  `)
  db.prepare('UPDATE schema_version SET version = 5').run()
}

function migrateV5toV6(): void {
  db.exec("ALTER TABLE tag ADD COLUMN is_hidden INTEGER NOT NULL DEFAULT 0")
  db.prepare('UPDATE schema_version SET version = 6').run()
}

/** Bookmarks are a second, independent flag alongside favourite at every level. */
function migrateV6toV7(): void {
  db.exec('ALTER TABLE comic ADD COLUMN bookmark INTEGER NOT NULL DEFAULT 0')
  db.exec('ALTER TABLE volume ADD COLUMN bookmark INTEGER NOT NULL DEFAULT 0')
  db.exec('ALTER TABLE chapter ADD COLUMN bookmark INTEGER NOT NULL DEFAULT 0')
  db.prepare('UPDATE schema_version SET version = 7').run()
}

/** Page bookmarks, for the minlay integration. (event_state is dropped again in v9.) */
function migrateV7toV8(): void {
  db.exec(`
    CREATE TABLE page_bookmark (
      file TEXT NOT NULL,
      page INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (file, page)
    );
    CREATE TABLE event_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      last_seq INTEGER NOT NULL DEFAULT 0,
      backfilled INTEGER NOT NULL DEFAULT 0
    );
    INSERT INTO event_state (id) VALUES (1);
  `)
  db.prepare('UPDATE schema_version SET version = 8').run()
}

/** The shared event log was replaced by the local API; its cursor is no longer needed. */
function migrateV8toV9(): void {
  db.exec('DROP TABLE IF EXISTS event_state')
  db.prepare('UPDATE schema_version SET version = 9').run()
}

function migrateV9toV10(): void {
  // Tag groups. The link tables had (entity, tag) as their primary key, which
  // cannot hold the same tag twice in different groups, so they are rebuilt.
  // Existing attachments carry over with no group.
  db.exec(`
  -- A heading tags are filed under on a comic, volume or chapter ("language",
  -- "type"). A tag does not belong to a group: each attachment says which
  -- group, if any, the tag sits in there. So the same tag can be in several
  -- groups on one comic, and in different groups on different comics.
  CREATE TABLE tag_group (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE,
    resource TEXT NOT NULL CHECK(resource IN ('comics')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(name, resource)
  );

    DROP INDEX IF EXISTS idx_comic_tag_tag;
    ALTER TABLE comic_tag RENAME TO comic_tag_old;
    CREATE TABLE comic_tag (
      comic_id INTEGER NOT NULL REFERENCES comic(id) ON DELETE CASCADE,
      tag_id INTEGER NOT NULL REFERENCES tag(id) ON DELETE CASCADE,
      group_id INTEGER REFERENCES tag_group(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT INTO comic_tag (comic_id, tag_id, group_id, created_at)
      SELECT comic_id, tag_id, NULL, created_at FROM comic_tag_old;
    DROP TABLE comic_tag_old;

    DROP INDEX IF EXISTS idx_volume_tag_tag;
    ALTER TABLE volume_tag RENAME TO volume_tag_old;
    CREATE TABLE volume_tag (
      volume_id INTEGER NOT NULL REFERENCES volume(id) ON DELETE CASCADE,
      tag_id INTEGER NOT NULL REFERENCES tag(id) ON DELETE CASCADE,
      group_id INTEGER REFERENCES tag_group(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT INTO volume_tag (volume_id, tag_id, group_id, created_at)
      SELECT volume_id, tag_id, NULL, created_at FROM volume_tag_old;
    DROP TABLE volume_tag_old;

    DROP INDEX IF EXISTS idx_chapter_tag_tag;
    ALTER TABLE chapter_tag RENAME TO chapter_tag_old;
    CREATE TABLE chapter_tag (
      chapter_id INTEGER NOT NULL REFERENCES chapter(id) ON DELETE CASCADE,
      tag_id INTEGER NOT NULL REFERENCES tag(id) ON DELETE CASCADE,
      group_id INTEGER REFERENCES tag_group(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT INTO chapter_tag (chapter_id, tag_id, group_id, created_at)
      SELECT chapter_id, tag_id, NULL, created_at FROM chapter_tag_old;
    DROP TABLE chapter_tag_old;

    -- A NULL group_id is "not in a group". NULLs are distinct in a plain unique
    -- index, so the index is on an expression: one of each tag per group, and
    -- one outside any group.
    CREATE UNIQUE INDEX idx_comic_tag_unique ON comic_tag(comic_id, tag_id, COALESCE(group_id, 0));
    CREATE UNIQUE INDEX idx_volume_tag_unique ON volume_tag(volume_id, tag_id, COALESCE(group_id, 0));
    CREATE UNIQUE INDEX idx_chapter_tag_unique ON chapter_tag(chapter_id, tag_id, COALESCE(group_id, 0));
    CREATE INDEX idx_comic_tag_tag ON comic_tag(tag_id, comic_id);
    CREATE INDEX idx_volume_tag_tag ON volume_tag(tag_id, volume_id);
    CREATE INDEX idx_chapter_tag_tag ON chapter_tag(tag_id, chapter_id);
    CREATE INDEX idx_comic_tag_group ON comic_tag(group_id);
    CREATE INDEX idx_volume_tag_group ON volume_tag(group_id);
    CREATE INDEX idx_chapter_tag_group ON chapter_tag(group_id);

    -- Every tag attachment, whatever it is attached to.
    CREATE VIEW tag_attachment AS
      SELECT 'comic' AS level, comic_id AS entity_id, tag_id, group_id FROM comic_tag
      UNION ALL
      SELECT 'volume', volume_id, tag_id, group_id FROM volume_tag
      UNION ALL
      SELECT 'chapter', chapter_id, tag_id, group_id FROM chapter_tag;
  `)
  db.prepare('UPDATE schema_version SET version = 10').run()
}

function migrateV10toV11(): void {
  // Groups can be hidden, like tags and libraries.
  db.exec('ALTER TABLE tag_group ADD COLUMN is_hidden INTEGER NOT NULL DEFAULT 0')
  db.prepare('UPDATE schema_version SET version = 11').run()
}

function migrateV3toV4(): void {
  db.exec(`
    CREATE TABLE chapter_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      volume_id INTEGER NOT NULL REFERENCES volume(id) ON DELETE CASCADE,
      number INTEGER NOT NULL,
      increment TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL CHECK(type IN ('chapter', 'extra')),
      file TEXT NOT NULL,
      favorite INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(volume_id, number, increment, type)
    )
  `)
  db.exec(`
    INSERT INTO chapter_new (id, volume_id, number, increment, type, file, favorite, created_at)
    SELECT id, volume_id, number, '', type, file, favorite, created_at FROM chapter
  `)
  db.exec('DROP TABLE chapter')
  db.exec('ALTER TABLE chapter_new RENAME TO chapter')
  db.prepare('UPDATE schema_version SET version = 4').run()
}

export function initDb(): void {
  const dbPath = join(app.getPath('userData'), 'mindex.db')

  db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')

  // Stored paths are relative to their source root. This gives SQL the same
  // absolute path the rest of the app builds with path.join, so queries can
  // match against things keyed by absolute path (page bookmarks).
  db.function('abs_path', { deterministic: true }, (source: unknown, rel: unknown) =>
    typeof source === 'string' && typeof rel === 'string' ? join(source, rel) : null
  )

  const row = db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='schema_version'"
  ).get()

  if (!row) {
    db.exec(SCHEMA)
  } else {
    const versionRow = db.prepare('SELECT version FROM schema_version').get() as { version: number }
    if (versionRow.version < SCHEMA_VERSION) {
      const migrate = db.transaction(() => {
        if (versionRow.version < 2) {
          migrateV1toV2()
        }
        if (versionRow.version < 3) {
          migrateV2toV3()
        }
        if (versionRow.version < 4) {
          migrateV3toV4()
        }
        if (versionRow.version < 5) {
          migrateV4toV5()
        }
        if (versionRow.version < 6) {
          migrateV5toV6()
        }
        if (versionRow.version < 7) {
          migrateV6toV7()
        }
        if (versionRow.version < 8) {
          migrateV7toV8()
        }
        if (versionRow.version < 9) {
          migrateV8toV9()
        }
        if (versionRow.version < 10) {
          migrateV9toV10()
        }
        if (versionRow.version < 11) {
          migrateV10toV11()
        }
      })
      migrate()
    }
  }
}

export function getDb(): Database.Database {
  return db
}

export function closeDb(): void {
  if (db) {
    db.close()
  }
}

export function getDbPath(): string {
  return join(app.getPath('userData'), 'mindex.db')
}
