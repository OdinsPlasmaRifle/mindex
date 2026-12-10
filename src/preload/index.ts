import { contextBridge, ipcRenderer } from 'electron'
import type { ReaderConfig, ReadResult } from '../main/reader'

const api = {
  onComicsUpdated: (callback: () => void): (() => void) => {
    const handler = (): void => callback()
    ipcRenderer.on('comics-updated', handler)
    return () => ipcRenderer.removeListener('comics-updated', handler)
  },

  onImportStarted: (callback: () => void): (() => void) => {
    const handler = (): void => callback()
    ipcRenderer.on('import-started', handler)
    return () => ipcRenderer.removeListener('import-started', handler)
  },

  onImportFinished: (callback: () => void): (() => void) => {
    const handler = (): void => callback()
    ipcRenderer.on('import-finished', handler)
    return () => ipcRenderer.removeListener('import-finished', handler)
  },

  getComics: (
    libraryId: number,
    page: number,
    search: string,
    pageSize?: number,
    favoritesOnly?: boolean,
    bookmarksOnly?: boolean,
    includedTagIds?: number[],
    excludedTagIds?: number[],
    sortBy?: string,
    sortDir?: string
  ): Promise<{
    comics: Array<{
      id: number
      name: string
      author: string
      image_path: string | null
      directory: string
      favorite: number
      bookmark: number
      library_id: number
      created_at: string
    }>
    total: number
    page: number
    pageSize: number
  }> =>
    ipcRenderer.invoke(
      'get-comics',
      libraryId,
      page,
      search,
      pageSize,
      favoritesOnly,
      bookmarksOnly,
      includedTagIds,
      excludedTagIds,
      sortBy,
      sortDir
    ),

  getRandomComic: (libraryId: number): Promise<{ id: number } | null> =>
    ipcRenderer.invoke('get-random-comic', libraryId),

  onHiddenContentToggled: (callback: (enabled: boolean) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, enabled: boolean): void => callback(enabled)
    ipcRenderer.on('hidden-content-toggled', handler)
    return () => ipcRenderer.removeListener('hidden-content-toggled', handler)
  },

  getHiddenContentEnabled: (): Promise<boolean> =>
    ipcRenderer.invoke('get-hidden-content-enabled'),

  setHiddenContentEnabled: (enabled: boolean): Promise<void> =>
    ipcRenderer.invoke('set-hidden-content-enabled', enabled),

  onHiddenContentVisibilityChanged: (callback: (visible: boolean) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, visible: boolean): void => callback(visible)
    ipcRenderer.on('hidden-content-visibility-changed', handler)
    return () => ipcRenderer.removeListener('hidden-content-visibility-changed', handler)
  },

  getHiddenContentVisible: (): Promise<boolean> =>
    ipcRenderer.invoke('get-hidden-content-visible'),

  setHiddenContentVisible: (
    visible: boolean,
    pin?: string
  ): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('set-hidden-content-visible', visible, pin),

  onHiddenContentPinRequired: (callback: () => void): (() => void) => {
    const handler = (): void => callback()
    ipcRenderer.on('hidden-content-pin-required', handler)
    return () => ipcRenderer.removeListener('hidden-content-pin-required', handler)
  },

  hasHiddenContentPin: (): Promise<boolean> => ipcRenderer.invoke('has-hidden-content-pin'),

  verifyHiddenContentPin: (pin: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('verify-hidden-content-pin', pin),

  setHiddenContentPin: (
    currentPin: string | null,
    newPin: string
  ): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('set-hidden-content-pin', currentPin, newPin),

  clearHiddenContentPin: (currentPin: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('clear-hidden-content-pin', currentPin),

  getComic: (
    id: number
  ): Promise<{
    id: number
    name: string
    author: string
    image_path: string | null
    directory: string
    favorite: number
    bookmark: number
    library_id: number
    library_is_hidden: number
    created_at: string
    volumes: Array<{
      id: number
      comic_id: number
      number: number
      directory: string
      file: string | null
      favorite: number
      bookmark: number
      created_at: string
      chapters: Array<{
        id: number
        volume_id: number
        number: number
        type: 'chapter' | 'extra'
        file: string
        favorite: number
        bookmark: number
        created_at: string
      }>
    }>
  } | null> => ipcRenderer.invoke('get-comic', id),

  getVolume: (
    id: number
  ): Promise<{
    id: number
    comic_id: number
    number: number
    directory: string
    file: string | null
    favorite: number
    bookmark: number
    library_is_hidden: number
    created_at: string
    chapters: Array<{
      id: number
      volume_id: number
      number: number
      type: 'chapter' | 'extra'
      file: string
      favorite: number
      bookmark: number
      created_at: string
    }>
  } | null> => ipcRenderer.invoke('get-volume', id),

  refreshComic: (id: number): Promise<boolean> =>
    ipcRenderer.invoke('refresh-comic', id),

  deleteComic: (id: number): Promise<boolean> =>
    ipcRenderer.invoke('delete-comic', id),

  toggleFavorite: (id: number): Promise<boolean | null> =>
    ipcRenderer.invoke('toggle-favorite', id),

  toggleVolumeFavorite: (id: number): Promise<boolean | null> =>
    ipcRenderer.invoke('toggle-volume-favorite', id),

  toggleChapterFavorite: (id: number): Promise<boolean | null> =>
    ipcRenderer.invoke('toggle-chapter-favorite', id),

  toggleBookmark: (id: number): Promise<boolean | null> =>
    ipcRenderer.invoke('toggle-bookmark', id),

  toggleVolumeBookmark: (id: number): Promise<boolean | null> =>
    ipcRenderer.invoke('toggle-volume-bookmark', id),

  toggleChapterBookmark: (id: number): Promise<boolean | null> =>
    ipcRenderer.invoke('toggle-chapter-bookmark', id),

  openFile: (filePath: string): Promise<{ success?: boolean; error?: string }> =>
    ipcRenderer.invoke('open-file', filePath),

  // Reader APIs
  readChapter: (id: number, page?: number): Promise<ReadResult> =>
    ipcRenderer.invoke('read-chapter', id, page),

  removePageBookmark: (file: string, page: number): Promise<boolean> =>
    ipcRenderer.invoke('remove-page-bookmark', file, page),

  onBookmarksUpdated: (callback: () => void): (() => void) => {
    const handler = (): void => callback()
    ipcRenderer.on('bookmarks-updated', handler)
    return () => ipcRenderer.removeListener('bookmarks-updated', handler)
  },

  readVolume: (id: number): Promise<ReadResult> => ipcRenderer.invoke('read-volume', id),

  getReader: (): Promise<ReaderConfig | null> => ipcRenderer.invoke('get-reader'),

  setReader: (config: ReaderConfig): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('set-reader', config),

  detectMinlay: (): Promise<string | null> => ipcRenderer.invoke('detect-minlay'),

  pickReaderExecutable: (): Promise<string | null> =>
    ipcRenderer.invoke('pick-reader-executable'),

  onNavigateSettings: (callback: () => void): (() => void) => {
    const handler = (): void => callback()
    ipcRenderer.on('navigate-settings', handler)
    return () => ipcRenderer.removeListener('navigate-settings', handler)
  },

  // Source APIs
  getMissingSourcePaths: (libraryId: number): Promise<string[]> =>
    ipcRenderer.invoke('get-missing-source-paths', libraryId),

  pickSourceDirectory: (): Promise<string | null> =>
    ipcRenderer.invoke('pick-source-directory'),

  addSource: (path: string, libraryId: number): Promise<{ id: number; imported: number; updated: number }> =>
    ipcRenderer.invoke('add-source', path, libraryId),

  getLibrarySources: (libraryId: number): Promise<Array<{ id: number; path: string; type: string; library_id: number }>> =>
    ipcRenderer.invoke('get-library-sources', libraryId),

  checkLibrarySourcesExist: (libraryId: number): Promise<Array<{ id: number; path: string; type: string; library_id: number; exists: boolean }>> =>
    ipcRenderer.invoke('check-library-sources-exist', libraryId),

  checkAllSourcesExist: (): Promise<Array<{ id: number; path: string; type: string; library_id: number | null; exists: boolean }>> =>
    ipcRenderer.invoke('check-all-sources-exist'),

  updateSourcePath: (id: number): Promise<{ ok: boolean; canceled?: boolean; error?: string }> =>
    ipcRenderer.invoke('update-source-path', id),

  refreshSource: (id: number): Promise<{ imported: number; updated: number } | null> =>
    ipcRenderer.invoke('refresh-source', id),

  clearSource: (id: number): Promise<boolean> =>
    ipcRenderer.invoke('clear-source', id),

  // Library APIs
  createLibrary: (opts: { name: string; description?: string; mediaType?: string; imagePath?: string; isHidden?: boolean }, sourcePaths?: string[]): Promise<{ id: number; sourceResults?: Array<{ path: string; imported: number; updated: number }> }> =>
    ipcRenderer.invoke('create-library', opts, sourcePaths),

  pickLibraryImage: (): Promise<string | null> =>
    ipcRenderer.invoke('pick-library-image'),

  getLibraries: (search?: string, hiddenFilter?: 'hide' | 'include' | 'only'): Promise<Array<{
    id: number; name: string; description: string | null; media_type: string; image_path: string | null; is_hidden: number; created_at: string; comic_count: number
  }>> =>
    ipcRenderer.invoke('get-libraries', search, hiddenFilter),

  getLibrary: (id: number): Promise<{
    id: number; name: string; description: string | null; media_type: string; image_path: string | null; is_hidden: number; created_at: string; comic_count: number
  } | null> =>
    ipcRenderer.invoke('get-library', id),

  updateLibrary: (id: number, opts: { name?: string; description?: string; imagePath?: string | null; isHidden?: boolean }): Promise<boolean> =>
    ipcRenderer.invoke('update-library', id, opts),

  deleteLibrary: (id: number): Promise<boolean> =>
    ipcRenderer.invoke('delete-library', id),

  onNavigateAddLibrary: (callback: () => void): (() => void) => {
    const handler = (): void => callback()
    ipcRenderer.on('navigate-add-library', handler)
    return () => ipcRenderer.removeListener('navigate-add-library', handler)
  },

  clearAllData: (): Promise<void> =>
    ipcRenderer.invoke('clear-all-data'),

  exportBackup: (): Promise<{ canceled: boolean; path?: string; error?: string }> =>
    ipcRenderer.invoke('export-backup'),

  importBackup: (): Promise<{ canceled: boolean; error?: string }> =>
    ipcRenderer.invoke('import-backup'),

  // Tag APIs
  listTags: (
    resource: string,
    search: string,
    limit?: number,
    includeHidden?: boolean
  ): Promise<Array<{ id: number; name: string; is_hidden: number }>> =>
    ipcRenderer.invoke('list-tags', resource, search, limit, includeHidden),

  createTag: (
    name: string,
    resource: string,
    isHidden?: boolean
  ): Promise<{ id: number; name: string; resource: string; is_hidden: number }> =>
    ipcRenderer.invoke('create-tag', name, resource, isHidden),

  getComicTags: (
    comicId: number
  ): Promise<Array<{ id: number; name: string; is_hidden: number; group_id: number | null; group_name: string | null; group_is_hidden: number; direct: 0 | 1; count: number }>> =>
    ipcRenderer.invoke('get-comic-tags', comicId),

  getVolumeTags: (
    volumeId: number
  ): Promise<Array<{ id: number; name: string; is_hidden: number; group_id: number | null; group_name: string | null; group_is_hidden: number; direct: 0 | 1; count: number }>> =>
    ipcRenderer.invoke('get-volume-tags', volumeId),

  getChapterTags: (
    chapterId: number
  ): Promise<Array<{ id: number; name: string; is_hidden: number; group_id: number | null; group_name: string | null; group_is_hidden: number; direct: 0 | 1; count: number }>> =>
    ipcRenderer.invoke('get-chapter-tags', chapterId),

  attachTag: (
    level: 'comic' | 'volume' | 'chapter',
    entityId: number,
    tagId: number,
    group: number | string | { name: string; hidden: boolean } | null = null
  ): Promise<void> => ipcRenderer.invoke('attach-tag', level, entityId, tagId, group),

  detachTag: (
    level: 'comic' | 'volume' | 'chapter',
    entityId: number,
    tagId: number,
    groupId: number | null = null
  ): Promise<void> => ipcRenderer.invoke('detach-tag', level, entityId, tagId, groupId),

  moveTag: (
    level: 'comic' | 'volume' | 'chapter',
    entityId: number,
    tagId: number,
    fromGroupId: number | null,
    to: number | string | { name: string; hidden: boolean } | null
  ): Promise<void> => ipcRenderer.invoke('move-tag', level, entityId, tagId, fromGroupId, to),

  listTagGroups: (
    resource: string,
    tagId: number | null = null
  ): Promise<Array<{ id: number; name: string; used: boolean; hidden: boolean }>> =>
    ipcRenderer.invoke('list-tag-groups', resource, tagId),

  getAllTagGroups: (): Promise<Array<{ id: number; name: string; is_hidden: number; tag_count: number }>> =>
    ipcRenderer.invoke('get-all-tag-groups'),

  renameTagGroup: (id: number, name: string): Promise<void> =>
    ipcRenderer.invoke('rename-tag-group', id, name),

  setTagGroupHidden: (id: number, hidden: boolean): Promise<void> =>
    ipcRenderer.invoke('set-tag-group-hidden', id, hidden),

  deleteTagGroup: (id: number): Promise<void> => ipcRenderer.invoke('delete-tag-group', id),

  getLibraryTags: (libraryId: number): Promise<Array<{ id: number; name: string; is_hidden: number }>> =>
    ipcRenderer.invoke('get-library-tags', libraryId),

  getAllTags: (
    search?: string
  ): Promise<
    Array<{ id: number; name: string; resource: string; is_hidden: number; comic_count: number; groups: string[] }>
  > => ipcRenderer.invoke('get-all-tags', search),

  updateTag: (id: number, opts: { name?: string; isHidden?: boolean }): Promise<boolean> =>
    ipcRenderer.invoke('update-tag', id, opts),

  deleteTag: (id: number): Promise<boolean> => ipcRenderer.invoke('delete-tag', id),

  onTagsUpdated: (callback: () => void): (() => void) => {
    const handler = (): void => callback()
    ipcRenderer.on('tags-updated', handler)
    return () => ipcRenderer.removeListener('tags-updated', handler)
  }
}

contextBridge.exposeInMainWorld('api', api)

export type Api = typeof api
