import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { api } from '../lib/api'
import { onHiddenContentVisibilityChanged, onTagsUpdated } from '../lib/ipcEvents'
import type {
  GroupRef,
  TagGroupChoice,
  TagLevel,
  TagResource,
  TagSummary,
  TagWithSource
} from '../types'
import { useHiddenContent } from '../lib/useHiddenContent'
import { CloseIcon, HiddenIcon, PlusIcon } from './icons'
import { Trans, useTranslation } from 'react-i18next'

interface TagPoolProps {
  level: TagLevel
  entityId: number
  resource: TagResource
  size?: 'normal' | 'compact'
  className?: string
  libraryIsHidden?: boolean
}

async function fetchTags(level: TagLevel, entityId: number): Promise<TagWithSource[]> {
  if (level === 'comic') return api.getComicTags(entityId)
  if (level === 'volume') return api.getVolumeTags(entityId)
  return api.getChapterTags(entityId)
}

/**
 * What the menu is doing.
 * - `add`: pick or create a tag, then (unless `group` is already decided
 *   because a group's own + was pressed) pick the group to file it under.
 * - `move`: pick a new group for a tag that is already attached.
 */
type Menu =
  | { kind: 'add'; anchor: HTMLElement; group?: GroupRef }
  | { kind: 'move'; anchor: HTMLElement; tag: TagWithSource }

/** The tag chosen in the first step of adding, waiting for its group. */
type Chosen = { id: number; name: string } | { id: null; name: string; hidden: boolean }

const MENU_WIDTH = 256 // matches w-64
const MENU_MARGIN = 8

/** The tags of a comic, volume or chapter, shown under their groups, and the menus that edit them. */
export default function TagPool({
  level,
  entityId,
  resource,
  size = 'normal',
  className = '',
  libraryIsHidden = false
}: TagPoolProps): React.JSX.Element {
  const { t } = useTranslation()
  const [tags, setTags] = useState<TagWithSource[]>([])
  const [menu, setMenu] = useState<Menu | null>(null)
  const [chosen, setChosen] = useState<Chosen | null>(null)
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [results, setResults] = useState<TagSummary[]>([])
  const [groups, setGroups] = useState<TagGroupChoice[]>([])
  const [createHidden, setCreateHidden] = useState(libraryIsHidden)
  const [groupHidden, setGroupHidden] = useState(libraryIsHidden)
  const { enabled: hiddenEnabled, visible: hiddenVisible } = useHiddenContent()
  const menuRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  // The menu is portalled to <body> so surrounding cards with `overflow-hidden`
  // cannot clip it; that means we position it ourselves against the button.
  const [menuPos, setMenuPos] = useState<{
    left: number
    top?: number
    bottom?: number
    maxHeight: number
  } | null>(null)

  // Which step the menu is on: choosing a group, or (only when adding) a tag.
  const choosingGroup = menu?.kind === 'move' || chosen !== null
  const groupFor = menu?.kind === 'move' ? menu.tag : chosen

  const load = useCallback(async () => {
    const t = await fetchTags(level, entityId)
    setTags(t)
  }, [level, entityId])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => onTagsUpdated(() => load()), [load])

  // Hidden tags appear/disappear from the attached list when the toggle flips.
  useEffect(() => onHiddenContentVisibilityChanged(() => load()), [load])

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 300)
    return () => clearTimeout(timer)
  }, [query])

  // Tag search, for the first step of adding.
  const searching = menu?.kind === 'add' && !choosingGroup
  useEffect(() => {
    if (!searching) return
    let cancelled = false
    api.listTags(resource, debouncedQuery, 20, hiddenVisible).then((r) => {
      if (!cancelled) setResults(r)
    })
    return () => {
      cancelled = true
    }
  }, [searching, debouncedQuery, resource, hiddenVisible])

  // The groups to offer, with the ones this tag has been in before first.
  const groupTagId = groupFor ? groupFor.id : undefined
  useEffect(() => {
    if (!choosingGroup) return
    let cancelled = false
    api.listTagGroups(resource, groupTagId ?? null).then((g) => {
      if (!cancelled) setGroups(g)
    })
    return () => {
      cancelled = true
    }
  }, [choosingGroup, groupTagId, resource])

  const closeMenu = useCallback(() => {
    setMenu(null)
    setChosen(null)
  }, [])

  useEffect(() => {
    if (!menu) return
    const onMouseDown = (e: MouseEvent): void => {
      const target = e.target as Node
      if (menu.anchor.contains(target) || menuRef.current?.contains(target)) return
      closeMenu()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') closeMenu()
    }
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [menu, closeMenu])

  useLayoutEffect(() => {
    if (!menu) {
      setMenuPos(null)
      return
    }
    const reposition = (): void => {
      const rect = menu.anchor.getBoundingClientRect()
      const vw = window.innerWidth
      const vh = window.innerHeight
      const spaceBelow = vh - rect.bottom - MENU_MARGIN
      const spaceAbove = rect.top - MENU_MARGIN
      // Flip above the button when the space below is too cramped to be usable.
      const flip = spaceBelow < 180 && spaceAbove > spaceBelow
      const maxHeight = Math.max(120, flip ? spaceAbove : spaceBelow)
      const left = Math.min(Math.max(MENU_MARGIN, rect.left), vw - MENU_WIDTH - MENU_MARGIN)
      // Anchoring by `bottom` when flipped means we never need to know the menu's height.
      setMenuPos(
        flip
          ? { left, bottom: vh - rect.top + 4, maxHeight }
          : { left, top: rect.bottom + 4, maxHeight }
      )
    }
    reposition()
    window.addEventListener('resize', reposition)
    // Capture phase so scrolling in any ancestor container keeps the menu anchored.
    window.addEventListener('scroll', reposition, true)
    return () => {
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
    }
  }, [menu])

  // Each step starts with an empty, focused field.
  useEffect(() => {
    if (!menu) return
    setQuery('')
    setDebouncedQuery('')
    if (!choosingGroup) setCreateHidden(libraryIsHidden)
    // New things follow the library: hidden by default in a hidden one.
    setGroupHidden(libraryIsHidden)
    setTimeout(() => inputRef.current?.focus(), 0)
  }, [menu, choosingGroup, libraryIsHidden])

  const openMenu = (next: Menu): void => {
    setChosen(null)
    // Pressing the button that opened the menu closes it again.
    setMenu((prev) => (prev && prev.anchor === next.anchor ? null : next))
  }

  const trimmed = query.trim()
  const lower = trimmed.toLowerCase()

  // --- Step one: the tag ------------------------------------------------------

  // When the group is already decided, tags already in it are not offered again.
  const presetGroup = menu?.kind === 'add' ? menu.group : undefined
  const taken =
    typeof presetGroup === 'number' || presetGroup === null
      ? new Set(
          tags.filter((t) => t.direct === 1 && t.group_id === presetGroup).map((t) => t.id)
        )
      : new Set<number>()
  const tagResults = results.filter((r) => !taken.has(r.id))
  const tagExists = results.some((r) => r.name.toLowerCase() === lower)
  const showCreateTag = trimmed.length > 0 && !tagExists

  const attach = async (tag: Chosen, group: GroupRef): Promise<void> => {
    const tagId =
      tag.id ?? (await api.createTag(tag.name, resource, hiddenEnabled && tag.hidden)).id
    await api.attachTag(level, entityId, tagId, group)
    closeMenu()
  }

  const chooseTag = (tag: Chosen): void => {
    if (presetGroup !== undefined) void attach(tag, presetGroup)
    else setChosen(tag)
  }

  const newTag = (): Chosen => ({ id: null, name: trimmed, hidden: createHidden })

  // --- Step two: the group ----------------------------------------------------

  // Moving a tag: the group it is already in is not a destination.
  const movingFrom = menu?.kind === 'move' ? menu.tag.group_id : undefined
  const groupResults = groups.filter(
    (g) => g.id !== movingFrom && g.name.toLowerCase().includes(lower)
  )
  const groupExists = groups.some((g) => g.name.toLowerCase() === lower)
  const showNoGroup = trimmed.length === 0 && movingFrom !== null
  const showCreateGroup = trimmed.length > 0 && !groupExists
  const newGroup = (): GroupRef => ({ name: trimmed, hidden: hiddenEnabled && groupHidden })

  const chooseGroup = async (group: GroupRef): Promise<void> => {
    if (menu?.kind === 'move') {
      await api.moveTag(level, entityId, menu.tag.id, menu.tag.group_id, group)
      closeMenu()
    } else if (chosen) {
      await attach(chosen, group)
    }
  }

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    if (choosingGroup) {
      // Enter takes the obvious choice: no group for an empty field, otherwise
      // the one match, or a new group with the name typed.
      if (trimmed.length === 0) {
        if (showNoGroup) void chooseGroup(null)
      } else if (groupResults.length === 1 && !showCreateGroup) void chooseGroup(groupResults[0].id)
      else if (groupResults.length === 0 && showCreateGroup) void chooseGroup(newGroup())
    } else if (tagResults.length === 1 && !showCreateTag) {
      chooseTag(tagResults[0])
    } else if (tagResults.length === 0 && showCreateTag) {
      chooseTag(newTag())
    }
  }

  // --- The attached tags, under their groups ----------------------------------

  const compact = size === 'compact'
  const iconSize = compact ? 'w-3 h-3' : 'w-3.5 h-3.5'
  const chipBase = compact
    ? 'inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded-full border'
    : 'inline-flex items-center gap-1.5 text-sm px-2 py-0.5 rounded-full border'
  const groupLabel = 'text-xs uppercase tracking-wider text-[var(--muted-foreground)]'
  const addButton = `${chipBase} border-dashed border-[var(--border)] text-[var(--muted-foreground)] hover:bg-[var(--secondary)] transition-colors cursor-pointer`

  // A comic has room for a row to each group. Volumes and chapters sit in
  // lists, so there each tag carries its group inside its own pill instead.
  const rows = level === 'comic'

  const ungrouped = tags.filter((t) => t.group_id === null)
  // The server sorts by group name, so a group's tags arrive together.
  const grouped: Array<{ id: number; name: string; hidden: boolean; tags: TagWithSource[] }> = []
  for (const tag of tags) {
    if (tag.group_id === null) continue
    const last = grouped[grouped.length - 1]
    if (last?.id === tag.group_id) last.tags.push(tag)
    else
      grouped.push({
        id: tag.group_id,
        name: tag.group_name ?? '',
        hidden: tag.group_is_hidden === 1,
        tags: [tag]
      })
  }

  const chip = (tag: TagWithSource): React.JSX.Element => {
    const isHidden = tag.is_hidden === 1
    const label = (
      <>
        {isHidden && <HiddenIcon className={iconSize} />}
        <span>{tag.name}</span>
        {tag.count > 1 && <span className="text-[var(--muted-foreground)]">({tag.count})</span>}
      </>
    )
    const key = `${tag.id}:${tag.group_id ?? 0}`
    const direct = tag.direct === 1
    const tone = direct
      ? 'border-[var(--border)] text-[var(--foreground)]'
      : 'border-[var(--border)] bg-[var(--secondary)] text-[var(--secondary-foreground)]'
    const inherited = isHidden ? t('tagPool.inheritedHidden') : t('tagPool.inherited')
    const body = direct ? (
      <>
        <button
          type="button"
          onClick={(e) => openMenu({ kind: 'move', anchor: e.currentTarget, tag })}
          className="inline-flex items-center gap-1 cursor-pointer hover:opacity-70 transition-opacity"
          title={isHidden ? t('tagPool.moveHidden') : t('tagPool.move')}
        >
          {label}
        </button>
        <button
          type="button"
          onClick={() => api.detachTag(level, entityId, tag.id, tag.group_id)}
          className="text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors leading-none"
          aria-label={t('tagPool.remove', { name: tag.name })}
        >
          <CloseIcon className={iconSize} />
        </button>
      </>
    ) : (
      label
    )

    // In a row under its group's heading, or in no group: a plain pill.
    if (rows || tag.group_id === null) {
      return (
        <span key={key} className={`${chipBase} ${tone}`} title={direct ? undefined : inherited}>
          {body}
        </span>
      )
    }

    // Otherwise the pill is split in two: the group, a dividing line, the tag.
    const pad = compact ? 'px-1.5 py-0.5' : 'px-2 py-0.5'
    return (
      <span
        key={key}
        className={`inline-flex items-stretch rounded-full border overflow-hidden ${compact ? 'text-xs' : 'text-sm'} ${tone}`}
        title={direct ? undefined : inherited}
      >
        <span
          className={`inline-flex items-center gap-1 ${pad} border-r border-[var(--border)] bg-[var(--muted)] text-[var(--muted-foreground)]`}
          title={tag.group_is_hidden === 1 ? t('tagPool.hiddenGroup') : undefined}
        >
          {tag.group_is_hidden === 1 && <HiddenIcon className={iconSize} />}
          {tag.group_name}
        </span>
        <span className={`inline-flex items-center ${compact ? 'gap-1' : 'gap-1.5'} ${pad}`}>{body}</span>
      </span>
    )
  }

  const addTagButton = (
    <button
      type="button"
      onClick={(e) => openMenu({ kind: 'add', anchor: e.currentTarget })}
      className={addButton}
      aria-label={t('tagPool.add')}
    >
      <PlusIcon className={iconSize} />
      {!compact && <span>{t('tagPool.tag')}</span>}
    </button>
  )

  const addToGroupButton = (group: { id: number; name: string }): React.JSX.Element => (
    <button
      type="button"
      onClick={(e) => openMenu({ kind: 'add', anchor: e.currentTarget, group: group.id })}
      className={addButton}
      aria-label={t('tagPool.addToGroup', { group: group.name })}
      title={t('tagPool.addToGroupTitle', { group: group.name })}
    >
      <PlusIcon className={iconSize} />
    </button>
  )

  const row = 'flex flex-wrap items-center gap-1.5'

  return (
    <>
      {!rows || grouped.length === 0 ? (
        // One wrapping line. Tags in no group come first.
        <div className={`${row} ${className}`}>
          {tags.map(chip)}
          {addTagButton}
        </div>
      ) : (
        // A row to each group, then the tags that are in none.
        <div className={`flex flex-col gap-1.5 ${className}`}>
          {grouped.map((group) => (
            <div key={group.id} className={row}>
              <span
                className={`${groupLabel} min-w-20 inline-flex items-center gap-1`}
                title={group.hidden ? t('tagPool.hiddenGroup') : undefined}
              >
                {group.hidden && <HiddenIcon className="w-3 h-3" />}
                {group.name}
              </span>
              {group.tags.map(chip)}
              {addToGroupButton(group)}
            </div>
          ))}
          <div className={row}>
            <span className={`${groupLabel} min-w-20`}>{t('tagPool.other')}</span>
            {ungrouped.map(chip)}
            {addTagButton}
          </div>
        </div>
      )}

      {menu &&
        menuPos &&
        createPortal(
          <div
            ref={menuRef}
            className="fixed z-50 w-64 rounded-lg border border-[var(--border)] bg-[var(--card)] shadow-lg overflow-hidden flex flex-col"
            style={{
              left: menuPos.left,
              top: menuPos.top,
              bottom: menuPos.bottom,
              maxHeight: menuPos.maxHeight
            }}
          >
            <div className="p-2 border-b border-[var(--border)] shrink-0">
              {choosingGroup && groupFor && (
                <div className="mb-1.5 text-xs text-[var(--muted-foreground)]">
                  <Trans
                    i18nKey={menu.kind === 'move' ? 'tagPool.moveTo' : 'tagPool.addUnder'}
                    values={{ name: groupFor.name }}
                    components={{ name: <span className="text-[var(--foreground)]" /> }}
                  />
                </div>
              )}
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder={choosingGroup ? t('tagPool.groupPlaceholder') : t('tagPool.tagPlaceholder')}
                className="w-full text-sm px-2 py-1 rounded border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:outline-none focus:ring-1 focus:ring-[var(--ring)]"
              />
              {choosingGroup && showCreateGroup && hiddenEnabled && (
                <label className="mt-2 flex items-center gap-1.5 text-xs text-[var(--muted-foreground)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={groupHidden}
                    onChange={(e) => setGroupHidden(e.target.checked)}
                    className="cursor-pointer"
                  />
                  <HiddenIcon className="w-3 h-3" />
                  <span>{t('tagPool.hiddenGroup')}</span>
                </label>
              )}
              {!choosingGroup && showCreateTag && hiddenEnabled && (
                <label className="mt-2 flex items-center gap-1.5 text-xs text-[var(--muted-foreground)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createHidden}
                    onChange={(e) => setCreateHidden(e.target.checked)}
                    className="cursor-pointer"
                  />
                  <HiddenIcon className="w-3 h-3" />
                  <span>{t('tags.hiddenTag')}</span>
                </label>
              )}
            </div>

            {choosingGroup ? (
              <div className="flex-1 min-h-0 max-h-48 overflow-y-auto">
                {showNoGroup && (
                  <button
                    type="button"
                    onClick={() => chooseGroup(null)}
                    className="w-full text-left text-sm px-3 py-1.5 hover:bg-[var(--secondary)] transition-colors text-[var(--muted-foreground)]"
                  >
                    {t('tagPool.noGroup')}
                  </button>
                )}
                {groupResults.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => chooseGroup(g.id)}
                    className="w-full text-left text-sm px-3 py-1.5 hover:bg-[var(--secondary)] transition-colors flex items-center justify-between gap-2"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {g.hidden && <HiddenIcon className="w-3 h-3 text-[var(--muted-foreground)]" />}
                      {g.name}
                    </span>
                    {g.used && (
                      <span className="text-[11px] text-[var(--muted-foreground)]">{t('tagPool.usedBefore')}</span>
                    )}
                  </button>
                ))}
                {groupResults.length === 0 && !showNoGroup && !showCreateGroup && (
                  <div className="px-3 py-2 text-xs text-[var(--muted-foreground)]">
                    {t('tagPool.noGroups')}
                  </div>
                )}
                {showCreateGroup && (
                  <button
                    type="button"
                    onClick={() => chooseGroup(newGroup())}
                    className="w-full text-left text-sm px-3 py-1.5 hover:bg-[var(--secondary)] transition-colors border-t border-[var(--border)] flex items-center gap-1.5"
                  >
                    <PlusIcon className="w-3.5 h-3.5" />
                    {hiddenEnabled && groupHidden && <HiddenIcon className="w-3 h-3" />}
                    {t('tagPool.newGroup', { name: trimmed })}
                  </button>
                )}
              </div>
            ) : (
              <div className="flex-1 min-h-0 max-h-48 overflow-y-auto">
                {tagResults.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => chooseTag(r)}
                    className="w-full text-left text-sm px-3 py-1.5 hover:bg-[var(--secondary)] transition-colors flex items-center gap-1.5"
                  >
                    {r.is_hidden === 1 && (
                      <HiddenIcon className="w-3 h-3 text-[var(--muted-foreground)]" />
                    )}
                    <span>{r.name}</span>
                  </button>
                ))}
                {tagResults.length === 0 && !showCreateTag && (
                  <div className="px-3 py-2 text-xs text-[var(--muted-foreground)]">{t('tagPool.noTags')}</div>
                )}
                {showCreateTag && (
                  <button
                    type="button"
                    onClick={() => chooseTag(newTag())}
                    className="w-full text-left text-sm px-3 py-1.5 hover:bg-[var(--secondary)] transition-colors border-t border-[var(--border)] flex items-center gap-1.5"
                  >
                    <PlusIcon className="w-3.5 h-3.5" />
                    {createHidden && <HiddenIcon className="w-3 h-3" />}
                    {t('tagPool.create', { name: trimmed })}
                  </button>
                )}
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  )
}
