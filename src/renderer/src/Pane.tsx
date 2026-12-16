import { t } from './i18n.ts'
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { GitView } from '../../shared/git.ts'
import { api, type Entry, type Listing } from './api'
import { dragOutPaths, holdDragOut, keepDragPaths, pathsOf, releaseDragOut } from './drag'
import { dropDestFor, isSamePath } from './drop.ts'
import { dragLog } from './draglog'
import type { ColId } from './prefs'
import {
  baseName,
  crumbs,
  fa,
  fileUri,
  fmtDate,
  fmtSize,
  groupEntries,
  groupLabel,
  type GroupKey,
  modeString,
  isImage,
  isVideo,
  mediaUrl,
  thumbUrl,
  orderEntries,
  paneEntries,
  typeLabel,
  type SortKey
} from './format'
import { PreviewPanel } from './PreviewPanel'
import { TabStrip } from './TabStrip'
import { ArchiveOpenIcon, CloudMark, EntryIcon, EyeIcon, EyeOffIcon, FilterIcon, GitMark, LinkIcon, LockIcon, SortIcon } from './Icons'
import {
  ArrowUpIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  DupeIcon,
  FolderPlusIcon,
  GaugeIcon,
  LayersIcon,
  MoveIcon,
  PaletteIcon,
  PinIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  RenameIcon,
  SearchIcon,
  StarIcon,
  TrashIcon,
  XIcon
} from './Icons'

export type View = 'list' | 'grid' | 'compact' | 'columns'

export type Virtual = { kind: 'flat' | 'search' | 'dupes' | 'archive'; label: string }

/** A folder's own view format (Opus «Folder Format»), applied while its pane is there. */
export type FolderView = {
  view?: View
  columns?: string[]
  sortKey?: string
  sortAsc?: boolean
  group?: GroupKey
}

export type PaneState = {
  tabs: string[]
  tabIds?: string[]
  ti: number
  /** custom tab titles keyed by folder path */
  tabNames: Record<string, string>
  /** locked tabs keep their folder; navigation opens a new tab */
  tabLocks: Record<string, boolean>
  /** tabs before this index are pinned: first, protected from closing, no boundary crossing */
  pinCount: number
  hist: string[]
  hi: number
  sel: string[]
  filter: string
  listing: Listing | null
  /** flat view / search / duplicates / archive replace the folder listing with these */
  virtual: Virtual | null
  results: Entry[] | null
  /** archive path while virtual.kind === 'archive' */
  archive: string | null
  /** which folder is open inside that archive (`''` is its root) */
  archiveDir: string
  /** this pane shows a preview of an entry instead of a listing */
  preview: { entry: Entry; from: number } | null
  error: string
  loading: boolean
  /** the loaded folder's own format; null means «use the app defaults» */
  fmt: FolderView | null
  /** local repository the folder sits in, with the state of its own children */
  git?: GitView | null
  /** a further page of a large folder is being read right now */
  moreLoading?: boolean
}

export type SearchQuery = { query: string; content: string; regex: boolean }

type Props = {
  /** files remembered by Ctrl+X; they are dimmed until the paste lands */
  cutPaths?: string[]
  index: number
  pane: PaneState
  active: boolean
  sort: { key: SortKey; asc: boolean }
  /** Dolphin-style grouping of the listing */
  groupBy: GroupKey
  view: View
  foldersFirst: boolean
  columns: ColId[]
  /** per-column pixel width (a missing key uses the built-in width) */
  colWidths: Record<string, number>
  /** fields shown under a grid tile name */
  gridMeta: ColId[]
  onColumnWidth(id: ColId, px: number): void
  onHeaderMenu(x: number, y: number): void
  /** max lines a grid tile name may use */
  nameLines: number
  /** grid tile width in px; the thumbnail and the name box scale from it */
  tileSize: number
  /** a pane with one tab shows no tab strip */
  hideSingleTab: boolean
  /** dual layout with a multi-tab sibling: keep both strips so the panes stay symmetric */
  forceTabStrip?: boolean
  /** the tabs are drawn as a vertical column in the sidebar, not inside this pane */
  tabsInSidebar?: boolean
  /** kind → icon file of the preferred desktop theme; empty means our line glyphs */
  iconSet?: Record<string, string>
  sizeFormat: 'human' | 'bytes'
  dateFormat: 'iso' | 'jalali' | 'short'
  showSeconds: boolean
  showSymlink?: boolean
  sizes: Record<string, string>
  marked: boolean
  /** Ctrl+wheel in the grid resizes the tiles (icons and thumbnails alike) */
  onZoom(delta: number): void
  /** the command bar's «filter» bumps this to open the floating input */
  filterTick: number
  filterRef(el: HTMLInputElement | null): void
  /** Ctrl+L bumps this to edit the current path in place of the breadcrumbs */
  addrTick: number
  /** the user's home folder, so `~` in the address field resolves */
  home: string
  onActivate(): void
  onSort(key: SortKey): void
  onNav(dir: string): void
  onBack(): void
  onForward(): void
  onUp(): void
  onRefresh(): void
  onOpen(path: string): void
  /** jump to a folder inside the open archive ('' is its root) */
  onArchiveDir(inner: string): void
  onSel(paths: string[], mode: 'set' | 'toggle'): void
  /** a plain click on the empty space: drop the highlight but keep the keyboard cursor there */
  onCursor(path: string | null): void
  onFilter(q: string): void
  /** the list was scrolled to its end and the folder holds more rows than are loaded */
  onMore?(): void
  /** hidden files: the columns above the current folder are listed with the same rule */
  showHidden: boolean
  /** sort + grouping menu, anchored at the button (works in both views) */
  onSortMenu(x: number, y: number): void
  onTabNew(): void
  onTabClose(idx: number): void
  onTabPick(idx: number): void
  onTabMenu(idx: number, x: number, y: number): void
  onTabMove(from: number, to: number): void
  middleClickClosesTab: boolean
  palette: { id: string; name: string; color: string }[]
  /** folder path → tab colour chosen in the tab menu */
  tabColors: Record<string, string>
  /** folder path → its own colour/icon for the tab strip */
  tabIcons: Record<string, { color?: string; icon?: string }>
  /** settings switch: show the folder icon inside each tab */
  showTabIcons: boolean
  typeColors: Record<string, string>
  onOp(kind: 'copy' | 'move' | 'trash' | 'mkdir' | 'rename'): void
  onSize(): void
  onBookmark(): void
  /** open the bookmarks list for this pane, anchored at the caret */
  onBookmarksMenu(x: number, y: number): void
  onFlat(): void
  onDupes(): void
  onSearch(q: SearchQuery): void
  onExitVirtual(): void
  onFolderLook(): void
  previewIndex?: { at: number; total: number } | null
  onPreviewNav?(delta: number): void
  onPreviewClose?(): void
  onGallery?(): void
  onContext(path: string | null, x: number, y: number): void
  onDropInternal(paths: string[], dest: string, copy: boolean): void
  onDropFiles(files: File[], dest: string, copy: boolean): void
  /** visible columns/rows, so the app can move the selection by a page or a grid row */
  onMetrics?(m: { cols: number; rows: number }): void
  /** bump `tick` to scroll this entry into view */
  reveal?: { path: string; tick: number } | null
  /** an inline viewer/editor takes the list's place inside this pane, under its tabs */
  inline?: ReactNode
  /** the open inline file, appended to the breadcrumbs as its own last crumb */
  inlineName?: string
  style?: React.CSSProperties
}

const ROW = 28
/** Compact view: one small icon+name per cell, packed into several columns. */
const COMPACT_ROW = 26
const COMPACT_MIN_W = 170
/** a tile grows with its width: bigger thumbnail, same number of name lines underneath */
export const tileGeo = (width: number, nameLines: number, metaLines = 0) => {
  const w = Math.max(80, Math.min(240, Math.round(width) || 108))
  const thumb = Math.round(w * 0.66)
  // the name is the one line of text the eye is on all day; the geometry follows the font, so a
  // bigger caption never clips at the tile's bottom edge
  const font = w >= 170 ? 14.5 : w >= 130 ? 13.5 : 13
  const line = Math.round(font * 1.35)
  return {
    w,
    thumb,
    glyph: Math.round(w * 0.6),
    h: thumb + 24 + Math.max(1, nameLines) * line + metaLines * 15,
    font
  }
}

const isImageName = (n: string) => /\.(png|jpe?g|gif|webp|bmp|avif|svg|ico)$/i.test(n)

export function Pane(props: Props) {
  const { pane, sort, active, view } = props
  const cutSet = new Set(props.cutPaths ?? [])
  const [scrollTop, setScrollTop] = useState(0)
  const [box, setBox] = useState({ w: 600, h: 600 })
  const [searchOpen, setSearchOpen] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)
  /** rubber-band rectangle, in the scroll content's coordinates */
  const [band, setBand] = useState<{ left: number; top: number; width: number; height: number } | null>(
    null
  )
  const marquee = useRef<{ x: number; y: number; base: Set<string> } | null>(null)
  const filterInput = useRef<HTMLInputElement | null>(null)
  const lastFilterTick = useRef(props.filterTick)
  /** the inline address field; null means the breadcrumbs are showing */
  const [addrEdit, setAddrEdit] = useState<string | null>(null)
  const addrInput = useRef<HTMLInputElement | null>(null)
  const lastAddrTick = useRef(props.addrTick)
  const [query, setQuery] = useState('')
  const [content, setContent] = useState('')
  const [regex, setRegex] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const headRef = useRef<HTMLDivElement>(null)
  const crumbsRef = useRef<HTMLDivElement | null>(null)
  const anchor = useRef(0)

  // a ref callback, not a mount effect: the rows element is unmounted while this pane shows a
  // preview, and a `[]` effect would leave the fresh element unmeasured (stale 600px → 5 columns)
  // Escape closes the floating filter even when the caret is elsewhere
  useEffect(() => {
    if (!filterOpen) return
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setFilterOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [filterOpen])

  useEffect(() => {
    if (props.filterTick === lastFilterTick.current) return
    lastFilterTick.current = props.filterTick
    setFilterOpen(true)
    setTimeout(() => {
      const el = filterInput.current
      el?.focus()
      el?.setSelectionRange(el.value.length, el.value.length)
    }, 0)
  }, [props.filterTick])

  /** Ctrl+L, or a double-click on the breadcrumbs, edits the path where it is displayed. */
  const startAddrEdit = (path?: string): void => {
    setAddrEdit(path ?? props.pane.tabs[props.pane.ti])
    setTimeout(() => {
      addrInput.current?.focus()
      addrInput.current?.select()
    }, 0)
  }

  // Ctrl+L: the breadcrumbs turn into an address field in place, not a bar over the panes
  useEffect(() => {
    if (props.addrTick === lastAddrTick.current) return
    lastAddrTick.current = props.addrTick
    startAddrEdit()
  }, [props.addrTick])

  // clicking anywhere outside the field closes it; blur alone is unreliable (the window may lose focus)
  useEffect(() => {
    if (addrEdit === null) return
    const onDown = (ev: MouseEvent) => {
      const el = ev.target as HTMLElement | null
      if (el?.closest('.addr-edit')) return
      setAddrEdit(null)
    }
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setAddrEdit(null)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [addrEdit])

  /** `~` is the only shorthand; everything else goes to the loader as typed. */
  const commitAddr = (): void => {
    const raw = (addrEdit ?? '').trim()
    setAddrEdit(null)
    if (!raw) return
    const path = raw === '~' ? props.home : raw.startsWith('~/') ? props.home + raw.slice(1) : raw
    if (path) props.onNav(path)
  }

  /** Drag on empty space to select everything the rectangle touches. */
  const startMarquee = (ev: React.PointerEvent) => {
    if (ev.button !== 0) return
    const target = ev.target as HTMLElement
    // every click on the list — a row or the empty space beside it — hands the keyboard back to it
    if (!target.closest('input, textarea, button')) listRef.current?.focus({ preventScroll: true })
    if (target.closest('.row,.tile,.compact-row')) return
    const el = listRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const lastSel = pane.sel[pane.sel.length - 1] ?? null
    let dragged = false
    marquee.current = {
      x: ev.clientX,
      y: ev.clientY,
      base: new Set(ev.ctrlKey ? pane.sel : [])
    }
    const move = (e: PointerEvent) => {
      const start = marquee.current
      if (!start) return
      const left = Math.min(start.x, e.clientX)
      const top = Math.min(start.y, e.clientY)
      const width = Math.abs(e.clientX - start.x)
      const height = Math.abs(e.clientY - start.y)
      setBand({
        left: left - rect.left + el.scrollLeft,
        top: top - rect.top + el.scrollTop,
        width,
        height
      })
      if (width < 4 && height < 4) return
      dragged = true
      const hits: string[] = []
      for (const node of el.querySelectorAll<HTMLElement>('.row,.tile,.compact-row')) {
        const r = node.getBoundingClientRect()
        if (r.left < left + width && left < r.right && r.top < top + height && top < r.bottom) {
          const p = node.dataset['path']
          if (p) hits.push(p)
        }
      }
      props.onSel([...new Set([...start.base, ...hits])], 'set')
    }
    const up = (e: PointerEvent) => {
      marquee.current = null
      setBand(null)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      // a click that never became a band: Explorer drops the highlight, but the keyboard cursor
      // stays on the last row so the next arrow continues from there
      if (!dragged && !e.ctrlKey && !e.shiftKey) props.onCursor(lastSel)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  /**
   * After a navigation the list owns the keyboard: arrow keys move the cursor straight away, without
   * a click first, and a click on the sidebar/crumb (which leaves focus on that button) does not
   * swallow the next key. A field or an open modal keeps its own focus, and a quiet reload of the
   * same folder never steals it.
   */
  const dirPath = pane.listing?.path ?? ''
  const previewing = !!pane.preview
  useEffect(() => {
    if (!props.active || !dirPath) return
    const el = document.activeElement as HTMLElement | null
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
    if (document.querySelector('.modal, .dialog, .ctx')) return
    listRef.current?.focus({ preventScroll: true })
  }, [dirPath, props.active, previewing])

  // Alt-Tabbing back, or clicking the window when the page itself has focus, must leave the list
  // ready for the arrow keys instead of a focused body with no cursor.
  useEffect(() => {
    const onWindowFocus = (): void => {
      if (!props.active) return
      const el = document.activeElement as HTMLElement | null
      if (el && el !== document.body && el.tagName !== 'HTML') return
      listRef.current?.focus({ preventScroll: true })
    }
    window.addEventListener('focus', onWindowFocus)
    return () => window.removeEventListener('focus', onWindowFocus)
  }, [props.active])

  const attachList = useCallback((el: HTMLDivElement | null) => {
    listRef.current = el
    if (!el) return
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // The windowing follows `scrollTop`, but the rows element can move without a scroll event: it is
  // remounted at offset 0 after an inline viewer/editor, and navigating to a shorter folder clamps
  // its offset. When that happens the visible range is computed for an offset the element no longer
  // has, so the pane paints empty until the next real scroll. Sync on every commit instead.
  useLayoutEffect(() => {
    const el = listRef.current
    if (el && el.scrollTop !== scrollTop) setScrollTop(el.scrollTop)
  })

  const source = paneEntries(pane)
  const pinSet = useMemo(() => new Set(pane.listing?.pins ?? []), [pane.listing?.pins])
  const labelMap = pane.listing?.labels ?? {}
  const ratingMap = pane.listing?.ratings ?? {}
  const labelColor = (name: string) =>
    props.palette.find((l) => l.id === labelMap[name])?.color ?? ''

  const ordered = useMemo(
    () =>
      orderEntries(
        source,
        sort.key,
        sort.asc,
        pane.filter,
        props.foldersFirst,
        pinSet,
        labelMap,
        ratingMap
      ),
    [source, pane.filter, sort, props.foldersFirst]
  )
  const groupBy = props.groupBy
  const groups = useMemo(() => groupEntries(ordered, groupBy), [ordered, groupBy])
  // the visual order is group by group: click indexes, navigation and grouping all share it
  const entries = useMemo(() => groups.flatMap((g) => g.entries), [groups])

  const cur = pane.tabs[pane.ti]

  /**
   * Miller columns: the folders above the current one, each listed once. Only the last column is the
   * pane's own listing, so sort, filter and the git switches apply there; the columns above it are
   * read read-only, capped at 300 rows, and re-read on every navigation.
   */
  const colsOn = view === 'columns'
  const [chain, setChain] = useState<{ path: string; entries: Entry[] }[]>([])
  useEffect(() => {
    if (!colsOn || !cur || cur.includes('://')) {
      setChain((c) => (c.length ? [] : c))
      return
    }
    let live = true
    const ancestors = crumbs(cur)
      .slice(0, -1)
      .slice(-3)
      .map((c) => c.path)
    void Promise.all(
      ancestors.map((p) =>
        api.list(p, props.showHidden, false, { offset: 0, limit: 300 }).catch(() => null)
      )
    ).then((lists) => {
      if (!live) return
      setChain(ancestors.map((p, i) => ({ path: p, entries: lists[i]?.entries ?? [] })))
    })
    return () => {
      live = false
    }
  }, [colsOn, cur, props.showHidden])
  /** the folders opened inside the archive, as breadcrumb segments with their inner paths */
  const archiveCrumbs = (() => {
    const dir = pane.archiveDir ?? ''
    if (!dir) return []
    const out: { name: string; inner: string }[] = []
    let acc = ''
    for (const part of dir.split('/').filter(Boolean)) {
      acc = acc ? `${acc}/${part}` : part
      out.push({ name: part, inner: acc })
    }
    return out
  })()
  // a single tab needs no strip; the + then lives in the path row so a new tab is still one click away
  const showTabs = props.forceTabStrip || pane.tabs.length > 1 || !props.hideSingleTab
  const TILE = tileGeo(props.tileSize, props.nameLines, props.gridMeta.length)
  const TILE_W = TILE.w
  const TILE_H = TILE.h
  // compact items keep a readable name column and stretch to share the pane evenly
  const COMPACT_COLS = Math.max(1, Math.floor((Math.max(1, box.w) - 8) / COMPACT_MIN_W))
  const COMPACT_W = Math.max(120, Math.floor((Math.max(1, box.w) - 8) / COMPACT_COLS))
  const itemH = view === 'list' ? ROW : view === 'compact' ? COMPACT_ROW : TILE_H
  const cols =
    view === 'list' ? 1 : view === 'compact' ? COMPACT_COLS : Math.max(1, Math.floor(box.w / TILE_W))
  const rows = Math.max(1, Math.floor(box.h / itemH))

  // the app needs these to step by a page or by one grid row
  useEffect(() => {
    props.onMetrics?.({ cols, rows })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cols, rows])

  // The breadcrumb keeps every name at its natural width and scrolls instead; a narrow pane shows
  // the end of the path (the folder you are in), so it is pinned to the right on every change.
  useEffect(() => {
    const el = crumbsRef.current
    if (!el) return
    const pin = (): void => {
      el.scrollLeft = el.scrollWidth
    }
    pin()
    // a second pass after the browser has laid the fresh crumbs out (fonts, ellipsis-free widths)
    const raf = requestAnimationFrame(pin)
    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(pin)
      ro.observe(el)
    }
    return () => {
      cancelAnimationFrame(raf)
      ro?.disconnect()
    }
  }, [cur, addrEdit])

  // windowing: blocks (groups) are laid out first, then only the rows/tiles on screen are mounted
  const HEADER_H = 26
  const blocks = useMemo(() => {
    let top = 0
    let startIdx = 0
    const header = groupBy === 'none' ? 0 : HEADER_H
    return groups.map((g) => {
      const rows = view === 'list' ? g.entries.length : Math.ceil(g.entries.length / cols)
      const h = header + rows * itemH
      const block = { ...g, startIdx, top, headerH: header, h }
      startIdx += g.entries.length
      top += h
      return block
    })
  }, [groups, groupBy, view, cols, itemH])
  const totalHeight = blocks.length ? blocks[blocks.length - 1].top + blocks[blocks.length - 1].h : 0
  /** blocks below and above the viewport (with a little overscan) are not touched */
  const overscan = Math.max(ROW, itemH) * 2
  const visibleBlocks = blocks.filter(
    (b) => b.top + b.h > scrollTop - overscan && b.top < scrollTop + box.h + overscan
  )

  // keyboard navigation asks for the focused row to be visible; the windowing above only mounts
  // what is on screen, so this has to work from the index rather than scrollIntoView
  useEffect(() => {
    const el = listRef.current
    const t = props.reveal
    if (!el || !t) return
    const idx = entries.findIndex((e) => isSamePath(e.path, t.path))
    if (idx < 0) return
    const block = blocks.find((b) => idx >= b.startIdx && idx < b.startIdx + b.entries.length)
    if (!block) return
    const local = idx - block.startIdx
    const rowIndex = view === 'list' ? local : Math.floor(local / cols)
    const top = block.top + block.headerH + rowIndex * itemH
    const h = view === 'list' ? ROW : itemH
    if (top < el.scrollTop) el.scrollTop = top
    else if (top + h > el.scrollTop + el.clientHeight) el.scrollTop = top + h - el.clientHeight
    // keep the windowed range in step with the scroll we just set, not only the next scroll event
    setScrollTop(el.scrollTop)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.reveal?.tick])

  const click = (idx: number, ev: React.MouseEvent) => {
    const path = entries[idx].path
    // clicking a row hands the keyboard back to the list; otherwise arrows keep editing the filter
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
    // toggle is resolved against the newest selection in App, so fast ctrl-clicks accumulate
    if (ev.ctrlKey || ev.metaKey) {
      props.onSel([path], 'toggle')
      anchor.current = idx
    } else if (ev.shiftKey) {
      const a = Math.min(anchor.current, idx)
      const b = Math.max(anchor.current, idx)
      props.onSel(entries.slice(a, b + 1).map((e) => e.path), 'set')
    } else {
      props.onSel([path], 'set')
      anchor.current = idx
    }
  }

  if (pane.preview) {
    return (
      <section
        className={'pane previewing' + (active ? ' active' : '')}
        onMouseDown={props.onActivate}
      >
        <PreviewPanel
          fill
          entry={pane.preview.entry}
          imageIndex={props.previewIndex ?? null}
          onNavImage={props.onPreviewNav}
          onGallery={props.onGallery}
          onOpen={props.onOpen}
          onClose={() => props.onPreviewClose?.()}
        />
      </section>
    )
  }

  /** With the extension column on, the name gives its extension up to that column. */
  const shownName = (e: Entry): string =>
    view === 'list' && props.columns.includes('ext') && !e.dir && e.ext
      ? e.name.slice(0, -(e.ext.length + 1))
      : e.name

  const cell = (id: ColId, e: Entry): string => {
    switch (id) {
      case 'ext':
        // only when the column is on: the name keeps its extension otherwise (see `shownName`)
        return e.dir ? '' : e.ext
      case 'type':
        return e.group ? groupLabel(e) : typeLabel(e)
      case 'size':
        return props.sizes[e.path] ?? fmtSize(e.size, e.dir, props.sizeFormat)
      case 'date':
        return fmtDate(e.mtime, props.dateFormat, props.showSeconds)
      case 'mode':
        return e.mode != null ? modeString(e.mode) : ''
      case 'owner':
        return e.uid != null ? `${fa(e.uid)}:${fa(e.gid ?? 0)}` : ''
      case 'links':
        return e.nlink != null ? fa(e.nlink) : ''
      case 'dims':
        return e.w && e.h ? `${fa(e.w)}×${fa(e.h)}` : ''
      case 'rating': {
        const n = ratingMap[e.name] ?? 0
        return n ? '★'.repeat(n) : ''
      }
    }
  }

  const COL_META: Record<ColId, { label: string; width: number; sort?: SortKey; end?: boolean }> = {
    ext: { label: t('پسوند'), width: 64, sort: 'ext', end: true },
    type: { label: t('نوع'), width: 88, sort: 'ext' },
    size: { label: t('اندازه'), width: 94, sort: 'size', end: true },
    date: { label: t('تاریخ'), width: 120, sort: 'mtime' },
    mode: { label: t('مجوز'), width: 92, sort: 'mode' },
    owner: { label: t('مالک'), width: 72, sort: 'owner', end: true },
    links: { label: t('لینک'), width: 52, sort: 'links', end: true },
    dims: { label: t('ابعاد'), width: 90, sort: 'dims', end: true },
    rating: { label: t('امتیاز'), width: 74, sort: 'rating', end: true }
  }

  const widthOf = (c: ColId) => props.colWidths[c] ?? COL_META[c].width
  const gridTemplate =
    'minmax(0, 1fr) ' + props.columns.map((c) => `${widthOf(c)}px`).join(' ')

  // with many columns a narrow pane has to scroll sideways instead of clipping them
  const minWidth = 200 + props.columns.reduce((n, c) => n + widthOf(c) + 8, 0)

  /** Drag the edge of a header cell; pointer maths flips in RTL so the edge follows the cursor. */
  const startResize = (ev: React.PointerEvent, id: ColId) => {
    ev.preventDefault()
    ev.stopPropagation()
    const startX = ev.clientX
    const startWidth = widthOf(id)
    const dir = document.documentElement.dir === 'rtl' ? -1 : 1
    const move = (e: PointerEvent) => {
      const next = Math.round(Math.min(420, Math.max(48, startWidth + (e.clientX - startX) * dir)))
      props.onColumnWidth(id, next)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const sortMark = (k: SortKey) => (sort.key === k ? (sort.asc ? ' ▲' : ' ▼') : '')

  // rows carry their own paths (not text) so a drag between panes stays typed
  const dragPaths = (path: string) => (pane.sel.includes(path) ? pane.sel : [path])

  /**
   * The folder under the pointer while a drag is in flight — the only answer the UI gives to «may
   * I drop this here?». A native drag (Windows/macOS) can finish without `dragleave`, so `drop` and
   * `dragend` clear it too.
   */
  const [dropOver, setDropOver] = useState<string | null>(null)
  useEffect(() => {
    const clear = () => setDropOver(null)
    window.addEventListener('dragend', clear)
    window.addEventListener('drop', clear)
    return () => {
      window.removeEventListener('dragend', clear)
      window.removeEventListener('drop', clear)
    }
  }, [])

  const startDrag = (ev: React.DragEvent, path: string, _dir = false) => {
    const paths = dragPaths(path)
    if (!paths.length) return
    keepDragPaths(paths)
    holdDragOut(paths)
    dragLog(`start ${path} all='${paths.join(',')}'`)

    // Windows and macOS: wc.startDrag in main avoids conflicting with Chromium's HTML drag
    if (api.platform === 'win32' || api.platform === 'darwin') {
      ev.preventDefault()
      api.dragOut(paths)
      return
    }

    // Linux (KDE & Wayland/X11):
    // HTML5 dataTransfer carries text/uri-list for Wayland compositors,
    // while api.dragOut invokes wc.startDrag so Electron/browser apps receive `text/uri-list`
    // and desktop apps (with XdgFileTransferPortal disabled) receive `text/uri-list` / `text/x-moz-url`.
    ev.dataTransfer.setData('application/x-mfm', JSON.stringify(paths))
    ev.dataTransfer.setData('text/uri-list', paths.map(fileUri).join('\r\n'))
    ev.dataTransfer.setData('text/plain', paths.join('\n'))
    ev.dataTransfer.effectAllowed = 'all'
    api.dragOut(paths)
  }

  const allowDrop = (ev: React.DragEvent, dest?: string) => {
    const dtTypes = ev.dataTransfer.types
    if (
      dtTypes.includes('application/x-mfm') ||
      dtTypes.includes('Files') ||
      dtTypes.includes('text/uri-list') ||
      dragOutPaths().length > 0
    ) {
      ev.preventDefault()
      // The native drag of our own rows advertises only copy/move to the OS, and the platform
      // refuses a drop whose effect was not advertised (the sidebar hit the same wall with `link`):
      // ask for `copy` on the wire and let the queue pick move vs copy from Ctrl.
      ev.dataTransfer.dropEffect = 'copy'
      dragLog(`over ${dest ?? 'pane'} types=${[...dtTypes].join('|')}`)
      if (dest && dest !== dropOver) setDropOver(dest)
    }
  }

  /** Leaves a row only when the pointer really left it (child-to-child moves keep `relatedTarget`). */
  const leaveDrop = (ev: React.DragEvent, dest: string) => {
    if (ev.currentTarget.contains(ev.relatedTarget as Node | null)) return
    if (dropOver === dest) setDropOver(null)
  }

  const dropOn = (ev: React.DragEvent, dest: string) => {
    ev.preventDefault()
    ev.stopPropagation()
    setDropOver(null)
    const raw = ev.dataTransfer.getData('application/x-mfm')
    dragLog(
      `drop on ${dest} types=${[...ev.dataTransfer.types].join('|')} custom=${raw.length} files=${ev.dataTransfer.files.length} uri=${ev.dataTransfer.getData('text/uri-list').length} mine=${dragOutPaths().length}`
    )
    if (raw) {
      try {
        props.onDropInternal(JSON.parse(raw) as string[], dest, ev.ctrlKey)
      } catch {
        // a foreign payload is not ours to act on
      }
      return
    }
    const files = [...ev.dataTransfer.files]
    if (files.length) {
      props.onDropFiles(files, dest, ev.ctrlKey)
      return
    }
    // the native drag of our own rows can arrive without the custom payload (and without File
    // objects) — the drag that started here is still known, so the internal move/copy survives
    const mine = dragOutPaths()
    if (mine.length && ev.dataTransfer.types.includes('Files')) {
      releaseDragOut()
      props.onDropInternal(mine, dest, ev.ctrlKey)
      return
    }
    // A file manager that only puts `text/uri-list` on the drag (KDE/Dolphin, and the OLE drag of
    // our own rows when Chromium gives no File objects): still a file drop, with absolute paths.
    if (ev.dataTransfer.types.includes('text/uri-list')) {
      const listed = pathsOf(ev.dataTransfer)
      releaseDragOut()
      if (listed.length) props.onDropInternal(listed, dest, ev.ctrlKey)
    }
  }

  const menu = (ev: React.MouseEvent, path: string | null) => {
    ev.preventDefault()
    ev.stopPropagation()
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
    // A right-click selects what it points at, like Dolphin: the menu and every action in it must
    // act on the clicked row, not on whatever happened to be selected before. Right-clicking a row
    // that is already part of a multi-selection keeps the selection.
    if (path === null) {
      if (pane.sel.length) props.onSel([], 'set')
    } else if (!pane.sel.includes(path)) {
      const idx = entries.findIndex((e) => e.path === path)
      props.onSel([path], 'set')
      if (idx >= 0) anchor.current = idx
    }
    props.onContext(path, ev.clientX, ev.clientY)
  }

  const runSearch = () => {
    if (!query && !content) return
    props.onSearch({ query, content, regex })
  }

  const tabStrip = showTabs && !props.tabsInSidebar && (
    <TabStrip
      pane={pane}
      active={active}
      iconSet={props.iconSet}
      showTabIcons={props.showTabIcons}
      tabIcons={props.tabIcons}
      tabColors={props.tabColors}
      middleClickClosesTab={props.middleClickClosesTab}
      onTabNew={props.onTabNew}
      onTabClose={props.onTabClose}
      onTabPick={props.onTabPick}
      onTabMenu={props.onTabMenu}
      onTabMove={props.onTabMove}
    />
  )

  return (
    <section
      className={'pane' + (props.inline ? ' pane-inline' : '') + (active ? ' active' : '')}
      style={props.style}
      onMouseDown={props.onActivate}
    >
      {tabStrip}

      <div className="path">
        <button className="tb" title={t(t('بازگشت (Alt+←)'))} onClick={props.onBack}>
          <ChevronRightIcon />
        </button>
        <button className="tb" title={t(t('جلو (Alt+→)'))} onClick={props.onForward}>
          <ChevronLeftIcon />
        </button>
        <button className="tb" title={t(t('بالا (Backspace)'))} onClick={props.onUp}>
          <ArrowUpIcon />
        </button>
        <button className="tb" title={t(t('نوسازی (Ctrl+R)'))} onClick={props.onRefresh}>
          <RefreshIcon />
        </button>
        {addrEdit === null && (
          <button className="tb" title={t('ویرایش مسیر (Ctrl+L)')} onClick={() => startAddrEdit()}>
            <RenameIcon />
          </button>
        )}
        {addrEdit === null ? (
          <div className="crumbs" ref={crumbsRef}>
            {crumbs(cur).map((c) => (
              <span key={c.path} className="crumb-wrap">
                <button
                  className="crumb"
                  dir="auto"
                  data-path={c.path}
                  title={c.path}
                  onClick={(ev) => {
                    // the second click of a double-click opens the editor instead of navigating again
                    if (ev.detail > 1) return
                    // clicking the folder we are already in edits the path; a parent crumb navigates.
                    // An inline document turns every folder crumb into a way back to that folder.
                    // Inside an archive the tab still points at the real folder while the pane shows
                    // the ZIP, so that click must leave the archive instead of editing the field.
                    if (!props.inline && c.path === cur && !pane.archive) {
                      startAddrEdit(c.path)
                      return
                    }
                    props.onNav(c.path)
                  }}
                >
                  {c.name}
                </button>
                <ChevronLeftIcon size={11} />
              </span>
            ))}
            {pane.archive && (
              // the path inside the archive continues the real one; the archive glyph and the
              // accent colour are what tells a reader where the folder stops and the ZIP starts
              <span className="crumb-archive">
                <ArchiveOpenIcon size={11} />
                <button
                  className="crumb archive"
                  dir="auto"
                  title={pane.archive}
                  onClick={() => props.onArchiveDir('')}
                >
                  {baseName(pane.archive)}
                </button>
                {archiveCrumbs.map((c) => (
                  <span key={c.inner} className="crumb-wrap">
                    <ChevronLeftIcon size={11} />
                    <button
                      className="crumb in-archive"
                      dir="auto"
                      title={c.inner}
                      onClick={() => props.onArchiveDir(c.inner)}
                    >
                      {c.name}
                    </button>
                  </span>
                ))}
              </span>
            )}
            {props.inlineName && (
              <span className="crumb-wrap">
                <button
                  type="button"
                  className="crumb file"
                  dir="auto"
                  title={t('مسیر را بنویس و Enter بزن · Esc انصراف')}
                  onClick={() => startAddrEdit(cur)}
                >
                  {props.inlineName}
                </button>
              </span>
            )}
          </div>
        ) : (
          <div className="addr-edit">
            <input
              ref={addrInput}
              dir="ltr"
              autoComplete="off"
              spellCheck={false}
              aria-label={t('مسیر')}
              title={t('مسیر را بنویس و Enter بزن · Esc انصراف')}
              placeholder="/path/to/folder"
              value={addrEdit}
              onChange={(e) => setAddrEdit(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setAddrEdit(null)
                  return
                }
                if (e.key === 'Enter') {
                  e.preventDefault()
                  commitAddr()
                }
              }}
            />
          </div>
        )}
        {pane.virtual && (
          <span className="vchip">
            {pane.virtual.label}
            <button className="x" title={t(t('بازگشت به پوشه'))} onClick={props.onExitVirtual}>
              <XIcon size={11} />
            </button>
          </span>
        )}
        <span className="spacer" />
        {!showTabs && (
          <button className="tb" title={t(t('تب نو (Ctrl+T)'))} onClick={props.onTabNew}>
            <PlusIcon size={13} />
          </button>
        )}
        <button
          className="tb"
          title={t(t('مرتب‌سازی و گروه‌بندی'))}
          aria-haspopup="menu"
          onClick={(ev) => {
            const r = (ev.currentTarget as HTMLElement).getBoundingClientRect()
            props.onSortMenu(Math.round(r.right), Math.round(r.bottom + 4))
          }}
        >
          <SortIcon />
        </button>
        <button
          className={'tb' + (pane.filter || filterOpen ? ' on' : '')}
          title={t(t('فیلتر نام (Ctrl+F)'))}
          aria-pressed={!!pane.filter || filterOpen}
          onClick={() => {
            setFilterOpen((open) => {
              if (!open) setTimeout(() => filterInput.current?.focus(), 0)
              return !open
            })
          }}
        >
          <FilterIcon />
        </button>
        <button
          className={'tb' + (searchOpen ? ' on' : '')}
          title={t(t('جست‌وجو (Ctrl+Shift+S)'))}
          onClick={() => setSearchOpen((o) => !o)}
        >
          <SearchIcon />
        </button>
        <button
          className={'tb' + (props.marked ? ' on' : '')}
          title={t(t('نشان‌کردن این پوشه (Ctrl+D)'))}
          onClick={props.onBookmark}
        >
          <StarIcon filled={props.marked} />
        </button>
        <button
          className="tb tb-caret"
          title={t(t('نشان‌ها'))}
          aria-haspopup="menu"
          onClick={(ev) => {
            const r = (ev.currentTarget as HTMLElement).getBoundingClientRect()
            props.onBookmarksMenu(Math.round(r.right), Math.round(r.bottom + 4))
          }}
        >
          <ChevronDownIcon size={11} />
        </button>
      </div>

      {props.inline && <div className="pane-inline-body">{props.inline}</div>}

      {!props.inline && (
        <>
      {(filterOpen || pane.filter.length > 0) && (
        <div className="filter-float">
          <label className="filter">
            <FilterIcon />
            <input
              ref={(el) => {
                filterInput.current = el
                props.filterRef(el)
              }}
              dir="auto"
              placeholder={t(t('فیلتر نام'))}
              value={pane.filter}
              onChange={(e) => props.onFilter(e.target.value)}
              onBlur={() => {
                if (!pane.filter) setFilterOpen(false)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  props.onFilter('')
                  setFilterOpen(false)
                  e.currentTarget.blur()
                }
                if (e.key === 'Enter' && entries[0]) props.onOpen(entries[0].path)
              }}
            />
            {pane.filter && (
              <button
                type="button"
                className="x"
                title={t(t('پاک کردن فیلتر'))}
                onClick={() => {
                  props.onFilter('')
                  filterInput.current?.focus()
                }}
              >
                <XIcon size={11} />
              </button>
            )}
          </label>
        </div>
      )}

      {searchOpen && (
        <div className="searchbar">
          <label className="filter grow">
            <SearchIcon />
            <input
              dir="auto"
              placeholder={t(t('نام (* و ? مجاز)'))}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && runSearch()}
            />
          </label>
          <label className="filter grow">
            <input
              dir="auto"
              placeholder={t(t('داخل محتوا (متن)'))}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && runSearch()}
            />
          </label>
          <label className="check" title={t(t('الگوی نام را عبارت باقاعده بگیر'))}>
            <input type="checkbox" checked={regex} onChange={(e) => setRegex(e.target.checked)} />
            regex
          </label>
          <button className="btn" onClick={runSearch}>{t('جست‌وجو')}</button>
        </div>
      )}

      {view === 'list' && (
        <div className="headwrap" ref={headRef}>
        <div
          className="head"
          style={{ gridTemplateColumns: gridTemplate, minWidth }}
          onContextMenu={(ev) => {
            ev.preventDefault()
            props.onHeaderMenu(ev.clientX, ev.clientY)
          }}
        >
          <button className="col" onClick={() => props.onSort('name')}>
            {t('نام')}{sortMark('name')}
          </button>
          {props.columns.map((c) => {
            const meta = COL_META[c]
            return (
              <button
                key={c}
                className={'col' + (meta.end ? ' num' : '')}
                onClick={() => meta.sort && props.onSort(meta.sort)}
              >
                {meta.label}
                {meta.sort ? sortMark(meta.sort) : ''}
                <span
                  className="col-resize"
                  role="separator"
                  aria-orientation="vertical"
                  title={t('تغییر عرض ستون')}
                  onPointerDown={(ev) => startResize(ev, c)}
                  onClick={(ev) => ev.stopPropagation()}
                />
              </button>
            )
          })}
        </div>
        </div>
      )}

      <div
        className="rows"
        ref={attachList}
        tabIndex={-1}
        onPointerDown={startMarquee}
        onWheel={(ev) => {
          if (view !== 'grid' || !ev.ctrlKey) return
          ev.preventDefault()
          props.onZoom(ev.deltaY < 0 ? 8 : -8)
        }}
        onScroll={(e) => {
          const el = e.currentTarget
          setScrollTop(el.scrollTop)
          if (headRef.current) headRef.current.scrollLeft = el.scrollLeft
          // a paged folder continues itself: the end of the list asks for the next page
          if (pane.listing?.limited && el.scrollTop + el.clientHeight > el.scrollHeight - ROW * 6) {
            props.onMore?.()
          }
        }}
        onDragOver={allowDrop}
        onDrop={(e) => dropOn(e, cur)}
        onContextMenu={(e) => menu(e, null)}
      >
        {band && (
          <div
            className="marquee"
            style={{ left: band.left, top: band.top, width: band.width, height: band.height }}
            aria-hidden="true"
          />
        )}
        {pane.error ? (
          <div className="error">{pane.error}</div>
        ) : entries.length === 0 ? (
          <div className="empty">
            {pane.loading
              ? t('در حال خواندن…')
              : pane.virtual
                ? t('چیزی پیدا نشد')
                : pane.filter
                  ? t('چیزی با این نام نیست')
                  : t('پوشه خالی است')}
          </div>
        ) : view === 'columns' ? (
          <div className="cols">
            {[...chain, { path: cur, entries }].map((col, ci, all) => (
              <div className={'cols-col' + (ci === all.length - 1 ? ' last' : '')} key={col.path + ':' + ci}>
                <div className="cols-head" title={col.path}>
                  <span dir="auto">{baseName(col.path) || col.path}</span>
                </div>
                <div className="cols-list">
                  {col.entries.map((e) => (
                    <div
                      key={e.path}
                      className={
                        'cols-row' +
                        (e.dir ? ' folder' : '') +
                        (pane.sel.includes(e.path) ? ' on' : '') +
                        (cutSet.has(e.path) ? ' cut' : '')
                      }
                      title={e.path}
                      onClick={(ev) => {
                        // one click walks a folder open, which is what a column is for
                        if (e.dir) props.onNav(e.path)
                        else {
                          props.onSel([e.path], ev.ctrlKey || ev.metaKey ? 'toggle' : 'set')
                          props.onCursor(e.path)
                        }
                      }}
                      onDoubleClick={() => props.onOpen(e.path)}
                    >
                      <EntryIcon entry={e} iconSet={props.iconSet} size={15} />
                      <span dir="auto" className="trunc">{e.name}</span>
                      {pane.git?.states[e.name] && (
                        <GitMark state={pane.git.states[e.name]} folder={e.dir} />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : view === 'list' ? (
          <div style={{ height: totalHeight, position: 'relative', minWidth }}>
            {visibleBlocks.map((b) => {
              const headerVisible = b.headerH > 0 && b.top + b.headerH > scrollTop && b.top < scrollTop + box.h
              const rowsFrom = Math.max(0, Math.floor((scrollTop - (b.top + b.headerH)) / ROW))
              const rowsTo = Math.min(
                b.entries.length,
                Math.ceil((scrollTop + box.h - (b.top + b.headerH)) / ROW)
              )
              return (
                <Fragment key={b.key || 'all'}>
                  {headerVisible && (
                    <div className="grp-head" style={{ top: b.top, height: b.headerH }}>
                      <span dir="auto">{b.label}</span>
                      <span className="grp-count">{fa(b.entries.length)}</span>
                    </div>
                  )}
                  {rowsTo > rowsFrom &&
                    b.entries.slice(rowsFrom, rowsTo).map((e, k) => {
                      const idx = b.startIdx + rowsFrom + k
                      return (
                        <div
                          key={e.path}
                          data-path={e.path}
                          className={
                            'row' +
                            (pane.sel.includes(e.path) ? ' on' : '') +
                            (pinSet.has(e.name) ? ' pinned' : '') +
                            (e.dir && dropOver === e.path ? ' drop' : '') +
                            (cutSet.has(e.path) ? ' cut' : '') +
                            (e.hidden ? ' meta-hidden' : '')
                          }
                          style={{
                            top: b.top + b.headerH + (rowsFrom + k) * ROW,
                            gridTemplateColumns: gridTemplate
                          }}
                          title={e.path}
                          draggable
                          onDragStart={(ev) => startDrag(ev, e.path, e.dir)}
                          onDragOver={(ev) => allowDrop(ev, e.dir ? e.path : undefined)}
                          onDragLeave={(ev) => {
                            if (e.dir) leaveDrop(ev, e.path)
                          }}
                          onDrop={(ev) => dropOn(ev, dropDestFor(e, cur))}
                          onContextMenu={(ev) => menu(ev, e.path)}
                          onClick={(ev) => click(idx, ev)}
                          onDoubleClick={() => props.onOpen(e.path)}
                        >
                          <span className="name">
                            {!e.dir && props.typeColors[(e.ext || '').toLowerCase()] && (
                              <span
                                className="ftdot"
                                style={{ background: props.typeColors[(e.ext || '').toLowerCase()] }}
                                title={`${t('نوع')} ${e.ext}`}
                              />
                            )}
                            {labelColor(e.name) && (
                              <span className="lbl" style={{ background: labelColor(e.name) }} title={t(t('برچسب'))} />
                            )}
                            {!e.dir && e.color && (
                              <span className="file-color" style={{ background: e.color }} title={t('رنگ')} />
                            )}
                            {pinSet.has(e.name) && (
                              <span className="pinmark" title={t(t('سنجاق‌شده'))}>
                                <PinIcon filled />
                              </span>
                            )}
                            {e.hidden && (
                              <span className="hidmark" title={t('پنهان از فهرست')}>
                                <EyeOffIcon />
                              </span>
                            )}
                            {e.forceShow && (
                              <span className="hidmark" title={t('همیشه در فهرست')}>
                                <EyeIcon />
                              </span>
                            )}
                            <EntryIcon entry={e} iconSet={props.iconSet} size={19} />
                            {e.encrypted && (
                              <span className="encmark" title={t('رمزدار')}>
                                <LockIcon />
                              </span>
                            )}
                            {e.cloud && <CloudMark cloud={e.cloud} />}
                            <span dir="auto" className="trunc">{shownName(e)}</span>
                            {pane.git?.states[e.name] && (
                              <GitMark state={pane.git.states[e.name]} folder={e.dir} />
                            )}
                            {props.showSymlink && e.link && (
                              <span className="symmark" title={t('پیوند نمادین')}>
                                <LinkIcon />
                              </span>
                            )}
                          </span>
                          {props.columns.map((c) => (
                            <span key={c} className={COL_META[c].sort === 'mtime' || !COL_META[c].sort ? 'dim' : 'kind'}>
                              {cell(c, e)}
                            </span>
                          ))}
                        </div>
                      )
                    })}
                </Fragment>
              )
            })}
          </div>
        ) : view === 'compact' ? (
          <div style={{ height: totalHeight, position: 'relative' }}>
            {visibleBlocks.map((b) => {
              const headerVisible = b.headerH > 0 && b.top + b.headerH > scrollTop && b.top < scrollTop + box.h
              const rowFrom = Math.max(0, Math.floor((scrollTop - (b.top + b.headerH)) / COMPACT_ROW))
              const rowTo = Math.min(
                Math.ceil(b.entries.length / cols),
                Math.ceil((scrollTop + box.h - (b.top + b.headerH)) / COMPACT_ROW)
              )
              return (
                <Fragment key={b.key || 'all'}>
                  {headerVisible && (
                    <div className="grp-head" style={{ top: b.top, height: b.headerH }}>
                      <span dir="auto">{b.label}</span>
                      <span className="grp-count">{fa(b.entries.length)}</span>
                    </div>
                  )}
                  {rowTo > rowFrom &&
                    b.entries.slice(rowFrom * cols, rowTo * cols).map((e, k) => {
                      const local = rowFrom * cols + k
                      const idx = b.startIdx + local
                      const r = Math.floor(local / cols)
                      const c = local % cols
                      return (
                        <div
                          key={e.path}
                          data-path={e.path}
                          className={
                            'compact-row' +
                            (pane.sel.includes(e.path) ? ' on' : '') +
                            (pinSet.has(e.name) ? ' pinned' : '') +
                            (e.dir && dropOver === e.path ? ' drop' : '') +
                            (cutSet.has(e.path) ? ' cut' : '') +
                            (e.hidden ? ' meta-hidden' : '')
                          }
                          style={{
                            top: b.top + b.headerH + r * COMPACT_ROW,
                            insetInlineStart: c * COMPACT_W,
                            width: COMPACT_W - 4,
                            height: COMPACT_ROW - 2
                          }}
                          title={e.path}
                          draggable
                          onDragStart={(ev) => startDrag(ev, e.path, e.dir)}
                          onDragOver={(ev) => allowDrop(ev, e.dir ? e.path : undefined)}
                          onDragLeave={(ev) => {
                            if (e.dir) leaveDrop(ev, e.path)
                          }}
                          onDrop={(ev) => dropOn(ev, dropDestFor(e, cur))}
                          onContextMenu={(ev) => menu(ev, e.path)}
                          onClick={(ev) => click(idx, ev)}
                          onDoubleClick={() => props.onOpen(e.path)}
                        >
                          <span className="name">
                            {!e.dir && props.typeColors[(e.ext || '').toLowerCase()] && (
                              <span
                                className="ftdot"
                                style={{ background: props.typeColors[(e.ext || '').toLowerCase()] }}
                                title={`${t('نوع')} ${e.ext}`}
                              />
                            )}
                            {labelColor(e.name) && (
                              <span className="lbl" style={{ background: labelColor(e.name) }} title={t(t('برچسب'))} />
                            )}
                            {!e.dir && e.color && (
                              <span className="file-color" style={{ background: e.color }} title={t('رنگ')} />
                            )}
                            {pinSet.has(e.name) && (
                              <span className="pinmark" title={t(t('سنجاق‌شده'))}>
                                <PinIcon filled />
                              </span>
                            )}
                            {e.hidden && (
                              <span className="hidmark" title={t('پنهان از فهرست')}>
                                <EyeOffIcon />
                              </span>
                            )}
                            {e.forceShow && (
                              <span className="hidmark" title={t('همیشه در فهرست')}>
                                <EyeIcon />
                              </span>
                            )}
                            <EntryIcon entry={e} iconSet={props.iconSet} size={18} />
                            {e.encrypted && (
                              <span className="encmark" title={t('رمزدار')}>
                                <LockIcon />
                              </span>
                            )}
                            {e.cloud && <CloudMark cloud={e.cloud} />}
                            <span dir="auto" className="trunc">{e.name}</span>
                            {pane.git?.states[e.name] && (
                              <GitMark state={pane.git.states[e.name]} folder={e.dir} />
                            )}
                            {props.showSymlink && e.link && (
                              <span className="symmark" title={t('پیوند نمادین')}>
                                <LinkIcon />
                              </span>
                            )}
                          </span>
                        </div>
                      )
                    })}
                </Fragment>
              )
            })}
          </div>
        ) : (
          <div style={{ height: totalHeight, position: 'relative' }}>
            {visibleBlocks.map((b) => {
              const headerVisible = b.headerH > 0 && b.top + b.headerH > scrollTop && b.top < scrollTop + box.h
              const rowFrom = Math.max(0, Math.floor((scrollTop - (b.top + b.headerH)) / TILE_H))
              const rowTo = Math.min(
                Math.ceil(b.entries.length / cols),
                Math.ceil((scrollTop + box.h - (b.top + b.headerH)) / TILE_H)
              )
              return (
                <Fragment key={b.key || 'all'}>
                  {headerVisible && (
                    <div className="grp-head" style={{ top: b.top, height: b.headerH }}>
                      <span dir="auto">{b.label}</span>
                      <span className="grp-count">{fa(b.entries.length)}</span>
                    </div>
                  )}
                  {rowTo > rowFrom &&
                    b.entries.slice(rowFrom * cols, rowTo * cols).map((e, k) => {
                      const local = rowFrom * cols + k
                      const idx = b.startIdx + local
                      const r = Math.floor(local / cols)
                      const c = local % cols
                      const video = !e.dir && isVideo(e.ext)
                      // archive members are not on disk, so `thumb://` cannot read them: flat icons
                      const pic =
                        !pane.archive && !e.dir && ((isImage(e.ext) && e.size < 8_000_000) || video)
                      const metaParts = props.gridMeta.map((col) => cell(col, e)).filter(Boolean)
                      return (
                        <div
                          key={e.path}
                          data-path={e.path}
                          className={
                            'tile' +
                            (pane.sel.includes(e.path) ? ' on' : '') +
                            (e.dir && dropOver === e.path ? ' drop' : '') +
                            (cutSet.has(e.path) ? ' cut' : '') +
                            (e.hidden ? ' meta-hidden' : '')
                          }
                          style={{
                            top: b.top + b.headerH + r * TILE_H,
                            insetInlineStart: c * TILE_W,
                            width: TILE_W - 6,
                            height: TILE_H - 6
                          }}
                          draggable
                          onDragStart={(ev) => startDrag(ev, e.path, e.dir)}
                          onDragOver={(ev) => allowDrop(ev, e.dir ? e.path : undefined)}
                          onDragLeave={(ev) => {
                            if (e.dir) leaveDrop(ev, e.path)
                          }}
                          onDrop={(ev) => dropOn(ev, dropDestFor(e, cur))}
                          onContextMenu={(ev) => menu(ev, e.path)}
                          onClick={(ev) => click(idx, ev)}
                          onDoubleClick={() => props.onOpen(e.path)}
                          title={e.path}
                        >
                          <span
                            className={'thumb' + (pic ? ' pic' : ' flat')}
                            style={{ width: TILE.thumb, height: TILE.thumb }}
                          >
                            {pic ? (
                              <>
                                {video && <EntryIcon entry={e} size={TILE.glyph} iconSet={props.iconSet} />}
                                <img
                                  className={video ? 'video-shot' : ''}
                                  src={
                                    video || isImageName(e.name)
                                      ? thumbUrl(e.path, 256, `${Math.round(e.mtime)}-${e.size}`)
                                      : mediaUrl(e.path)
                                  }
                                  alt=""
                                  loading="lazy"
                                  draggable={false}
                                  onError={
                                    video
                                      ? (ev) => {
                                          ev.currentTarget.style.display = 'none'
                                        }
                                      : undefined
                                  }
                                />
                                {video && (
                                  <span className="video-badge" aria-hidden="true">
                                    <PlayIcon />
                                  </span>
                                )}
                              </>
                            ) : (
                              <EntryIcon entry={e} size={TILE.glyph} iconSet={props.iconSet} />
                            )}
                            {e.cloud && <CloudMark cloud={e.cloud} size={16} />}
                            {pane.git?.states[e.name] && (
                              <GitMark state={pane.git.states[e.name]} folder={e.dir} />
                            )}
                            {labelColor(e.name) && (
                              <span
                                className="lbl tile-lbl"
                                style={{ background: labelColor(e.name) }}
                                title={t(t('برچسب'))}
                              />
                            )}
                          </span>
                          <span className="tile-name-row">
                            {!e.dir && e.color && (
                              <span className="file-color" style={{ background: e.color }} title={t('رنگ')} />
                            )}
                            <span
                              className="tile-name"
                              dir="auto"
                              style={{ WebkitLineClamp: props.nameLines, fontSize: TILE.font }}
                            >{e.name}</span>
                            {props.showSymlink && e.link && (
                              <span className="symmark tile-link" title={t('پیوند نمادین')}>
                                <LinkIcon />
                              </span>
                            )}
                            {e.encrypted && (
                              <span className="encmark tile-link" title={t('رمزدار')}>
                                <LockIcon />
                              </span>
                            )}
                          </span>
                          {metaParts.length > 0 && (
                            <span className="tile-meta" dir="auto">
                              {metaParts.map((part, mi) => (
                                <span className="tile-meta-line" key={mi}>
                                  {part}
                                </span>
                              ))}
                            </span>
                          )}
                        </div>
                      )
                    })}
                </Fragment>
              )
            })}
          </div>
        )}
      </div>
        </>
      )}
    </section>
  )
}

