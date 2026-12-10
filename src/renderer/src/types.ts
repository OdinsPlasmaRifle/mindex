export interface Library {
  id: number
  name: string
  description: string | null
  media_type: string
  image_path: string | null
  is_hidden: number
  created_at: string
}

export interface LibraryWithCount extends Library {
  comic_count: number
}

export interface Comic {
  id: number
  name: string
  author: string
  image_path: string | null
  directory: string
  favorite: number
  bookmark: number
  library_id: number
  created_at: string
}

export interface Volume {
  id: number
  comic_id: number
  number: number
  directory: string
  file: string | null
  favorite: number
  bookmark: number
  created_at: string
}

export interface Chapter {
  id: number
  volume_id: number
  number: number
  increment: string
  type: 'chapter' | 'extra'
  file: string
  favorite: number
  bookmark: number
  /** 0-based pages bookmarked in the reader, in order. */
  page_bookmarks: number[]
  created_at: string
}

export interface VolumeWithChapters extends Volume {
  chapters: Chapter[]
  library_is_hidden: number
}

export interface ComicWithVolumes extends Comic {
  volumes: VolumeWithChapters[]
  library_is_hidden: number
}

export interface ComicsPage {
  comics: Comic[]
  total: number
  page: number
  pageSize: number
}

export interface Source {
  id: number
  path: string
  type: string
  library_id: number
}

export interface SourceWithStatus extends Source {
  exists: boolean
}

export type TagResource = 'comics'
export type TagLevel = 'comic' | 'volume' | 'chapter'

export interface Tag {
  id: number
  name: string
  resource: TagResource
  is_hidden: number
}

/** A tag plus how many comics reference it at any level (comic/volume/chapter). */
export interface TagWithCount extends Tag {
  comic_count: number
  /** Names of the groups this tag has been filed under, anywhere. */
  groups: string[]
}

/**
 * A group named by id, by name (made if it does not exist yet), or none. The
 * object form also says whether a group made by this should be hidden.
 */
export type GroupRef = number | string | { name: string; hidden: boolean } | null

/** A group offered when filing a tag. `used`: this tag has been in it before. */
export interface TagGroupChoice {
  id: number
  name: string
  used: boolean
  hidden: boolean
}

export interface TagGroupWithCount {
  id: number
  name: string
  is_hidden: number
  tag_count: number
}

export interface TagSummary {
  id: number
  name: string
  is_hidden: number
}

/** A tag as it sits on one item: one of these per tag and group. */
export interface TagWithSource {
  id: number
  name: string
  is_hidden: number
  /** The group it is filed under here; null when it is in none. */
  group_id: number | null
  group_name: string | null
  /** 1 when that group is a hidden one. */
  group_is_hidden: number
  direct: 0 | 1
  count: number
}

export type TagFilterState = 'included' | 'excluded'

export type ComicSortBy = 'added' | 'name' | 'author'
export type SortDir = 'asc' | 'desc'

export interface ComicSort {
  by: ComicSortBy
  dir: SortDir
}

export const DEFAULT_COMIC_SORT: ComicSort = { by: 'name', dir: 'asc' }

export type ReaderKind = 'minlay' | 'system' | 'custom'

/** Which application opens comics. `path` is null for the system default. */
export interface ReaderConfig {
  kind: ReaderKind
  path: string | null
}

export type ReadResult =
  | { ok: true }
  | { ok: false; error: string }
  | { ok: false; needsReader: true }
