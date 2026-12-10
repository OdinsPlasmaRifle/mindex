import type {
  ComicsPage,
  ComicWithVolumes,
  VolumeWithChapters,
  LibraryWithCount,
  Source,
  SourceWithStatus,
  GroupRef,
  Tag,
  TagGroupChoice,
  TagGroupWithCount,
  TagSummary,
  TagWithCount,
  TagWithSource,
  TagLevel,
  TagResource,
  ComicSortBy,
  SortDir,
  ReaderConfig,
  ReadResult
} from '../types'

declare global {
  interface Window {
    api: {
      onComicsUpdated(callback: () => void): () => void
      onImportStarted(callback: () => void): () => void
      onImportFinished(callback: () => void): () => void
      getComics(libraryId: number, page: number, search: string, pageSize?: number, favoritesOnly?: boolean, bookmarksOnly?: boolean, includedTagIds?: number[], excludedTagIds?: number[], sortBy?: ComicSortBy, sortDir?: SortDir): Promise<ComicsPage>
      getRandomComic(libraryId: number): Promise<{ id: number } | null>
      getComic(id: number): Promise<ComicWithVolumes | null>
      getVolume(id: number): Promise<VolumeWithChapters | null>
      deleteComic(id: number): Promise<boolean>
      refreshComic(id: number): Promise<boolean>
      toggleFavorite(id: number): Promise<boolean | null>
      toggleVolumeFavorite(id: number): Promise<boolean | null>
      toggleChapterFavorite(id: number): Promise<boolean | null>
      toggleBookmark(id: number): Promise<boolean | null>
      toggleVolumeBookmark(id: number): Promise<boolean | null>
      toggleChapterBookmark(id: number): Promise<boolean | null>
      openFile(filePath: string): Promise<{ success?: boolean; error?: string }>
      readChapter(id: number, page?: number): Promise<ReadResult>
      removePageBookmark(file: string, page: number): Promise<boolean>
      onBookmarksUpdated(callback: () => void): () => void
      readVolume(id: number): Promise<ReadResult>
      getReader(): Promise<ReaderConfig | null>
      setReader(config: ReaderConfig): Promise<{ ok: boolean; error?: string }>
      detectMinlay(): Promise<string | null>
      pickReaderExecutable(): Promise<string | null>
      onHiddenContentToggled(callback: (enabled: boolean) => void): () => void
      getHiddenContentEnabled(): Promise<boolean>
      setHiddenContentEnabled(enabled: boolean): Promise<void>
      onHiddenContentVisibilityChanged(callback: (visible: boolean) => void): () => void
      getHiddenContentVisible(): Promise<boolean>
      setHiddenContentVisible(visible: boolean, pin?: string): Promise<{ ok: boolean; error?: string }>
      onHiddenContentPinRequired(callback: () => void): () => void
      hasHiddenContentPin(): Promise<boolean>
      verifyHiddenContentPin(pin: string): Promise<{ ok: boolean; error?: string }>
      setHiddenContentPin(currentPin: string | null, newPin: string): Promise<{ ok: boolean; error?: string }>
      clearHiddenContentPin(currentPin: string): Promise<{ ok: boolean; error?: string }>
      onNavigateSettings(callback: () => void): () => void
      getMissingSourcePaths(libraryId: number): Promise<string[]>
      pickSourceDirectory(): Promise<string | null>
      addSource(path: string, libraryId: number): Promise<{ id: number; imported: number; updated: number }>
      getLibrarySources(libraryId: number): Promise<Source[]>
      checkLibrarySourcesExist(libraryId: number): Promise<SourceWithStatus[]>
      checkAllSourcesExist(): Promise<Array<SourceWithStatus & { library_id: number | null }>>
      updateSourcePath(id: number): Promise<{ ok: boolean; canceled?: boolean; error?: string }>
      refreshSource(id: number): Promise<{ imported: number; updated: number } | null>
      clearSource(id: number): Promise<boolean>
      createLibrary(opts: { name: string; description?: string; mediaType?: string; imagePath?: string; isHidden?: boolean }, sourcePaths?: string[]): Promise<{ id: number; sourceResults?: Array<{ path: string; imported: number; updated: number }> }>
      pickLibraryImage(): Promise<string | null>
      getLibraries(search?: string, hiddenFilter?: 'hide' | 'include' | 'only'): Promise<LibraryWithCount[]>
      getLibrary(id: number): Promise<LibraryWithCount | null>
      updateLibrary(id: number, opts: { name?: string; description?: string; imagePath?: string | null; isHidden?: boolean }): Promise<boolean>
      deleteLibrary(id: number): Promise<boolean>
      onNavigateAddLibrary(callback: () => void): () => void
      clearAllData(): Promise<void>
      exportBackup(): Promise<{ canceled: boolean; path?: string; error?: string }>
      importBackup(): Promise<{ canceled: boolean; error?: string }>
      listTags(resource: TagResource, search: string, limit?: number, includeHidden?: boolean): Promise<TagSummary[]>
      createTag(name: string, resource: TagResource, isHidden?: boolean): Promise<Tag>
      getComicTags(comicId: number): Promise<TagWithSource[]>
      getVolumeTags(volumeId: number): Promise<TagWithSource[]>
      getChapterTags(chapterId: number): Promise<TagWithSource[]>
      attachTag(level: TagLevel, entityId: number, tagId: number, group?: GroupRef): Promise<void>
      detachTag(level: TagLevel, entityId: number, tagId: number, groupId?: number | null): Promise<void>
      moveTag(level: TagLevel, entityId: number, tagId: number, fromGroupId: number | null, to: GroupRef): Promise<void>
      listTagGroups(resource: TagResource, tagId?: number | null): Promise<TagGroupChoice[]>
      getAllTagGroups(): Promise<TagGroupWithCount[]>
      renameTagGroup(id: number, name: string): Promise<void>
      setTagGroupHidden(id: number, hidden: boolean): Promise<void>
      deleteTagGroup(id: number): Promise<void>
      getLibraryTags(libraryId: number): Promise<TagSummary[]>
      getAllTags(search?: string): Promise<TagWithCount[]>
      updateTag(id: number, opts: { name?: string; isHidden?: boolean }): Promise<boolean>
      deleteTag(id: number): Promise<boolean>
      onTagsUpdated(callback: () => void): () => void
    }
  }
}

export const api = window.api

export function localFileUrl(filePath: string): string {
  return 'local-file:///' + encodeURIComponent(filePath).replace(/%2F/g, '/').replace(/%5C/g, '/')
}
