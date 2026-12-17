import { getLang, setLang, subscribeLang, t } from './i18n.ts'
import { Fragment, Suspense, lazy, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { api, musicBridge, type ArchiveProgress, type Chrome, type CloudBinding, type CloudView, type DesktopApp, type DirRef, type Drive, type Entry, type FolderMeta, type Job, type RemoteProfile, type SearchProgress, type SyncJob, type SyncMode, type SyncProgress } from './api'
import { ContextMenu, type MenuAction, type MenuItem } from './ContextMenu'
import { DrivesPage } from './DrivesPage'
import { ArchiveDialog, type ArchiveJob, type ArchiveRunOpts } from './ArchiveDialog'
import { FolderDialog } from './FolderDialog'
import { DiffDialog } from './DiffDialog'
import { Editor } from './Editor'
import { Gallery } from './Gallery'
import { OpenWithDialog } from './OpenWithDialog'
import { PropertiesDialog } from './PropertiesDialog'
import { clearDragPaths, dragOutPaths, lastDragPaths, releaseDragOut } from './drag'
import { dragLog } from './draglog'
import { JobsBar } from './JobsBar'
import { MusicMini } from './MusicPlayer'
import { ProgressDialog } from './ProgressDialog'
import { isLiveJob } from './JobCard'
import { progressFilesLabel, progressPercent } from './cloud-view'
import { Pane, type FolderView, type PaneState, type SearchQuery, type View } from './Pane'
import { PreviewPanel } from './PreviewPanel'
import { RenameDialog } from './RenameDialog'
import { BreakdownDialog } from './BreakdownDialog'
import { ConvertDialog, RatingDialog, convertInRenderer } from './RatingDialog'
import { TagEditor } from './TagEditor'
import { rowsOf } from '../../shared/export.ts'
import {
  WALLPAPER_FILL_LABELS,
  WALLPAPER_FILL_MODES,
  isWallpaperExt,
  isWallpaperFillMode,
  type WallpaperFillMode
} from '../../shared/wallpaper.ts'
import { PresetsDialog } from './PresetsDialog'

// the document windows double as docked panels: lazy, so a viewer's engine only loads on use
const DockPdf = lazy(() => import('./StandalonePdf').then((m) => ({ default: m.StandalonePdf })))
const DockOffice = lazy(() =>
  import('./StandaloneOffice').then((m) => ({ default: m.StandaloneOffice }))
)
const DockCode = lazy(() => import('./StandaloneCode').then((m) => ({ default: m.StandaloneCode })))
const DockHuge = lazy(() => import('./StandaloneHuge').then((m) => ({ default: m.StandaloneHuge })))
const DockEpub = lazy(() => import('./StandaloneEpub').then((m) => ({ default: m.StandaloneEpub })))
// the playlist/transport panel is the same component the side preview uses; one chunk, two homes
const DockMusic = lazy(() => import('./MusicPlayer').then((m) => ({ default: m.MusicPlayer })))

type DockKind = 'pdf' | 'office' | 'code' | 'epub' | 'text' | 'media' | 'music' | 'gallery' | 'huge'
import { Preferences } from './Preferences'
import {
  COLUMNS,
  DEFAULTS,
  colLabel,
  folderFormatFor,
  fontStack,
  mergePrefs,
  migrateLegacy,
  type ColId,
  type Prefs,
  type RecentFile
} from './prefs'
import { PURE_ICON_SET } from './pure-icons'
import { PURE_URL_BY_NAME } from './pure-set'
import { FOLDER_COLORS } from './folder-colors'
import { PaneTree } from './PaneTree'
import { TreePane } from './TreePane'
import { SearchOverlay } from './SearchOverlay'
import { Launcher } from './Launcher'
import { DownloadDialog } from './DownloadDialog'
import { RulesDialog } from './RulesDialog'
import { Sidebar } from './Sidebar'
import { SheetHead } from './Sheet'
import { TabStrip } from './TabStrip'
import { RemoteDialog } from './RemoteDialog'
import { CloudDialog } from './CloudDialog'
import { SyncWorkspace } from './SyncWorkspace'
import { SymlinkDialog } from './SymlinkDialog'
import { WindowButtons } from './WindowButtons'
import { CommandBar } from './CommandBar'
import { BookmarkBar } from './BookmarkBar'
import { BookmarkNameDialog } from './BookmarkNameDialog'
import { isProgramName } from '../../shared/program.ts'
import { profileUri } from '../../shared/remote-profile.ts'
import { pairKey } from '../../shared/sync.ts'
import { COMMANDS, type CommandId } from './commands'
import {
  addMusic,
  bindMusicSave,
  closeMusic,
  disposeMusic,
  loadMusic,
  musicState,
  openMusicPanel,
  openMusicPlaylist,
  playAt,
  removeMusic,
  seekMusic,
  setVolume,
  stepMusic,
  subscribeMusic,
  toggleMusic
} from './music'
import { appModifier, matchAccel, physicalKey, systemShortcut } from './keys'
import { dropIsRefused, isSamePath } from './drop.ts'
import { BLANK_TEMPLATE, NEW_CATEGORIES, NEW_FILE_TEMPLATES, type NewIconName } from './newTemplates.ts'
import {
  audioTargets,
  baseName,
  childPathIn,
  defaultSearchRoots,
  dirOf,
  fa,
  fmtDate,
  fmtSize,
  modeString,
  cleanMarkNames,
  isArchiveName,
  archiveStemName,
  isAudioFile,
  isIgnoredName,
  isImage,
  isPlaylistName,
  isRemotePath,
  isVideo,
  joinPath,
  matchCustomCommand,
  mediaUrl,
  menuTargets,
  navIndex,
  enabledOfficeKind,
  openAction,
  paneEntries,
  opensInCode,
  opensInEditor,
  opensInHuge,
  isEpubName,
  orderEntries,
  parsePlaylist,
  reorderItem,
  remoteProtocolLabel,
  remoteRootLabel,
  sidewaysMove,
  terminalDir,
  typeLabel,
  type GroupKey,
  type NavMove,
  type SortKey
} from './format'
import { copyImageContent } from './clipboard'
import {
  ArchiveOpenIcon,
  AudioIcon,
  CodeIcon,
  CompactIcon,
  ColumnsIcon,
  DocIcon,
  FileIcon,
  FilterIcon,
  ImageIcon,
  InfoIcon,
  PieIcon,
  PdfIcon,
  PlayIcon,
  SheetIcon,
  SlidesIcon,
  StarIcon,
  TerminalIcon,
  DownloadIcon,
  DriveIcon,
  DupeIcon,
  CopyIcon,
  CutIcon,
  PasteIcon,
  EyeIcon,
  EyeOffIcon,
  EntryIcon,
  FolderIcon,
  FilePlusIcon,
  FolderPlusIcon,
  GaugeIcon,
  GridIcon,
  LayersIcon,
  LinkIcon,
  LockIcon,
  UnlockIcon,
  ListIcon,
  MenuIcon,
  MonitorIcon,
  MoonIcon,
  MoveIcon,
  PaletteIcon,
  PinIcon,
  PlusIcon,
  PreviewIcon,
  RefreshIcon,
  RenameIcon,
  SettingsIcon,
  SplitIcon,
  SunIcon,
  TrashIcon,
  TrashXIcon,
  XIcon,
  ConfirmIcon,
  ControlPanelIcon
} from './Icons'

let tabCounter = 1
export const newTabId = () => 'tab_' + Date.now().toString(36) + '_' + (tabCounter++)

export const ensureTabIds = (tabs: string[], ids?: string[]): string[] => {
  const res = ids ? [...ids] : []
  while (res.length < tabs.length) {
    res.push(newTabId())
  }
  return res.slice(0, tabs.length)
}

const renderNewTemplateIcon = (icon: NewIconName) => {
  switch (icon) {
    case 'folder':
      return <FolderPlusIcon />
    case 'doc':
      return <DocIcon />
    case 'sheet':
      return <SheetIcon />
    case 'slides':
      return <SlidesIcon />
    case 'pdf':
      return <PdfIcon />
    case 'palette':
      return <PaletteIcon />
    case 'layers':
      return <LayersIcon />
    case 'image':
      return <ImageIcon />
    case 'code':
      return <CodeIcon />
    case 'terminal':
      return <TerminalIcon />
    case 'file':
    default:
      return <FileIcon />
  }
}

function buildNewMenuItems(includeFolder = true): MenuItem[] {
  const items: MenuItem[] = []
  if (includeFolder) {
    items.push({
      id: 'new:folder',
      label: t('پوشهٔ نو'),
      key: 'F7',
      icon: <FolderPlusIcon />
    })
    items.push({ sep: true })
  }
  for (const cat of NEW_CATEGORIES) {
    items.push({
      id: `cat:${cat.id}`,
      label: t(cat.label),
      icon: renderNewTemplateIcon(cat.icon),
      children: cat.templates.map((tmpl) => ({
        id: `new:${tmpl.id}`,
        label: t(tmpl.label),
        icon: renderNewTemplateIcon(tmpl.icon)
      }))
    })
  }
  items.push({ sep: true })
  items.push({
    id: `new:${BLANK_TEMPLATE.id}`,
    label: t(BLANK_TEMPLATE.label),
    icon: renderNewTemplateIcon(BLANK_TEMPLATE.icon)
  })
  return items
}

const newPane = (dir: string): PaneState => {
  const id = newTabId()
  return {
    tabs: [dir],
    tabIds: [id],
    ti: 0,
    tabNames: {},
    tabLocks: {},
    pinCount: 0,
    hist: [dir],
    hi: 0,
    sel: [],
    filter: '',
    listing: null,
    virtual: null,
    results: null,
    archive: null,
    archiveDir: '',
    preview: null,
    error: '',
    loading: true,
    fmt: null
  }
}

const patch = (panes: PaneState[], i: number, p: Partial<PaneState>): PaneState[] =>
  panes.map((x, j) => (j === i ? { ...x, ...p } : x))

/** Toolbar/keyboard cycle: thumbnails → compact → details, then back. */
const cycleView = (v: View): View =>
  v === 'list' ? 'grid' : v === 'grid' ? 'compact' : v === 'compact' ? 'columns' : 'list'

const tabOf = (s: PaneState) => s.tabs[s.ti]

/** One id per archive run, so progress events for a cancelled or finished run are ignored. */
const archiveOpId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

const OP_LABEL: Record<string, string> = {
  copy: 'کپی',
  move: 'انتقال',
  trash: 'به سطل بازیافت',
  delete: 'حذف'
}

const SORT_KEYS: SortKey[] = ['name', 'size', 'mtime', 'ext', 'mode', 'owner', 'links', 'dims', 'rating']

/**
 * The OS preference, live. `theme: 'system'` follows it without a restart; an
 * explicit dark/light choice never reads this value.
 */
function useSystemDark(): boolean {
  const [dark, setDark] = useState(
    () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true
  )
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!mq) return
    const on = (ev: MediaQueryListEvent) => setDark(ev.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return dark
}

export default function App() {
  const [panes, setPanes] = useState<PaneState[] | null>(null)
  const [roots, setRoots] = useState<DirRef[]>([])
  const [drives, setDrives] = useState<Drive[]>([])
  const [remotes, setRemotes] = useState<RemoteProfile[]>([])
  const [remoteOpen, setRemoteOpen] = useState(false)
  const [remoteInitial, setRemoteInitial] = useState<string | undefined>(undefined)
  const [clouds, setClouds] = useState<CloudView | null>(null)
  const [cloudOpen, setCloudOpen] = useState(false)
  const [drivesPageOpen, setDrivesPageOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS)
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: 'name', asc: true })
  const [marks, setMarks] = useState<string[]>([])
  /** custom bookmark titles (path → title), display-only */
  const [markNames, setMarkNames] = useState<Record<string, string>>({})
  const [markRowMenu, setMarkRowMenu] = useState<{ path: string; x: number; y: number } | null>(null)
  const [cloudRowMenu, setCloudRowMenu] = useState<{ binding: CloudBinding; x: number; y: number } | null>(null)
  const [markRename, setMarkRename] = useState<{ path: string; tick: number } | null>(null)
  const [appVersion, setAppVersion] = useState('')
  /** KDE/macOS have a settings app of their own; Windows uses the Control Panel button instead */
  const [sysSettings, setSysSettings] = useState(false)
  const [monitor, setMonitor] = useState(false)
  /** bookmark path → folder colour/icon, so the sidebar shows the folder's own glyph */
  const [markIcons, setMarkIcons] = useState<Record<string, { color?: string; icon?: string }>>({})
  /** folder path → own colour/icon for the tab strip */
  const [tabIcons, setTabIcons] = useState<Record<string, { color?: string; icon?: string }>>({})
  const [tabIconTick, setTabIconTick] = useState(0)
  const [sizes, setSizes] = useState<Record<string, string>>({})
  const [jobs, setJobs] = useState<Job[]>([])
  /** dialog mode: the progress window was sent to the background for the run in progress */
  const [progressMin, setProgressMin] = useState(false)
  /** dialog mode: the bottom strip is an on-demand panel, never opened by itself */
  const [jobsStripOpen, setJobsStripOpen] = useState(false)
  const [indexStatus, setIndexStatus] = useState<SearchProgress | null>(null)
  const [prompt, setPrompt] = useState<{
    kind: 'mkdir' | 'rename' | 'createFile' | 'member'
    value: string
    content?: string
    ext?: string
    /** kind 'member': the member inside a zip that is being renamed */
    member?: { archive: string; name: string }
  } | null>(null)
  const [newMenu, setNewMenu] = useState<{ x: number; y: number } | null>(null)
  const promptInputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!prompt || !promptInputRef.current) return
    const input = promptInputRef.current
    input.focus()
    const dot = prompt.value.lastIndexOf('.')
    if (dot > 0 && prompt.kind === 'createFile') {
      input.setSelectionRange(0, dot)
    } else {
      input.select()
    }
  }, [prompt?.kind])
  const [tabPrompt, setTabPrompt] = useState<{ pane: number; path: string; value: string } | null>(null)
  const [renameTargets, setRenameTargets] = useState<string[] | null>(null)
  const [symlinkFor, setSymlinkFor] = useState<string | null>(null)
  const [note, setNote] = useState('')
  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setNote(''), 3500)
    return () => clearTimeout(t)
  }, [note])
  /** in-app file clipboard for the quick cut/copy/paste row */
  const [clip, setClip] = useState<{ paths: string[]; cut: boolean } | null>(null)
  const [home, setHome] = useState('')
  const [free, setFree] = useState<number | null>(null)
  const [confirmAsk, setConfirmAsk] = useState<{ kind: 'trash' | 'delete'; paths: string[] } | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [prefsOpenPage, setPrefsOpenPage] = useState<'appearance' | 'columns' | 'about' | null>(null)
  const [menu, setMenu] = useState<{
    path: string | null
    tab?: number
    x: number
    y: number
  } | null>(null)
  const [previewOn, setPreviewOn] = useState(false)
  const [previewPath, setPreviewPath] = useState<string | null>(null)
  /** a document viewer docked in the side panel (prefs.inlineViewers) instead of its own window */
  const [dockDoc, setDockDoc] = useState<{
    path: string
    kind: DockKind
    pane: number
    /** the open gallery's snapshot, so flipping images never rebuilds the list */
    images?: Entry[]
  } | null>(null)
  const [editor, setEditor] = useState<string | null>(null)
  const [editorMax, setEditorMax] = useState(false)
  const [palette, setPalette] = useState<{ id: string; name: string; color: string }[]>([])
  const [searchOpen, setSearchOpen] = useState(false)
  const [update, setUpdate] = useState<{ current: string; latest: string | null; url: string | null; newer: boolean } | null>(null)
  const [presetsOpen, setPresetsOpen] = useState(false)
  const [tagEdit, setTagEdit] = useState<{ paths: string[] } | null>(null)
  const [rateFor, setRateFor] = useState<{ dir: string; name: string } | null>(null)
  const [convertAsk, setConvertAsk] = useState<{
    files: string[]
    busy: boolean
    result: string
  } | null>(null)
  const [labelFor, setLabelFor] = useState<{ dir: string; name: string } | null>(null)
  const [archiveJob, setArchiveJob] = useState<ArchiveJob | null>(null)
  const [archiveBusy, setArchiveBusy] = useState(false)
  const [archiveResult, setArchiveResult] = useState('')
  const [archiveProgress, setArchiveProgress] = useState<ArchiveProgress | null>(null)
  const archiveOpRef = useRef<string | null>(null)
  /** the pair the sync workspace was opened for; the workspace owns its own compare/plan state */
  const [syncOpen, setSyncOpen] = useState<{ left: string; right: string } | null>(null)
  /** Alt+Space: the launcher over apps, indexed files, bookmarks and commands */
  const [launcherOpen, setLauncherOpen] = useState(false)
  /** the HTTP download manager dialog */
  const [downloadOpen, setDownloadOpen] = useState(false)
  /** the folder-rule dialog for the active pane */
  const [rulesOpen, setRulesOpen] = useState(false)
  const [syncKey, setSyncKey] = useState(0)
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null)
  const [syncPaused, setSyncPaused] = useState(false)
  const prefsRef = useRef(prefs)
  useEffect(() => {
    prefsRef.current = prefs
  }, [prefs])
  useEffect(
    () =>
      api.onArchiveProgress((p) => {
        if (archiveOpRef.current && p && p.opId === archiveOpRef.current) setArchiveProgress(p)
      }),
    []
  )
  const [diff, setDiff] = useState<{ a: string; b: string; result: any } | null>(null)
  const [gallery, setGallery] = useState<{ images: Entry[]; start: string } | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  // ⌃⌘F is handled by the macOS menu, so the renderer never sees that key: main reports the
  // state and the gallery's own fullscreen flag stays in sync.
  useEffect(() => api.window.onFullscreen(setFullscreen), [])
  const [columnMenu, setColumnMenu] = useState<{ x: number; y: number } | null>(null)
  const [marksMenu, setMarksMenu] = useState<{ x: number; y: number; pane: number } | null>(null)
  const [openWith, setOpenWith] = useState<string | null>(null)
  const [menuApps, setMenuApps] = useState<{ path: string; apps: DesktopApp[] } | null>(null)
  const [propsFor, setPropsFor] = useState<string | null>(null)
  const [breakdownFor, setBreakdownFor] = useState<string | null>(null)
  const [folderLook, setFolderLook] = useState<{ dirs: string[]; name: string; meta: FolderMeta | null } | null>(
    null
  )
  const [booted, setBooted] = useState(false)
  /** a path from the shell or a second launch, kept until the restored session is ready */
  const [openTarget, setOpenTarget] = useState<string | null>(null)
  /** Windows «Show in folder»: select and reveal this file once the session has loaded */
  const [revealTarget, setRevealTarget] = useState<{ path: string; tick: number } | null>(null)
  /** the last revealed file, so a late launch-path folder does not overwrite its selection */
  const lastReveal = useRef<{ path: string; at: number } | null>(null)
  /** invalidates an in-flight folder open when a reveal for the same folder arrives */
  const openIntent = useRef(0)
  /** kind → icon file of the desktop icon theme (Pure first); empty means line glyphs */
  const [iconSet, setIconSet] = useState<Record<string, string>>({})
  const filterEls = useRef<(HTMLInputElement | null)[]>([])
  /** per-pane counter: the «filter» command opens that pane's floating input */
  const [filterTicks, setFilterTicks] = useState([0, 0])
  /** per-pane counter: Ctrl+L turns that pane's breadcrumbs into an address field */
  const [addrTicks, setAddrTicks] = useState([0, 0])
  /** what each pane currently shows, reported by Pane; drives page/grid steps */
  const metrics = useRef([
    { cols: 1, rows: 20 },
    { cols: 1, rows: 20 }
  ])
  /** the row a shift-range starts from; keyboard navigation owns it */
  const navAnchor = useRef('')
  /** type-ahead: the letters typed since the last pause, and when they were typed */
  const typedBuf = useRef('')
  const typedAt = useRef(0)
  const [reveal, setReveal] = useState<{ pane: number; path: string; tick: number }>({
    pane: -1,
    path: '',
    tick: 0
  })

  const updatePrefs = (patch: Partial<Prefs>) => {
    const next = { ...prefs, ...patch }
    setPrefs(next)
    // write prefs immediately; the debounced session save may be lost if the window closes
    void api.state.setPrefs(next)
    if (patch.titlebar !== undefined || patch.rounded !== undefined) {
      // frame/transparent are window-creation options: main rebuilds the window and we reload
      void api.window.setChrome({
        customTitlebar: (patch.titlebar ?? prefs.titlebar) === 'app',
        rounded: patch.rounded ?? prefs.rounded
      })
    }
  }

  const systemDark = useSystemDark()
  // The music player owns its own store; saving the playlist is the only prefs write it needs.
  useEffect(() => {
    bindMusicSave((paths) => updatePrefs({ musicPlaylist: paths }))
  })
  // Off means off: the store gives back its <audio> and playlist, and no UI chunk is loaded.
  useEffect(() => {
    if (prefs.musicPlayer) loadMusic(prefs.musicPlaylist)
    else disposeMusic()
    // the saved list is read when the module is switched on, not on every prefs write
  }, [prefs.musicPlayer])
  // The standalone window mirrors this store. Position changes 4×/second; everything else is
  // pushed at once, so a click in either window shows up in the other without a visible lag.
  useEffect(() => {
    if (!prefs.musicPlayer) return
    let last = ''
    let lastAt = 0
    let lastPos = -1
    const push = () => {
      const m = musicState()
      const base = `${m.items.join('\u0000')}|${m.index}|${m.playing}|${m.dur}|${m.volume}`
      const at = Date.now()
      const state = {
        items: m.items,
        index: m.index,
        playing: m.playing,
        pos: m.pos,
        dur: m.dur,
        volume: m.volume
      }
      if (base !== last) {
        last = base
        lastAt = at
        lastPos = m.pos
        musicBridge.push(state)
      } else if (m.pos !== lastPos && at - lastAt >= 250) {
        lastAt = at
        lastPos = m.pos
        musicBridge.push(state)
      }
    }
    push()
    return subscribeMusic(push)
  }, [prefs.musicPlayer])
  // The window only sends commands: the one <audio> element and its store stay in this window.
  useEffect(() => {
    if (!prefs.musicPlayer) return
    return musicBridge.onCmd((cmd) => {
      switch (cmd.type) {
        case 'toggle':
          toggleMusic()
          break
        case 'next':
          stepMusic(1)
          break
        case 'prev':
          stepMusic(-1)
          break
        case 'play':
          playAt(cmd.index)
          break
        case 'seek':
          seekMusic(cmd.pos)
          break
        case 'volume':
          setVolume(cmd.volume)
          break
        case 'remove':
          removeMusic(cmd.index)
          break
      }
    })
  }, [prefs.musicPlayer])
  // Closing the standalone music window stops the sound and hides the preview music panel: the one
  // <audio> element lives in this window, so the controller window closing alone would leave it on.
  useEffect(() => {
    if (!prefs.musicPlayer) return
    return api.player.onWindowClosed((kind) => {
      if (kind === 'music') closeMusic()
    })
  }, [prefs.musicPlayer])
  const theme: 'dark' | 'light' =
    prefs.theme === 'system' ? (systemDark ? 'dark' : 'light') : prefs.theme
  const setTheme = (t: Prefs['theme'] | ((cur: Prefs['theme']) => Prefs['theme'])) =>
    updatePrefs({ theme: typeof t === 'function' ? t(prefs.theme) : t })
  const view = prefs.view
  const setView = (v: View | ((cur: View) => View)) => {
    const next = typeof v === 'function' ? v(prefs.view) : v
    updatePrefs({ view: next })
    const pane = panes?.[active]
    if (!pane) return
    // With «remember each folder's view» off the click still changes every pane (through prefs.view),
    // but no folder format is touched and nothing is written to `.mfm.json`.
    if (!prefs.rememberFolderView) return
    // a folder with its own format must follow the click instead of snapping back on the next load
    setPanes((p) => (p && p[active]?.fmt ? patch(p, active, { fmt: { ...p[active].fmt!, view: next } }) : p))
    // …and it is written at once, so leaving and coming back keeps the thumbnails/compact/details choice.
    // Virtual listings (search, flat view, archive) have no folder of their own to remember.
    if (pane.virtual || pane.archive) return
    const dir = tabOf(pane)
    if (!dir) return
    void api.setFormat(dir, { ...(pane.fmt ?? {}), view: next })
  }
  const hidden = prefs.showHidden
  const setHidden = (f: boolean | ((h: boolean) => boolean)) =>
    updatePrefs({ showHidden: typeof f === 'function' ? f(prefs.showHidden) : f })
  const [sortMenu, setSortMenu] = useState<{ x: number; y: number } | null>(null)
  /** grouping is a per-folder format field (`.mfm.json`), with prefs.groupBy as the default */
  const setGroupFor = (i: number, group: GroupKey) => {
    const pane = panes?.[i]
    if (!pane) return
    const fmt: FolderView = folderFormatFor(
      { ...(pane.fmt ?? {}), group },
      prefs.rememberFolderView
    )
    setPanes((p) => p && patch(p, i, { fmt }))
    updatePrefs({ groupBy: group })
    if (!pane.virtual && !pane.archive) void api.setFormat(tabOf(pane), fmt).catch(() => undefined)
  }
  const sortMenuItems = (): MenuItem[] => {
    const cur = sortOf(active)
    const grp: GroupKey = (panes?.[active]?.fmt?.group ?? prefs.groupBy) as GroupKey
    const keys: [SortKey, string][] = [
      ['name', t('نام')],
      ['size', t('اندازه')],
      ['ext', t('نوع')],
      ['mtime', t('تاریخ')],
      ['mode', t('مجوز')],
      ['owner', t('مالک')],
      ['links', t('لینک')],
      ['dims', t('ابعاد')],
      ['rating', t('امتیاز')]
    ]
    const groups: [GroupKey, string][] = [
      ['none', t('بدون گروه‌بندی')],
      ['name', t('نام')],
      ['type', t('نوع')],
      ['size', t('اندازه')],
      ['date', t('تاریخ')],
      ['ext', t('پسوند')]
    ]
    return [
      { head: true, label: t('مرتب‌سازی بر اساس') },
      ...keys.map(([key, label]) => ({ id: `sort:${key}`, label, checked: cur.key === key })),
      { sep: true },
      { id: 'sort:asc', label: t('صعودی (الف → ی)'), checked: cur.asc },
      { id: 'sort:desc', label: t('نزولی (ی → الف)'), checked: !cur.asc },
      { sep: true },
      { head: true, label: t('گروه‌بندی بر اساس') },
      ...groups.map(([key, label]) => ({ id: `grp:${key}`, label, checked: grp === key }))
    ]
  }
  const pickSort = (id: string): void => {
    setSortMenu(null)
    const cur = sortOf(active)
    if (id.startsWith('sort:')) {
      const key = id.slice(5)
      if (key === 'asc') setSortFor(active, { key: cur.key, asc: true })
      else if (key === 'desc') setSortFor(active, { key: cur.key, asc: false })
      else {
        const k = key as SortKey
        setSortFor(active, { key: k, asc: cur.key === k ? !cur.asc : true })
      }
      return
    }
    if (id.startsWith('grp:')) setGroupFor(active, id.slice(4) as GroupKey)
  }

  const setSortFor = (i: number, next: { key: SortKey; asc: boolean }) => {
    setSort(next)
    const pane = panes?.[i]
    if (!pane) return
    const fmt: FolderView = folderFormatFor(
      { ...(pane.fmt ?? {}), sortKey: next.key, sortAsc: next.asc },
      prefs.rememberFolderView
    )
    setPanes((p) => p && patch(p, i, { fmt }))
    // remember this folder's sort in its own .mfm.json, not just for this session
    if (!pane.virtual) void api.setFormat(tabOf(pane), fmt).catch(() => undefined)
  }
  const chrome = { customTitlebar: prefs.titlebar === 'app', rounded: prefs.rounded }
  const ui = {
    sidebar: prefs.sidebar,
    sidebarOpen: prefs.sidebarOpen,
    iconDirs: prefs.iconDirs,
    iconTheme: prefs.iconTheme
  }
  const setUi = (patch: Partial<typeof ui> | ((cur: typeof ui) => Partial<typeof ui>)) =>
    updatePrefs((typeof patch === 'function' ? patch(ui) : patch) as Partial<Prefs>)
  const refreshRef = useRef<() => void>(() => {})
  /** per-pane request id: a slow listing from an old folder must not overwrite a newer one */
  const loadSeq = useRef([0, 0])
  /** the folder to select once a parent listing arrives (Backspace / going up) */
  const selectAfterLoad = useRef<Record<number, string | null>>({})
  /** timestamp of the last lone Shift press, for double-tap global search */
  const lastShift = useRef(0)

  useEffect(() => {
    // Bookmarks are shared with the XDG file dialog; a change made there must show up here too.
    return api.state.onMarks((list) => setMarks(list))
  }, [])

  // Turning folder-view memory off applies at once: no open pane keeps a folder's stored view.
  useEffect(() => {
    if (prefs.rememberFolderView) return
    setPanes(
      (p) =>
        p?.map((pane) => (pane.fmt ? { ...pane, fmt: folderFormatFor(pane.fmt, false) } : pane)) ?? p
    )
  }, [prefs.rememberFolderView])

  useEffect(() => {
    // A viewer/editor changed a preference: adopt it as the base for later updates, but never
    // persist it again — main already stored it, and a stale copy here would overwrite the
    // changes a reader made a moment earlier.
    return api.state.onPrefsPatch((patch) => {
      const next = { ...prefsRef.current, ...(patch as Partial<Prefs>) }
      prefsRef.current = next
      setPrefs(next)
    })
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    document.documentElement.dataset.colorTheme = prefs.colorTheme
  }, [prefs.colorTheme])

  useEffect(() => {
    document.documentElement.dataset.sidebarTone = String(prefs.sidebarTone)
    document.documentElement.dataset.contentTone = String(prefs.contentTone)
  }, [prefs.sidebarTone, prefs.contentTone])

  useEffect(() => {
    document.documentElement.dataset.tabShape = prefs.tabShape
  }, [prefs.tabShape])

  useEffect(() => {
    if (!marks.length) {
      setMarkIcons({})
      return
    }
    let live = true
    void Promise.all(marks.map(async (m) => [m, await api.folderLook(m)] as const))
      .then((rows) => {
        if (live) setMarkIcons(Object.fromEntries(rows))
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [marks])

  const tabPathsKey = (panes ?? []).map((p) => p.tabs.join('\u0000')).join('\u0001')
  useEffect(() => {
    if (!panes) return
    const paths = [...new Set(panes.flatMap((p) => p.tabs))]
    let live = true
    void Promise.all(paths.map(async (p) => [p, await api.folderLook(p)] as const))
      .then((rows) => {
        if (live) setTabIcons(Object.fromEntries(rows))
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [tabPathsKey, tabIconTick])

  // rounded corners are CSS on a transparent frameless window; nothing else can round it.
  // Windows rounds the window itself (DWM) and that window is opaque, so the CSS radius must stay
  // off there — otherwise the corners outside it would show the window colour.
  useEffect(() => {
    const on = chrome.customTitlebar && chrome.rounded && api.platform !== 'win32'
    document.documentElement.dataset.rounded = on ? '1' : '0'
    document.documentElement.style.setProperty('--chrome-h', chrome.customTitlebar ? '36px' : '0px')
    // layout switches are plain CSS hooks: the document element carries the choice, style.css reacts
    document.documentElement.dataset.tabsPlace = prefs.tabsPlace
    document.documentElement.dataset.tabsVertical = prefs.tabsVertical ? '1' : '0'
    document.documentElement.dataset.sidebarSide = prefs.sidebarSide
  }, [chrome, prefs.tabsPlace, prefs.tabsVertical, prefs.sidebarSide])

  // boot: restore the last session, fall back to home
  useEffect(() => {
    Promise.all([api.roots(), api.home(), api.state.get(), api.remote.profiles().catch(() => [])]).then(([r, home, st, remoteProfiles]) => {
      setRoots(r)
      setHome(home)
      setRemotes(remoteProfiles)
      void api.cloud.list().then(setClouds, () => undefined)
      void api.labelPalette().then(setPalette)
      void api.app.version().then(setAppVersion, () => undefined)
      void api.hasSystemSettings().then(setSysSettings, () => undefined)
      void api.hasMonitor().then(setMonitor, () => undefined)
      const s: any = st ?? {}
      const p = mergePrefs(s.prefs ?? migrateLegacy(s))
      setPrefs(p)
      if (s.sort && SORT_KEYS.includes(s.sort.key as SortKey)) {
        setSort({ key: s.sort.key as SortKey, asc: !!s.sort.asc })
      }
      if (Array.isArray(s.marks)) setMarks(s.marks.filter((m: unknown) => typeof m === 'string' && m))
      setMarkNames(cleanMarkNames(s.markNames))
      if (s.active === 1) setActive(1)
      const mk = (p?: {
        tabs?: string[]
        tabIds?: string[]
        ti?: number
        pinCount?: number
        names?: Record<string, string>
        locks?: Record<string, boolean>
      }): PaneState => {
        const tabs = (p?.tabs ?? []).filter((t) => typeof t === 'string' && t)
        const list = tabs.length ? tabs : [s.prefs?.startFolder || home]
        const ti = Math.min(Math.max(p?.ti ?? 0, 0), list.length - 1)
        const pinCount = Math.min(Math.max(p?.pinCount ?? 0, 0), list.length)
        const tabIds = list.map((_, idx) => (typeof p?.tabIds?.[idx] === 'string' ? p.tabIds[idx] : newTabId()))
        const names: Record<string, string> = {}
        for (const [k, v] of Object.entries(p?.names ?? {})) {
          if (typeof v === 'string' && v.trim()) names[k] = v
        }
        const locks: Record<string, boolean> = {}
        for (const [k, v] of Object.entries(p?.locks ?? {})) {
          if (v === true) {
            if (tabIds.includes(k)) {
              locks[k] = true
            } else {
              const matchIdx = list.indexOf(k)
              if (matchIdx !== -1 && tabIds[matchIdx]) {
                locks[tabIds[matchIdx]] = true
              }
            }
          }
        }
        return { ...newPane(list[ti]), tabs: list, tabIds, ti, pinCount, tabNames: names, tabLocks: locks }
      }
      const start = p.startFolder.trim() || home
      setPanes(
        p.startup === 'folder'
          ? [mk({ tabs: [start] }), mk({ tabs: [start] })]
          : [mk(s.panes?.[0]), mk(s.panes?.[1])]
      )
      // The drives page is a content page, not a folder: keep the restored/home panes behind it,
      // so Escape or leaving This PC reveals a usable file manager instead of an empty window.
      if (p.startup === 'thisPc') setDrivesPageOpen(true)
      // the launcher's path must win over the restored session; apply it only after boot settles
      void api.app.launchPath().then((p) => {
        if (!p) return
        const r = lastReveal.current
        if (r && Date.now() - r.at < 8000 && isSamePath(dirOf(r.path), p)) return
        setOpenTarget(p)
      })
      setBooted(true)
    })
  }, [])

  // a path handed over by the shell ("open with…") or by a second launch
  useEffect(() => {
    return api.app.onOpenPath((p) => setOpenTarget(p))
  }, [])

  // Windows «Show in folder»: the shell handler only gives the folder; the stand-in helper
  // reports the selected file a moment later, which wins over the folder open and reveals it.
  useEffect(() => {
    return api.app.onRevealPath((p) => {
      lastReveal.current = { path: p, at: Date.now() }
      openIntent.current++
      const parent = dirOf(p)
      if (parent) setOpenTarget((cur) => (cur && isSamePath(cur, parent) ? null : cur))
      setRevealTarget((cur) => ({ path: p, tick: (cur?.tick ?? 0) + 1 }))
    })
  }, [])

  // apply the launch path after the session has loaded, so restoring the old tabs cannot win
  useEffect(() => {
    if (!openTarget || !booted || !panes) return
    const p = openTarget
    setOpenTarget(null)
    const seq = ++openIntent.current
    void api
      .list(p, prefs.showHidden, prefs.columns.includes('dims'))
      .then((l) => {
        if (openIntent.current !== seq) return
        go(active, l.path)
      })
      .catch(() => {
        if (openIntent.current !== seq) return
        // it was a file: show its folder and select it, the way a file manager should
        const parent = dirOf(p)
        if (!parent) return
        locateInPane(active, parent, p)
        if (prefs.doubleClick === 'preview') setPreviewPath(p)
      })
  }, [openTarget, booted, panes, active, prefs.showHidden, prefs.columns, prefs.doubleClick])

  // Windows «Show in folder»: locate the file reported by the shell stand-in, select it and
  // scroll it into view even if a folder open for the same parent was still loading.
  useEffect(() => {
    if (!revealTarget || !booted || !panes) return
    const p = revealTarget.path
    setRevealTarget(null)
    const parent = dirOf(p)
    if (!parent) return
    openIntent.current++
    locateInPane(active, parent, p)
  }, [revealTarget, booted, panes, active, prefs.showHidden, prefs.columns])

  /**
   * Cloud state is pushed from main: a run changes files behind the pane's back, so a finished run
   * (lastRunAt moved) quietly reloads whatever is on screen. No polling in the renderer.
   */
  const cloudRuns = useRef<Record<string, number | null>>({})
  useEffect(() => {
    const off = api.cloud.onState((v) => {
      setClouds(v)
      const changed = v.status.some((s) => {
        const prev = cloudRuns.current[s.bindingId]
        if (s.lastRunAt && s.lastRunAt !== prev) {
          cloudRuns.current[s.bindingId] = s.lastRunAt
          return true
        }
        return false
      })
      if (!changed) return
      const cur = panesRef.current
      if (!cur) return
      cur.forEach((p, i) => {
        if (!p.archive && !p.virtual) void loadRef.current(i, p.tabs[p.ti], true)
      })
    })
    return () => off()
  }, [])

  // an image in the clipboard becomes a real file in the active folder
  useEffect(() => {
    if (!panes) return
    const onPaste = async (ev: ClipboardEvent) => {
      const el = ev.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      if (menu || columnMenu || settingsOpen || openWith) return
      const items = ev.clipboardData?.items
      if (!items) return
      const file = [...items]
        .find((item) => item.kind === 'file' && item.type.startsWith('image/'))
        ?.getAsFile()
      if (!file) return
      ev.preventDefault()
      const dir = tabOf(panes[active])
      const ext = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/webp' ? 'webp' : 'png'
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
      const bytes = new Uint8Array(await file.arrayBuffer())
      const saved = await api.clipboard.saveImage(dir, `clipboard-${stamp}.${ext}`, bytes)
      if ('error' in saved) {
        setNote(t('تصویر کلیپ‌بورد ذخیره نشد'))
        return
      }
      await load(active, dir)
      setPanes((p) => p && patch(p, active, { sel: [saved.path] }))
      setNote(`${t('ذخیره شد')}: ${baseName(saved.path)}`)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  })

  // a stray file dropped outside a pane must not navigate the window away
  useEffect(() => {
    const stop = (e: DragEvent) => e.preventDefault()
    window.addEventListener('dragover', stop)
    window.addEventListener('drop', stop)
    return () => {
      window.removeEventListener('dragover', stop)
      window.removeEventListener('drop', stop)
    }
  }, [])

  useEffect(() => {
    void api.jobs.list().then(setJobs)
    const off = api.jobs.onUpdate((job) => {
      setJobs((prev) => {
        const old = prev.find((j) => j.id === job.id)
        const finished =
          old && old.state !== job.state && ['done', 'error', 'cancelled'].includes(job.state)
        if (finished) setTimeout(() => refreshRef.current(), 150)
        const next = prev.filter((j) => j.id !== job.id)
        return [...next, job].slice(-8)
      })
    })
    return off
  }, [])

  // a new run reopens the progress dialog after the previous one was sent to the background
  useEffect(() => {
    if (!jobs.length) setJobsStripOpen(false)
    if (!jobs.some(isLiveJob)) setProgressMin(false)
  }, [jobs])

  // sync events: live progress, one completion note, and jobs saved by MCP before the next reload
  useEffect(
    () =>
      api.sync.onProgress((p) => {
        setSyncProgress(p)
        setSyncPaused(p.paused === true)
      }),
    []
  )
  useEffect(
    () =>
      api.sync.onDone((r) => {
        setSyncProgress(null)
        setSyncPaused(false)
        if (r.state === 'error') setNote(`${t('همگام‌سازی خطا داد')} — ${r.errors[0] ?? ''}`)
        else if (r.state === 'cancelled') setNote(t('همگام‌سازی لغو شد'))
        else setNote(t('همگام‌سازی تمام شد — {n} کپی', { n: fa(r.copied) }))
      }),
    []
  )
  useEffect(
    () =>
      api.sync.onJobs((jobs) => {
        const next = { ...prefsRef.current, syncJobs: jobs }
        prefsRef.current = next
        setPrefs(next)
        void api.state.setPrefs(next)
      }),
    []
  )

  // remember the session, debounced so a directory load doesn't hammer the disk
  useEffect(() => {
    if (!booted || !panes) return
    const t = setTimeout(() => {
      void api.state.set({
        panes: panes.map((p) => ({
          tabs: p.tabs,
          tabIds: p.tabIds,
          ti: p.ti,
          pinCount: p.pinCount,
          names: p.tabNames,
          locks: p.tabLocks
        })),
        active,
        sort,
        marks,
        markNames,
        prefs,
        chrome: { customTitlebar: prefs.titlebar === 'app', rounded: prefs.rounded }
      })
    }, 500)
    return () => clearTimeout(t)
  }, [booted, panes, active, sort, marks, markNames, prefs])

  const path0 = panes ? tabOf(panes[0]) : ''
  const path1 = panes ? tabOf(panes[1]) : ''
  const curPath = panes ? tabOf(panes[active]) : ''

  useEffect(() => {
    const appName = t('مدیر فایل مکس')
    const cur = curPath ? baseName(curPath) || curPath : ''
    document.title = cur ? `${cur} — ${appName}` : appName
  }, [curPath, prefs.lang])

  const handleReorderMarks = (from: number, to: number, place: 'before' | 'after') => {
    setMarks((m) => reorderItem(m, from, to, place))
  }

  /** A folder format overrides the app default only while that folder is loaded. */
  const viewOf = (i: number): View => (panes?.[i]?.fmt?.view ?? view) as View
  const activeView = viewOf(active)
  const sortOf = (i: number) => {
    const f = panes?.[i]?.fmt
    return { key: (f?.sortKey ?? sort.key) as SortKey, asc: f?.sortAsc ?? sort.asc }
  }
  const columnsOf = (i: number): ColId[] =>
    (panes?.[i]?.fmt?.columns as ColId[] | undefined) ?? prefs.columns

  /** Drag the divider: the preview keeps the share the user last chose. */
  const startSideResize = (ev: React.PointerEvent) => {
    ev.preventDefault()
    const body = ev.currentTarget.parentElement
    if (!body) return
    const rect = body.getBoundingClientRect()
    const rtl = document.documentElement.dir === 'rtl'
    const move = (e: PointerEvent) => {
      const share = rtl ? (e.clientX - rect.left) / rect.width : (rect.right - e.clientX) / rect.width
      updatePrefs({ sideWidth: Math.min(0.8, Math.max(0.25, share)) })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  /** Drag the divider between the two panes in dual layout: pane 0 gets the share chosen. */
  const startDualResize = (ev: React.PointerEvent) => {
    ev.preventDefault()
    const divider = ev.currentTarget as HTMLElement
    const prevEl = divider.previousElementSibling as HTMLElement | null
    const nextEl = divider.nextElementSibling as HTMLElement | null
    if (!prevEl || !nextEl) return
    const prevRect = prevEl.getBoundingClientRect()
    const nextRect = nextEl.getBoundingClientRect()
    const rtl = document.documentElement.dir === 'rtl'
    const start = rtl ? nextRect.left : prevRect.left
    const totalW = (rtl ? prevRect.right : nextRect.right) - start
    if (totalW <= 0) return

    const move = (e: PointerEvent) => {
      const p0Width = rtl ? prevRect.right - e.clientX : e.clientX - prevRect.left
      const share = p0Width / totalW
      updatePrefs({ dualSplit: Math.min(0.8, Math.max(0.2, share)) })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  /** Drag the splitter between docked sidebar and the pane to resize sidebar. */
  const startDockedSidebarResize = (ev: React.PointerEvent) => {
    ev.preventDefault()
    const splitter = ev.currentTarget as HTMLElement
    try {
      splitter.setPointerCapture(ev.pointerId)
    } catch {}
    const sideEl = splitter.previousElementSibling as HTMLElement | null
    if (!sideEl) return
    const rect = sideEl.getBoundingClientRect()
    const rtl = document.documentElement.dir === 'rtl'
    // sidebarSide is inline-axis-relative: 'right' is the end of the row, so the outer edge mirrors
    const atRight = prefs.sidebarSide === 'right'

    let curWidth = prefs.sidebarWidth
    const move = (e: PointerEvent) => {
      const raw = atRight
        ? rtl
          ? e.clientX - rect.left
          : rect.right - e.clientX
        : rtl
          ? rect.right - e.clientX
          : e.clientX - rect.left
      const clamped = Math.min(600, Math.max(160, Math.round(raw)))
      if (clamped !== curWidth) {
        curWidth = clamped
        setPrefs((p) => ({ ...p, sidebarWidth: clamped }))
      }
    }
    const up = (e: PointerEvent) => {
      try {
        splitter.releasePointerCapture(e.pointerId)
      } catch {}
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      updatePrefs({ sidebarWidth: curWidth })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  /** Drag the tree pane's edge; on the right side the handle reads the opposite direction. */
  const startTreeResize = (ev: React.PointerEvent) => {
    ev.preventDefault()
    ev.stopPropagation()
    const handle = ev.currentTarget as HTMLElement
    try {
      handle.setPointerCapture(ev.pointerId)
    } catch {}
    const panel = handle.previousElementSibling as HTMLElement | null
    if (!panel) return
    const rect = panel.getBoundingClientRect()
    const right = prefs.treePane === 'right'

    let cur = prefs.treeWidth
    const move = (e: PointerEvent) => {
      const raw = right ? rect.right - e.clientX : e.clientX - rect.left
      const clamped = Math.min(520, Math.max(160, Math.round(raw)))
      if (clamped !== cur) {
        cur = clamped
        setPrefs((p) => ({ ...p, treeWidth: clamped }))
      }
    }
    const up = (e: PointerEvent) => {
      try {
        handle.releasePointerCapture(e.pointerId)
      } catch {}
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      updatePrefs({ treeWidth: cur })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  /** Drag the edge of the floating sidebar to resize it. */
  const startFloatSidebarResize = (ev: React.PointerEvent) => {
    ev.preventDefault()
    ev.stopPropagation()
    const handle = ev.currentTarget as HTMLElement
    try {
      handle.setPointerCapture(ev.pointerId)
    } catch {}
    const panel = handle.parentElement as HTMLElement | null
    if (!panel) return
    const rect = panel.getBoundingClientRect()
    const rtl = document.documentElement.dir === 'rtl'

    let curWidth = prefs.sidebarWidth
    const move = (e: PointerEvent) => {
      const raw = rtl ? rect.right - e.clientX : e.clientX - rect.left
      const clamped = Math.min(600, Math.max(160, Math.round(raw)))
      if (clamped !== curWidth) {
        curWidth = clamped
        setPrefs((p) => ({ ...p, sidebarWidth: clamped }))
      }
    }
    const up = (e: PointerEvent) => {
      try {
        handle.releasePointerCapture(e.pointerId)
      } catch {}
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      updatePrefs({ sidebarWidth: curWidth })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const [floatPos, setFloatPos] = useState({ x: 0, y: 0 })
  const [floatDragging, setFloatDragging] = useState(false)

  const startFloatDrag = (ev: React.PointerEvent) => {
    if (ev.button !== 0) return
    ev.preventDefault()
    const target = ev.currentTarget as HTMLElement
    try {
      target.setPointerCapture(ev.pointerId)
    } catch {}
    setFloatDragging(true)
    const startX = ev.clientX
    const startY = ev.clientY
    const origX = floatPos.x
    const origY = floatPos.y

    const move = (e: PointerEvent) => {
      setFloatPos({
        x: origX + (e.clientX - startX),
        y: origY + (e.clientY - startY)
      })
    }
    const up = (e: PointerEvent) => {
      try {
        target.releasePointerCapture(e.pointerId)
      } catch {}
      setFloatDragging(false)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const handleToggleSidebarSection = (id: string) => {
    const list = prefs.sidebarCollapsed || []
    const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id]
    updatePrefs({ sidebarCollapsed: next })
  }

  useEffect(() => {
    const refresh = () => {
      api.drives.list().then(setDrives).catch(() => setDrives([]))
    }
    refresh()
    const iv = setInterval(refresh, 3500)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(iv)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  const handleMountDrive = async (device: string) => {
    const res = await api.drives.mount(device)
    if (res.ok && res.mountpoint) {
      go(active, res.mountpoint)
      void api.drives.list().then(setDrives)
    } else if (res.error) {
      setPanes((p) => p && patch(p, active, { error: res.error }))
    }
  }

  const handleUnmountDrive = async (device: string) => {
    const d = drives.find((x) => x.device === device)
    const res = await api.drives.unmount(device)
    if (res.ok) {
      void api.drives.list().then(setDrives)
      if (d?.mountpoint) {
        const mp = d.mountpoint
        panes?.forEach((p, idx) => {
          const cur = p.tabs[p.ti]
          if (cur === mp || cur.startsWith(mp + '/')) {
            go(idx, home)
          }
        })
      }
    } else if (res.error) {
      setPanes((p) => p && patch(p, active, { error: res.error }))
    }
  }

  /**
   * Read-only git state of the folder a pane is showing. It is asked for *after* the rows are on
   * screen: a repository with a slow `git status` must never delay or block a listing.
   */
  const gitState = async (i: number, dir: string) => {
    if (isRemotePath(dir) || !prefsRef.current.gitBadges) {
      setPanes((p) => (p && p[i]?.git ? patch(p, i, { git: null }) : p))
      return
    }
    const g = await api.gitStatus(dir).catch(() => null)
    setPanes((p) => {
      if (!p || tabOf(p[i]) !== dir) return p
      const prefs = prefsRef.current
      return patch(p, i, {
        git: g ? { ...g, hideIgnored: prefs.gitHideIgnored, onlyChanged: prefs.gitOnlyChanged } : null
      })
    })
  }

  /**
   * The next page of a large folder: the same read, starting where the loaded list ends. The pane
   * asks for it when the list is scrolled to its end; the status bar says how many of the total are
   * here, so a paged folder is never mistaken for a complete one.
   */
  const loadMore = async (i: number) => {
    const me = panes?.[i]
    const l = me?.listing
    const size = prefs.pageSize
    if (!me || !l || me.moreLoading || !size || !l.limited) return
    const total = l.total ?? 0
    if (l.entries.length >= total) return
    const dir = l.path
    setPanes((p) => p && patch(p, i, { moreLoading: true }))
    const next = await api
      .list(dir, hidden, prefs.columns.includes('dims'), { offset: l.entries.length, limit: size })
      .catch(() => null)
    setPanes((p) => {
      const cur = p?.[i]?.listing
      if (!p || !cur || cur.path !== dir) return p && patch(p, i, { moreLoading: false })
      const seen = new Set(cur.entries.map((e) => e.path))
      const extra = (next?.entries ?? []).filter(
        (e) => !seen.has(e.path) && (e.forceShow || !isIgnoredName(e.name, prefs.ignoreFiles))
      )
      return patch(p, i, {
        moreLoading: false,
        listing: { ...cur, entries: [...cur.entries, ...extra], total: next?.total ?? cur.total }
      })
    })
  }

  const load = async (i: number, dir: string, quiet = false) => {
    const seq = ++loadSeq.current[i]
    if (!quiet) setPanes((p) => p && patch(p, i, { loading: true }))
    try {
      const size = prefs.pageSize
      const dims = prefs.columns.includes('dims')
      const paged = size > 0 ? { offset: 0, limit: size } : undefined
      let listing = await api.list(dir, hidden, dims, paged)
      if (loadSeq.current[i] !== seq) return
      // A locate or a Back can land on a row that sits past the first page of a paged folder;
      // that one folder is read whole so the cursor really has a row to sit on.
      const want = selectAfterLoad.current[i] ?? null
      if (
        paged &&
        want &&
        (listing.total ?? 0) > listing.entries.length &&
        !listing.entries.some((e) => isSamePath(e.path, want))
      ) {
        listing = await api.list(dir, hidden, dims, undefined)
        if (loadSeq.current[i] !== seq) return
      }
      // A stored view is only honored while the user wants folder views remembered.
      const stored = (listing.format as FolderView | null) ?? null
      const fmt = stored ? folderFormatFor(stored, prefs.rememberFolderView) : null
      let entries = listing.entries.filter(
        (e) => e.forceShow || !isIgnoredName(e.name, prefs.ignoreFiles)
      )
      // A reveal/locate target that is hidden or matched by an ignore rule must still be shown:
      // read the folder without the filters for that one missing entry and append it.
      if (want && !entries.some((e) => isSamePath(e.path, want))) {
        const full = await api.list(dir, true, dims, undefined).catch(() => null)
        if (loadSeq.current[i] !== seq) return
        const hit = full?.entries.find((e) => isSamePath(e.path, want))
        if (hit) entries = [...entries, hit]
      }
      // the folder we came out of gets the cursor back, when it exists in this listing
      if (want) delete selectAfterLoad.current[i]
      const found = want ? entries.find((e) => isSamePath(e.path, want)) : null
      const back = found ? found.path : null
      setPanes(
        (p) =>
          p &&
          patch(p, i, {
            listing: { ...listing, entries },
            fmt,
            error: '',
            loading: false,
            ...(back ? { sel: [back] } : {})
          })
      )
      if (back) {
        navAnchor.current = back
        setReveal((r) => ({ pane: i, path: back, tick: r.tick + 1 }))
      }
      void gitState(i, dir)
    } catch (e: any) {
      if (loadSeq.current[i] !== seq) return
      setPanes((p) => p && patch(p, i, { listing: null, error: String(e?.message ?? e), loading: false }))
    }
  }

  useEffect(() => {
    if (path0) void load(0, path0)
  }, [path0, hidden])
  useEffect(() => {
    if (path1) void load(1, path1)
  }, [path1, hidden])

  // The two git filters are display switches: no new git call, just a repaint of what is known.
  useEffect(() => {
    setPanes(
      (p) =>
        p &&
        p.map((pane) =>
          pane.git
            ? {
                ...pane,
                git: { ...pane.git, hideIgnored: prefs.gitHideIgnored, onlyChanged: prefs.gitOnlyChanged }
              }
            : pane
        )
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.gitHideIgnored, prefs.gitOnlyChanged])

  // Turning the feature on must show up at once, not after the next navigation.
  useEffect(() => {
    if (!panes) return
    panes.forEach((pane, i) => {
      const dir = tabOf(pane)
      if (dir) void gitState(i, dir)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.gitBadges])

  useEffect(() => {
    const p = panes?.[active] ? tabOf(panes[active]) : ''
    if (!p) return
    if (isRemotePath(p)) {
      setFree(null)
      return
    }
    void api.statfs(p).then((r) => setFree(r?.free ?? null))
  }, [path0, path1, active])

  // one update check per session; a failure stays silent because it is not the user's problem
  useEffect(() => {
    if (!booted) return
    void api.update.check().then((u) => {
      if (!u.error) setUpdate(u)
    })
  }, [booted])

  // keep the index warm: refresh it in the background when it is older than an hour
  useEffect(() => {
    if (!booted) return
    const roots = prefs.searchRoots.length ? prefs.searchRoots : defaultSearchRoots(home)
    if (!roots.length) return
    void api.search.stats().then((st) => {
      if (Date.now() - st.lastIndex < 3_600_000) return
      void api.search.index({ roots, exclude: [...prefs.searchExclude, ...prefs.ignoreFiles] })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [booted])

  // the index run is global: show its progress in the status bar wherever the user is
  useEffect(() => {
    let live = true
    void api.search
      .status()
      .then((s) => {
        if (live) setIndexStatus(s)
      })
      .catch(() => undefined)
    const off = api.search.onProgress((p) => {
      if (live) setIndexStatus((cur) => ({ ...cur, ...p }) as SearchProgress)
    })
    return () => {
      live = false
      off()
    }
  }, [])

  // the OS-level hotkey follows the preference; the result is reported because it can fail
  useEffect(() => {
    const accel = prefs.hotkeyEnabled ? prefs.hotkey : ''
    // Windows: Win+E belongs to the keyboard-hook helper (wine-hook.ts); RegisterHotKey refuses it
    if (api.platform === 'win32' && /^(super|win|windows)\+e$/i.test(accel.trim())) {
      void api.registerHotkey('')
      return
    }
    void api
      .registerHotkey(accel)
      .then((r) => {
        if (prefs.hotkeyEnabled && !r.ok) {
          // macOS owns Option+E through the Carbon helper (it also works while the app is
          // closed); globalShortcut then reports a conflict that is not an error for the user.
          const helperOwns =
            api.platform === 'darwin' && /^(alt|option)\+e$/i.test(prefs.hotkey.trim())
          if (!helperOwns) {
            const hint =
              api.platform === 'linux'
                ? ` — ${t('روی X11 کار می‌کند؛ روی Wayland باید همان کلید را در تنظیمات KDE به «Add Command» بدهی (راهنما در docs/INTEGRATION.md)')}`
                : ''
            setNote(`${t('کلید سراسری ثبت نشد')}: ${prefs.hotkey}${hint}`)
          }
        }
      })
  }, [prefs.hotkey, prefs.hotkeyEnabled])

  // Alt+Space: the launcher. The OS-level shortcut is registered beside the Win+E hotkey (and
  // re-claimed after it, since `registerHotkey` clears every shortcut); the key also works while
  // the window has focus, which is what Wayland leaves when it refuses a global shortcut.
  useEffect(() => {
    void api.registerLauncher(prefs.launcherKey)
    return api.onLauncher(() => setLauncherOpen(true))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.launcherKey, prefs.hotkey, prefs.hotkeyEnabled])

  useEffect(() => {
    const onKey = (ev: KeyboardEvent): void => {
      if (!prefs.launcherKey || !matchAccel(prefs.launcherKey, ev)) return
      const el = document.activeElement as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      ev.preventDefault()
      setLauncherOpen((v) => !v)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [prefs.launcherKey])

  // Alt+Q: «Quick Look» for the selected file, in its own window (the same router archive members
  // use). Registered globally like the launcher, with the focused-window fallback beside it.
  useEffect(() => {
    const open = (): void => {
      const me = panes?.[active]
      const p = me?.sel[me.sel.length - 1] ?? navAnchor.current ?? ''
      const e = p && me ? paneEntries(me).find((x) => x.path === p) : undefined
      if (!e || e.dir) return
      openExtractedFile(e.path, (e.ext || '').toLowerCase())
    }
    void api.registerQuickLook(prefs.quickLookKey)
    const off = api.onQuickLook(open)
    const onKey = (ev: KeyboardEvent): void => {
      if (!prefs.quickLookKey || !matchAccel(prefs.quickLookKey, ev)) return
      ev.preventDefault()
      open()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      off()
      window.removeEventListener('keydown', onKey)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.quickLookKey])

  // Windows: Win+E is claimed by the keyboard-hook helper (RegisterHotKey refuses it); say so when it failed
  useEffect(() => {
    if (api.platform !== 'win32') return
    void api.wineTakeover(prefs.winE, prefs.winEAutostart).then((r) => {
      if (prefs.winE && !r.ok && r.error) setNote(`Win+E به مکس وصل نشد — ${r.error}`)
    })
  }, [prefs.winE, prefs.winEAutostart])

  // a folder's format is applied at load time by `load()` above; it never rewrites the
  // global defaults, otherwise leaving the folder would drag its view onto every other one

  // the catalogue lives outside React; subscribing here repaints the whole UI the moment it changes
  useSyncExternalStore(subscribeLang, getLang)
  useEffect(() => {
    setLang(prefs.lang)
  }, [prefs.lang])

  // tray behaviour follows the prefs; main ignores it when single instance is off
  useEffect(() => {
    void api.window.setTray({
      minimize: prefs.minimizeToTray && prefs.singleInstance,
      close: prefs.closeToTray && prefs.singleInstance,
      show: t('نمایش پنجره'),
      quit: t('خروج از برنامه')
    })
  }, [prefs.minimizeToTray, prefs.closeToTray, prefs.singleInstance, prefs.lang])

  // the body font comes from one CSS variable, so a new family applies everywhere at once
  useEffect(() => {
    document.documentElement.style.setProperty('--ui-font', fontStack(prefs.fontFamily))
  }, [prefs.fontFamily])

  // the OS icon theme is only read when asked for; Pure is bundled and needs no IPC at all
  useEffect(() => {
    if (prefs.fileIcons !== 'system') return
    void api.iconSet().then(setIconSet)
  }, [prefs.fileIcons])

  const iconSetFor = (): Record<string, string> => {
    if (prefs.fileIcons === 'line') return {}
    if (prefs.fileIcons === 'pure') return PURE_ICON_SET
    // a desktop without a resolvable theme must not fall back to bare glyphs
    return Object.keys(iconSet).length ? iconSet : PURE_ICON_SET
  }

  const transferOpts = () => ({
    conflict: prefs.transferConflict,
    limitBps: prefs.speedLimitKB > 0 ? prefs.speedLimitKB * 1024 : 0,
    verify: prefs.transferVerify
  })

  const reloadAll = () => {
    if (!panes) return
    void load(0, tabOf(panes[0]))
    void load(1, tabOf(panes[1]))
  }
  refreshRef.current = reloadAll

  const locateInPane = (i: number, dir: string, selectPath: string | null) => {
    setDrivesPageOpen(false)
    setGallery(null)
    // the target must be visible in the list, not hidden behind a full-window gallery/inline viewer
    setDockDoc((d) => (d && d.pane === i ? null : d))
    // the folder that is already open reloads in place: `load` is what selects the row and
    // scrolls to it (the old timer guessed when the listing would land and nothing scrolled)
    if (panes && isSamePath(tabOf(panes[i]), dir)) {
      if (!selectPath && !panes[i].virtual && !panes[i].archive && !panes[i].preview) return
      selectAfterLoad.current[i] = selectPath
      setPanes(
        (p) =>
          p &&
          patch(p, i, {
            filter: '',
            virtual: null,
            results: null,
            archive: null,
            archiveDir: '',
            preview: null
          })
      )
      void load(i, tabOf(panes[i]), true)
      return
    }
    go(i, dir)
    selectAfterLoad.current[i] = selectPath
  }

  const go = (i: number, dir: string) => {
    setDrivesPageOpen(false)
    // a new folder leaves the inline viewer/editor behind and returns to the list
    setDockDoc(null)
    // type-ahead belongs to the folder it was typed in: leaving must not carry filter or buffer along
    typedBuf.current = ''
    // going up to a parent leaves the folder we came from selected, so the cursor continues there
    const from = panes?.[i] ? tabOf(panes[i]) : ''
    selectAfterLoad.current[i] = childPathIn(dir, from)
    setPanes((p) => {
      if (!p) return p
      const s = p[i]
      const curTabId = s.tabIds?.[s.ti] ?? ('t_' + s.ti)
      // a locked tab keeps its folder; the destination opens in a fresh tab
      if (s.tabLocks[curTabId] && dir !== s.tabs[s.ti]) {
        const at =
          prefs.newTabPos === 'next' ? Math.min(s.tabs.length, Math.max(s.pinCount, s.ti + 1)) : s.tabs.length
        const tabs = [...s.tabs]
        const tabIds = ensureTabIds(s.tabs, s.tabIds)
        const newId = newTabId()
        tabs.splice(at, 0, dir)
        tabIds.splice(at, 0, newId)
        return patch(p, i, {
          tabs,
          tabIds,
          ti: at,
          sel: [],
          hist: [dir],
          hi: 0,
          virtual: null,
          results: null,
          archive: null,
          archiveDir: ''
        })
      }
      const hist = [...s.hist.slice(0, s.hi + 1), dir]
      return patch(p, i, {
        tabs: s.tabs.map((t, j) => (j === s.ti ? dir : t)),
        sel: [],
        filter: '',
        hist,
        hi: hist.length - 1,
        virtual: null,
        results: null,
        archive: null,
        archiveDir: ''
      })
    })
  }

  const jump = (i: number, delta: number) => {
    typedBuf.current = ''
    setDockDoc(null)
    // history back to a parent: select the folder we just left, like Backspace does
    if (panes?.[i]) {
      const dest = panes[i].hist[panes[i].hi + delta]
      selectAfterLoad.current[i] = dest ? childPathIn(dest, tabOf(panes[i])) : null
    }
    setPanes((p) => {
      if (!p) return p
      const s = p[i]
      const hi = s.hi + delta
      if (hi < 0 || hi >= s.hist.length) return p
      const curTabId = s.tabIds?.[s.ti] ?? ('t_' + s.ti)
      if (s.tabLocks[curTabId] && s.hist[hi] !== s.tabs[s.ti]) {
        const at =
          prefs.newTabPos === 'next' ? Math.min(s.tabs.length, Math.max(s.pinCount, s.ti + 1)) : s.tabs.length
        const tabs = [...s.tabs]
        const tabIds = ensureTabIds(s.tabs, s.tabIds)
        const newId = newTabId()
        tabs.splice(at, 0, s.hist[hi])
        tabIds.splice(at, 0, newId)
        return patch(p, i, {
          tabs,
          tabIds,
          ti: at,
          sel: [],
          hist: [s.hist[hi]],
          hi: 0,
          virtual: null,
          results: null,
          archive: null,
          archiveDir: ''
        })
      }
      return patch(p, i, {
        hi,
        tabs: s.tabs.map((t, j) => (j === s.ti ? s.hist[hi] : t)),
        sel: [],
        filter: '',
        virtual: null,
        results: null,
        archive: null,
        archiveDir: ''
      })
    })
  }

  const up = (i: number) => {
    const pane = panes?.[i]
    // an inline viewer/editor stands in front of its folder's list: «up» from a document means
    // leaving the document and showing the folder it lives in, with the file selected again — not
    // the folder above that one
    if (dockDoc && dockDoc.pane === i) {
      const file = dockDoc.path
      setDockDoc(null)
      const dir = dirOf(file)
      if (dir) locateInPane(i, dir, file)
      return
    }
    if (pane?.archive) {
      // Inside an archive the "parent" is the folder above the open one; at its root it is the
      // folder that holds the archive, not the folder above the tab.
      const inner = pane.archiveDir ?? ''
      if (inner) {
        const cut = inner.lastIndexOf('/')
        const parent = cut < 0 ? '' : inner.slice(0, cut)
        const from = pane.archive + '!' + inner
        if (parent) openArchiveDir(i, parent, from)
        else openArchiveDir(i, '', from)
        return
      }
      go(i, dirOf(pane.archive))
      return
    }
    const parent = pane?.listing?.parent
    if (parent) go(i, parent)
  }

  const runSel = async (i: number, kind: 'copy' | 'move' | 'trash' | 'delete', toQueue = false) => {
    if (!panes) return
    const me = panes[i]
    if (!me.sel.length) {
      setNote(t('چیزی انتخاب نشده'))
      return
    }
    if (me.archive) {
      const names = me.sel.map((p) => p.slice(me.archive!.length + 1))
      openExtract(i, undefined, { archive: me.archive, names, dest: tabOf(panes[1 - i]) })
      return
    }
    if (kind === 'copy' || kind === 'move') {
      const dest = tabOf(panes[1 - i])
      await api.jobs.start(kind, me.sel, dest, { ...transferOpts(), hold: toQueue })
      setNote(
        toQueue
          ? t('{n} مورد به صف اضافه شد — «شروع صف» را بزن', { n: fa(me.sel.length) })
          : t('{op} برای {n} مورد آغاز شد', { op: t(OP_LABEL[kind]), n: fa(me.sel.length) })
      )
      setPanes((p) => p && patch(p, i, { sel: [] }))
      return
    }
    // a remote delete is permanent whatever the trash preference says, so always ask there
    if (prefs.confirmDelete || me.sel.some(isRemotePath)) {
      setConfirmAsk({ kind, paths: me.sel })
      return
    }
    const res = await api.remove(me.sel, kind === 'delete')
    setNote(
      res.errors.length
        ? `${t(OP_LABEL[kind])}: ${fa(res.done)} انجام شد، ${fa(res.errors.length)} خطا — ${res.errors[0]}`
        : t('{op}: {n} مورد', { op: t(OP_LABEL[kind]), n: fa(res.done) })
    )
    setPanes((p) => p && patch(p, i, { sel: [] }))
    reloadAll()
  }

  const runRemove = async (kind: 'trash' | 'delete', paths: string[]) => {
    const res = await api.remove(paths, kind === 'delete')
    setNote(
      res.errors.length
        ? `${t(OP_LABEL[kind])}: ${fa(res.done)} انجام شد، ${fa(res.errors.length)} خطا — ${res.errors[0]}`
        : t('{op}: {n} مورد', { op: t(OP_LABEL[kind]), n: fa(res.done) })
    )
    setPanes((p) => p && p.map((x, j) => ({ ...x, sel: [] })))
    reloadAll()
  }

  const doUndo = async () => {
    const r = await api.undo.run()
    setNote(r.done ? `بازگردانی شد: ${r.label} (${fa(r.done)})` : t('چیزی برای بازگردانی نیست'))
    if (r.done) reloadAll()
  }

  const doRedo = async () => {
    const r = await api.undo.redo()
    setNote(r.done ? t('ازنو شد: {label} ({n})', { label: r.label, n: fa(r.done) }) : t('چیزی برای ازنو نیست'))
    if (r.done) reloadAll()
  }

  const computeSizes = async (i: number) => {
    if (!panes) return
    const me = panes[i]
    const targets = me.sel.length ? me.sel : [tabOf(me)]
    setNote(t('در حال محاسبهٔ اندازه…'))
    for (const t of targets) {
      const r = await api.size(t)
      setSizes((s) => ({ ...s, [t]: fmtSize(r.bytes, false) + (r.capped ? '…' : '') }))
    }
    setNote(t('اندازهٔ {n} مورد محاسبه شد', { n: fa(targets.length) }))
  }

  const applyTabName = () => {
    if (!tabPrompt) return
    const { pane, path, value } = tabPrompt
    setTabPrompt(null)
    setPanes((p) => {
      if (!p) return p
      const names = { ...p[pane].tabNames }
      if (value.trim()) names[path] = value.trim()
      else delete names[path]
      return patch(p, pane, { tabNames: names })
    })
  }

  const submitPrompt = async () => {
    if (!panes || !prompt) return
    const { kind, content, ext } = prompt
    const rawVal = prompt.value.trim()
    setPrompt(null)
    if (!rawVal) return
    const me = panes[active]
    if (kind === 'member') {
      const member = prompt.member
      if (!member) return
      const slash = member.name.lastIndexOf('/')
      const to = slash >= 0 ? `${member.name.slice(0, slash)}/${rawVal}` : rawVal
      void editArchiveMember(active, { op: 'rename', from: member.name, to })
      return
    }
    if (kind === 'rename' && !me.sel[0]) {
      setNote(t('چیزی انتخاب نشده'))
      return
    }
    let value = rawVal
    if (kind === 'createFile' && ext && !value.includes('.')) {
      value = `${value}${ext}`
    }
    const res =
      kind === 'mkdir'
        ? await api.mkdir(tabOf(me), value)
        : kind === 'createFile'
          ? await api.createFile(tabOf(me), value, content ?? '')
          : await api.renameMany([{ from: me.sel[0], to: joinPath(dirOf(me.sel[0]), value) }])
    const kindLabel =
      kind === 'mkdir' ? t('پوشهٔ نو') : kind === 'createFile' ? t('فایل نو') : t('تغییر نام')
    setNote(res.errors.length ? `خطا — ${res.errors[0]}` : `${kindLabel}: ${value}`)
    await load(active, tabOf(me))
    if (res.errors.length === 0 && (kind === 'createFile' || kind === 'mkdir')) {
      const createdPath = joinPath(tabOf(me), value)
      setPanes((p) => p && patch(p, active, { sel: [createdPath] }))
    }
  }

  /** Operations with no remote implementation answer with a note instead of an empty sheet. */
  const remoteGuard = (p?: string | null): boolean => {
    if (!isRemotePath(p ?? '')) return false
    setNote(t('این عملیات برای پوشهٔ دور پشتیبانی نمی‌شود'))
    return true
  }

  const openArchive = async (i: number, archive: string) => {
    if (!prefs.archiveEnabled) {
      setNote(t('موتور آرشیو خاموش است؛ از تنظیمات فعالش کن'))
      return
    }
    if (remoteGuard(archive)) return
    setPanes((p) => p && patch(p, i, { loading: true }))
    const r = await api.archive(archive)
    if (r.error) {
      setPanes((p) => p && patch(p, i, { loading: false }))
      setNote(r.error)
      return
    }
    // the archive's own name is already a breadcrumb: the chip only carries the state
    const label = `${t('{n} مورد در آرشیو', { n: fa(r.entries.length) })}${
      r.encrypted ? ` · ${t('رمزدار')}` : ''
    }`
    setPanes((p) =>
      p &&
      patch(p, i, {
        virtual: { kind: 'archive', label },
        results: r.entries,
        archive,
        archiveDir: '',
        sel: [],
        loading: false
      })
    )
    // archive members have no real path: the side preview and the image thumbs stay off here
    setPreviewOn(false)
    setPreviewPath(null)
    if (r.encrypted) setNote(t('این آرشیو رمز دارد؛ برای استخراج رمز لازم است'))
  }

  /**
   * Move between folders inside the open archive: the members list is flat, so the folder is a
   * filter over it (`archiveDir`), not a listing of its own. `select` restores the cursor on the
   * folder we just came out of, like `go` does for real folders.
   */
  const openArchiveDir = (i: number, inner: string, select?: string) => {
    setPanes((p) => {
      if (!p) return p
      const me = p[i]
      if (!me?.archive) return p
      const clean = inner.replace(/^\/+|\/+$/g, '')
      // the label stays as `openArchive` wrote it: the same archive, one folder deeper
      return patch(p, i, {
        archiveDir: clean,
        sel: select ? [select] : [],
        filter: '',
        error: '',
        loading: false
      })
    })
  }

  /**
   * Add, remove or rename a member inside the open zip. The archive is a different file afterwards,
   * so it is listed again and the pane lands back in the same folder it was showing.
   */
  const editArchiveMember = async (
    i: number,
    edit:
      | { op: 'add'; sources: string[] }
      | { op: 'remove'; names: string[] }
      | { op: 'rename'; from: string; to: string }
  ) => {
    const me = panes?.[i]
    const archive = me?.archive
    if (!archive || !prefs.archiveEnabled) return
    const inner = me.archiveDir ?? ''
    if (edit.op === 'add') {
      setNote(t('در حال افزودن به آرشیو…'))
    }
    const r = await api.archiveEdit({ ...edit, archive, dir: inner })
    if ('error' in r) {
      setNote(r.error)
      return
    }
    await openArchive(i, archive)
    if (inner) openArchiveDir(i, inner)
    setNote(t('آرشیو به‌روز شد ({n} مورد)', { n: fa(r.files) }))
  }

  /** Compress the selection into a zip; the dialog decides name, level and destination. */
  const openCompress = (i: number) => {
    if (!prefs.archiveEnabled) {
      setNote(t('موتور آرشیو خاموش است؛ از تنظیمات فعالش کن'))
      return
    }
    if (!panes) return
    const me = panes[i]
    if (me.archive) {
      setNote(t('داخل آرشیو نمی‌شود فشرده کرد؛ اول استخراجش کن'))
      return
    }
    if (remoteGuard(tabOf(me)) || me.sel.some((p) => remoteGuard(p))) return
    if (!me.sel.length) {
      setNote(t('چیزی انتخاب نشده'))
      return
    }
    const name =
      me.sel.length === 1 ? baseName(me.sel[0]).replace(/\.[^.]+$/, '') : baseName(tabOf(me))
    setArchiveResult('')
    setArchiveProgress(null)
    setArchiveJob({
      mode: 'compress',
      files: me.sel,
      path: '',
      name,
      here: tabOf(me),
      other: tabOf(panes[1 - i]),
      level: prefs.zipLevel,
      format: prefs.archiveFormat,
      encryption: prefs.archiveEncryption
    })
  }

  const openExtract = (
    i: number,
    path?: string,
    extra?: { names?: string[]; archive?: string; dest?: string }
  ) => {
    if (!prefs.archiveEnabled) {
      setNote(t('موتور آرشیو خاموش است؛ از تنظیمات فعالش کن'))
      return
    }
    if (!panes) return
    const p = extra?.archive ?? path ?? panes[i].sel[0]
    if (remoteGuard(p)) return
    if (!p || (!extra?.archive && !isArchiveName(baseName(p)))) {
      setNote(t('یک فایل فشرده انتخاب کن'))
      return
    }
    setArchiveResult('')
    setArchiveProgress(null)
    setArchiveJob({
      mode: 'extract',
      files: [],
      path: p,
      names: extra?.names ?? [],
      name: baseName(p),
      here: tabOf(panes[i]),
      other: tabOf(panes[1 - i]),
      dest: extra?.dest ?? tabOf(panes[i]),
      level: 0,
      encryption: prefs.archiveEncryption,
      conflict: prefs.archiveConflict,
      subfolder: prefs.archiveSubfolder,
      symlinks: prefs.archiveSymlinks
    })
  }

  /**
   * Right-click extraction, no dialog: the menu names the layout, so this must not ask again.
   * `smart` lets the archive roots decide (one root = here, several = a folder named after it);
   * otherwise a folder is always made.
   */
  const extractNow = async (i: number, archive: string, smart: boolean) => {
    if (!panes || archiveBusy) return
    // an archive browsed inside the pane has a `zip!inner` pseudo-path, not a file to open
    if (panes[i].archive) return
    if (!prefs.archiveEnabled) {
      setNote(t('موتور آرشیو خاموش است؛ از تنظیمات فعالش کن'))
      return
    }
    if (remoteGuard(archive)) return
    const dest = tabOf(panes[i])
    const opId = archiveOpId()
    archiveOpRef.current = opId
    setArchiveProgress(null)
    setArchiveBusy(true)
    setNote(t('در حال استخراج…'))
    try {
      const r = await api.extract({
        archive,
        dest,
        names: [],
        conflict: prefs.archiveConflict,
        subfolder: !smart,
        smart,
        symlinks: prefs.archiveSymlinks,
        opId
      })
      if (r.errors.length) {
        setNote(`${t('{n} خطا', { n: fa(r.errors.length) })} — ${r.errors[0]}`)
      } else {
        const skipped = r.skipped ? ` · ${t('{n} رد شد', { n: fa(r.skipped) })}` : ''
        setNote(`${t('استخراج انجام شد')}: ${t('{n} فایل', { n: fa(r.done) })}${skipped}`)
      }
    } finally {
      archiveOpRef.current = null
      setArchiveBusy(false)
      setArchiveProgress(null)
    }
    await load(i, dest)
  }

  const runArchive = async (opts: ArchiveRunOpts) => {
    if (!archiveJob || !panes) return
    const opId = archiveOpId()
    archiveOpRef.current = opId
    setArchiveProgress(null)
    setArchiveBusy(true)
    if (archiveJob.mode === 'compress') {
      updatePrefs({
        archiveFormat: opts.format,
        archiveEncryption: opts.encryption,
        zipLevel: Math.min(9, Math.max(0, Math.round(opts.level)))
      })
    } else {
      updatePrefs({
        archiveConflict: opts.conflict,
        archiveSubfolder: opts.subfolder,
        archiveSymlinks: opts.symlinks
      })
    }
    try {
      if (archiveJob.mode === 'compress') {
        setNote(t('در حال ساخت آرشیو…'))
        const r = await api.createArchive({
          dir: opts.dest,
          name: opts.name,
          sources: archiveJob.files,
          format: opts.format,
          level: opts.level,
          method: opts.level === 0 ? 'store' : 'auto',
          password: opts.password || undefined,
          encryption: opts.encryption,
          comment: opts.comment || undefined,
          opId
        })
        setArchiveResult(
          'error' in r
            ? `${t('آرشیو ساخته نشد')} — ${r.error}`
            : `${baseName(r.path)} · ${t('{n} فایل', { n: fa(r.files) })} · ${fmtSize(r.bytes, false, prefs.sizeFormat)}`
        )
        if (!('error' in r)) {
          setNote(`${t('آرشیو ساخته شد')}: ${baseName(r.path)}`)
          setArchiveJob(null)
        }
      } else {
        setNote(t('در حال استخراج…'))
        const r = await api.extract({
          archive: archiveJob.path,
          dest: opts.dest,
          names: archiveJob.names ?? [],
          password: opts.password || undefined,
          conflict: opts.conflict,
          subfolder: opts.subfolder,
          symlinks: opts.symlinks,
          opId
        })
        const skipped = r.skipped ? ` · ${t('{n} رد شد', { n: fa(r.skipped) })}` : ''
        setArchiveResult(
          r.errors.length
            ? `${t('{n} فایل', { n: fa(r.done) })}${skipped} · ${t('{n} خطا', { n: fa(r.errors.length) })} — ${r.errors[0]}`
            : `${t('{n} فایل', { n: fa(r.done) })}${skipped} ${getLang() === 'fa' ? '←' : '→'} ${baseName(opts.dest)}`
        )
        if (!r.errors.length) setNote(`${t('استخراج انجام شد')}: ${t('{n} فایل', { n: fa(r.done) })}`)
      }
    } finally {
      archiveOpRef.current = null
      setArchiveBusy(false)
      setArchiveProgress(null)
    }
    await Promise.all([load(0, tabOf(panes[0])), load(1, tabOf(panes[1]))])
  }

  const verifyArchiveJob = async (password: string) => {
    if (!archiveJob) return
    setArchiveResult(t('در حال بررسی آرشیو…'))
    const r = await api.verifyArchive({
      archive: archiveJob.path,
      password: password || undefined,
      names: archiveJob.names ?? []
    })
    setArchiveResult(
      r.errors.length
        ? `${t('{n} خطا', { n: fa(r.errors.length) })} — ${r.errors[0]}`
        : `${t('آرشیو سالم است')} · ${t('{n} فایل', { n: fa(r.checked) })}`
    )
  }

  const cancelArchive = () => {
    const id = archiveOpRef.current
    if (id) void api.cancelArchive(id)
  }

  /**
   * A document in the pane itself (the inline-viewers preference): the file list of that pane is
   * replaced by the viewer/editor and its back button returns to the list untouched.
   */
  const openDock = (kind: DockKind, p: string, pane = active, images?: Entry[]) => {
    setDockDoc({ kind, path: p, pane, ...(images ? { images } : {}) })
    setGallery(null)
    setEditor(null)
    setEditorMax(false)
    setPreviewOn(false)
    setPreviewPath(null)
    // the sidebar's «Recents» list: newest first, one entry per file, kept across restarts
    if (prefs.inlineViewers && p) {
      const rest = prefs.recentInline.filter((r) => r.path !== p)
      updatePrefs({ recentInline: [{ path: p, kind }, ...rest].slice(0, 50) })
    }
  }

  /** Sidebar «Recents»: reopen the file inline, inside the active pane at its own folder. */
  const openRecentInline = async (rec: RecentFile) => {
    const dir = dirOf(rec.path)
    if (!dir) return
    const pane = active
    if (rec.kind === 'gallery') {
      go(pane, dir)
      const listing = await api.list(dir, hidden, false, undefined).catch(() => null)
      const images = (listing?.entries ?? []).filter((e) => !e.dir && isImage(e.ext))
      const found = images.find((x) => isSamePath(x.path, rec.path))
      if (!found) {
        setNote(t('این فایل دیگر در پوشه‌اش نیست'))
        return
      }
      setDockDoc({ kind: 'gallery', path: found.path, pane, images })
      return
    }
    go(pane, dir)
    openDock(rec.kind, rec.path, pane)
  }

  /** The editor and the gallery are both full-window modes: entering one leaves the other. */
  const openEditor = (p: string) => {
    setGallery(null)
    if (prefs.inlineViewers) {
      openDock('text', p)
      return
    }
    setEditor(p)
  }

  /**
   * A member of the open archive has no path of its own — the pane is a virtual listing. Opening
   * one unpacks just that file into the archive cache and shows the real file in the viewer that
   * suits it; the pane itself stays inside the archive. Thumbnails and the side preview are off
   * inside an archive, so this is the one way to look at a member.
   */
  const openExtractedFile = (p: string, ext: string): void => {
    if (isImage(ext)) void api.app.openViewer('gallery', p)
    else if (isVideo(ext)) void api.app.openViewer('video', p)
    else if (isAudioFile(p)) void (prefs.musicPlayer ? api.app.openViewer('music', p) : api.open(p))
    else if (ext === 'pdf' && prefs.pdfEditor) void api.app.openViewer('pdf', p)
    else if (
      enabledOfficeKind(ext, {
        office: prefs.officeEditor,
        odf: prefs.odfEditor,
        csv: prefs.csvEditor
      })
    )
      void api.app.openViewer('office', p)
    else if (prefs.codeEditor && opensInCode({ dir: false, name: baseName(p) }))
      void api.app.openViewer('code', p)
    else if (prefs.epubReader && isEpubName(baseName(p))) void api.app.openViewer('epub', p)
    else if (opensInEditor({ dir: false, ext })) void api.app.openViewer('editor', p)
    else void api.open(p)
    setNote(t('فایل فقط برای نمایش استخراج شد؛ تغییراتش در آرشیو ذخیره نمی‌شود'))
  }

  /** Unpack one archive member, then hand it to the matching viewer. */
  const lastArchiveOpen = useRef<{ path: string; at: number } | null>(null)
  const openArchiveMember = async (i: number, e: Entry): Promise<void> => {
    const me = panes?.[i]
    if (!me?.archive) return
    // a plain click and the double-click that follows it are one intent: do not spawn two windows
    const now = Date.now()
    if (lastArchiveOpen.current?.path === e.path && now - lastArchiveOpen.current.at < 800) return
    lastArchiveOpen.current = { path: e.path, at: now }
    const name = e.path.startsWith(me.archive + '!') ? e.path.slice(me.archive.length + 1) : e.name
    setNote(t('در حال استخراج…'))
    const r = await api.archiveExtractOne(me.archive, name)
    if ('error' in r) {
      setNote(r.error)
      return
    }
    openExtractedFile(r.path, (e.ext || '').toLowerCase())
  }

  /** A playlist file with the music module on: read it, fill the panel and play. */
  const openPlaylistFile = async (path: string, pane?: number) => {
    const r = await api.readText(path)
    if ('error' in r) {
      setNote(r.error)
      return
    }
    const tracks = parsePlaylist(r.text, dirOf(path))
    if (!tracks.length) {
      setNote(t('در این پلی‌لیست قطعهٔ محلی نبود'))
      return
    }
    openMusicPlaylist(tracks)
    // the playlist is a request to see the player itself: inline it replaces the clicked pane's
    // list, otherwise the standalone window shows the same state
    const me = pane === undefined ? undefined : panes?.[pane]
    if (prefs.inlineViewers && pane !== undefined && me && !me.archive && !me.virtual) {
      openDock('music', path, pane)
    } else {
      void api.app.openViewer('music', path)
    }
    setNote(t('{n} قطعه از پلی‌لیست بارگذاری شد', { n: fa(tracks.length) }))
  }

  /** F4 and the context menu: images belong in the gallery, everything else in the editor. */
  const editOrGallery = (i: number, p: string) => {
    const e = entryOf(i, p)
    if (!e || e.dir) {
      setNote(t('چیزی انتخاب نشده'))
      return
    }
    if (panes?.[i].archive) {
      void openArchiveMember(i, e)
      return
    }
    if (isImage(e.ext)) openGallery(i, p)
    else if (isVideo(e.ext)) openPreview(p)
    else if (opensInHuge(e, isRemotePath(e.path))) {
      if (prefs.inlineViewers) openDock('huge', p, i)
      else void api.app.openViewer('huge', e.path)
    } else openEditor(p)
  }

  /**
   * With the editor docked, changing the file in the browsing pane means «show this one»: the
   * Editor saves its old buffer on the path change and loads the new file in place.
   */
  const followEditor = (i: number, paths: string[]) => {
    if (!editor || editorMax || paths.length !== 1) return
    // an archive member has no real path to hand the editor; opening it unpacks a copy instead
    if (panes?.[i].archive) return
    const target = paths[0]
    if (!target || target === editor) return
    const e = entryOf(i, target)
    if (e && opensInHuge(e, isRemotePath(e.path))) return
    if (e && opensInEditor(e)) openEditor(target)
  }

  /** The global side preview (works in single and dual layout). */
  const openPreview = (p: string) => {
    // the side preview cannot read a member that only exists inside a ZIP: unpack and show it
    const me = panes?.[active]
    const member = me?.archive ? entryOf(active, p) : undefined
    if (me?.archive && member && !member.dir) {
      void openArchiveMember(active, member)
      return
    }
    setDockDoc(null)
    setPreviewPath(p)
    setPreviewOn(true)
  }

  /** Open a file with the user's per-extension app, else the OS default. */
  const openExternal = (p: string): void => {
    const ext = p.includes('.') ? (p.split('.').pop() ?? '').toLowerCase() : ''
    const app = ext ? prefs.defaultApps[ext] : undefined
    const fallback = (): void => {
      void api.open(p).then((r) => {
        if ('error' in r) {
          setNote(t('برنامهٔ پیش‌فرض این فایل را باز نکرد'))
          setOpenWith(p)
        }
      })
    }
    if (!app) {
      fallback()
      return
    }
    void api.apps.launch(app.id, p).then((r) => {
      if ('error' in r) fallback()
    })
  }

  const openEntry = (i: number, p: string) => {
    const me = panes?.[i]
    const e =
      // an archive listing synthesises folder rows, so the visible list is the first place to look
      (me ? paneEntries(me).find((x) => x.path === p) : undefined) ??
      me?.listing?.entries.find((x) => x.path === p) ??
      me?.results?.find((x) => x.path === p)
    if (!e) return
    if (e.dir) {
      // inside an archive a folder is a narrower view of the same flat member list, never a load
      if (me?.archive && p.startsWith(me.archive + '!')) openArchiveDir(i, p.slice(me.archive.length + 1))
      else go(i, e.path)
      return
    }
    // an archive member only exists inside the ZIP: unpack just this one and show the real file
    if (me?.archive) {
      void openArchiveMember(i, e)
      return
    }
    // a text/log file past the editor's 8 MB ceiling opens in the streaming large-file viewer,
    // in the pane itself when inline viewers are on
    if (!prefs.defaultApps[e.ext || ''] && opensInHuge(e, isRemotePath(e.path))) {
      if (prefs.inlineViewers) openDock('huge', e.path, i)
      else void api.app.openViewer('huge', e.path)
      return
    }
    // the optional PDF editor: its own window, or the pane itself when viewers are inline
    if ((e.ext || '').toLowerCase() === 'pdf') {
      if (prefs.inlineViewers) {
        // without the editor module the built-in read-only PDF view is still a viewer
        if (prefs.pdfEditor) openDock('pdf', e.path, i)
        else openDock('media', e.path, i)
        return
      }
      if (prefs.pdfEditor) {
        void api.app.openViewer('pdf', e.path)
        return
      }
    }
    // the optional office/ODF/CSV modules: open in their own window, saved back into the same file
    if (
      !panes?.[i].archive &&
      !isRemotePath(e.path) &&
      enabledOfficeKind(e.ext || '', {
        office: prefs.officeEditor,
        odf: prefs.odfEditor,
        csv: prefs.csvEditor
      })
    ) {
      if (prefs.inlineViewers) openDock('office', e.path, i)
      else void api.app.openViewer('office', e.path)
      return
    }
    // the optional Monaco editor: programming files get their own window as well (remote paths
    // included, since the text IPC already reads and writes them; an archive member cannot)
    if (prefs.codeEditor && !panes?.[i].archive && opensInCode(e)) {
      if (prefs.inlineViewers) openDock('code', e.path, i)
      else void api.app.openViewer('code', e.path)
      return
    }
    // the optional EPUB reader: bytes are read in main, so an archive member cannot be one
    if (prefs.epubReader && !panes?.[i].archive && isEpubName(e.name)) {
      if (prefs.inlineViewers) openDock('epub', e.path, i)
      else void api.app.openViewer('epub', e.path)
      return
    }
    // inline mode is also an «open» mode: a text/markdown file goes to the built-in editor in
    // the pane even when the double-click preference is «run» or «preview»
    if (prefs.inlineViewers && !panes?.[i].archive && opensInEditor(e)) {
      openEditor(e.path)
      return
    }
    // thumbnail („gallery") view opens the viewer/editor in its own window, so the file manager
    // stays visible behind it; the list keeps the inline editor and the in-window gallery
    if (viewOf(i) === 'grid' && isImage(e.ext)) {
      // «open in this window» also owns the thumbnail view: the full-window gallery is in this
      // window, the standalone one is not
      if (prefs.inlineViewers) openGallery(i, e.path)
      else void api.app.openViewer('gallery', e.path)
      return
    }
    if (viewOf(i) === 'grid' && opensInEditor(e)) {
      if (prefs.inlineViewers) openEditor(e.path)
      else void api.app.openViewer('editor', e.path)
      return
    }
    // inline viewers keep audio and video in the pane. Audio goes to the player (playlist + cover)
    // when the music module is on; a bare <audio> element is the fallback, not the default.
    if (
      prefs.inlineViewers &&
      !panes?.[i].archive &&
      !panes?.[i].virtual &&
      (isAudioFile(e.path) || isVideo(e.ext))
    ) {
      if (isAudioFile(e.path) && prefs.musicPlayer) {
        openMusicPlaylist([e.path]) // the clicked track becomes the thing that plays
        openDock('music', e.path, i)
      } else {
        openDock('media', e.path, i)
      }
      return
    }
    // with the player on, a media double-click belongs to the player window, never to the preview
    if (prefs.musicPlayer && !panes?.[i].archive && !panes?.[i].virtual) {
      // the player window replaces the side preview; an already-open panel must not keep the video
      setPreviewOn(false)
      setPreviewPath(null)
      if (isPlaylistName(e.name)) {
        void openPlaylistFile(e.path, i)
        return
      }
      if (isAudioFile(e.path)) {
        openMusicPlaylist([e.path]) // the clicked track becomes the thing that plays
        void api.app.openViewer('music', e.path)
        return
      }
      if (isVideo(e.ext)) {
        void api.app.openViewer('video', e.path)
        return
      }
    }
    const action = openAction(e, prefs.doubleClick, {
      hasDefaultApp: !!prefs.defaultApps[e.ext],
      virtual: !!panes?.[i].archive,
      playlist: prefs.musicPlayer,
      archive: prefs.archiveEnabled,
      archiveZipMaxMB: prefs.archiveZipMaxMB
    })
    if (action === 'navigate') go(i, e.path)
    else if (action === 'archive') void openArchive(i, e.path)
    else if (action === 'preview') openPreview(e.path)
    else if (action === 'gallery') openGallery(i, e.path)
    else if (action === 'editorWindow') {
      // its own window, like the «Open in a new window» row: the panel must not keep the file too
      setPreviewOn(false)
      setPreviewPath(null)
      if (prefs.inlineViewers) openEditor(e.path)
      else void api.app.openViewer('editor', e.path)
    }
    else if (action === 'playlist') void openPlaylistFile(e.path, i)
    else openExternal(e.path)
  }

  /** Multi-selection «Open»: every folder earns a tab, every file goes to its default app. */
  const openMany = (i: number, paths: string[]): void => {
    // inside an archive one window per member would be noise; open the first file only
    if (panes?.[i].archive) {
      const first = paths.map((p) => entryOf(i, p)).find((e) => e && !e.dir)
      if (first) void openArchiveMember(i, first)
      return
    }
    let opened = 0
    for (const p of paths) {
      const e = entryOf(i, p)
      if (!e) continue
      opened++
      if (e.dir) addTab(i, e.path)
      else openExternal(e.path)
    }
    if (opened) setNote(t('{n} مورد باز شد', { n: fa(opened) }))
  }

  const loadRef = useRef(load)
  loadRef.current = load
  const panesRef = useRef(panes)
  panesRef.current = panes

  // Only the folders on screen are watched. Navigating swaps the watch set, so a big tree is never
  // watched wholesale; nothing polls.
  const watchKey = panes
    ? panes.map((p) => (p.archive || p.virtual ? '' : p.tabs[p.ti])).join('\u0000')
    : ''
  useEffect(() => {
    const dirs = panes
      ? panes
          .filter((p) => !p.archive && !p.virtual)
          .map((p) => p.tabs[p.ti])
          .filter((p) => !isRemotePath(p))
      : []
    void api.watchDirs(dirs).catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchKey])

  // a change on disk reloads the pane showing that folder, quietly: same listing, fresh names,
  // sizes and mtimes (which in turn re-versions the thumbnails)
  useEffect(
    () =>
      api.onFsChange((dir) => {
        const cur = panesRef.current
        if (!cur) return
        cur.forEach((p, i) => {
          if (!p.archive && !p.virtual && p.tabs[p.ti] === dir) void loadRef.current(i, dir, true)
        })
      }),
    []
  )

  /** A starred folder is the selected one when a single folder is selected, else the open folder. */
  const bookmarkTarget = (i: number): string => {
    const me = panes?.[i]
    if (!me) return ''
    const source = paneEntries(me)
    const picked = me.sel
      .map((p) => source.find((e) => e.path === p))
      .find((e) => e?.dir)
    return picked?.path ?? tabOf(me)
  }

  const markLabel = (path: string): string => markNames[path] || baseName(path)
  /** An empty title clears the custom name and falls back to the folder's own name. */
  const renameMark = (path: string, title: string | null): void => {
    setMarkNames((names) => {
      const next = { ...names }
      const clean = title?.trim().slice(0, 80) ?? ''
      if (clean) next[path] = clean
      else delete next[path]
      return next
    })
  }
  const toggleMark = (i: number, path?: string) => {
    const target = path ?? bookmarkTarget(i)
    if (!target) return
    setMarks((m) => (m.includes(target) ? m.filter((x) => x !== target) : [...m, target]))
  }

  /** A folder dropped on the sidebar becomes a bookmark; a plain file is refused with a note. */
  const addMarks = async (paths: string[]) => {
    dragLog(`addMarks '${paths.join(',')}'`)
    const isDir = new Map<string, boolean>()
    for (const pane of panes ?? []) {
      for (const e of pane.listing?.entries ?? []) isDir.set(e.path, e.dir)
      for (const e of pane.results ?? []) isDir.set(e.path, e.dir)
    }
    // a folder dragged from the Places tree itself or a symlink might not be known as a dir, so ask the disk
    await Promise.all(
      paths.map(async (p) => {
        if (isDir.get(p) !== true) {
          const r = await api.properties(p).catch(() => null)
          if (r && !('error' in r) && r.dir) isDir.set(p, true)
        }
      })
    )
    const dirs = paths.filter((p) => isDir.get(p) === true)
    dragLog(`addMarks dirs='${dirs.join(',')}'`)
    if (!dirs.length) {
      setNote(t('فقط پوشه نشان می‌شود'))
      return
    }
    const added = dirs.filter((d) => !marks.includes(d))
    if (!added.length) {
      setNote(t('این پوشه از قبل نشان شده است'))
      return
    }
    setMarks((m) => [...m, ...added.filter((d) => !m.includes(d))])
    setNote(t('{n} پوشه نشان شد', { n: fa(added.length) }))
    if (prefs.sidebarCollapsed?.includes('bookmarks')) {
      updatePrefs({ sidebarCollapsed: prefs.sidebarCollapsed.filter((x) => x !== 'bookmarks') })
    }
  }

  const setVirtual = (i: number, kind: 'flat' | 'search' | 'dupes', label: string, results: Entry[]) =>
    setPanes((p) => p && patch(p, i, { virtual: { kind, label }, results, sel: [], loading: false }))

  const runFlat = async (i: number) => {
    if (!panes || remoteGuard(tabOf(panes[i]))) return
    setPanes((p) => p && patch(p, i, { loading: true }))
    const r = await api.walk(tabOf(panes[i]), { limit: 5000 })
    const entries = r.entries.filter((e) => !isIgnoredName(e.name, prefs.ignoreFiles))
    setVirtual(i, 'flat', `نمای تخت · ${fa(entries.length)}${r.capped ? '+' : ''}`, entries)
  }

  const runSearch = async (i: number, q: SearchQuery) => {
    if (!panes) return
    setPanes((p) => p && patch(p, i, { loading: true }))
    setNote(t('در حال جست‌وجو…'))
    try {
      const r = await api.walk(tabOf(panes[i]), {
        query: q.query,
        content: q.content,
        regex: q.regex,
        limit: 5000,
        // without a budget and the ignore list, searching a home folder walked node_modules for minutes
        exclude: prefs.showHidden ? prefs.searchExclude : [...prefs.searchExclude, '.*'],
        budgetMs: 2500
      })
      const found = r.entries.filter((e) => !isIgnoredName(e.name, prefs.ignoreFiles))
      setVirtual(i, 'search', `جست‌وجو · ${fa(found.length)}${r.capped ? '+' : ''}`, found)
      setNote(
        r.capped
          ? t('جست‌وجو به سقف زمان رسید؛ نتیجه‌های نزدیک‌تر اول آمده‌اند')
          : t('{n} نتیجه', { n: fa(found.length) })
      )
    } catch {
      setPanes((p) => p && patch(p, i, { loading: false }))
      setNote(t('جست‌وجو انجام نشد'))
    }
  }

  const runDupes = async (i: number) => {
    if (!panes || remoteGuard(tabOf(panes[i]))) return
    setPanes((p) => p && patch(p, i, { loading: true }))
    setNote(t('در حال محاسبهٔ hash…'))
    const r = await api.dupes(tabOf(panes[i]))
    const groups = new Set(r.entries.map((e) => e.group)).size
    setVirtual(i, 'dupes', `تکراری‌ها · ${fa(groups)} گروه`, r.entries)
    setNote(r.entries.length ? `${fa(r.entries.length)} فایل تکراری در ${fa(groups)} گروه` : t('فایل تکراری پیدا نشد'))
  }

  /**
   * Colour/icon belong to the folders the user selected, never to the folder they
   * happen to be standing in. `path` is the row the context menu was opened on.
   */
  const openFolderLook = async (i: number, path?: string) => {
    if (!panes) return
    if (remoteGuard(path) || remoteGuard(tabOf(panes[i]))) return
    const me = panes[i]
    const source = me.virtual && me.results ? me.results : (me.listing?.entries ?? [])
    const dirs = path
      ? [path]
      : me.sel.filter((p) => source.find((e) => e.path === p)?.dir)
    if (!dirs.length) {
      setNote(t('اول پوشه‌ای را انتخاب کن'))
      return
    }
    const meta = await api.getMeta(dirs[0])
    setFolderLook({
      dirs,
      name: dirs.length > 1 ? t('{n} پوشه', { n: fa(dirs.length) }) : baseName(dirs[0]),
      meta
    })
  }

  /** The blank-area menu means the folder that is open right now. */
  const openFolderLookAt = async (dirs: string[]) => {
    const list = dirs.filter((d) => !!d)
    if (!list.length) return
    if (remoteGuard(list[0])) return
    const meta = await api.getMeta(list[0])
    setFolderLook({
      dirs: list,
      name: list.length === 1 ? baseName(list[0]) : t('{n} پوشه', { n: fa(list.length) }),
      meta
    })
  }

  const saveFolderLook = async (patch: FolderMeta) => {
    if (!folderLook) return
    const metas = await Promise.all(folderLook.dirs.map((d) => api.setMeta(d, patch)))
    setFolderLook({ ...folderLook, meta: metas[0] ?? null })
    setTabIconTick((n) => n + 1)
    reloadAll()
  }

  const entryOf = (i: number, path: string | null) => {
    const me = panes?.[i]
    if (!me || !path) return undefined
    // the visible list first: folders inside an archive only exist there (they are synthesised)
    return (
      paneEntries(me).find((e) => e.path === path) ??
      me.results?.find((e) => e.path === path) ??
      me.listing?.entries.find((e) => e.path === path)
    )
  }

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setNote(t('در حافظه کپی شد'))
    } catch {
      setNote(text)
    }
  }

  const shaOf = async (paths: string[]) => {
    if (!paths.length) return
    setNote(t('محاسبهٔ SHA-256…'))
    const r = await api.hash(paths, 'sha256')
    const ok = r.filter((x) => x.hash)
    if (!ok.length) {
      setNote(t('hash محاسبه نشد'))
      return
    }
    setNote(
      paths.length === 1
        ? `SHA-256: ${ok[0].hash!.slice(0, 24)}…`
        : `${fa(ok.length)} فایل hash شد`
    )
    await copyText(
      paths.length === 1 ? ok[0].hash! : ok.map((x) => `${x.hash}  ${baseName(x.path)}`).join('\n')
    )
  }

  const dropInternal = async (paths: string[], dest: string, copy: boolean) => {
    if (!paths.length) return
    // A folder cannot land inside itself, and moving items into the folder they already sit in is
    // a no-op; both would queue a job that only fails after the bar had drawn progress for it.
    if (dropIsRefused(paths, dest)) {
      setNote(t('پوشه یا فایل را نمی‌شود داخل خودش منتقل کرد'))
      return
    }
    // in place: a move is a no-op, but Explorer-style copy-in-place must still duplicate
    if (!copy && paths.every((p) => isSamePath(dirOf(p), dest))) {
      setNote(t('همین‌جاست — چیزی برای جابه‌جایی نیست'))
      return
    }
    dragLog(`job ${copy ? 'copy' : 'move'} ${paths.length} -> ${dest}`)
    await api.jobs.start(copy ? 'copy' : 'move', paths, dest, transferOpts())
    setNote(
      t('{op} {n} مورد به {dest}', {
        op: copy ? t('کپی') : t('انتقال'),
        n: fa(paths.length),
        dest: baseName(dest)
      })
    )
  }

  const dropFiles = async (files: File[], dest: string, copy: boolean) => {
    const paths = files.map((f) => api.pathForFile(f)).filter((p) => typeof p === 'string' && p)
    if (!paths.length) {
      const mine = lastDragPaths().length ? lastDragPaths() : dragOutPaths()
      if (mine.length) {
        clearDragPaths()
        releaseDragOut()
        await dropInternal(mine, dest, copy)
      }
      return
    }
    // a native drag of our own rows comes back as `Files`: treat it as the internal move/copy
    // it was, not as a foreign copy
    const mine = lastDragPaths().length ? lastDragPaths() : dragOutPaths()
    const internal = mine.length > 0 && paths.every((p) => mine.includes(p))
    dragLog(`files drop n=${paths.length} mine=${mine.length} internal=${internal}`)
    clearDragPaths()
    releaseDragOut()
    if (internal) {
      await dropInternal(paths, dest, copy)
      return
    }
    await api.jobs.start('copy', paths, dest, transferOpts())
    setNote(t('کپی {n} مورد از بیرون', { n: fa(paths.length) }))
  }

  const togglePreview = () => {
    if (previewOn) {
      setPreviewOn(false)
      return
    }
    const me = panes?.[active]
    // inside an archive the side panel stays off: «preview» means unpack this member and show it
    if (me?.archive) {
      const e = entryOf(active, me.sel[0] ?? null)
      if (e && !e.dir) void openArchiveMember(active, e)
      else setNote(t('یک فایل داخل آرشیو انتخاب کن'))
      return
    }
    // F3 always shows the *current* selection; a path left over from a previous preview is stale.
    setPreviewPath(panes?.[active]?.sel[0] ?? null)
    setPreviewOn(true)
  }

  const reopenStack = useRef<{ pane: number; path: string }[]>([])

  const addTab = (i: number, dir: string, opts: { pinned?: boolean } = {}) => {
    setDockDoc(null)
    return setPanes((p) => {
      if (!p) return p
      const s = p[i]
      const tabs = [...s.tabs]
      const tabIds = ensureTabIds(s.tabs, s.tabIds)
      const newId = newTabId()
      let at = tabs.length
      if (opts.pinned) at = s.pinCount
      else if (prefs.newTabPos === 'next') at = Math.max(s.pinCount, Math.min(s.ti + 1, tabs.length))
      tabs.splice(at, 0, dir)
      tabIds.splice(at, 0, newId)
      return patch(p, i, {
        tabs,
        tabIds,
        ti: at,
        pinCount: s.pinCount + (opts.pinned ? 1 : 0),
        sel: [],
        virtual: null,
        results: null,
        archive: null,
        archiveDir: '',
        preview: null
      })
    })
  }

  /** Ctrl/Cmd+W, the close button of a tab and the command all end here: the last tab takes the
   *  window with it, which is what every desktop expects from the shortcut. */
  const closeTabOrWindow = (i = active) => {
    const s = panes?.[i]
    if (!s) return
    if (s.tabs.length > 1) closeTab(i, s.ti)
    else void api.window.close()
  }

  const closeTab = (i: number, idx: number) => {
    const s = panes?.[i]
    if (!s) return
    const curIds = ensureTabIds(s.tabs, s.tabIds)
    if (idx < 0 || idx >= s.tabs.length) return
    if (idx < s.pinCount) {
      setNote(t('تب سنجاق‌شده بسته نمی‌شود'))
      return
    }
    const tabId = curIds[idx]
    if (s.tabLocks[tabId]) {
      setNote(t('تب قفل شده بسته نمی‌شود'))
      return
    }
    if (s.tabs.length <= 1) return
    if (dockDoc?.pane === i && s.ti === idx) setDockDoc(null)
    reopenStack.current.push({ pane: i, path: s.tabs[idx] })
    setPanes((p) => {
      if (!p) return p
      const cur = p[i]
      const ids = ensureTabIds(cur.tabs, cur.tabIds)
      const removingId = ids[idx]
      const tabs = cur.tabs.filter((_, j) => j !== idx)
      const tabIds = ids.filter((_, j) => j !== idx)
      const locks = { ...cur.tabLocks }
      delete locks[removingId]
      const nextTi = cur.ti > idx ? cur.ti - 1 : Math.min(cur.ti, tabs.length - 1)
      return patch(p, i, { tabs, tabIds, tabLocks: locks, ti: Math.max(0, nextTi), sel: [] })
    })
  }

  const closeTabs = (i: number, idx: number, mode: 'others' | 'right') => {
    const s = panes?.[i]
    if (!s) return
    setPanes((p) => {
      if (!p) return p
      const cur = p[i]
      const ids = ensureTabIds(cur.tabs, cur.tabIds)
      const keepIndices: number[] = []
      cur.tabs.forEach((_, j) => {
        if (j < cur.pinCount) {
          keepIndices.push(j)
          return
        }
        const jId = ids[j]
        if (cur.tabLocks[jId]) {
          keepIndices.push(j)
          return
        }
        if (mode === 'others' ? j === idx : j <= idx) {
          keepIndices.push(j)
        }
      })
      const tabs = keepIndices.map((j) => cur.tabs[j])
      const tabIds = keepIndices.map((j) => ids[j])
      const locks: Record<string, boolean> = {}
      tabIds.forEach((id) => {
        if (cur.tabLocks[id]) locks[id] = true
      })
      const activePath = cur.tabs[cur.ti]
      const activeId = ids[cur.ti]
      const tiById = tabIds.indexOf(activeId)
      const ti = tiById >= 0 ? tiById : Math.max(0, tabs.indexOf(activePath))
      return patch(p, i, {
        tabs,
        tabIds,
        tabLocks: locks,
        ti: Math.min(ti, tabs.length - 1),
        sel: [],
        pinCount: Math.min(cur.pinCount, tabs.length)
      })
    })
  }

  const togglePin = (i: number, idx: number) =>
    setPanes((p) => {
      if (!p) return p
      const s = p[i]
      const tabs = [...s.tabs]
      const tabIds = ensureTabIds(s.tabs, s.tabIds)
      const [path] = tabs.splice(idx, 1)
      const [id] = tabIds.splice(idx, 1)
      if (idx < s.pinCount) {
        const at = Math.max(0, s.pinCount - 1)
        tabs.splice(at, 0, path)
        tabIds.splice(at, 0, id)
        return patch(p, i, { tabs, tabIds, pinCount: s.pinCount - 1, ti: at })
      }
      tabs.splice(s.pinCount, 0, path)
      tabIds.splice(s.pinCount, 0, id)
      return patch(p, i, { tabs, tabIds, pinCount: s.pinCount + 1, ti: s.pinCount })
    })

  const moveTab = (i: number, from: number, to: number) =>
    setPanes((p) => {
      if (!p) return p
      const s = p[i]
      if (from === to || from < 0 || to < 0 || from >= s.tabs.length || to >= s.tabs.length) return p
      // a pinned tab stays in the pinned region and vice versa
      if (from < s.pinCount !== to < s.pinCount) return p
      const tabs = [...s.tabs]
      const tabIds = ensureTabIds(s.tabs, s.tabIds)
      const [moved] = tabs.splice(from, 1)
      const [movedId] = tabIds.splice(from, 1)
      tabs.splice(to, 0, moved)
      tabIds.splice(to, 0, movedId)
      return patch(p, i, { tabs, tabIds, ti: s.ti === from ? to : s.ti })
    })

  const reopenTab = () => {
    const last = reopenStack.current.pop()
    if (!last) {
      setNote(t('تب بسته‌شده‌ای نیست'))
      return
    }
    addTab(last.pane, last.path)
  }

  const jumpTab = (n: number) =>
    setPanes((p) => {
      if (!p) return p
      const s = p[active]
      if (n >= s.tabs.length) return p
      return patch(p, active, { ti: n, sel: [] })
    })

  const pasteClipboard = async (dest: string): Promise<void> => {
    // our own Ctrl+C/Ctrl+X first, then whatever another app left on the clipboard
    let paths = clip?.paths ?? []
    let cut = clip?.cut ?? false
    if (!paths.length) {
      const outside = await api.clipboard.readFiles().catch(() => ({ paths: [], cut: false }))
      paths = outside.paths
      cut = outside.cut
    }
    if (!paths.length) {
      setNote(t('کلیپ‌بورد فایلی ندارد'))
      return
    }
    // an in-place move is a no-op; an in-place copy is how Explorer duplicates a file
    if (!cut && paths.every((p) => isSamePath(dirOf(p), dest))) {
      dragLog('paste in place: copy')
    } else if (cut && (dropIsRefused(paths, dest) || paths.every((p) => isSamePath(dirOf(p), dest)))) {
      setNote(t('همین‌جاست — چیزی برای جابه‌جایی نیست'))
      return
    }
    dragLog(`paste ${cut ? 'move' : 'copy'} ${paths.length} -> ${dest}`)
    await api.jobs.start(cut ? 'move' : 'copy', paths, dest, transferOpts())
    setNote(
      t('{op} برای {n} مورد آغاز شد', {
        op: cut ? t('انتقال') : t('کپی'),
        n: fa(paths.length)
      })
    )
    if (cut) setClip(null)
  }

  /** Ctrl+C/Ctrl+X: remember the selection for in-app paste and put real files on the OS clipboard. */
  const copySelection = async (cut: boolean) => {
    if (!panes) return
    const me = panes[active]
    const targets = me.sel
    if (!targets.length) {
      setNote(t('چیزی انتخاب نشده'))
      dragLog(`clip ${cut ? 'cut' : 'copy'} refused: no selection`)
      return
    }
    dragLog(`clip ${cut ? 'cut' : 'copy'} n=${targets.length}`)
    setClip({ paths: targets, cut })
    // the in-app clipboard is ready now: say so before the OS write, which can stall while another
    // program holds the system clipboard open
    setNote(
      t(cut ? '{n} فایل بریده شد' : '{n} فایل در کلیپ‌بورد کپی شد', { n: fa(targets.length) })
    )
    const kind = await api.clipboard.copyFiles(targets, cut)
    if (kind === 'text') {
      setNote(t(cut ? 'مسیر {n} فایل بریده شد' : 'مسیر {n} فایل کپی شد', { n: fa(targets.length) }))
    }
  }

  const openNewMenu = (anchor?: { x: number; y: number }) => {
    if (anchor) {
      setNewMenu(anchor)
      return
    }
    const paneEl = document.querySelectorAll('.pane')[active] as HTMLElement | undefined
    const r = paneEl?.getBoundingClientRect()
    const rtl = document.documentElement.dir === 'rtl'
    const x = r ? (rtl ? r.right - 200 : r.left + 24) : 100
    const y = r ? r.top + 60 : 100
    setNewMenu({ x, y })
  }

  const handleNewPick = (id: string) => {
    setNewMenu(null)
    setMenu(null)
    if (id === 'new:folder' || id === 'mkdir') {
      setPrompt({ kind: 'mkdir', value: '' })
      return
    }
    const key = id.startsWith('new:') ? id.slice(4) : id
    const tmpl = NEW_FILE_TEMPLATES.find((t) => t.id === key)
    if (tmpl) {
      setPrompt({
        kind: 'createFile',
        value: tmpl.defaultName,
        content: tmpl.content,
        ext: tmpl.ext
      })
    } else {
      setPrompt({
        kind: 'createFile',
        value: 'new-file.txt',
        content: '',
        ext: ''
      })
    }
  }

  const pickMenu = (id: string) => {
    if (id.startsWith('new:') || id === 'newMenu') {
      if (id !== 'newMenu') handleNewPick(id)
      return
    }
    if (!menu || !panes) return
    if (id === 'archiveMemberRename' || id === 'archiveMemberRemove' || id === 'archiveAddHere') {
      const me = panes[active]
      const clicked = menu.path ?? ''
      setMenu(null)
      if (id === 'archiveAddHere') {
        const sources = me.sel.length ? me.sel : [tabOf(me)].filter(Boolean)
        void editArchiveMember(1 - active, { op: 'add', sources })
        return
      }
      const archive = me.archive ?? ''
      if (!archive || !clicked.startsWith(archive + '!')) return
      const member = clicked.slice(archive.length + 1)
      if (id === 'archiveMemberRemove') {
        const names = (me.sel.length ? me.sel : [clicked]).map((p) =>
          p.startsWith(archive + '!') ? p.slice(archive.length + 1) : p
        )
        void editArchiveMember(active, { op: 'remove', names })
        return
      }
      setPrompt({
        kind: 'member',
        value: baseName(member),
        member: { archive, name: member }
      })
      return
    }
    if (id.startsWith('app:')) {
      const appId = id.slice(4)
      const target = menu.path ?? tabOf(panes[active])
      setMenu(null)
      if (target) {
        void api.apps.launch(appId, target).then((r) => {
          if ('error' in r) setNote(t('برنامه باز نشد'))
        })
      }
      return
    }
    if (id.startsWith('script:')) {
      const name = id.slice(7)
      const cmd = prefs.scripts[name]
      const p = menu.path ?? tabOf(panes[active])
      if (cmd) {
        setNote(t('در حال اجرای {name}…', { name }))
        void api.runScript(cmd, p, dirOf(p)).then((r) => {
          setNote(
            'error' in r
              ? `${name}: ${r.error.slice(0, 120)}`
              : `${name}: ${(r.output || t('انجام شد')).slice(0, 120)}`
          )
        })
      }
      return
    }
    if (id.startsWith('customCmd:')) {
      const cmdId = id.slice(10)
      const cmd = prefs.customCommands?.find((c) => c.id === cmdId)
      const p = menu.path ?? tabOf(panes[active])
      if (cmd && p) {
        setNote(t('در حال اجرای {name}…', { name: cmd.label }))
        void api.runCustomCommand(cmd.command, p).then((r) => {
          if ('error' in r) {
            setNote(`${cmd.label}: ${r.error}`)
          }
        })
      }
      return
    }
    const me = panes[active]
    const path = menu.path
    const tabIdx = menu.tab
    // a member of the open archive has no real path: every «show me this file» action unpacks just
    // that one first, instead of handing a `zip!inner` pseudo-path to a viewer
    if (
      me.archive &&
      path &&
      ['open', 'edit', 'preview', 'gallery', 'openNewWindow', 'pdfEdit', 'officeEdit', 'codeEdit', 'epubRead'].includes(id)
    ) {
      const e = entryOf(active, path)
      setMenu(null)
      if (e && !e.dir) void openArchiveMember(active, e)
      else setNote(t('یک فایل داخل آرشیو انتخاب کن'))
      return
    }
    /** One note pipeline for every fill-mode child. */
    const applyWallpaper = (target: string, fillMode: WallpaperFillMode): void => {
      void api.app
        .setWallpaper(target, fillMode)
        .then((r) =>
          setNote(
            'error' in r
              ? t('تنظیم پس‌زمینهٔ میزکار ناموفق بود — {error}', { error: r.error })
              : t('پس‌زمینهٔ میزکار تنظیم شد')
          )
        )
        .catch((e: unknown) =>
          setNote(
            t('تنظیم پس‌زمینهٔ میزکار ناموفق بود — {error}', {
              error: e instanceof Error ? e.message : String(e)
            })
          )
        )
    }
    if (id.startsWith('setWallpaper:')) {
      const mode = id.slice('setWallpaper:'.length)
      if (path && isWallpaperFillMode(mode)) applyWallpaper(path, mode)
      return
    }
    if (id.startsWith('tabColor:')) {
      if (tabIdx != null) {
        const tab = me.tabs[tabIdx]
        const color = id.slice(9)
        const next = { ...prefs.tabColors }
        if (color) next[tab] = color
        else delete next[tab]
        updatePrefs({ tabColors: next })
      }
      return
    }
    // «به صف افزودن» → the same transfer, only held until the user starts the queue
    if (id.startsWith('queue:')) {
      void runSel(active, id.slice(6) === 'move' ? 'move' : 'copy', true)
      return
    }
    switch (id) {
      case 'tabRename': {
        if (tabIdx != null) {
          const tabPath = me.tabs[tabIdx]
          setTabPrompt({
            pane: active,
            path: tabPath,
            value: me.tabNames[tabPath] ?? baseName(tabPath)
          })
        }
        break
      }
      case 'tabLock': {
        if (tabIdx != null) {
          const tabId = me.tabIds?.[tabIdx] ?? ('t_' + tabIdx)
          setPanes((p) =>
            p
              ? patch(p, active, {
                  tabLocks: { ...p[active].tabLocks, [tabId]: !p[active].tabLocks[tabId] }
                })
              : p
          )
        }
        break
      }
      case 'tabPin':
        if (tabIdx != null) togglePin(active, tabIdx)
        break
      case 'tabDup':
        if (tabIdx != null) addTab(active, me.tabs[tabIdx])
        break
      case 'tabClose':
        if (tabIdx != null) closeTab(active, tabIdx)
        break
      case 'tabCloseOthers':
        if (tabIdx != null) closeTabs(active, tabIdx, 'others')
        break
      case 'tabCloseRight':
        if (tabIdx != null) closeTabs(active, tabIdx, 'right')
        break
      case 'tabCopyPath':
        if (tabIdx != null) void copyText(me.tabs[tabIdx])
        break
      case 'open':
        if (path) openEntry(active, path)
        break
      case 'openAll': {
        const targets = menuTargets(me.sel, path)
        if (!targets.length) break
        void openMany(active, targets)
        break
      }
      case 'runAll': {
        const targets = menuTargets(me.sel, path).filter((p) => {
          const e = entryOf(active, p)
          return !!e && !e.dir && api.platform !== 'win32' && ((e.mode ?? 0) & 0o111) !== 0
        })
        if (!targets.length) break
        void Promise.all(targets.map((p) => api.run(p))).then((rs) => {
          const failed = rs.filter((r) => 'error' in r).length
          setNote(
            failed
              ? t('{n} مورد اجرا نشد', { n: fa(failed) })
              : t('{n} مورد اجرا شد', { n: fa(targets.length) })
          )
        })
        break
      }
      case 'selectAll':
        setPanes(
          (p) =>
            p &&
            patch(p, active, {
              sel: visibleOf(active).map((e) => e.path)
            })
        )
        break
      case 'paste':
        void pasteClipboard(curPath)
        break
      case 'archive':
        if (path) void openArchive(active, path)
        break
      case 'extractOther':
        if (path) openExtract(active, path, { dest: tabOf(panes![1 - active]) })
        break
      case 'compress':
        openCompress(active)
        break
      case 'extract':
        openExtract(active, path ?? undefined)
        break
      case 'extractSmart':
      case 'extractFolder':
        if (path) void extractNow(active, path, id === 'extractSmart')
        break
      case 'quickCut':
      case 'quickCopy': {
        const targets = menuTargets(me.sel, path)
        if (targets.length) {
          const cut = id === 'quickCut'
          setClip({ paths: targets, cut })
          void api.clipboard.copyFiles(targets, cut).then((kind) => {
            setNote(
              kind === 'files'
                ? t(cut ? '{n} فایل بریده شد' : '{n} فایل در کلیپ‌بورد کپی شد', { n: fa(targets.length) })
                : t(cut ? 'مسیر {n} فایل بریده شد' : 'مسیر {n} فایل کپی شد', { n: fa(targets.length) })
            )
          })
        }
        break
      }
      case 'quickPaste': {
        if (!clip?.paths.length) break
        const dirEntry = path ? entryOf(active, path) : null
        const dest = dirEntry?.dir && path ? path : tabOf(me)
        void pasteClipboard(dest)
        break
      }
      case 'quickDelete': {
        const targets = menuTargets(me.sel, path)
        if (!targets.length) break
        if (prefs.confirmDelete) setConfirmAsk({ kind: 'trash', paths: targets })
        else void runRemove('trash', targets)
        break
      }
      case 'quickDeleteForever': {
        const targets = menuTargets(me.sel, path)
        if (!targets.length) break
        if (prefs.confirmDelete) setConfirmAsk({ kind: 'delete', paths: targets })
        else void runRemove('delete', targets)
        break
      }
      case 'copy':
        void runSel(active, 'copy')
        break
      case 'move':
        void runSel(active, 'move')
        break
      case 'rename':
        openRename(active)
        break
      case 'batch':
        if (me.sel.length > 1) setRenameTargets(me.sel)
        break
      case 'trash':
        void runSel(active, 'trash')
        break
      case 'delete':
        void runSel(active, 'delete')
        break
      case 'copyPath': {
        const targets = menuTargets(me.sel, path)
        if (targets.length) void copyText(targets.join('\n'))
        break
      }
      case 'symlink':
        if (path) setSymlinkFor(path)
        break
      case 'shortcutHere':
      case 'shortcutDesktop': {
        // a right-click inside the selection means «all of these», otherwise just the clicked row
        const targets = path ? (me.sel.length > 1 && me.sel.includes(path) ? me.sel : [path]) : []
        if (!targets.length) break
        void api.shortcut(targets, id === 'shortcutDesktop' ? 'desktop' : 'here').then((r) => {
          setNote(
            r.errors.length
              ? t('میانبر ساخته نشد — {error}', { error: r.errors[0] })
              : t('{n} میانبر ساخته شد', { n: fa(r.done) })
          )
          if (r.done) void load(active, tabOf(me), true)
        })
        break
      }
      case 'sha':
        void shaOf(me.sel.length ? me.sel : path ? [path] : [])
        break
      case 'size':
        void computeSizes(active)
        break
      case 'breakdown':
        setBreakdownFor(path ?? tabOf(me))
        break
      case 'bookmarkDir':
        if (path) toggleMark(active, path)
        break
      case 'columns':
        if (menu) setColumnMenu({ x: menu.x, y: menu.y })
        break
      case 'look':
        if (path) void openFolderLook(active, path)
        else void openFolderLookAt([tabOf(panes[active])])
        break
      case 'hideEntry':
        if (path) {
          const hidden = !entryOf(active, path)?.hidden
          void api.setMeta(path, { hidden }).then(() => load(active, tabOf(panes[active])))
        }
        break
      case 'tabHere':
        if (path) addTab(active, path)
        break
      case 'openTab':
        if (path) addTab(active, path)
        break
      case 'sync':
        void openSync()
        break
      case 'cloud':
        setCloudOpen(true)
        break
      case 'diff':
        void openDiff()
        break
      case 'gitDiff':
        if (path) void openGitDiff(path)
        break
      case 'download':
        setDownloadOpen(true)
        break
      case 'rules':
        setRulesOpen(true)
        break
      case 'reveal':
        if (path) void api.reveal(path)
        break
      case 'run':
        if (path) {
          void api.run(path).then((r) => {
            if ('error' in r) setNote(`اجرا نشد — ${r.error}`)
          })
        }
        break
      case 'shortcutFolder':
        if (path) {
          void api.apps.shortcutTarget(path).then((target) => {
            // an unreadable target (a Store-app alias) still lands on the shortcut's own folder
            locateInPane(active, dirOf(target || path), target || null)
          })
        }
        break
      case 'runAsAdmin':
        if (path) {
          void api.apps.runAdmin(path).then((r) => {
            if ('error' in r) setNote(`اجرا با دسترسی مدیر انجام نشد — ${r.error}`)
          })
        }
        break
      case 'terminal': {
        // a right-click on a folder opens the terminal in that folder; a file means its own
        // folder (flat/search results can live outside the tab), never the archive's fake path
        const target = terminalDir(path, entryOf(active, path)?.dir === true, me.archive ?? null, tabOf(me))
        void api.openTerminal(target, prefs.terminal).then((r) => {
          if ('error' in r) setNote(`ترمینال باز نشد — ${r.error}`)
        })
        break
      }
      case 'tags': {
        const targets = audioTargets(path, me.sel)
        if (targets.length) setTagEdit({ paths: targets })
        break
      }
      case 'musicAdd': {
        const files = audioTargets(path, me.sel, isAudioFile)
        if (!files.length) break
        // the first right-click turns the module on; it stays off (and allocates nothing) until then
        if (!prefs.musicPlayer) {
          updatePrefs({ musicPlayer: true })
          // bring the saved list back first, so the new files join it instead of replacing it
          loadMusic(prefs.musicPlaylist)
        }
        addMusic(files)
        setPreviewPath(path)
        setPreviewOn(true)
        setNote(t('{n} فایل به پلی‌لیست موسیقی اضافه شد', { n: fa(files.length) }))
        break
      }
      case 'presets':
        setPresetsOpen(true)
        break
      case 'saveFormat': {
        const current = sortOf(active)
        const fmt: FolderView = folderFormatFor(
          {
            view: viewOf(active),
            columns: columnsOf(active),
            sortKey: current.key,
            sortAsc: current.asc
          },
          prefs.rememberFolderView
        )
        void api
          .setFormat(tabOf(me), fmt)
          .then(() => setPanes((p) => p && patch(p, active, { fmt })))
          .then(() => setNote(t('قالب این پوشه ذخیره شده')))
        break
      }
      case 'rate': {
        if (path) setRateFor({ dir: dirOf(path), name: baseName(path) })
        break
      }
      case 'convert': {
        const imgs = (me.sel.length ? me.sel : path ? [path] : []).filter((p) =>
          /\.(png|jpe?g|webp|bmp|gif|avif)$/i.test(p)
        )
        if (!imgs.length) {
          setNote(t('تصویری انتخاب نشده'))
          break
        }
        setConvertAsk({ files: imgs, busy: false, result: '' })
        break
      }
      case 'exportCsv':
      case 'exportPdf': {
        const pane = panes![active]
        const rows = rowsOf(
          visibleOf(active),
          {
            labels: pane.listing?.labels,
            ratings: pane.listing?.ratings,
            notes: pane.listing?.notes
          },
          (id: string) => palette.find((l) => l.id === id)?.name ?? ''
        )
        void (async () => {
          const r = await api.exportListing(
            tabOf(panes![active]),
            baseName(tabOf(panes![active])) || 'listing',
            rows,
            id === 'exportCsv' ? 'csv' : 'pdf',
            'light'
          )
          setNote(
            'error' in r ? `صدور نشد — ${r.error}` : `فهرست ذخیره شد: ${baseName(r.path)} · ${fa(r.rows)} ردیف`
          )
        })()
        break
      }
      case 'label': {
        if (path) setLabelFor({ dir: dirOf(path), name: baseName(path) })
        break
      }
      case 'edit': {
        if (path) editOrGallery(active, path)
        break
      }
      case 'pinFile': {
        if (!path) break
        const dir = dirOf(path)
        const name = baseName(path)
        const wasPinned = (me.listing?.pins ?? []).includes(name)
        void api.togglePin(dir, name).then(() => load(active, tabOf(panes![active])))
        setNote(wasPinned ? t('سنجاق برداشته شد') : t('به بالای پوشه سنجاق شد'))
        break
      }
      case 'forceShow': {
        if (!path) break
        const dir = dirOf(path)
        const name = baseName(path)
        const on = !entryOf(active, path)?.forceShow
        void api.toggleShown(dir, name, on).then(() => load(active, tabOf(panes![active])))
        setNote(on ? t('همیشه نشان داده می‌شود') : t('دوباره طبق حالت پنهان‌ها'))
        break
      }
      case 'tabNew':
        addTab(active, tabOf(me))
        break
      case 'openWith':
      case 'openWithDialog':
        if (path) setOpenWith(path)
        else if (curPath) setOpenWith(curPath)
        break
      case 'pdfEdit':
        if (path) void api.app.openViewer('pdf', path)
        break
      case 'officeEdit':
        if (path && !isRemotePath(path)) void api.app.openViewer('office', path)
        break
      case 'codeEdit':
        if (path) void api.app.openViewer('code', path)
        break
      case 'hugeView':
        if (path && !isRemotePath(path)) {
          if (prefs.inlineViewers) openDock('huge', path, active)
          else void api.app.openViewer('huge', path)
        }
        break
      case 'epubRead':
        if (path) void api.app.openViewer('epub', path)
        break
      case 'openNewWindow':
        if (path) {
          const picked = entryOf(active, path)
          if (picked) void api.app.openViewer(isImage(picked.ext) ? 'gallery' : 'editor', path)
        }
        break
      case 'properties':
        if (path) setPropsFor(path)
        // blank space in the pane is the open folder, so its sheet must open too
        else if (curPath) setPropsFor(curPath)
        break
      case 'preview':
        if (path) {
          setPreviewPath(path)
          setPreviewOn(true)
        }
        break
      case 'gallery':
        openGallery(active, path ?? undefined)
        break
      case 'mkdir':
        setPrompt({ kind: 'mkdir', value: '' })
        break
      case 'refresh':
        void load(active, tabOf(me))
        break
      case 'flat':
        void runFlat(active)
        break
      case 'dupes':
        void runDupes(active)
        break
    }
  }

  /** Columns and the small captions under a grid tile: toggles live where the user is looking. */
  const columnItems = (): MenuItem[] => [
    { head: true, label: t('ستون‌ها') },
    ...COLUMNS.map((c) => ({
      id: 'col:' + c.id,
      label: colLabel(c.id),
      checked: prefs.columns.includes(c.id)
    })),
    { sep: true },
    { head: true, label: t('زیرنویس بندانگشتی') },
    ...COLUMNS.map((c) => ({
      id: 'meta:' + c.id,
      label: colLabel(c.id),
      checked: prefs.gridMeta.includes(c.id)
    })),
    { sep: true },
    { id: 'columnsPrefs', label: t('تنظیمات ستون‌ها…'), icon: <LayersIcon /> }
  ]

  const pickColumn = (id: string) => {
    if (id === 'columnsPrefs') {
      setColumnMenu(null)
      setPrefsOpenPage('columns')
      setSettingsOpen(true)
      return
    }
    if (id.startsWith('col:')) {
      const col = id.slice(4) as ColId
      const on = prefs.columns.includes(col)
      const next = COLUMNS.map((c) => c.id).filter((x) =>
        on ? prefs.columns.includes(x) && x !== col : prefs.columns.includes(x) || x === col
      )
      if (next.length) updatePrefs({ columns: next })
      return
    }
    if (id.startsWith('meta:')) {
      const col = id.slice(5) as ColId
      const on = prefs.gridMeta.includes(col)
      const next = on
        ? prefs.gridMeta.filter((x) => x !== col)
        : [...prefs.gridMeta, col].slice(0, 4)
      updatePrefs({ gridMeta: next })
    }
  }

  /** Bookmarks without the sidebar: anchored at the pane's star caret. */
  const markItems = (): MenuItem[] => {
    const rows: MenuItem[] = marks.map((m) => ({
      id: 'mark:' + m,
      label: markLabel(m),
      // the folder's own colour/icon, exactly like the sidebar's bookmark rows
      icon: (
        <EntryIcon
          size={15}
          iconSet={iconSetFor()}
          entry={{
            name: baseName(m),
            path: m,
            dir: true,
            size: 0,
            mtime: 0,
            ext: '',
            color: markIcons[m]?.color,
            icon: markIcons[m]?.icon
          }}
        />
      )
    }))
    if (!rows.length) {
      return [
        { head: true, label: t('نشان‌ها') },
        {
          id: 'noMarks',
          label: t('هنوز نشانی نداری — با ستاره یا کشیدن پوشه روی سایدبار بساز'),
          disabled: true
        }
      ]
    }
    return [{ head: true, label: t('نشان‌ها') }, ...rows]
  }

  /**
   * Right-click inside a multi-selection. Only rows that act on the whole selection belong here,
   * each labelled with how many items it touches: «Open with» or «Rename» of one row would quietly
   * ignore the rest, and they are the first thing that used to be wrong with a 12-file selection.
   */
  const multiMenuItems = (targets: string[]): MenuItem[] => {
    const me = panes?.[active]
    if (!me) return []
    const entries = targets.map((p) => entryOf(active, p)).filter((e): e is Entry => !!e)
    const files = entries.filter((e) => !e.dir)
    const runnable = files.filter(
      (e) => api.platform !== 'win32' && ((e.mode ?? 0) & 0o111) !== 0
    )
    const remoteHere = isRemotePath(curPath) || targets.some((p) => isRemotePath(p))
    const audioSel = remoteHere ? [] : audioTargets(null, targets)
    const images = files.filter((e) => isImage(e.ext))
    const n = fa(targets.length)

    const operations: MenuItem[] = [
      { id: 'copy', label: t('کپی {n} مورد به پنجرهٔ مقابل', { n }), key: 'F5', icon: <CopyIcon /> },
      { id: 'move', label: t('انتقال {n} مورد به پنجرهٔ مقابل', { n }), key: 'F6', icon: <MoveIcon /> },
      {
        id: 'queueAdd',
        label: t('به صف افزودن'),
        icon: <GaugeIcon />,
        children: [
          { id: 'queue:copy', label: t('کپی {n} مورد', { n }), icon: <CopyIcon /> },
          { id: 'queue:move', label: t('انتقال {n} مورد', { n }), icon: <MoveIcon /> }
        ]
      },
      { id: 'batch', label: t('تغییر نام گروهی…'), icon: <RenameIcon /> },
      ...(remoteHere || !prefs.archiveEnabled
        ? []
        : [
            {
              id: 'compress',
              label: t('فشرده‌سازی {n} مورد…', { n }),
              icon: <ArchiveOpenIcon />
            } as MenuItem
          ]),
      { sep: true },
      { id: 'trash', label: t('سطل بازیافت'), key: 'F8', icon: <TrashIcon /> },
      { id: 'delete', label: t('حذف قطعی'), key: 'Shift+F8', icon: <TrashIcon />, danger: true }
    ]

    const systemItems: MenuItem[] = [
      { id: 'copyPath', label: t('کپی مسیرها ({n})', { n }), icon: <CopyIcon /> },
      { id: 'sha', label: 'SHA-256', icon: <GaugeIcon /> },
      ...(remoteHere
        ? []
        : [
            {
              id: 'shortcut',
              label: t('ساخت میانبر'),
              icon: <LinkIcon />,
              children: [
                { id: 'shortcutHere', label: t('در همین پوشه'), icon: <FolderIcon /> },
                { id: 'shortcutDesktop', label: t('روی میزکار'), icon: <MonitorIcon /> }
              ]
            } as MenuItem,
            ...(targets.length === 2
              ? [
                  {
                    id: 'diff',
                    label: t('مقایسهٔ دو فایل انتخاب‌شده'),
                    key: 'Ctrl+Shift+Z',
                    icon: <DupeIcon />
                  } as MenuItem
                ]
              : [])
          ]),
      { sep: true } as MenuItem,
      { id: 'sync', label: t('همگام‌سازی با پنجرهٔ مقابل'), key: 'Ctrl+Shift+Y', icon: <SplitIcon /> } as MenuItem
    ]

    const detailItems: MenuItem[] = [
      ...(audioSel.length
        ? [
            {
              id: 'musicAdd',
              label: t('افزودن به پلی‌لیست موسیقی ({n})', { n: fa(audioSel.length) }),
              icon: <AudioIcon />
            } as MenuItem
          ]
        : []),
      ...(remoteHere || !images.length
        ? []
        : [
            {
              id: 'convert',
              label: t('تبدیل تصاویر… ({n})', { n: fa(images.length) }),
              icon: <ImageIcon />
            } as MenuItem
          ])
    ]

    return [
      { head: true, label: t('{n} مورد انتخاب‌شده', { n }) },
      { id: 'openAll', label: t('باز کردن {n} مورد', { n }), icon: <PlayIcon /> },
      ...(runnable.length
        ? [
            {
              id: 'runAll',
              label: t('اجرای فایل‌های انتخاب‌شده'),
              icon: <PlayIcon />
            } as MenuItem
          ]
        : []),
      { sep: true },
      { id: 'group-operations', label: t('عملیات فایل'), icon: <CopyIcon />, children: operations },
      { id: 'group-system', label: t('مسیر و سیستم'), icon: <DriveIcon />, children: systemItems },
      ...(detailItems.length
        ? [
            {
              id: 'group-details',
              label: t('برچسب و جزئیات'),
              icon: <StarIcon />,
              children: detailItems
            } as MenuItem
          ]
        : [])
    ]
  }

  const menuItems = (path: string | null): MenuItem[] => {
    const me = panes?.[active]
    if (!me) return []
    // remote folders support navigation, transfers, open/preview, properties and sync; local-only
    // features (metadata, archives, scripts, terminal) are deliberately not offered
    const remoteHere = isRemotePath(curPath) || (!!path && isRemotePath(path))
    if (menu?.tab != null) {
      const idx = menu.tab
      const pinned = idx < me.pinCount
      const tabPath = me.tabs[idx]
      const tabId = me.tabIds?.[idx] ?? ('t_' + idx)
      const locked = !!me.tabLocks[tabId]
      return [
        {
          id: 'tabRename',
          label: t('تغییر نام تب…'),
          icon: <RenameIcon />
        },
        {
          id: 'tabLock',
          label: locked ? t('باز کردن قفل') : t('قفل تب'),
          icon: locked ? <UnlockIcon /> : <LockIcon />
        },
        { id: 'tabPin', label: pinned ? t('برداشتن سنجاق') : t('سنجاق‌کردن تب'), icon: <PinIcon filled={pinned} /> },
        { id: 'tabDup', label: t('تب تکراری'), icon: <PlusIcon /> },
        { sep: true },
        {
          id: 'tabClose',
          label: t('بستن تب'),
          key: 'Ctrl+W',
          icon: <XIcon size={12} />,
          disabled: pinned || locked || me.tabs.length <= 1
        },
        { id: 'tabCloseOthers', label: t('بستن بقیه'), icon: <XIcon size={12} /> },
        { id: 'tabCloseRight', label: t('بستن تب‌های بعدی'), icon: <XIcon size={12} /> },
        { sep: true },
        {
          id: 'group-tab-color',
          label: t('رنگ تب'),
          icon: <PaletteIcon />,
          children: [
            {
              id: 'tabColor:',
              label: t('بدون رنگ'),
              icon: <span className="menu-dot none" />
            },
            ...palette.map((p) => ({
              id: 'tabColor:' + p.color,
              label: t(p.name),
              icon: <span className="menu-dot" style={{ background: p.color }} />
            }))
          ]
        },
        { id: 'tabCopyPath', label: t('کپی مسیر'), icon: <CopyIcon /> }
      ]
    }
    const entry = entryOf(active, path)
    if (!path) {
      const folderCustom = (prefs.customCommands ?? []).filter((cmd) => matchCustomCommand(cmd, curPath, true))
      const folderOpenWith: MenuItem[] =
        folderCustom.length > 0
          ? [
              {
                id: 'openWithFolder',
                label: t('دستورهای این پوشه'),
                icon: <PlayIcon />,
                children: folderCustom.map((c) => ({
                  id: `customCmd:${c.id}`,
                  label: c.label,
                  icon: <PlayIcon />
                }))
              }
            ]
          : []
      return [
        {
          id: 'newMenu',
          label: t('جدید'),
          icon: <PlusIcon />,
          children: buildNewMenuItems(true)
        },
        { id: 'refresh', label: t('نوسازی'), key: 'F3', icon: <RefreshIcon /> },
        { id: 'selectAll', label: t('انتخاب همه'), key: 'Ctrl+A', icon: <GridIcon /> },
        ...folderOpenWith,
        ...(remoteHere
          ? []
          : [
              { sep: true } as MenuItem,
              { id: 'terminal', label: t('ترمینال اینجا'), key: 'Ctrl+Alt+T', icon: <TerminalIcon /> } as MenuItem,
              { id: 'download', label: t('دانلود از اینترنت…'), key: 'Ctrl+Shift+J', icon: <DownloadIcon /> } as MenuItem,
              { id: 'rules', label: t('قاعدهٔ پوشه…'), key: 'Ctrl+Alt+R', icon: <FilterIcon /> } as MenuItem,
              { sep: true } as MenuItem,
              { id: 'dupes', label: t('فایل‌های تکراری'), icon: <GaugeIcon /> } as MenuItem
            ]),
        { id: 'size', label: t('اندازهٔ این پوشه'), key: 'F9', icon: <GaugeIcon /> },
        ...(remoteHere
          ? []
          : [
              { id: 'flat', label: t('نمای تخت'), icon: <LayersIcon /> } as MenuItem,
              { id: 'breakdown', label: t('نمودار محتوای پوشه…'), icon: <PieIcon /> } as MenuItem
            ]),
        { id: 'columns', label: t('ستون‌ها و اطلاعات…'), icon: <LayersIcon /> },
        // the blank area is the open folder itself: its own sheet, not «nothing selected»
        { id: 'properties', label: t('ویژگی‌های این پوشه…'), key: 'Alt+Enter', icon: <InfoIcon /> },
        // sync understands remote endpoints, so it is offered here even when the folder is remote
        { sep: true },
        { id: 'sync', label: t('همگام‌سازی با پنجرهٔ مقابل'), key: 'Ctrl+Shift+Y', icon: <SplitIcon /> } as MenuItem,
        { sep: true },
        { id: 'tabNew', label: t('تب نو'), icon: <PlusIcon /> }
      ]
    }
    // a right-click inside the selection is a right-click on every selected row
    const selection = menuTargets(me.sel, path)
    if (selection.length > 1) return multiMenuItems(selection)
    const matchingCustom = entry
      ? (prefs.customCommands ?? []).filter((cmd) => matchCustomCommand(cmd, entry.path, entry.dir))
      : []
    const osApps = entry && !entry.dir && menuApps?.path === entry.path ? menuApps.apps : []
    const openWithChildren: MenuItem[] = [
      ...matchingCustom.map((c) => ({
        id: `customCmd:${c.id}`,
        label: c.label,
        icon: <PlayIcon />
      })),
      ...(osApps.length ? [{ sep: true } as MenuItem] : []),
      ...osApps.map((a) => ({
        id: `app:${a.id}`,
        label: a.name,
        icon: a.iconPath ? (
          <img className="ic-img" src={mediaUrl(a.iconPath)} alt="" width={16} height={16} draggable={false} />
        ) : (
          <PlayIcon />
        )
      })),
      { sep: true },
      { id: 'openWithDialog', label: t('سایر برنامه‌ها…'), icon: <PlayIcon /> }
    ]
    const openWithItem: MenuItem = {
      id: 'openWith',
      label: t('باز کردن با…'),
      icon: <PlayIcon />,
      children: openWithChildren
    }
    // every playable format, not just the writable mp3: this feeds the music player's playlist
    const musicSel = remoteHere ? [] : audioTargets(path, me.sel, isAudioFile)
    // the exec bit is the one «can this run?» every Unix file carries; Windows uses the extension instead
    const runnable =
      !!entry && !entry.dir && api.platform !== 'win32' && ((entry.mode ?? 0) & 0o111) !== 0
    // a program is what «send a shortcut to the desktop» is actually for; the rows say so
    const program = !!entry && !entry.dir && isProgramName(entry.name)
    // a shortcut is something you create, so it lives inside «New», not among the open/run rows
    const shortcutItem: MenuItem | null = remoteHere
      ? null
      : {
          id: 'shortcut',
          label: t('ساخت میانبر'),
          icon: <LinkIcon />,
          children: [
            {
              id: 'shortcutHere',
              label: program ? t('ساخت میانبر کنار برنامه') : t('در همین پوشه'),
              icon: <FolderIcon />
            },
            {
              id: 'shortcutDesktop',
              label: program ? t('ارسال میانبر به میزکار') : t('روی میزکار'),
              icon: <MonitorIcon />
            }
          ]
        }

    // The two direct extract layouts sit at the top level: a right-click on an archive is a
    // request to unpack it, not to open a dialog that asks the same question again. «Browse
    // archive» leads them: with «Gallery» double-click the preview only lists the entries, so
    // this row is the one place that actually enters the archive.
    const extractQuick: MenuItem[] =
      prefs.archiveEnabled && !remoteHere && !me.archive && entry && !entry.dir && isArchiveName(entry.name)
        ? [
            { id: 'archive', label: t('مرور آرشیو'), icon: <ArchiveOpenIcon /> },
            { id: 'extractSmart', label: t('استخراج هوشمند'), icon: <ArchiveOpenIcon /> },
            {
              id: 'extractFolder',
              label: t('استخراج به پوشهٔ «{name}»', { name: archiveStemName(entry.name) }),
              icon: <ArchiveOpenIcon />
            }
          ]
        : []

    // Inside a zip a member can be renamed or taken out; the archive is rewritten and the old file
    // kept as `.mfm-backup`, which is what makes these rows safe to offer here.
    const inArchive = !!me.archive && !!entry && prefs.archiveEnabled
    const archiveEditRows: MenuItem[] = inArchive
      ? [
          { id: 'archiveMemberRename', label: t('تغییر نام در آرشیو…'), icon: <RenameIcon /> },
          { id: 'archiveMemberRemove', label: t('حذف از آرشیو'), icon: <TrashIcon /> }
        ]
      : []
    // The opposite pane is browsing a zip: that is the one place «add to archive» can land, and it
    // is the mirror of «extract to the other pane».
    const otherZip = panes?.[1 - active]?.archive ?? ''
    const addToArchiveRow: MenuItem[] =
      !me.archive && !remoteHere && entry && otherZip && prefs.archiveEnabled
        ? [
            {
              id: 'archiveAddHere',
              label: t('افزودن به آرشیو {name}', { name: baseName(otherZip) }),
              icon: <ArchiveOpenIcon />
            }
          ]
        : []

    const entryMenu: MenuItem[] = [
      {
        id: 'open',
        // on Linux/macOS an executable gets its own «Run» row, so this one stays plain «Open»
        label: entry?.dir || runnable ? t('باز کردن') : t('اجرا کردن'),
        icon: <PlayIcon />
      },
      // «Open» and «Open with…» are one pair: nothing is allowed between them
      openWithItem,
      // the exec bit is the permission: run the file as itself, even when it is no script/AppImage
      ...(entry && runnable
        ? [{ id: 'run', label: t('اجرا'), icon: <PlayIcon /> } as MenuItem]
        : []),
      // Windows: a `Run` on an installer or a tool often needs elevation, and only the shell can ask
      ...(entry && !entry.dir && api.platform === 'win32' && /\.(exe|msi)$/i.test(entry.name)
        ? [{ id: 'runAsAdmin', label: t('اجرا با دسترسی مدیر'), icon: <PlayIcon /> } as MenuItem]
        : []),
      // Windows: a shortcut's own folder is usually the Desktop, so its target's folder is the useful one
      ...(entry && !entry.dir && api.platform === 'win32' && /\.lnk$/i.test(entry.name)
        ? [{ id: 'shortcutFolder', label: t('باز کردن پوشهٔ مقصد'), icon: <FolderIcon /> } as MenuItem]
        : []),
      // images open in the standalone window; a text file opens in the editor itself, so it gets no row
      ...(entry && !entry.dir && isImage(entry.ext)
        ? [
            {
              id: 'openNewWindow',
              label: t('باز کردن در پنجرهٔ نو'),
              icon: <SplitIcon />
            } as MenuItem
          ]
        : []),
      { id: 'preview', label: t('پیش‌نمایش'), icon: <PreviewIcon /> },
      ...(prefs.pdfEditor && entry && !entry.dir && (entry.ext || '').toLowerCase() === 'pdf'
        ? [{ id: 'pdfEdit', label: t('ویرایش PDF…'), icon: <DocIcon /> } as MenuItem]
        : []),
      ...(entry &&
      !entry.dir &&
      !isRemotePath(entry.path) &&
      enabledOfficeKind(entry.ext || '', {
        office: prefs.officeEditor,
        odf: prefs.odfEditor,
        csv: prefs.csvEditor
      })
        ? [{ id: 'officeEdit', label: t('ویرایش سند آفیس…'), icon: <DocIcon /> } as MenuItem]
        : []),
      ...(prefs.codeEditor && entry && opensInCode(entry)
        ? [{ id: 'codeEdit', label: t('ویرایش کد…'), icon: <CodeIcon /> } as MenuItem]
        : []),
      ...(entry && !entry.dir && !me.archive && !isRemotePath(entry.path)
        ? [{ id: 'hugeView', label: t('نمایشگر فایل بزرگ…'), icon: <DocIcon /> } as MenuItem]
        : []),
      ...(prefs.epubReader && entry && !entry.dir && isEpubName(entry.name)
        ? [{ id: 'epubRead', label: t('خواندن کتاب (EPUB)…'), icon: <DocIcon /> } as MenuItem]
        : []),
      // only a file git already reports as changed has something to compare against HEAD
      ...(entry && !entry.dir && !remoteHere && me.git?.states[entry.name]
        ? [{ id: 'gitDiff', label: t('مقایسه با HEAD'), icon: <SplitIcon /> } as MenuItem]
        : []),
      ...(extractQuick.length
        ? ([{ sep: true }, ...extractQuick, { sep: true }] as MenuItem[])
        : []),
      ...(archiveEditRows.length ? ([...archiveEditRows, { sep: true }] as MenuItem[]) : []),
      ...(addToArchiveRow.length ? ([...addToArchiveRow, { sep: true }] as MenuItem[]) : []),
      ...(musicSel.length
        ? [
            {
              id: 'musicAdd',
              label: prefs.musicPlayer
                ? musicSel.length > 1
                  ? t('افزودن به پلی‌لیست موسیقی ({n})', { n: fa(musicSel.length) })
                  : t('افزودن به پلی‌لیست موسیقی')
                : t('پخش‌کنندهٔ موسیقی — افزودن و پخش'),
              icon: <AudioIcon />
            } as MenuItem
          ]
        : []),
      // a shortcut is something you create, so it belongs inside «New»; for a program the two rows
      // say what they make, because «in this folder» reads like a copy of the program itself
      ...(entry?.dir && !remoteHere
        ? [
            { id: 'terminal', label: t('ترمینال اینجا'), key: 'Ctrl+Alt+T', icon: <TerminalIcon /> } as MenuItem,
            { id: 'download', label: t('دانلود از اینترنت…'), key: 'Ctrl+Shift+J', icon: <DownloadIcon /> } as MenuItem,
            { id: 'breakdown', label: t('نمودار محتوا…'), icon: <PieIcon /> } as MenuItem
          ]
        : []),
      ...(entry && isImage(entry.ext)
        ? [
            {
              id: 'gallery',
              label: t('گالری تصاویر'),
              key: 'Space',
              icon: <GridIcon />
            } as MenuItem
          ]
        : []),
      ...(entry && !entry.dir && isWallpaperExt(entry.ext) && api.platform === 'linux'
        ? [
            {
              id: 'setWallpaper',
              label: t('تنظیم به‌عنوان پس‌زمینهٔ میزکار'),
              icon: <ImageIcon />,
              /* The row itself is the submenu trigger: every click picks a placement mode. */
              children: WALLPAPER_FILL_MODES.map((mode) => ({
                id: `setWallpaper:${mode}`,
                label: t(WALLPAPER_FILL_LABELS[mode])
              }))
            } as MenuItem
          ]
        : []),
      { sep: true }
    ]

    const archiveItems: MenuItem[] =
      prefs.archiveEnabled && !remoteHere && entry && !entry.dir && isArchiveName(entry.name)
        ? [
            { id: 'archive', label: t('مرور آرشیو'), icon: <ArchiveOpenIcon /> },
            { id: 'extract', label: t('استخراج…'), icon: <ArchiveOpenIcon /> },
            {
              id: 'extractOther',
              label: t('استخراج به پنجرهٔ مقابل'),
              key: 'F5',
              icon: <ArchiveOpenIcon />
            }
          ]
        : []

    const operations: MenuItem[] = [
      { id: 'copy', label: t('کپی به پنجرهٔ مقابل'), key: 'F5', icon: <CopyIcon /> },
      { id: 'move', label: t('انتقال به پنجرهٔ مقابل'), key: 'F6', icon: <MoveIcon /> },
      {
        id: 'queueAdd',
        label: t('به صف افزودن'),
        icon: <GaugeIcon />,
        children: [
          { id: 'queue:copy', label: t('کپی'), icon: <CopyIcon /> },
          { id: 'queue:move', label: t('انتقال'), icon: <MoveIcon /> }
        ]
      },
      ...archiveItems,
      { id: 'rename', label: t('تغییر نام'), key: 'F2', icon: <RenameIcon /> },
      ...(me.sel.length > 1
        ? [{ id: 'batch', label: t('تغییر نام گروهی…'), icon: <RenameIcon /> } as MenuItem]
        : []),
      ...(remoteHere || !prefs.archiveEnabled
        ? []
        : [{ id: 'compress', label: t('فشرده‌سازی…'), icon: <ArchiveOpenIcon /> } as MenuItem]),
      { sep: true },
      { id: 'trash', label: t('سطل بازیافت'), key: 'F8', icon: <TrashIcon /> },
      { id: 'delete', label: t('حذف قطعی'), key: 'Shift+F8', icon: <TrashIcon />, danger: true }
    ]

    const pinName = path ? baseName(path) : ''
    const isPinned = !!pinName && (panes[active].listing?.pins ?? []).includes(pinName)
    const folderItems: MenuItem[] = [
      ...(entry?.dir
        ? [
            { id: 'openTab', label: t('باز کردن در تب نو'), icon: <PlusIcon /> },
            { id: 'tabHere', label: t('تب نو در این پوشه'), icon: <PlusIcon /> },
            { id: 'size', label: t('محاسبهٔ اندازه'), key: 'F9', icon: <GaugeIcon /> },
            ...(remoteHere ? [] : [{ id: 'look', label: t('آیکون پوشه'), icon: <PaletteIcon /> } as MenuItem]),
            {
              id: 'bookmarkDir',
              label:
                path && marks.includes(path) ? t('برداشتن نشان') : t('نشان‌کردن در سایدبار'),
              icon: <StarIcon filled={!!path && marks.includes(path)} />
            },
            ...(remoteHere
              ? []
              : [
                  {
                    id: 'hideEntry',
                    label: entry.hidden ? t('نمایش دوباره در فهرست') : t('پنهان‌کردن از فهرست'),
                    icon: entry.hidden ? <EyeIcon /> : <EyeOffIcon />
                  } as MenuItem
                ])
          ]
        : []),
      ...(remoteHere ? [] : [{ id: 'saveFormat', label: t('ذخیرهٔ قالب نمایش این پوشه'), icon: <LayersIcon /> } as MenuItem]),
      ...(remoteHere
        ? []
        : [
            {
              id: 'pinFile',
              label: isPinned ? t('برداشتن سنجاق') : t('سنجاق به بالای پوشه'),
              icon: <PinIcon filled={isPinned} />
            } as MenuItem,
            {
              id: 'forceShow',
              label: entry?.forceShow ? t('حذف از «همیشه نشان بده»') : t('همیشه نشان بده'),
              icon: <EyeIcon />
            } as MenuItem
          ])
    ]

    const systemItems: MenuItem[] = [
      { id: 'copyPath', label: t('کپی مسیر'), icon: <CopyIcon /> },
      ...(remoteHere ? [] : [{ id: 'symlink', label: t('ایجاد پیوند نمادین…'), icon: <LinkIcon /> } as MenuItem]),
      { id: 'reveal', label: t('نمایش در فایل‌منیجر سیستم'), icon: <DriveIcon /> },
      ...(remoteHere ? [] : [{ id: 'terminal', label: t('ترمینال اینجا'), key: 'Ctrl+Alt+T', icon: <TerminalIcon /> } as MenuItem]),
      { id: 'sha', label: 'SHA-256', icon: <GaugeIcon /> },
      { sep: true } as MenuItem,
      // sync works with remote endpoints too; the rest of this group is local-only
      { id: 'sync', label: t('همگام‌سازی با پنجرهٔ مقابل'), key: 'Ctrl+Shift+Y', icon: <SplitIcon /> } as MenuItem,
      ...(remoteHere
        ? []
        : [
            ...(me.sel.length === 2
              ? [
                  {
                    id: 'diff',
                    label: t('مقایسهٔ دو فایل انتخاب‌شده'),
                    key: 'Ctrl+Shift+Z',
                    icon: <DupeIcon />
                  } as MenuItem
                ]
              : []),
            ...Object.keys(prefs.scripts).map(
              (name) =>
                ({
                  id: 'script:' + name,
                  label: `اجرای «${name}»`,
                  icon: <PlayIcon />
                }) as MenuItem
            ),
            { sep: true } as MenuItem,
            { id: 'exportCsv', label: t('صدور فهرست (CSV)'), icon: <DocIcon /> } as MenuItem,
            { id: 'exportPdf', label: t('صدور فهرست (PDF)'), icon: <PdfIcon /> } as MenuItem
          ])
    ]

    // an mp3 under the cursor is the target; otherwise every selected mp3 of the pane
    const audioSel = remoteHere ? [] : audioTargets(path, me.sel)
    const detailItems: MenuItem[] = [
      { id: 'edit', label: t('ویرایش یا گالری'), key: 'F4', icon: <RenameIcon /> },
      ...(remoteHere
        ? []
        : [
            { id: 'label', label: t('برچسب رنگی…'), icon: <PaletteIcon /> } as MenuItem,
            { id: 'rate', label: t('امتیاز و توضیح…'), icon: <StarIcon /> } as MenuItem,
            ...(audioSel.length
              ? [
                  {
                    id: 'tags',
                    label:
                      audioSel.length > 1
                        ? t('برچسب‌های صوتی… ({n})', { n: fa(audioSel.length) })
                        : t('برچسب‌های صوتی…'),
                    icon: <AudioIcon />
                  } as MenuItem
                ]
              : []),
            { id: 'convert', label: t('تبدیل تصاویر…'), icon: <ImageIcon /> } as MenuItem
          ])
    ]

    return [
      ...entryMenu,
      {
        id: 'newMenu',
        label: t('جدید'),
        icon: <PlusIcon />,
        children: [
          ...buildNewMenuItems(true),
          ...(shortcutItem ? ([{ sep: true }, shortcutItem] as MenuItem[]) : [])
        ]
      },
      {
        id: 'group-operations',
        label: t('عملیات فایل'),
        icon: <CopyIcon />,
        children: operations
      },
      {
        id: 'group-folder',
        label: t('پوشه و نمایش'),
        icon: <FolderIcon />,
        children: folderItems
      },
      {
        id: 'group-system',
        label: t('مسیر و سیستم'),
        icon: <DriveIcon />,
        children: systemItems
      },
      {
        id: 'group-details',
        label: t('برچسب و جزئیات'),
        icon: <StarIcon />,
        children: detailItems
      },
      // the entry's own sheet is the last row
      { sep: true },
      { id: 'properties', label: t('ویژگی‌ها…'), key: 'Alt+Enter', icon: <InfoIcon /> }
    ]
  }

  /** Icon-only row at the bottom of the context menu, Windows-style. */
  const quickActions = (): MenuAction[] => {
    if (!panes || menu?.tab != null) return []
    const me = panes[active]
    const path = menu?.path ?? null
    const targets = menuTargets(me.sel, path)
    const dirEntry = path ? entryOf(active, path) : null
    const dest = dirEntry?.dir && path ? path : tabOf(me)
    const canPaste =
      !!clip?.paths.length && !(clip.cut && clip.paths.every((p) => dirOf(p) === dest))
    return [
      { id: 'quickCut', label: t('بریدن'), icon: <CutIcon />, disabled: !targets.length },
      { id: 'quickCopy', label: t('کپی'), icon: <CopyIcon />, disabled: !targets.length },
      { id: 'quickPaste', label: t('جایگذاری'), icon: <PasteIcon />, disabled: !canPaste },
      { id: 'quickDelete', label: t('حذف'), icon: <TrashIcon />, danger: true, disabled: !targets.length },
      {
        id: 'quickDeleteForever',
        label: t('حذف قطعی'),
        icon: <TrashXIcon />,
        danger: true,
        disabled: !targets.length
      }
    ]
  }

  /** Entries the colour dots apply to: the clicked row(s), or the open folder on blank space. */
  const colorTargets = (): string[] => {
    if (!panes || menu?.tab != null) return []
    const me = panes[active]
    const path = menu?.path ?? null
    if (!path) return [tabOf(me)]
    return menuTargets(me.sel, path)
  }

  const applyEntryColor = (color: string): void => {
    const targets = colorTargets()
    if (!targets.length) return
    const dirs = targets.filter((p) => entryOf(active, p)?.dir)
    const files = targets.filter((p) => {
      const e = entryOf(active, p)
      return !!e && !e.dir
    })
    void Promise.all([
      ...dirs.map((d) => api.setMeta(d, { color })),
      ...files.map((f) => api.setEntryColor(dirOf(f), baseName(f), color))
    ]).then(() => {
      setTabIconTick((n) => n + 1)
      reloadAll()
      setNote(color ? t('رنگ اعمال شد') : t('رنگ برداشته شد'))
    })
  }

  /** The extra circle beside the colours opens the folder's colour/icon sheet. */
  const swatchAction = (): { title: string; icon: React.ReactNode; onClick(): void } | undefined => {
    // blank space is the open folder itself and has no row in its own listing, so it counts as a dir
    const dirs = colorTargets().filter((p) => (menu?.path ? entryOf(active, p)?.dir : true))
    if (!dirs.length) return undefined
    return {
      title: t('انتخاب آیکون پوشه'),
      icon: <PaletteIcon size={11} />,
      onClick: () => void openFolderLookAt(dirs)
    }
  }

  const colorSwatches = (): { value: string; label: string; active?: boolean }[] | undefined => {
    const dirs = colorTargets()
    if (!dirs.length) return undefined
    const path = menu?.path ?? null
    const colors = path ? dirs.map((d) => entryOf(active, d)?.color ?? '') : []
    const activeColor = colors.length && colors.every((c) => c === colors[0]) ? colors[0] : null
    return [
      { value: '', label: t('بدون رنگ'), active: activeColor === '' },
      ...FOLDER_COLORS.map((c) => ({
        value: c.value,
        label: t(c.name),
        active: activeColor === c.value
      }))
    ]
  }

  const sourceOf = (i: number) => {
    const me = panes?.[i]
    if (!me) return []
    const s = sortOf(i)
    return orderEntries(paneEntries(me), s.key, s.asc, me.filter, prefs.foldersFirst)
  }

  const imagesOf = (i: number) => sourceOf(i).filter((e) => !e.dir && isImage(e.ext))

  const openGallery = (i: number, path?: string) => {
    const me = panes?.[i]
    // inside an archive there are no readable thumbs: unpack the picked member and show that
    if (me?.archive) {
      const e = entryOf(i, path ?? me.sel[0] ?? null)
      if (e && !e.dir) void openArchiveMember(i, e)
      else setNote(t('یک فایل داخل آرشیو انتخاب کن'))
      return
    }
    const images = imagesOf(i)
    if (!images.length) return
    const start = path ?? panes?.[i].sel[0] ?? images[0].path
    const found = images.some((x) => x.path === start) ? start : images[0].path
    // in inline mode the gallery is one of the pane's viewers, like the editor and the readers
    if (prefs.inlineViewers) {
      openDock('gallery', found, i, images)
      return
    }
    setGallery({ images, start: found })
  }

  const navPreviewImage = (target: number, delta: number) => {
    const pv = panes?.[target].preview
    if (!pv) return
    const images = imagesOf(pv.from)
    const at = images.findIndex((e) => e.path === pv.entry.path)
    if (at < 0) return
    const next = images[(at + delta + images.length) % images.length]
    setPanes((p) => p && patch(p, target, { preview: { entry: next, from: pv.from } }))
  }

  const toggleFullscreen = async () => {
    const on = !fullscreen
    setFullscreen(on)
    await api.window.setFullscreen(on)
  }

  const exitVirtual = (i: number) =>
    setPanes((p) => p && patch(p, i, { virtual: null, results: null, archive: null, archiveDir: '', sel: [] }))

  const openRename = (i: number) => {
    if (!panes) return
    // after a click on the empty space nothing is highlighted, but the cursor row is still the
    // thing the user is pointing at (F2 must rename it, on every platform)
    const remembered =
      navAnchor.current && visibleOf(i).some((e) => e.path === navAnchor.current) ? [navAnchor.current] : []
    const sel = panes[i].sel.length ? panes[i].sel : remembered
    if (sel.length > 1) setRenameTargets(sel)
    else if (sel.length === 1) setPrompt({ kind: 'rename', value: baseName(sel[0]) })
    else setNote(t('چیزی انتخاب نشده'))
  }

  const visibleOf = (i: number) => {
    const pane = panes?.[i]
    if (!pane) return []
    // must match Pane exactly (pins, labels, ratings): the keyboard cursor indexes into this list
    const s = sortOf(i)
    return orderEntries(
      paneEntries(pane),
      s.key,
      s.asc,
      pane.filter,
      prefs.foldersFirst,
      new Set(pane.listing?.pins ?? []),
      pane.listing?.labels ?? {},
      pane.listing?.ratings ?? {}
    )
  }

  /** Arrow keys move the selection; shift keeps the range from `navAnchor`. */
  const moveSel = (move: NavMove, extend: boolean) => {
    if (!panes) return
    const list = visibleOf(active)
    if (!list.length) return
    const paths = list.map((e) => e.path)
    const me = panes[active]
    // after a click on the empty space nothing is highlighted, but the cursor is still there
    const focusPath = me.sel[me.sel.length - 1] ?? (navAnchor.current || '')
    const here = focusPath ? paths.indexOf(focusPath) : -1
    const m = metrics.current[active] ?? { cols: 1, rows: 20 }
    const next = navIndex(here, move, paths.length, viewOf(active) !== 'list' ? m.cols : 1, m.rows)
    if (next < 0) return
    const path = paths[next]
    if (extend) {
      // after a mouse click the anchor is gone; extend from the focused row instead of the target
      const last = me.sel[me.sel.length - 1] ?? ''
      const from = navAnchor.current && paths.includes(navAnchor.current)
        ? navAnchor.current
        : last && paths.includes(last)
          ? last
          : path
      const at = paths.indexOf(from)
      const lo = Math.min(at, next)
      const hi = Math.max(at, next)
      setPanes((p) => p && patch(p, active, { sel: paths.slice(lo, hi + 1) }))
    } else {
      navAnchor.current = path
      setPanes((p) => p && patch(p, active, { sel: [path] }))
    }
    if (previewOn && !panes?.[active]?.archive) setPreviewPath(path)
    followEditor(active, [path])
    setReveal((r) => ({ pane: active, path, tick: r.tick + 1 }))
  }

  /**
   * With the side preview open, the arrows keep walking the file list even when the focus is on a
   * preview control (the video player, the PDF canvas, an audio element). Those components handle
   * arrows for themselves; in the file manager the same keys mean «next/previous file», and the
   * capture phase runs before their handlers. A text field still keeps its own arrows.
   */
  useEffect(() => {
    if (!previewOn || dockDoc) return
    const onNav = (ev: KeyboardEvent): void => {
      const el = ev.target as HTMLElement | null
      const typing =
        !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
      if (typing || ev.ctrlKey || ev.metaKey || ev.altKey) return
      if (
        editor ||
        gallery ||
        menu ||
        columnMenu ||
        marksMenu ||
        markRowMenu ||
        cloudRowMenu ||
        sortMenu ||
        settingsOpen ||
        openWith ||
        propsFor ||
        breakdownFor ||
        confirmAsk ||
        syncOpen ||
        drivesPageOpen
      )
        return
      const straight: Record<string, NavMove> = {
        ArrowUp: 'up',
        ArrowDown: 'down',
        PageUp: 'pageUp',
        PageDown: 'pageDown',
        Home: 'first',
        End: 'last'
      }
      let move = straight[ev.key]
      if (
        !move &&
        (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') &&
        viewOf(active) !== 'list'
      ) {
        move = sidewaysMove(ev.key, document.documentElement.dir === 'rtl')
      }
      if (!move) return
      ev.preventDefault()
      ev.stopPropagation()
      typedBuf.current = ''
      moveSel(move, ev.shiftKey)
    }
    window.addEventListener('keydown', onNav, true)
    return () => window.removeEventListener('keydown', onNav, true)
    // the closure reads the current pane/preview state; re-registering is cheaper than stale keys
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewOn, dockDoc, active, panes])

  /**
   * Open the sync workspace for the two panes. The pill's direction is written into prefs so the
   * next open (and the saved job) starts from the same choice; the workspace still owns the run.
   */
  const openSync = (mode?: SyncMode) => {
    // «Sync with the other pane» is a two-pane job: in the single view, reveal the other pane
    // instead of a dead-end note. The pane keeps whatever folder it already had.
    if (prefs.layout !== 'dual') updatePrefs({ layout: 'dual' })
    // pane 0 is «left» and pane 1 is «right», whatever pane the user clicked last
    const left = tabOf(panes![0])
    const right = tabOf(panes![1])
    if (!right || right === left) {
      setNote(t('پنجرهٔ مقابل پوشهٔ دیگری باشد'))
      return
    }
    if (mode) updatePrefs({ syncPairDirs: { ...prefs.syncPairDirs, [pairKey(left, right)]: mode } })
    setSyncKey((k) => k + 1)
    setSyncOpen({ left, right })
  }

  const openSyncJob = (job: SyncJob) => {
    updatePrefs({ syncPairDirs: { ...prefs.syncPairDirs, [pairKey(job.left, job.right)]: job.direction } })
    setSyncKey((k) => k + 1)
    setSyncOpen({ left: job.left, right: job.right })
  }

  const openDiff = async () => {
    const me = panes![active]
    if (me.sel.some((p) => remoteGuard(p))) return
    if (me.sel.length !== 2) {
      setNote(t('برای مقایسه دو فایل را انتخاب کن'))
      return
    }
    const [a, b] = me.sel
    const r = await api.diffFiles(a, b)
    setDiff({ a, b, result: r })
  }

  /** One file against its committed version: the same dialog the two-file compare uses. */
  const openGitDiff = async (file: string) => {
    const r = await api.gitDiffHead(file)
    if (!r) {
      setNote(t('این فایل در گیت نیست'))
      return
    }
    setDiff({ a: r.base, b: baseName(file), result: r.result })
  }

  /**
   * Removing a cloud: the binding goes first; the account and its keyring entry only when no other
   * binding still uses it — otherwise a second folder on the same Google Drive would be orphaned.
   */
  const removeCloud = async (b: CloudBinding): Promise<void> => {
    try {
      await api.cloud.bindingRemove(b.id)
      const after = await api.cloud.list()
      if (!after.bindings.some((x) => x.accountId === b.accountId)) await api.cloud.accountRemove(b.accountId)
      setClouds(await api.cloud.list())
      setNote(t('ابر حذف شد'))
    } catch (e) {
      setNote(String((e as Error)?.message ?? e))
      void api.cloud.list().then(setClouds, () => undefined)
    }
  }

  const RUN: Record<CommandId, () => void> = {
    newItem: () => openNewMenu(),
    sync: () => void openSync(),
    cloud: () => setCloudOpen(true),
    diff: () => void openDiff(),
    copy: () => void runSel(active, 'copy'),
    move: () => void runSel(active, 'move'),
    copyFiles: () => void copySelection(false),
    cutFiles: () => void copySelection(true),
    paste: () => void pasteClipboard(tabOf(panes![active])),
    edit: () => {
      const p = panes![active].sel[0]
      if (p) editOrGallery(active, p)
      else setNote(t('چیزی انتخاب نشده'))
    },
    rename: () => openRename(active),
    batchRename: () => openRename(active),
    mkdir: () => setPrompt({ kind: 'mkdir', value: '' }),
    compress: () => openCompress(active),
    extract: () => openExtract(active),
    trash: () => void runSel(active, prefs.trashByDefault ? 'trash' : 'delete'),
    hardDelete: () => void runSel(active, 'delete'),
    size: () => void computeSizes(active),
    refresh: () => void load(active, tabOf(panes![active])),
    up: () => up(active),
    previewPane: togglePreview,
    music: () => {
      // the command doubles as the switch: it turns the module on and shows the panel
      if (!prefs.musicPlayer) updatePrefs({ musicPlayer: true })
      if (musicState().open) closeMusic()
      else openMusicPanel()
      setPreviewOn(true)
    },
    videoWindow: () => {
      const picked = panes![active].sel[0]
      const sel = picked ? entryOf(active, picked) : null
      const target =
        sel && !sel.dir && isVideo(sel.ext)
          ? sel
          : visibleOf(active).find((e) => !e.dir && isVideo(e.ext))
      if (!target) {
        setNote(t('ویدیویی در این پوشه نیست'))
        return
      }
      setPreviewOn(false)
      setPreviewPath(null)
      void api.app.openViewer('video', target.path)
    },
    gallery: () => openGallery(active),
    flat: () => void runFlat(active),
    dupes: () => void runDupes(active),
    undo: () => void doUndo(),
    redo: () => void doRedo(),
    download: () => setDownloadOpen(true),
    rules: () => setRulesOpen(true),
    selectAll: () =>
      setPanes((p) => p && patch(p, active, { sel: visibleOf(active).map((e) => e.path) })),
    filter: () => setFilterTicks((ticks) => ticks.map((n, j) => (j === active ? n + 1 : n))),
    hidden: () => setHidden((h) => !h),
    bookmark: () => toggleMark(active),
    newTab: () => addTab(active, tabOf(panes![active])),
    closeTab: () => closeTabOrWindow(),
    closeViewer: () => {
      if (dockDoc) setDockDoc(null)
      else if (gallery) {
        setGallery(null)
        if (fullscreen) void toggleFullscreen()
      } else if (editor) {
        setEditor(null)
        setEditorMax(false)
      }
    },
    reopenTab,
    nextTab: () => {
      setDockDoc(null)
      setPanes(
        (p) =>
          p && patch(p, active, { ti: (p[active].ti + 1) % p[active].tabs.length, sel: [] })
      )
    },
    addressBar: () => setAddrTicks((ticks) => ticks.map((n, j) => (j === active ? n + 1 : n))),
    toggleView: () => setView(cycleView(viewOf(active))),
    zoomIn: () => updatePrefs({ tileSize: Math.min(240, prefs.tileSize + 8) }),
    zoomOut: () => updatePrefs({ tileSize: Math.max(80, prefs.tileSize - 8) }),
    toggleLayout: () => updatePrefs({ layout: prefs.layout === 'dual' ? 'single' : 'dual' }),
    terminal: () => {
      if (remoteGuard(tabOf(panes![active]))) return
      void api.openTerminal(tabOf(panes![active]), prefs.terminal).then((r) => {
        if ('error' in r) setNote(`ترمینال باز نشد — ${r.error}`)
      })
    },
    reveal: () => {
      const p = panes![active].sel[0] ?? tabOf(panes![active])
      void api.reveal(p)
    },
    searchIndex: () => setSearchOpen(true),
    checkUpdate: () => {
      setNote(t('بررسی به‌روزرسانی…'))
      void api.update.check(true).then((u) => {
        setUpdate(u)
        setNote(
          u.error
            ? `بررسی نشد — ${u.error}`
            : u.newer
              ? `نسخهٔ تازه ${u.latest} موجود است`
              : `نسخهٔ ${u.current} به‌روز است`
        )
      })
    },
    indexSizes: () => {
      const dirs = visibleOf(active).filter((e) => e.dir).map((e) => e.path)
      if (!dirs.length) {
        setNote(t('پوشه‌ای در فهرست نیست'))
        return
      }
      setNote(t('اندازه از ایندکس…'))
      void api.search.sizes(dirs).then((sizes) => {
        const found = Object.keys(sizes).length
        setSizes((prev) => {
          const next = { ...prev }
          for (const [dir, v] of Object.entries(sizes)) next[dir] = fmtSize(v.bytes, false, prefs.sizeFormat)
          return next
        })
        setNote(found ? `${found} پوشه از ایندکس پر شد` : t('این پوشه‌ها در ایندکس نیستند'))
      })
    },
    presets: () => setPresetsOpen(true),
    saveFormat: () => {
      const dir = tabOf(panes![active])
      const fmt: FolderView = folderFormatFor(
        { view, columns: prefs.columns, sortKey: sort.key, sortAsc: sort.asc },
        prefs.rememberFolderView
      )
      void api
        .setFormat(dir, fmt)
        .then(() => setNote(t('قالب این پوشه ذخیره شد')))
    },
    look: () => void openFolderLook(active),
    properties: () => {
      // nothing selected = the folder that is open, same as right-clicking its blank area
      const p = panes![active].sel[0] ?? tabOf(panes![active])
      if (p) setPropsFor(p)
    },
    prefs: () => setSettingsOpen(true),
    remote: () => setRemoteOpen(true),
    bookmarkBar: () => updatePrefs({ bookmarkBar: prefs.bookmarkBar === false })
  }

  /**
   * MCP UI bridge. Everything an agent cannot do on the filesystem alone (navigation, selection,
   * tabs, dialogs, commands) arrives here; `uiHandler` always reads the latest render's state.
   */
  const uiHandler = useRef<(msg: unknown) => void>(() => {})
  /** messages that arrived during boot, replayed once the panes exist */
  const pendingUi = useRef<unknown[]>([])
  const cmdQueue = useRef<{ id: CommandId; pane: number } | null>(null)
  const runRef = useRef(RUN)
  runRef.current = RUN

  useEffect(() => {
    if (!panes || !pendingUi.current.length) return
    for (const m of pendingUi.current.splice(0)) uiHandler.current(m)
  }, [panes])

  useEffect(() => {
    const q = cmdQueue.current
    if (!q || q.pane !== active) return
    cmdQueue.current = null
    runRef.current[q.id]?.()
  }, [active, panes])

  uiHandler.current = (msg) => {
    const m = (msg ?? {}) as { tool?: string; args?: Record<string, any>; prefs?: Partial<Prefs> }
    const tool = String(m.tool ?? '')
    const a = m.args ?? {}
    if (!tool) return
    // the window restores its session after the first render; an early call waits for that
    if (!panes) {
      pendingUi.current.push(msg)
      return
    }
    const pane = Number.isInteger(a.pane) ? Math.min(panes.length - 1, Math.max(0, Number(a.pane))) : active
    const me = panes[pane]
    const str = (v: unknown) => (typeof v === 'string' ? v : '')
    // navigation/selection/filtering focus the pane they act on, so a following `command` targets it
    if ((tool === 'goto' || tool === 'select' || tool === 'filter') && pane !== active) setActive(pane)
    switch (tool) {
      case 'note':
        setNote(str(a.text))
        break
      case 'prefs_set': {
        const patch = (m.prefs ?? a.patch ?? {}) as Partial<Prefs>
        const next = mergePrefs({ ...prefs, ...patch })
        setPrefs(next)
        void api.state.setPrefs(next)
        if (patch.titlebar !== undefined || patch.rounded !== undefined) {
          void api.window.setChrome({
            customTitlebar: next.titlebar === 'app',
            rounded: next.rounded
          })
        }
        break
      }
      case 'command': {
        const id = str(a.id) as CommandId
        if (!Object.hasOwn(RUN, id)) {
          setNote(`unknown command: ${id}`)
          break
        }
        if (pane !== active) {
          cmdQueue.current = { id, pane }
          setActive(pane)
        } else RUN[id]()
        break
      }
      case 'goto': {
        const path = str(a.path)
        if (path) go(pane, path)
        break
      }
      case 'select':
        setPanes((p) =>
          p && patch(p, pane, { sel: (Array.isArray(a.paths) ? a.paths : []).filter((x) => typeof x === 'string') })
        )
        break
      case 'filter':
        setPanes((p) => p && patch(p, pane, { filter: str(a.text) }))
        break
      case 'tab': {
        const action = str(a.action)
        const target = typeof a.path === 'string' && me.tabs.includes(a.path) ? a.path : me.tabs[me.ti]
        const idx = me.tabs.indexOf(target)
        if (action === 'new') addTab(pane, str(a.path) || tabOf(me))
        else if (action === 'close') closeTab(pane, idx)
        else if (action === 'reopen') reopenTab()
        else if (action === 'next')
          setPanes((p) => p && patch(p, pane, { ti: (p[pane].ti + 1) % p[pane].tabs.length, sel: [] }))
        else if (action === 'prev')
          setPanes(
            (p) =>
              p &&
              patch(p, pane, {
                ti: (p[pane].ti - 1 + p[pane].tabs.length) % p[pane].tabs.length,
                sel: []
              })
          )
        else if (action === 'select' && idx >= 0) setPanes((p) => p && patch(p, pane, { ti: idx, sel: [] }))
        else if (action === 'rename')
          setPanes((p) => {
            if (!p) return p
            const names = { ...p[pane].tabNames }
            if (str(a.name).trim()) names[target] = str(a.name).trim()
            else delete names[target]
            return patch(p, pane, { tabNames: names })
          })
        else if (action === 'lock')
          setPanes((p) => {
            if (!p) return p
            const curPane = p[pane]
            const targetIdx = typeof a.tab === 'number' ? a.tab : curPane.ti
            const tabId = curPane.tabIds?.[targetIdx] ?? ('t_' + targetIdx)
            const locks = { ...curPane.tabLocks }
            if (a.on === false) delete locks[tabId]
            else locks[tabId] = true
            return patch(p, pane, { tabLocks: locks })
          })
        else if (action === 'color') {
          const next = { ...prefs.tabColors }
          if (str(a.color)) next[target] = str(a.color)
          else delete next[target]
          updatePrefs({ tabColors: next })
        }
        break
      }
      case 'bookmark': {
        const path = str(a.path) || bookmarkTarget(pane)
        if (!path) break
        if (a.action === 'remove') {
          setMarks((x) => x.filter((y) => y !== path))
          setMarkNames((names) => {
            if (!(path in names)) return names
            const next = { ...names }
            delete next[path]
            return next
          })
        }
        else if (a.action === 'add') setMarks((x) => (x.includes(path) ? x : [...x, path]))
        else setMarks((x) => (x.includes(path) ? x.filter((y) => y !== path) : [...x, path]))
        break
      }
      case 'open_editor': {
        const path = str(a.path) || me.sel[0]
        if (path) openEditor(path)
        else setNote(t('چیزی انتخاب نشده'))
        break
      }
      case 'open_gallery':
        openGallery(pane, str(a.path) || undefined)
        break
      case 'open_preview': {
        if (str(a.path)) setPreviewPath(str(a.path))
        setPreviewOn(a.on !== false)
        break
      }
      case 'properties_dialog': {
        const path = str(a.path) || me.sel[0]
        if (path) setPropsFor(path)
        break
      }
    }
  }

  useEffect(() => api.mcp.onUi((m) => uiHandler.current(m)), [])

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const el = ev.target as HTMLElement | null
      const typing =
        !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
      if (!panes) return
      // Diagnostics for the Ctrl/Cmd chords (copy/cut/paste): shows whether the key arrives at all
      // and which open surface could be swallowing it.
      if ((ev.ctrlKey || ev.metaKey) && ev.key) {
        const open = [
          editor && 'editor',
          gallery && 'gallery',
          menu && 'menu',
          columnMenu && 'columnMenu',
          marksMenu && 'marksMenu',
          settingsOpen && 'settings',
          propsFor && 'props',
          syncOpen && 'sync'
        ].filter(Boolean)
        dragLog(
          `key ${ev.ctrlKey ? 'Ctrl' : 'Cmd'}+${ev.key} target=${el?.tagName ?? '-'} ` +
            `typing=${typing} open=${open.join(',') || '-'}`
        )
      }
      if (confirmAsk) {
        if (ev.key === 'Enter') {
          ev.preventDefault()
          const ask = confirmAsk
          setConfirmAsk(null)
          void runRemove(ask.kind, ask.paths)
          return
        }
        if (ev.key === 'Escape') {
          ev.preventDefault()
          setConfirmAsk(null)
          return
        }
        return
      }
      // a modal owns the keyboard: deleting behind the properties sheet would be invisible
      // an inline viewer owns the pane: file shortcuts must not act on the list hidden behind it,
      // but Ctrl+L still turns its breadcrumbs into the address field
      if (dockDoc) {
        if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && ev.key.toLowerCase() === 'l') {
          ev.preventDefault()
          setAddrTicks((ticks) => ticks.map((n, j) => (j === active ? n + 1 : n)))
          return
        }
        if (ev.key === 'Escape' && !typing) {
          ev.preventDefault()
          setDockDoc(null)
        }
        return
      }
      if (editor || gallery || menu || columnMenu || marksMenu || markRowMenu || cloudRowMenu || sortMenu || settingsOpen || openWith || propsFor || breakdownFor || confirmAsk || syncOpen) return
      // the drives page owns its own controls; file-manager shortcuts must not operate on a pane
      // that is currently hidden behind it.
      if (drivesPageOpen) {
        if (ev.key === 'Escape') {
          ev.preventDefault()
          setDrivesPageOpen(false)
        }
        return
      }
      const me = panes[active]

      // Alt+←/→ is back/forward, but not in a text field (⌥←/→ is word-wise cursor movement
      // on macOS) and not when a system chord (⌃/⌘) is involved
      if (
        !typing &&
        ev.altKey &&
        !appModifier(ev) &&
        (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')
      ) {
        ev.preventDefault()
        jump(active, ev.key === 'ArrowLeft' ? -1 : 1)
        return
      }
      // The floating name filter has no use for Up/Down (a one-line field never moves its caret
      // that way), so those keys keep driving the file cursor while it is open — this is the state
      // a screenshot after a type-ahead is in, and dead arrows there look like a broken app.
      const nameFilter = typing && !!el && !!el.closest('.filter-float .filter')
      if (typing && !nameFilter) return
      if (nameFilter) {
        const nav = ev.key === 'ArrowDown' ? 'down' : ev.key === 'ArrowUp' ? 'up' : ev.key === 'PageDown' ? 'pageDown' : ev.key === 'PageUp' ? 'pageUp' : null
        if (!nav) return
        ev.preventDefault()
        el.blur()
        const list = document.querySelector('.pane.active .rows') as HTMLElement | null
        list?.focus({ preventScroll: true })
        typedBuf.current = ''
        moveSel(nav, ev.shiftKey)
        return
      }

      // Desktop conventions that are not user commands (⌘Q / ⌘W, ⌘↑, Delete, F11, …)
      const sys = systemShortcut(ev, api.platform)
      if (sys) {
        ev.preventDefault()
        switch (sys) {
          case 'close-window':
            closeTabOrWindow()
            return
          case 'quit':
            void api.app.quit()
            return
          case 'fullscreen':
            void toggleFullscreen()
            return
          case 'up':
            up(active)
            return
          case 'trash':
            RUN.trash()
            return
          case 'back':
            jump(active, -1)
            return
          case 'forward':
            jump(active, 1)
            return
          case 'properties': {
            // nothing selected = the folder that is open, same as right-clicking its blank area
            const p = me.sel[me.sel.length - 1] ?? tabOf(me)
            if (p) setPropsFor(p)
            return
          }
          case 'open': {
            const p = me.sel[0]
            if (p) openEntry(active, p)
            return
          }
          case 'new-folder':
            setPrompt({ kind: 'mkdir', value: '' })
            return
          case 'rename':
            openRename(active)
            return
          case 'address':
            setAddrTicks((ticks) => ticks.map((n, j) => (j === active ? n + 1 : n)))
            return
          case 'prev-tab':
            if (me.tabs.length > 1) {
              setPanes(
                (p) =>
                  p &&
                  patch(p, active, {
                    ti: (p[active].ti - 1 + p[active].tabs.length) % p[active].tabs.length,
                    sel: []
                  })
              )
            }
            return
        }
      }

      // double-tapping Shift opens global search; never while typing, and a slow second tap is ignored
      if (ev.key === 'Shift' && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.repeat) {
        const now = Date.now()
        if (prefs.doubleShiftSearch && now - lastShift.current < 420) {
          lastShift.current = 0
          ev.preventDefault()
          setSearchOpen(true)
          return
        }
        lastShift.current = now
      }

      // the keyboard menu key (and Shift+F10) opens the same menu as right-click
      if (ev.key === 'ContextMenu' || (ev.shiftKey && ev.key === 'F10')) {
        ev.preventDefault()
        const selected = me.sel[me.sel.length - 1] ?? null
        const row = document.querySelector(
          '.pane.active .row.on, .pane.active .tile.on'
        ) as HTMLElement | null
        const rect = row?.getBoundingClientRect()
        setMenu({
          path: selected,
          x: rect ? Math.round(rect.left + Math.min(48, rect.width / 2)) : Math.round(window.innerWidth / 2),
          y: rect ? Math.round(rect.bottom - 2) : Math.round(window.innerHeight / 2)
        })
        return
      }

      // list/grid cursor first: these are navigation, not commands, and they never scroll the pane
      const NAV: Record<string, NavMove> = {
        ArrowUp: 'up',
        ArrowDown: 'down',
        PageUp: 'pageUp',
        PageDown: 'pageDown',
        Home: 'first',
        End: 'last'
      }
      // Plain arrows move the selection. With Ctrl/Cmd held they belong to macOS (⌃↑ Mission
      // Control, ⌃↓ app windows, ⌃←/→ Spaces, ⌘↑/↓ document ends, ⌘←/→ line ends) — swallowing
      // them with preventDefault made every one of those system shortcuts dead in this window.
      const move = appModifier(ev) ? undefined : NAV[ev.key]
      if (move) {
        ev.preventDefault()
        typedBuf.current = ''
        moveSel(move, ev.shiftKey)
        return
      }
      // ←/→ walk the cells of a grid/compact pane; a list keeps them free (Alt+←/→ is history).
      const sideways = (key: string): NavMove =>
        sidewaysMove(key as 'ArrowLeft' | 'ArrowRight', document.documentElement.dir === 'rtl')
      const sideKey = ev.key === 'ArrowLeft' || ev.key === 'ArrowRight'
      if (!appModifier(ev) && sideKey && viewOf(active) !== 'list') {
        ev.preventDefault()
        typedBuf.current = ''
        moveSel(sideways(ev.key), ev.shiftKey)
        return
      }
      if (appModifier(ev) && sideKey) {
        // in a grid the arrows walk the cells; in a list they do what Krusader does: up / open
        if (viewOf(active) !== 'list') {
          ev.preventDefault()
          moveSel(sideways(ev.key), ev.shiftKey)
          return
        }
        ev.preventDefault()
        if (ev.key === 'ArrowLeft') up(active)
        else if (me.sel[0]) openEntry(active, me.sel[0])
        return
      }

      // keys that stay hard: they are navigation inside the selection, not commands
      if (ev.key === 'Tab' && !ev.ctrlKey) {
        ev.preventDefault()
        setActive((a) => 1 - a)
        return
      }
      // Enter opens on every platform (macOS reports the Return key as «Enter»; the numpad one is
      // the same). With the highlight dropped by an empty-space click, the remembered cursor row
      // is what opens.
      if ((ev.key === 'Enter' || ev.key === 'Return') && !ev.altKey && !ev.ctrlKey && !ev.metaKey) {
        ev.preventDefault()
        const cell = me.sel[0] ?? (navAnchor.current || '')
        if (cell && visibleOf(active).some((e) => e.path === cell)) openEntry(active, cell)
        return
      }
      if (ev.key === 'Escape') {
        ev.preventDefault()
        typedBuf.current = ''
        setPanes((p) => p && patch(p, active, { sel: [], filter: '' }))
        return
      }
      // Ctrl+1…9 switches tabs; the digit is read by position so a Persian layout's «۱» works
      const tabDigit = /^[1-9]$/.test(ev.key) ? ev.key : physicalKey(ev.code)
      if (ev.ctrlKey && /^[1-9]$/.test(tabDigit)) {
        ev.preventDefault()
        jumpTab(Number(tabDigit) - 1)
        return
      }

      // type-ahead: a plain character starts finding in the folder that is open right now.
      // Space is the gallery key and Backspace is "up", so those only feed the buffer once it has text.
      const pick = (hit: Entry) => {
        navAnchor.current = hit.path
        setPanes((p) => p && patch(p, active, { sel: [hit.path] }))
        setReveal({ pane: active, path: hit.path, tick: Date.now() })
      }
      const findTyped = () => {
        const needle = typedBuf.current.toLowerCase()
        if (!needle) return null
        return visibleOf(active).find((e) => e.name.toLowerCase().startsWith(needle)) ?? null
      }
      // typing narrows the list itself, the way a Linux file manager's quick filter does
      const applyTyped = () => {
        setPanes((p) => p && patch(p, active, { filter: typedBuf.current }))
        const hit = findTyped()
        if (hit) pick(hit)
      }
      if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key.length === 1 && ev.key !== ' ') {
        ev.preventDefault()
        if (Date.now() - typedAt.current > 800) typedBuf.current = ''
        typedBuf.current += ev.key
        typedAt.current = Date.now()
        applyTyped()
        return
      }
      if (ev.key === 'Backspace' && typedBuf.current) {
        ev.preventDefault()
        typedBuf.current = typedBuf.current.slice(0, -1)
        typedAt.current = Date.now()
        applyTyped()
        return
      }

      // everything else comes from the shortcut table, so the editor can rebind it
      for (const c of COMMANDS) {
        const accel = prefs.shortcuts[c.id] ?? c.key
        if (!accel || !matchAccel(accel, ev)) continue
        dragLog(`accel ${accel} -> ${c.id}`)
        ev.preventDefault()
        RUN[c.id]()
        return
      }
      // typing over the list starts a live name filter (type-ahead, no shortcut needed)
      if (
        !typing &&
        !ev.ctrlKey &&
        !ev.altKey &&
        !ev.metaKey &&
        !ev.isComposing &&
        ev.key.length === 1 &&
        ev.key !== ' '
      ) {
        ev.preventDefault()
        setPanes((p) => p && patch(p, active, { filter: ev.key }))
        setFilterTicks((ticks) => ticks.map((n, j) => (j === active ? n + 1 : n)))
      }
    }
    window.addEventListener('keydown', onKey)
    // macOS matches the Edit menu accelerators before the page, so ⌘C/⌘X/⌘V/⌘A/⌘Z never reach
    // `onKey`. With no text field focused the menu sends the key here and it is the same file
    // command as before; inside a field the menu already ran the native editing command.
    const offEdit = api.app.onEditCommand((id) => {
      const map: Record<string, CommandId> = {
        copy: 'copyFiles',
        cut: 'cutFiles',
        paste: 'paste',
        selectAll: 'selectAll',
        undo: 'undo'
      }
      const cmd = map[id]
      if (!cmd) return
      if (editor || gallery || menu || columnMenu || marksMenu || markRowMenu || sortMenu || settingsOpen || openWith || propsFor || breakdownFor || confirmAsk || syncOpen) return
      RUN[cmd]()
    })
    return () => {
      window.removeEventListener('keydown', onKey)
      offEdit()
    }
  })

  if (!panes) {
    return <div className="boot">{t(t('در حال آماده‌سازی…'))}</div>
  }

  const visible = visibleOf(active)
  const labelCounts = (() => {
    const labels = panes?.[active]?.listing?.labels ?? {}
    const counts: Record<string, number> = {}
    for (const id of Object.values(labels)) counts[id] = (counts[id] ?? 0) + 1
    return palette
      .map((p) => ({ ...p, count: counts[p.id] ?? 0 }))
      .filter((p) => p.count > 0)
  })()

  const selSize = (() => {
    const me = panes[active]
    const source = me.virtual && me.results ? me.results : (me.listing?.entries ?? [])
    return source.filter((e) => me.sel.includes(e.path)).reduce((n, e) => n + e.size, 0)
  })()
  const running = jobs.filter((j) => j.state === 'running' || j.state === 'paused').length
  /** the active pane's repository, shown in the footer as `branch ↑ahead ↓behind` */
  const gitNow = panes[active].git ?? null
  const liveJobs = jobs.filter(isLiveJob)
  // dialog first (the Windows default); «پس‌زمینه» falls back to the strip for this run only
  const dialogOn = prefs.jobsDisplay === 'dialog' && liveJobs.length > 0 && !progressMin
  // in dialog mode the strip is opt-in: nothing pops up at the bottom on its own
  const syncLive = !!syncProgress && syncProgress.state === 'running'
  const stripOn =
    prefs.jobsDisplay === 'strip'
      ? jobs.length > 0 || syncLive
      : (jobsStripOpen && jobs.length > 0) || syncLive
  // one cloud run at a time; the footer shows it wherever the user is
  const cloudRun = clouds?.status.find((st) => st.progress) ?? null
  const selEntry =
    panes[active].sel.length === 1 ? entryOf(active, panes[active].sel[0]) : undefined
  const selName = selEntry ? baseName(selEntry.path) : ''
  const selRating = selName ? (panes[active].listing?.ratings?.[selName] ?? 0) : 0
  const selLabel = selName
    ? palette.find((l) => l.id === panes[active].listing?.labels?.[selName])
    : undefined

  const searchRoots = prefs.searchRoots.length ? prefs.searchRoots : defaultSearchRoots(home)
  const sideOpen = previewOn || !!editor
  // in dual layout a single-tab pane keeps its strip when the other pane has tabs, so the two
  // sides do not sit at different heights
  const forceTabStrip =
    prefs.layout === 'dual' && !sideOpen && panes.some((p) => p.tabs.length > 1)
  // vertical tabs are a single-pane arrangement: in dual layout each pane keeps its own strip
  const tabsInSidebar = prefs.tabsVertical && prefs.layout === 'single'
  const dockContent = dockDoc ? (
    <Suspense fallback={<div className="preview-empty">{t('در حال بارگذاری…')}</div>}>
      {dockDoc.kind === 'pdf' ? (
        <DockPdf path={dockDoc.path} docked onClose={() => setDockDoc(null)} />
      ) : dockDoc.kind === 'office' ? (
        <DockOffice path={dockDoc.path} docked onClose={() => setDockDoc(null)} />
      ) : dockDoc.kind === 'code' ? (
        <DockCode path={dockDoc.path} docked onClose={() => setDockDoc(null)} />
      ) : dockDoc.kind === 'huge' ? (
        <DockHuge path={dockDoc.path} docked onClose={() => setDockDoc(null)} />
      ) : dockDoc.kind === 'epub' ? (
        <DockEpub path={dockDoc.path} theme={theme} docked onClose={() => setDockDoc(null)} />
      ) : dockDoc.kind === 'music' ? (
        <DockMusic docked onClose={() => setDockDoc(null)} onNote={setNote} />
      ) : dockDoc.kind === 'gallery' ? (
        <Gallery
          images={dockDoc.images ?? []}
          startPath={dockDoc.path}
          fullscreen={fullscreen}
          inline
          onSaved={setNote}
          onChanged={reloadAll}
          slideshowSec={prefs.slideshowSec}
          loop={prefs.galleryLoop}
          imageFormat={prefs.imageFormat}
          imageQuality={prefs.imageQuality}
          chrome={chrome}
          titlebarButtons={prefs.titlebarButtons}
          titlebarSide={prefs.titlebarSide}
          infoOpen={prefs.galleryInfo}
          onInfoToggle={(open) => updatePrefs({ galleryInfo: open })}
          onFullscreen={() => void toggleFullscreen()}
          onClose={() => {
            setDockDoc(null)
            if (fullscreen) void toggleFullscreen()
          }}
          onCurrentPath={(p) =>
            setDockDoc((d) => (d && d.kind === 'gallery' && d.path !== p ? { ...d, path: p } : d))
          }
        />
      ) : dockDoc.kind === 'media' ? (
        <PreviewPanel
          entry={entryOf(dockDoc.pane, dockDoc.path) ?? null}
          docked
          maxKB={prefs.previewMaxKB}
          pdfEditor={prefs.pdfEditor}
          officeEditor={prefs.officeEditor}
          odfEditor={prefs.odfEditor}
          csvEditor={prefs.csvEditor}
          theme={theme}
          onOpen={(p) => openExternal(p)}
          archiveEnabled={prefs.archiveEnabled}
          onBrowseArchive={(p) => {
            setDockDoc(null)
            void openArchive(dockDoc.pane, p)
          }}
          onClose={() => setDockDoc(null)}
          onNote={setNote}
        />
      ) : (
        <Editor
          key="editor-inline"
          path={dockDoc.path}
          theme={theme}
          docked
          onClose={() => setDockDoc(null)}
          onNote={setNote}
          onSaved={() => void load(dockDoc.pane, tabOf(panes![dockDoc.pane]))}
          pdfSplit={prefs.pdfSplit}
          onPdfSplit={(share) => updatePrefs({ pdfSplit: share })}
        />
      )}
    </Suspense>
  ) : null

  const sideContent = editor && !editorMax ? (
    <Editor
      key="editor-dock"
      path={editor}
      theme={theme}
      docked
      readMarkdown
      onToggleMax={() => setEditorMax(true)}
      onClose={() => setEditor(null)}
      onNote={setNote}
      onSaved={() => void load(active, tabOf(panes![active]))}
      pdfSplit={prefs.pdfSplit}
      onPdfSplit={(share) => updatePrefs({ pdfSplit: share })}
    />
  ) : previewOn && !gallery && !editorMax && !settingsOpen ? (
    <PreviewPanel
      entry={entryOf(active, previewPath) ?? null}
      maxKB={prefs.previewMaxKB}
      pdfEditor={prefs.pdfEditor}
      officeEditor={prefs.officeEditor}
      odfEditor={prefs.odfEditor}
      csvEditor={prefs.csvEditor}
      theme={theme}
      onOpen={(p) => openExternal(p)}
      archiveEnabled={prefs.archiveEnabled}
      // the panel belongs to the active pane, so «Browse archive» replaces that pane's listing
      // and closes the preview — otherwise it would sit empty on the archive's own entry
      onBrowseArchive={(p) => {
        setPreviewOn(false)
        setPreviewPath(null)
        void openArchive(active, p)
      }}
      onClose={() => setPreviewOn(false)}
      onNote={setNote}
    />
  ) : null

  const syncJob = syncOpen
    ? prefs.syncJobs.find((j) => j.left === syncOpen.left && j.right === syncOpen.right)
    : undefined
  const syncDir: SyncMode = syncOpen
    ? (prefs.syncPairDirs[pairKey(syncOpen.left, syncOpen.right)] ?? syncJob?.direction ?? 'ltr')
    : 'ltr'
  const remoteOff: CommandId[] = isRemotePath(curPath)
    ? ['flat', 'dupes', 'diff', 'compress', 'extract', 'terminal', 'look', 'saveFormat', 'indexSizes']
    : []
  // zoom only has a visible effect on the grid's tiles
  const gridOff: CommandId[] = activeView === 'grid' ? [] : ['zoomIn', 'zoomOut']
  const toolbarDisabled: CommandId[] = [...remoteOff, ...gridOff]
  // commands whose meaning is the other pane: pointless while only one pane is on screen
  const dualOnly: CommandId[] = ['copy', 'move', 'sync']
  const toolbarOn = prefs.toolbarVisible && prefs.toolbar.length > 0
  const viewerOpen = !!(dockDoc || gallery || editor)
  const barItems = [
    ...(toolbarOn && viewerOpen ? (['closeViewer'] as CommandId[]) : []),
    ...(prefs.toolbar as CommandId[]).filter(
      (id) => prefs.layout === 'dual' || !dualOnly.includes(id)
    )
  ]
  const barDisabledReason = (id: CommandId) =>
    id === 'zoomIn' || id === 'zoomOut' ? t('فقط در نمای شبکه') : undefined
  const runBarCommand = (id: CommandId, anchor?: { x: number; y: number }) => {
    if (id === 'newItem') openNewMenu(anchor)
    else RUN[id]?.()
  }
  // the full panel is either the inline dock or the preview panel's music mode
  const musicFullOpen =
    dockDoc?.kind === 'music' ||
    (!dockDoc && !editor && !editorMax && !gallery && !settingsOpen && previewOn && musicState().open)
  const reopenMusic = () => {
    openMusicPanel()
    const m = musicState()
    const p = m.items[m.index] ?? m.items[0]
    if (prefs.inlineViewers && p) {
      openDock('music', p, active)
      return
    }
    if (editor) setEditor(null)
    setPreviewOn(true)
  }

  return (
    <div className="app" data-layout={prefs.layout}>
      {editor && editorMax && (
        <Editor
          key="editor-max"
          path={editor}
          theme={theme}
          onToggleMax={() => setEditorMax(false)}
          onClose={() => setEditor(null)}
          onNote={setNote}
          onSaved={() => void load(active, tabOf(panes![active]))}
          pdfSplit={prefs.pdfSplit}
          onPdfSplit={(share) => updatePrefs({ pdfSplit: share })}
        />
      )}
      <header
        className="topbar"
        onDoubleClick={(ev) => {
          if (!chrome.customTitlebar) return
          if ((ev.target as HTMLElement).closest('button')) return
          void api.window.maximize()
        }}
      >
        <span className="logo-mark" title={t(t('مدیر فایل مکس'))}>
          {PURE_URL_BY_NAME['org.kde.dolphin'] ? (
            <img src={PURE_URL_BY_NAME['org.kde.dolphin']} alt="" draggable={false} />
          ) : (
            <FolderIcon />
          )}
        </span>
        <button
          className={'tb' + (ui.sidebarOpen ? ' on' : '')}
          title={t(t('سایدبار'))}
          onClick={() => setUi((u) => ({ ...u, sidebarOpen: !u.sidebarOpen }))}
        >
          <MenuIcon />
        </button>
        {!drivesPageOpen && !prefs.toolbarVisible && prefs.toolbar.length > 0 && (
          <CommandBar
            collapsed
            items={barItems}
            mode={prefs.toolbarMode}
            shortcuts={prefs.shortcuts}
            disabled={toolbarDisabled}
            disabledReason={barDisabledReason}
            onRun={runBarCommand}
          />
        )}
        {!drivesPageOpen && viewerOpen && !toolbarOn && (
          <button className="tb tb-close" title={t('بستن')} onClick={() => RUN.closeViewer()}>
            <XIcon size={13} />
          </button>
        )}
        <span className="spacer" />
        <button
          className={'tb' + (prefs.layout === 'dual' ? ' on' : '')}
          title={prefs.layout === 'dual' ? t('تک‌پنجره') : t('دوپنجره')}
          onClick={() => updatePrefs({ layout: prefs.layout === 'dual' ? 'single' : 'dual' })}
        >
          <SplitIcon />
        </button>
        <button
          className={'tb' + (previewOn ? ' on' : '')}
          title={t(t('پنل پیش‌نمایش (F3)'))}
          onClick={togglePreview}
        >
          <PreviewIcon />
        </button>
        <div className="view-switch" role="group" aria-label={t('تعویض نما')}>
          <button
            className={'tb' + (activeView === 'list' ? ' on' : '')}
            title={t('نمای فهرست')}
            aria-pressed={activeView === 'list'}
            onClick={() => setView('list')}
          >
            <ListIcon />
          </button>
          <button
            className={'tb' + (activeView === 'grid' ? ' on' : '')}
            title={t('نمای شبکه')}
            aria-pressed={activeView === 'grid'}
            onClick={() => setView('grid')}
          >
            <GridIcon />
          </button>
          <button
            className={'tb' + (activeView === 'compact' ? ' on' : '')}
            title={t('نمای فشرده')}
            aria-pressed={activeView === 'compact'}
            onClick={() => setView('compact')}
          >
            <CompactIcon />
          </button>
          <button
            className={'tb' + (activeView === 'columns' ? ' on' : '')}
            title={t('نمای ستونی')}
            aria-pressed={activeView === 'columns'}
            onClick={() => setView('columns')}
          >
            <ColumnsIcon />
          </button>
        </div>
        <button
          className="tb"
          title={t('دانلود از اینترنت (Ctrl+Shift+J)')}
          onClick={() => setDownloadOpen(true)}
        >
          <DownloadIcon />
        </button>
        <button
          className={'tb' + (hidden ? ' on' : '')}
          title={t(t('فایل‌های مخفی (Ctrl+H)'))}
          onClick={() => setHidden((h) => !h)}
        >
          {hidden ? <EyeIcon /> : <EyeOffIcon />}
        </button>
        {prefs.headerSystemSettings &&
          (api.platform === 'win32' ? (
            <button
              className="tb"
              title={t('کنترل پنل ویندوز')}
              onClick={() => void api.openControlPanel()}
            >
              <ControlPanelIcon />
            </button>
          ) : (
            sysSettings && (
              <button
                className="tb"
                title={t('تنظیمات سیستم')}
                onClick={() => void api.openSystemSettings()}
              >
                <ControlPanelIcon />
              </button>
            )
          ))}
        {monitor && (
          <button
            className="tb"
            title={t('مانیتور سیستم')}
            onClick={() => void api.openMonitor()}
          >
            <MonitorIcon />
          </button>
        )}
        <button
          className={'tb' + (settingsOpen ? ' on' : '')}
          title={t(t('تنظیمات'))}
          onClick={() => setSettingsOpen((o) => !o)}
        >
          <SettingsIcon />
        </button>
        <button
          className="tb"
          title={theme === 'dark' ? t('تم روشن') : t('تم تیره')}
          onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        >
          {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
        </button>
        {chrome.customTitlebar && (
          <WindowButtons
            theme={prefs.titlebarButtons}
            side={prefs.titlebarSide}
            // physical left is order -1 in LTR and the last slot in RTL (and vice versa)
            style={{
              order:
                (prefs.titlebarSide === 'left') !== (document.documentElement.dir === 'rtl') ? -1 : 99
            }}
          />
        )}
      </header>

      {!drivesPageOpen && prefs.toolbarVisible && prefs.toolbar.length > 0 && (
        <CommandBar
          items={barItems}
          mode={prefs.toolbarMode}
          variant={prefs.toolbarStyle}
          shortcuts={prefs.shortcuts}
          disabled={toolbarDisabled}
          disabledReason={barDisabledReason}
          onRun={runBarCommand}
        />
      )}

      {!drivesPageOpen && prefs.bookmarkBar && (
        <BookmarkBar
          marks={marks}
          markNames={markNames}
          activePath={tabOf(panes![active])}
          icons={markIcons}
          iconSet={iconSetFor()}
          hereBookmarked={marks.includes(bookmarkTarget(active))}
          onToggleHere={() => toggleMark(active)}
          onNav={(path) => go(active, path)}
          onMenu={(path, x, y) => setMarkRowMenu({ path, x, y })}
          onDropFolders={(paths) => void addMarks(paths)}
        />
      )}

      {settingsOpen && (
        <Preferences
          prefs={prefs}
          palette={palette}
          openPage={prefsOpenPage ?? undefined}
          searchRoots={searchRoots}
          activeDir={panes?.[active]?.tabs[panes[active].ti] ?? home}
          onOpenFolder={(p) => {
            setSettingsOpen(false)
            setPrefsOpenPage(null)
            go(active, p)
          }}
          onCloudChanged={() => {
            const cur = panesRef.current
            if (!cur) return
            cur.forEach((p, i) => {
              if (!p.archive && !p.virtual) void loadRef.current(i, p.tabs[p.ti], true)
            })
          }}
          onChange={updatePrefs}
          version={appVersion}
          onClose={() => {
            setSettingsOpen(false)
            setPrefsOpenPage(null)
          }}
        />
      )}

      <div className="body" onMouseDown={() => settingsOpen && setSettingsOpen(false)}>
        {ui.sidebarOpen && ui.sidebar === 'docked' && (
          <>
            <Sidebar
              style={{ width: prefs.sidebarWidth }}
              tabsSlot={
                tabsInSidebar ? (
                  <TabStrip
                    pane={panes[active]}
                    active
                    iconSet={iconSetFor()}
                    showTabIcons={prefs.tabIcons}
                    tabIcons={tabIcons}
                    tabColors={prefs.tabColors}
                    middleClickClosesTab={prefs.middleClickClosesTab}
                    showNew={false}
                    onTabNew={() => addTab(active, tabOf(panes![active]))}
                    onTabClose={(idx) => closeTab(active, idx)}
                    onTabPick={(idx) => setPanes((p) => p && patch(p, active, { ti: idx, sel: [] }))}
                    onTabMenu={(idx, x, y) => setMenu({ path: null, tab: idx, x, y })}
                    onTabMove={(from, to) => moveTab(active, from, to)}
                  />
                ) : null
              }
              tabsCount={panes[active].tabs.length}
              onTabNew={() => addTab(active, tabOf(panes![active]))}
              labels={labelCounts}
              onPickLabel={(id) => setPanes((p) => p && patch(p, active, { filter: '#' + id }))}
              roots={roots}
              marks={marks}
              treeExpanded={prefs.sidebarTreeOpen}
              onTreeToggle={(path, open) =>
                updatePrefs({
                  sidebarTreeOpen: open
                    ? [...prefs.sidebarTreeOpen.filter((p) => p !== path), path]
                    : prefs.sidebarTreeOpen.filter((p) => p !== path)
                })
              }
              markNames={markNames}
              onRenameMark={(path) => setMarkRename({ path, tick: Date.now() })}
              onMarkMenu={(path, x, y) => setMarkRowMenu({ path, x, y })}
              markIcons={markIcons}
              iconSet={iconSetFor()}
              activePath={curPath}
              showHidden={hidden}
              floating={false}
              onToggleFloat={() => updatePrefs({ sidebar: 'float' })}
              onNav={(d) => go(active, d)}
              onUnmark={(m) => {
                setMarks((x) => x.filter((y) => y !== m))
                setMarkNames((names) => {
                  if (!(m in names)) return names
                  const next = { ...names }
                  delete next[m]
                  return next
                })
              }}
              onMarkDrop={addMarks}
              onReorderMarks={handleReorderMarks}
              syncJobs={prefs.syncJobs}
              onSyncJob={openSyncJob}
              clouds={clouds ?? undefined}
              onCloud={(b) => go(active, b.localPath)}
              onManageClouds={() => setCloudOpen(true)}
              onCloudMenu={(b, x, y) => setCloudRowMenu({ binding: b, x, y })}
              drives={prefs.sidebarDrives ? drives : undefined}
              remotes={remotes}
              onRemote={(p) => {
                try {
                  go(active, profileUri(p))
                } catch (e) {
                  setNote(t('این اتصال مسیر معتبری ندارد'))
                }
              }}
              onManageRemotes={() => {
                setRemoteInitial(undefined)
                setRemoteOpen(true)
              }}
              onMountDrive={handleMountDrive}
              onUnmountDrive={handleUnmountDrive}
              drivesPageActive={drivesPageOpen}
              onOpenDrives={() => setDrivesPageOpen(true)}
              sectionOrder={prefs.sidebarOrder}
              hiddenSections={prefs.sidebarHidden}
              recents={prefs.inlineViewers ? prefs.recentInline.slice(0, prefs.sidebarRecentCount) : undefined}
              onOpenRecent={(r) => void openRecentInline(r)}
              collapsed={prefs.sidebarCollapsed}
              onToggleSection={handleToggleSidebarSection}
            />
            <div
              className="side-split"
              role="separator"
              aria-orientation="vertical"
              title={t('تغییر عرض سایدبار')}
              onPointerDown={startDockedSidebarResize}
              onDoubleClick={() => updatePrefs({ sidebarWidth: 208 })}
            />
          </>
        )}

        {!drivesPageOpen && prefs.treePane === 'left' && (
          <>
            <TreePane
              path={curPath}
              showHidden={hidden}
              side="left"
              width={prefs.treeWidth}
              autoFocus={prefs.treeAutoFocus}
              showSymlink={prefs.showSymlink}
              onNav={(d) => go(active, d)}
              onAutoFocus={(on) => updatePrefs({ treeAutoFocus: on })}
              onClose={() => updatePrefs({ treePane: 'off' })}
              onDropPaths={(paths, dest, copy) => void dropInternal(paths, dest, copy)}
            />
            <div
              className="tree-split"
              role="separator"
              aria-orientation="vertical"
              title={t('تغییر عرض درخت')}
              onPointerDown={startTreeResize}
              onDoubleClick={() => updatePrefs({ treeWidth: 232 })}
            />
          </>
        )}

        {drivesPageOpen && (
          <DrivesPage
            sizeFormat={prefs.sizeFormat}
            onOpen={(path) => {
              setDrivesPageOpen(false)
              go(active, path)
            }}
          />
        )}

        {!drivesPageOpen && (prefs.layout === 'dual' ? [0, 1] : [active]).map((i) => {
          const pane = panes[i]
          // the preview/editor sits exactly where the opposite pane is
          if (sideOpen && prefs.layout === 'dual' && i === 1 - active) {
            return (
              <Fragment key="side">
                <div
                  className="vsplit"
                  role="separator"
                  aria-orientation="vertical"
                  title={t('تغییر عرض پیش‌نمایش')}
                  onPointerDown={startSideResize}
                />
                <div
                  className="side-slot"
                  style={{ flex: `0 0 ${Math.round(prefs.sideWidth * 100)}%`, minWidth: 240 }}
                >
                  {sideContent}
                </div>
              </Fragment>
            )
          }
          const isDualBoth = prefs.layout === 'dual' && !sideOpen
          const paneFlexStyle: React.CSSProperties | undefined = isDualBoth
            ? {
                flex: `${i === 0 ? prefs.dualSplit : 1 - prefs.dualSplit} ${
                  i === 0 ? prefs.dualSplit : 1 - prefs.dualSplit
                } 0px`
              }
            : undefined

          const paneEl = (
          <Pane
            key={i}
            index={i}
            pane={pane}
            active={i === active}
            cutPaths={clip?.cut ? clip.paths : undefined}
            inline={dockDoc?.pane === i ? dockContent : undefined}
            inlineName={dockDoc?.pane === i ? baseName(dockDoc.path) : undefined}
            style={paneFlexStyle}
            sort={sortOf(i)}
            groupBy={(panes[i].fmt?.group ?? prefs.groupBy) as GroupKey}
            view={viewOf(i)}
            sizes={sizes}
            marked={marks.includes(bookmarkTarget(i))}
            filterRef={(el) => {
              filterEls.current[i] = el
            }}
            filterTick={filterTicks[i] ?? 0}
            addrTick={addrTicks[i] ?? 0}
            home={home}
            onActivate={() => setActive(i)}
            onSort={(key) =>
              setSortFor(i, { key, asc: sortOf(i).key === key ? !sortOf(i).asc : true })
            }
            onNav={(dir) => go(i, dir)}
            onBack={() => jump(i, -1)}
            onForward={() => jump(i, 1)}
            onUp={() => up(i)}
            onRefresh={() => void load(i, tabOf(pane))}
            onMore={() => void loadMore(i)}
            showHidden={hidden}
            onOpen={(path) => openEntry(i, path)}
            onArchiveDir={(inner) => openArchiveDir(i, inner)}
            onCursor={(path) => {
              // the highlight goes away, the cursor stays: the next arrow continues from here
              navAnchor.current = path ?? ''
              setPanes((p) => p && patch(p, i, { sel: [] }))
            }}
            onSel={(paths, mode) => {
              // a single click becomes the anchor for a following shift+arrow
              if (mode === 'set' && paths.length === 1) navAnchor.current = paths[0]
              if (previewOn && !panes?.[i].archive) setPreviewPath(paths[0] ?? null)
              // inside an archive there is no preview to fill: a click on a file shows the real
              // file (unpacked), so a plain click is an «open» there. Ctrl/Shift click still only
              // selects, which keeps multi-select for «extract selected» working.
              if (mode === 'set' && paths.length === 1 && panes?.[i].archive) {
                const picked = entryOf(i, paths[0])
                if (picked && !picked.dir) void openArchiveMember(i, picked)
              }
              setPanes((p) => {
                if (!p) return p
                if (mode === 'set') return patch(p, i, { sel: paths })
                const cur = p[i].sel
                const all = paths.every((x) => cur.includes(x))
                return patch(p, i, {
                  sel: all ? cur.filter((x) => !paths.includes(x)) : [...new Set([...cur, ...paths])]
                })
              })
              if (mode === 'set') followEditor(i, paths)
            }}
            onFilter={(q) => setPanes((p) => p && patch(p, i, { filter: q }))}
            onSortMenu={(x, y) => setSortMenu({ x, y })}
            onTabNew={() => addTab(i, tabOf(panes![i]))}
            onTabClose={(idx) => closeTab(i, idx)}
            onTabPick={(idx) => {
              // switching tabs leaves the inline viewer behind with its own tab
              if (panes?.[i].ti !== idx) setDockDoc(null)
              setPanes((p) => p && patch(p, i, { ti: idx, sel: [] }))
            }}
            onTabMenu={(idx, x, y) => setMenu({ path: null, tab: idx, x, y })}
            onTabMove={(from, to) => moveTab(i, from, to)}
            middleClickClosesTab={prefs.middleClickClosesTab}
            palette={palette}
            tabColors={prefs.tabColors}
            tabIcons={tabIcons}
            showTabIcons={prefs.tabIcons}
            typeColors={prefs.fileTypes}
            onOp={(kind) => {
              if (kind === 'mkdir') setPrompt({ kind: 'mkdir', value: '' })
              else if (kind === 'rename') openRename(i)
              else void runSel(i, kind)
            }}
            onSize={() => void computeSizes(i)}
            onBookmark={() => toggleMark(i)}
            onBookmarksMenu={(x, y) => setMarksMenu({ x, y, pane: i })}
            onFlat={() => void runFlat(i)}
            onDupes={() => void runDupes(i)}
            onSearch={(q) => void runSearch(i, q)}
            onExitVirtual={() => exitVirtual(i)}
            onFolderLook={() => openFolderLook(i)}
            colWidths={prefs.colWidths}
            gridMeta={prefs.gridMeta}
            onColumnWidth={(id, px) =>
              updatePrefs({ colWidths: { ...prefs.colWidths, [id]: px } })
            }
            onHeaderMenu={(x, y) => setColumnMenu({ x, y })}
            onZoom={(delta) =>
              updatePrefs({ tileSize: Math.min(240, Math.max(80, prefs.tileSize + delta)) })
            }
            previewIndex={
              pane.preview
                ? (() => {
                    const imgs = imagesOf(pane.preview!.from)
                    const at = imgs.findIndex((e) => e.path === pane.preview!.entry.path)
                    return at >= 0 ? { at: at + 1, total: imgs.length } : null
                  })()
                : null
            }
            onPreviewNav={(delta) => navPreviewImage(i, delta)}
            onPreviewClose={() => setPanes((p) => p && patch(p, i, { preview: null }))}
            foldersFirst={prefs.foldersFirst}
            columns={columnsOf(i)}
            nameLines={prefs.gridNameLines}
            tileSize={prefs.tileSize}
            hideSingleTab={prefs.hideSingleTab}
            forceTabStrip={forceTabStrip}
            tabsInSidebar={tabsInSidebar}
            iconSet={iconSetFor()}
            sizeFormat={prefs.sizeFormat}
            dateFormat={prefs.dateFormat}
            showSeconds={prefs.showSeconds}
            showSymlink={prefs.showSymlink}
            onGallery={() => pane.preview && openGallery(pane.preview.from, pane.preview.entry.path)}
            onContext={(path, x, y) => {
            setMenu({ path, x, y })
            // the «Open with» submenu lists the real handlers for this file; load them now so the
            // submenu is complete instead of just pointing at the full dialog
            setMenuApps(null)
            if (path) {
              const isFile = entryOf(active, path)?.dir === false
              if (isFile) {
                void api.apps
                  .openWith(path)
                  .then((r) => setMenuApps({ path, apps: r.apps }))
                  .catch(() => undefined)
              }
            }
          }}
            onDropInternal={(paths, dest, copy) => void dropInternal(paths, dest, copy)}
            onDropFiles={(files, dest, copy) => void dropFiles(files, dest, copy)}
            onMetrics={(m) => {
              metrics.current[i] = m
            }}
            reveal={reveal.pane === i ? reveal : null}
          />
          )
          const renderedPane =
            prefs.paneTree && prefs.layout === 'dual' && dockDoc?.pane !== i ? (
              <div className="pane-with-tree" key={'wrap' + i} style={paneFlexStyle}>
                <PaneTree path={tabOf(pane)} showHidden={hidden} onNav={(d) => go(i, d)} />
                {paneEl}
              </div>
            ) : (
              paneEl
            )

          if (isDualBoth && i === 0) {
            return (
              <Fragment key={i}>
                {renderedPane}
                <div
                  key="dual-split"
                  className="vsplit"
                  role="separator"
                  aria-orientation="vertical"
                  title={t('تغییر عرض دو پنجره')}
                  onPointerDown={startDualResize}
                  onDoubleClick={() => updatePrefs({ dualSplit: 0.5 })}
                />
              </Fragment>
            )
          }

          return renderedPane
        })}

        {!drivesPageOpen && prefs.treePane === 'right' && (
          <>
            <div
              className="tree-split"
              role="separator"
              aria-orientation="vertical"
              title={t('تغییر عرض درخت')}
              onPointerDown={startTreeResize}
              onDoubleClick={() => updatePrefs({ treeWidth: 232 })}
            />
            <TreePane
              path={curPath}
              showHidden={hidden}
              side="right"
              width={prefs.treeWidth}
              autoFocus={prefs.treeAutoFocus}
              showSymlink={prefs.showSymlink}
              onNav={(d) => go(active, d)}
              onAutoFocus={(on) => updatePrefs({ treeAutoFocus: on })}
              onClose={() => updatePrefs({ treePane: 'off' })}
              onDropPaths={(paths, dest, copy) => void dropInternal(paths, dest, copy)}
            />
          </>
        )}

        {!drivesPageOpen && sideOpen && prefs.layout === 'single' && (
          <>
            <div
              className="vsplit"
              role="separator"
              aria-orientation="vertical"
              title={t('تغییر عرض پیش‌نمایش')}
              onPointerDown={startSideResize}
            />
            <div
              className="side-slot"
              style={{ flex: `0 0 ${Math.round(prefs.sideWidth * 100)}%`, minWidth: 240 }}
            >
              {sideContent}
            </div>
          </>
        )}

        {ui.sidebarOpen && ui.sidebar === 'float' && (
          <div className="side-float">
            <div
              className={'side-float-panel' + (floatDragging ? ' dragging' : '')}
              style={{
                width: prefs.sidebarWidth,
                transform:
                  floatPos.x !== 0 || floatPos.y !== 0
                    ? `translate(${floatPos.x}px, ${floatPos.y}px)`
                    : undefined
              }}
            >
              <Sidebar
                labels={labelCounts}
                onPickLabel={(id) => setPanes((p) => p && patch(p, active, { filter: '#' + id }))}
                roots={roots}
                marks={marks}
                treeExpanded={prefs.sidebarTreeOpen}
                onTreeToggle={(path, open) =>
                  updatePrefs({
                    sidebarTreeOpen: open
                      ? [...prefs.sidebarTreeOpen.filter((p) => p !== path), path]
                      : prefs.sidebarTreeOpen.filter((p) => p !== path)
                  })
                }
                markNames={markNames}
                onRenameMark={(path) => setMarkRename({ path, tick: Date.now() })}
                onMarkMenu={(path, x, y) => setMarkRowMenu({ path, x, y })}
                markIcons={markIcons}
                iconSet={iconSetFor()}
                activePath={curPath}
                showHidden={hidden}
                floating={true}
                onToggleFloat={() => updatePrefs({ sidebar: 'docked' })}
                onNav={(d) => {
                  go(active, d)
                  setUi((u) => ({ ...u, sidebarOpen: false }))
                }}
                onUnmark={(m) => {
                setMarks((x) => x.filter((y) => y !== m))
                setMarkNames((names) => {
                  if (!(m in names)) return names
                  const next = { ...names }
                  delete next[m]
                  return next
                })
              }}
                onMarkDrop={addMarks}
                onReorderMarks={handleReorderMarks}
                syncJobs={prefs.syncJobs}
                onSyncJob={openSyncJob}
                clouds={clouds ?? undefined}
                onCloud={(b) => go(active, b.localPath)}
                onManageClouds={() => setCloudOpen(true)}
                onCloudMenu={(b, x, y) => setCloudRowMenu({ binding: b, x, y })}
                drives={prefs.sidebarDrives ? drives : undefined}
                remotes={remotes}
                onRemote={(p) => {
                  try {
                    go(active, profileUri(p))
                  } catch (e) {
                    setNote(t('این اتصال مسیر معتبری ندارد'))
                  }
                }}
                onManageRemotes={() => {
                  setRemoteInitial(undefined)
                  setRemoteOpen(true)
                }}
                onMountDrive={handleMountDrive}
                onUnmountDrive={handleUnmountDrive}
                drivesPageActive={drivesPageOpen}
                onOpenDrives={() => setDrivesPageOpen(true)}
                onPointerDownHead={startFloatDrag}
                onDoubleClickHead={() => setFloatPos({ x: 0, y: 0 })}
                sectionOrder={prefs.sidebarOrder}
                hiddenSections={prefs.sidebarHidden}
                recents={prefs.inlineViewers ? prefs.recentInline.slice(0, prefs.sidebarRecentCount) : undefined}
                onOpenRecent={(r) => void openRecentInline(r)}
                collapsed={prefs.sidebarCollapsed}
                onToggleSection={handleToggleSidebarSection}
              />
              <div
                className="side-float-resize"
                title={t('تغییر عرض سایدبار')}
                onPointerDown={startFloatSidebarResize}
                onDoubleClick={() => updatePrefs({ sidebarWidth: 208 })}
              />
            </div>
            <div
              className="side-float-backdrop"
              onMouseDown={() => {
                if (!floatDragging) {
                  setUi((u) => ({ ...u, sidebarOpen: false }))
                }
              }}
            />
          </div>
        )}
      </div>

      {dialogOn && (
        <ProgressDialog
          jobs={liveJobs}
          stripOpen={jobsStripOpen}
          onToggleStrip={() => setJobsStripOpen((o) => !o)}
          onPause={(id) => void api.jobs.pause(id)}
          onResume={(id) => void api.jobs.resume(id)}
          onCancel={(id) => void api.jobs.cancel(id)}
          onHoldAll={(on) => void api.jobs.hold(null, on)}
          onMinimize={() => {
            // explicit "keep going in the background": the strip takes over the progress
            setProgressMin(true)
            setJobsStripOpen(true)
          }}
        />
      )}

      {stripOn && (
        <JobsBar
          jobs={jobs}
          inset={prefs.sidebarOpen && prefs.sidebar === 'docked' ? prefs.sidebarWidth + 5 : 0}
          insetSide={prefs.sidebarSide === 'right' ? 'end' : 'start'}
          collapsed={prefs.jobsCollapsed}
          onToggleCollapsed={() => updatePrefs({ jobsCollapsed: !prefs.jobsCollapsed })}
          sync={syncProgress}
          syncPaused={syncPaused}
          onSyncPause={() => {
            void api.sync.pause()
            setSyncPaused(true)
          }}
          onSyncResume={() => {
            void api.sync.resume()
            setSyncPaused(false)
          }}
          onSyncCancel={() => {
            void api.sync.cancel()
            setSyncPaused(false)
          }}
          onPause={(id) => void api.jobs.pause(id)}
          onResume={(id) => void api.jobs.resume(id)}
          onCancel={(id) => void api.jobs.cancel(id)}
          onHoldAll={(on) => void api.jobs.hold(null, on)}
          onClear={() => {
            void api.jobs.clear().then(() => api.jobs.list().then(setJobs))
          }}
        />
      )}

      <MusicMini fullOpen={musicFullOpen} onOpen={reopenMusic} />

      <footer className="status">
        <span>
          {panes[active].virtual
            ? `${fa(visible.length)} نتیجه`
            : panes[active].listing
              ? panes[active].listing.limited
                ? t('{n} از {total} مورد — ادامه با اسکرول', {
                    n: fa(visible.length),
                    total: fa(panes[active].listing.total ?? visible.length)
                  })
                : t('{n} مورد', { n: fa(visible.length) })
              : panes[active].loading
                ? t('در حال خواندن…')
                : t('فهرستی نیست')}
        </span>
        <span>
          {panes[active].sel.length > 1
            ? t('{n} انتخاب‌شده · {size}', {
                n: fa(panes[active].sel.length),
                size: fmtSize(selSize, false, prefs.sizeFormat)
              })
            : ''}
        </span>
        {prefs.jobsDisplay === 'dialog' && jobs.length > 0 && (
          <button
            className={'jobs-chipbar' + (jobsStripOpen ? ' on' : '')}
            title={jobsStripOpen ? t('پنهان کردن نوار عملیات‌ها') : t('نمایش نوار عملیات‌ها')}
            aria-pressed={jobsStripOpen}
            onClick={() => setJobsStripOpen((o) => !o)}
          >
            <GaugeIcon />
            {t('عملیات‌ها')}
            {liveJobs.length > 0 && <span className="n">{fa(liveJobs.length)}</span>}
          </button>
        )}
        {selEntry && (
          <span className="selinfo" title={selEntry.path}>
            <span className="selname" dir="auto">
              {selName}
            </span>
            <span>{typeLabel(selEntry)}</span>
            {!selEntry.dir && <span>{fmtSize(selEntry.size, false, prefs.sizeFormat)}</span>}
            <span className="sel-date" dir="ltr">
              {fmtDate(selEntry.mtime, prefs.dateFormat, prefs.showSeconds)}
            </span>
            {selEntry.mode != null && <span className="sel-mode">{modeString(selEntry.mode)}</span>}
            {selLabel && (
              <span className="sel-label">
                <i style={{ background: selLabel.color }} />
                {t(selLabel.name)}
              </span>
            )}
            {selRating > 0 && (
              <span className="sel-rate">
                <StarIcon filled size={11} />
                {fa(selRating)}
              </span>
            )}
            {selEntry.link && <span>{t('پیوند نمادین')}</span>}
          </span>
        )}
        {indexStatus?.running && (
          <span
            className="index-chip"
            title={t('ایندکس جست‌وجو در جریان است')}
          >
            {t('ایندکس: {scanned} بررسی‌شده · {done}/{total} پوشه', {
              scanned: fa(indexStatus.scanned),
              done: fa(indexStatus.done),
              total: fa(indexStatus.total)
            })}
          </span>
        )}
        {isRemotePath(curPath) && (
          <span className="remote-chip" title={curPath} dir="ltr">
            {remoteProtocolLabel(curPath)} · {remoteRootLabel(curPath)}
          </span>
        )}
        {cloudRun?.progress && (
          <span
            className="cloud-chip"
            title={
              cloudRun.progress.phase === 'scan'
                ? t('در حال بررسی تغییرات…')
                : `${progressFilesLabel(cloudRun.progress)}${cloudRun.progress.current ? `\n${cloudRun.progress.current}` : ''}`
            }
          >
            {t('همگام‌سازی ابر')}
            <span
              className={'cloud-bar' + (progressPercent(cloudRun.progress) === null ? ' scan' : '')}
              dir="ltr"
            >
              <i style={{ width: (progressPercent(cloudRun.progress) ?? 35) + '%' }} />
            </span>
            <span dir="ltr">
              {progressPercent(cloudRun.progress) === null ? '…' : `${fa(progressPercent(cloudRun.progress) ?? 0)}٪`}
            </span>
          </span>
        )}
        {gitNow && (
          <span className="git-chip" dir="ltr" title={gitNow.root}>
            {gitNow.branch}
            {gitNow.ahead > 0 ? ` ↑${gitNow.ahead}` : ''}
            {gitNow.behind > 0 ? ` ↓${gitNow.behind}` : ''}
          </span>
        )}
        {free != null && <span>{t('آزاد:')} {fmtSize(free, false, prefs.sizeFormat)}</span>}
        {update?.newer && (
          <button
            className="update-chip"
            title={t(t('یادداشت‌های نسخه'))}
            onClick={() => update.url && void api.update.open(update.url)}
          >
            نسخهٔ تازه {update.latest}
          </button>
        )}
        <span>{running ? `${fa(running)} عملیات در جریان` : ''}</span>
        {prefs.layout === 'single' && (
          <span title={t(t('مقصد کپی/انتقال در حالت تک‌پنجره'))}>
            {t('مقصد:')} {baseName(tabOf(panes[1 - active]))}
          </span>
        )}
        <span className="spacer" />
        {note && <span className="status-note">{note}</span>}
      </footer>

      {rulesOpen && (
        <RulesDialog
          dir={tabOf(panes[active])}
          onClose={() => setRulesOpen(false)}
          onNote={setNote}
          onApplied={() => void load(active, tabOf(panes[active]))}
        />
      )}

      {downloadOpen && (
        <DownloadDialog
          dir={tabOf(panes[active])}
          onClose={() => {
            setDownloadOpen(false)
            void load(active, tabOf(panes[active]))
          }}
          onNote={setNote}
          onReveal={(folder) => go(active, folder)}
        />
      )}

      {launcherOpen && (
        <Launcher
          dir={tabOf(panes[active])}
          marks={marks}
          onOpenPath={(p, dir) => {
            if (dir) go(active, p)
            else void api.open(p)
          }}
          onLaunchApp={(id) => void api.apps.launch(id, tabOf(panes[active]))}
          onRunCommand={(id) => RUN[id]?.()}
          onNote={setNote}
          onClose={() => setLauncherOpen(false)}
        />
      )}

      {searchOpen && (
        <SearchOverlay
          roots={searchRoots}
          exclude={prefs.searchExclude}
          onClose={() => setSearchOpen(false)}
          onManage={() => {
            setSearchOpen(false)
            setSettingsOpen(true)
          }}
          onReveal={(hit) => {
            setSearchOpen(false)
            const dir = hit.dir ? hit.path : dirOf(hit.path)
            locateInPane(active, dir, hit.dir ? null : hit.path)
          }}
          onOpen={(hit) => {
            setSearchOpen(false)
            openExternal(hit.path)
          }}
        />
      )}

      {presetsOpen && (
        <PresetsDialog
          layouts={prefs.layouts}
          filters={prefs.filters}
          currentFilter={panes?.[active]?.filter ?? ''}
          onClose={() => setPresetsOpen(false)}
          onSaveLayout={(name) =>
            updatePrefs({
              layouts: {
                ...prefs.layouts,
                [name]: {
                  layout: prefs.layout,
                  sidebar: prefs.sidebar,
                  sidebarOpen: prefs.sidebarOpen,
                  view: viewOf(active),
                  columns: columnsOf(active),
                  toolbar: prefs.toolbar
                }
              }
            })
          }
          onApplyLayout={(name) => {
            const l = prefs.layouts[name]
            if (!l) return
            updatePrefs({
              layout: l.layout ?? prefs.layout,
              sidebar: l.sidebar ?? prefs.sidebar,
              sidebarOpen: l.sidebarOpen ?? prefs.sidebarOpen,
              view: l.view ?? prefs.view,
              columns: (l.columns as typeof prefs.columns) ?? prefs.columns,
              toolbar: l.toolbar ?? prefs.toolbar
            })
            if (l.view) setView(l.view)
            setNote(`چیدمان «${name}» اعمال شد`)
          }}
          onDeleteLayout={(name) => {
            const next = { ...prefs.layouts }
            delete next[name]
            updatePrefs({ layouts: next })
          }}
          onSaveFilter={(name, pattern) =>
            updatePrefs({ filters: { ...prefs.filters, [name]: pattern } })
          }
          onApplyFilter={(pattern) => {
            setPanes((p) => p && patch(p, active, { filter: pattern }))
            setPresetsOpen(false)
          }}
          onDeleteFilter={(name) => {
            const next = { ...prefs.filters }
            delete next[name]
            updatePrefs({ filters: next })
          }}
        />
      )}

      {syncOpen && (
        <SyncWorkspace
          key={syncKey}
          left={syncOpen.left}
          right={syncOpen.right}
          initialMode={syncDir}
          compareBy={syncJob?.compareBy ?? 'mtime'}
          ignoreRules={syncJob?.ignoreRules ?? []}
          deleteExtra={syncJob?.deleteExtra === true}
          jobs={prefs.syncJobs}
          onClose={() => setSyncOpen(null)}
          onSaveJobs={(jobs) => updatePrefs({ syncJobs: jobs })}
          onOpenJob={openSyncJob}
          onOpenPath={(path, side) => {
            setSyncOpen(null)
            go(side === 'left' ? 0 : 1, path)
          }}
          onModeChange={(m) =>
            updatePrefs({ syncPairDirs: { ...prefs.syncPairDirs, [pairKey(syncOpen.left, syncOpen.right)]: m } })
          }
          onFinished={() => {
            void load(0, tabOf(panes![0]))
            if (panes![1]) void load(1, tabOf(panes![1]))
          }}
        />
      )}

      {diff && (
        <DiffDialog a={diff.a} b={diff.b} result={diff.result} onClose={() => setDiff(null)} />
      )}

      {tagEdit && (
        <TagEditor
          paths={tagEdit.paths}
          onClose={() => setTagEdit(null)}
          onSave={async (req) => {
            const result = await api.audioWrite(req)
            if (result.errors.length) setNote(`${t('نوشتن برچسب نشد')} — ${result.errors[0]}`)
            else if (result.warnings?.length)
              setNote(`${t('برچسب‌های صوتی ذخیره شد')} — ${result.warnings[0]}`)
            else setNote(t('برچسب‌های صوتی ذخیره شد'))
            await load(active, tabOf(panes![active]))
          }}
        />
      )}

      {rateFor && (
        <RatingDialog
          name={rateFor.name}
          stars={panes?.[active]?.listing?.ratings?.[rateFor.name] ?? 0}
          note={panes?.[active]?.listing?.notes?.[rateFor.name] ?? ''}
          onClose={() => setRateFor(null)}
          onSave={(stars, note) => {
            const target = rateFor
            setRateFor(null)
            void Promise.all([
              api.setRating(target.dir, target.name, stars),
              api.setNote(target.dir, target.name, note)
            ]).then(() => load(active, tabOf(panes![active])))
            setNote(stars ? `${stars} ستاره ثبت شد` : t('امتیاز برداشته شد'))
          }}
        />
      )}

      {convertAsk && (
        <ConvertDialog
          count={convertAsk.files.length}
          busy={convertAsk.busy}
          result={convertAsk.result}
          otherPane={tabOf(panes![1 - active])}
          onClose={() => setConvertAsk(null)}
          onRun={(opts) => {
            setConvertAsk({ ...convertAsk, busy: true })
            const dest = opts.toOtherPane ? tabOf(panes![1 - active]) : undefined
            // WebP/BMP encode on a canvas (and decode GIF/BMP/AVIF that nativeImage cannot read)
            const job =
              opts.format === 'webp' || opts.format === 'bmp'
                ? convertInRenderer(convertAsk.files, {
                    format: opts.format,
                    maxSide: opts.maxSide,
                    quality: opts.quality,
                    dest
                  })
                : api.convertImages(convertAsk.files, {
                    format: opts.format,
                    maxSide: opts.maxSide,
                    quality: opts.quality,
                    dest
                  })
            void job
              .then(async (r) => {
                setConvertAsk({
                  ...convertAsk,
                  busy: false,
                  result: r.errors.length
                    ? `${fa(r.done)} تبدیل شد، ${fa(r.errors.length)} خطا — ${r.errors[0]}`
                    : `${fa(r.done)} تصویر تبدیل شد`
                })
                await Promise.all([load(0, tabOf(panes![0])), load(1, tabOf(panes![1]))])
              })
          }}
        />
      )}

      {labelFor && (
        <div className="modal" onMouseDown={() => setLabelFor(null)}>
          <div className="dialog label-dialog" onMouseDown={(e) => e.stopPropagation()}>
            <div className="dialog-title" dir="auto">
              {t('برچسب برای')} {labelFor.name}
            </div>
            <div className="label-grid">
              {palette.map((l) => (
                <button
                  key={l.id}
                  className="label-chip"
                  onClick={() => {
                    void api
                      .setLabel(labelFor.dir, labelFor.name, l.id)
                      .then(() => load(active, tabOf(panes![active])))
                    setLabelFor(null)
                    setNote(`برچسب «${l.name}» گذاشته شد`)
                  }}
                >
                  <span className="lbl" style={{ background: l.color }} />
                  <span>{l.name}</span>
                </button>
              ))}
              <button
                className="label-chip clear"
                onClick={() => {
                  void api
                    .setLabel(labelFor.dir, labelFor.name, null)
                    .then(() => load(active, tabOf(panes![active])))
                  setLabelFor(null)
                  setNote(t('برچسب برداشته شد'))
                }}
              >{t('بدون برچسب')}</button>
            </div>
          </div>
        </div>
      )}

      {confirmAsk && (
        <div className="modal" onMouseDown={() => setConfirmAsk(null)}>
          <div className="dialog" onMouseDown={(e) => e.stopPropagation()}>
            <div className="dlg-title">
              {confirmAsk.paths.every(isRemotePath)
                ? t('از سرور برای همیشه حذف شود؟')
                : confirmAsk.kind === 'trash'
                  ? t('به سطل بازیافت برود؟')
                  : t('برای همیشه حذف شود؟')}
            </div>
            <div className="hint" dir="auto">
              {t('{n} مورد', { n: fa(confirmAsk.paths.length) })} ·{' '}
              {confirmAsk.paths.slice(0, 3).map(baseName).join(t('، '))}
              {confirmAsk.paths.length > 3 ? ' …' : ''}
            </div>
            {confirmAsk.paths.some(isRemotePath) && (
              <div className="hint remote-warn">
                {t('فایل‌های دور سطل بازیافت ندارند و برای همیشه حذف می‌شوند')}
              </div>
            )}
            <div className="dlg-actions">
              <button
                autoFocus
                className={confirmAsk.kind === 'delete' ? 'danger' : ''}
                onClick={() => {
                  const ask = confirmAsk
                  setConfirmAsk(null)
                  void runRemove(ask.kind, ask.paths)
                }}
              >
                {t('بله')}
              </button>
              <button onClick={() => setConfirmAsk(null)}>{t('انصراف')}</button>
            </div>
          </div>
        </div>
      )}

      {gallery && (
        <Gallery
          key={gallery.start + gallery.images.length}
          images={gallery.images}
          startPath={gallery.start}
          fullscreen={fullscreen}
          back
          onSaved={setNote}
          onChanged={reloadAll}
          slideshowSec={prefs.slideshowSec}
          loop={prefs.galleryLoop}
          imageFormat={prefs.imageFormat}
          imageQuality={prefs.imageQuality}
          chrome={chrome}
          titlebarButtons={prefs.titlebarButtons}
          titlebarSide={prefs.titlebarSide}
          infoOpen={prefs.galleryInfo}
          onInfoToggle={(open) => updatePrefs({ galleryInfo: open })}
          onFullscreen={() => void toggleFullscreen()}
          onClose={() => {
            setGallery(null)
            if (fullscreen) void toggleFullscreen()
          }}
        />
      )}

      {archiveJob && (
        <ArchiveDialog
          job={archiveJob}
          busy={archiveBusy}
          progress={archiveProgress}
          result={archiveResult}
          onRun={(o) => void runArchive(o)}
          onVerify={(p) => void verifyArchiveJob(p)}
          onCancel={cancelArchive}
          onClose={() => {
            if (!archiveBusy) setArchiveJob(null)
          }}
        />
      )}

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItems(menu.path)}
          actions={quickActions()}
          swatches={colorSwatches()}
          onSwatch={applyEntryColor}
          swatchAction={swatchAction()}
          onPick={pickMenu}
          onClose={() => setMenu(null)}
        />
      )}

      {marksMenu && (
        <ContextMenu
          x={marksMenu.x}
          y={marksMenu.y}
          items={markItems()}
          onPick={(id) => {
            const target = marksMenu.pane
            setMarksMenu(null)
            if (id.startsWith('mark:')) go(target, id.slice(5))
          }}
          onClose={() => setMarksMenu(null)}
        />
      )}

      {markRowMenu && (
        <ContextMenu
          x={markRowMenu.x}
          y={markRowMenu.y}
          items={[
            { id: 'markOpen', label: t('باز کردن'), icon: <FolderIcon /> },
            { id: 'markRename', label: t('تغییر نام نشان…'), icon: <RenameIcon /> },
            { sep: true },
            { id: 'markRemove', label: t('حذف نشان'), icon: <TrashIcon /> }
          ]}
          onPick={(id) => {
            const path = markRowMenu.path
            setMarkRowMenu(null)
            if (id === 'markOpen') go(active, path)
            else if (id === 'markRename') setMarkRename({ path, tick: Date.now() })
            else if (id === 'markRemove') {
              setMarks((x) => x.filter((y) => y !== path))
              renameMark(path, null)
            }
          }}
          onClose={() => setMarkRowMenu(null)}
        />
      )}

      {cloudRowMenu && (
        <ContextMenu
          x={cloudRowMenu.x}
          y={cloudRowMenu.y}
          items={[
            { id: 'cloudRemove', label: t('حذف ابر'), icon: <TrashIcon /> }
          ]}
          onPick={(id) => {
            const b = cloudRowMenu.binding
            setCloudRowMenu(null)
            if (id === 'cloudRemove') void removeCloud(b)
          }}
          onClose={() => setCloudRowMenu(null)}
        />
      )}

      {sortMenu && (
        <ContextMenu
          x={sortMenu.x}
          y={sortMenu.y}
          items={sortMenuItems()}
          onPick={pickSort}
          onClose={() => setSortMenu(null)}
        />
      )}

      {cloudOpen && (
        <CloudDialog
          activeDir={panes?.[active]?.tabs[panes[active].ti] ?? home}
          onClose={() => setCloudOpen(false)}
          onSaved={() => {
            void api.cloud.list().then(setClouds, () => undefined)
            const cur = panesRef.current
            if (!cur) return
            cur.forEach((p, i) => {
              if (!p.archive && !p.virtual) void loadRef.current(i, p.tabs[p.ti], true)
            })
          }}
        />
      )}

      {remoteOpen && (
        <RemoteDialog
          profiles={remotes}
          initialId={remoteInitial}
          onProfiles={setRemotes}
          onOpen={(uri) => {
            setRemoteOpen(false)
            setRemoteInitial(undefined)
            go(active, uri)
          }}
          onClose={() => {
            setRemoteOpen(false)
            setRemoteInitial(undefined)
          }}
        />
      )}

      {openWith && (
        <OpenWithDialog
          path={openWith}
          customCommands={prefs.customCommands}
          isDir={entryOf(active, openWith)?.dir}
          onClose={() => setOpenWith(null)}
          onNote={setNote}
          onRemember={(app) => {
            const ext = openWith.includes('.') ? (openWith.split('.').pop() ?? '').toLowerCase() : ''
            if (!ext) return
            updatePrefs({ defaultApps: { ...prefs.defaultApps, [ext]: app } })
          }}
        />
      )}

      {propsFor && (
        <PropertiesDialog
          path={propsFor}
          onClose={() => setPropsFor(null)}
          onNote={setNote}
          onPathChange={(next) => {
            setPropsFor(next)
            if (panes) void load(active, tabOf(panes[active]))
          }}
          onUpdate={() => {
            if (panes) void load(active, tabOf(panes[active]))
          }}
          onChangeIcon={() => {
            const target = propsFor
            setPropsFor(null)
            if (target) void openFolderLookAt([target])
          }}
        />
      )}

      {breakdownFor && <BreakdownDialog path={breakdownFor} onClose={() => setBreakdownFor(null)} />}

      {columnMenu && (
        <ContextMenu
          x={columnMenu.x}
          y={columnMenu.y}
          items={columnItems()}
          onPick={pickColumn}
          onClose={() => setColumnMenu(null)}
        />
      )}

      {folderLook && (
        <FolderDialog
          dirs={folderLook.dirs}
          name={folderLook.name}
          meta={folderLook.meta}
          iconDirs={ui.iconDirs ?? []}
          onSave={(patch) => void saveFolderLook(patch)}
          onAddIconDir={(dir) => setUi((u) => ({ ...u, iconDirs: [...(u.iconDirs ?? []), dir] }))}
          onClose={() => setFolderLook(null)}
        />
      )}

      {symlinkFor && (
        <SymlinkDialog
          target={symlinkFor}
          onDone={(link) => {
            setSymlinkFor(null)
            reloadAll()
            setNote(`${t('پیوند ساخته شد')}: ${baseName(link)}`)
          }}
          onClose={() => setSymlinkFor(null)}
        />
      )}

      {markRename && (
        <BookmarkNameDialog
          path={markRename.path}
          title={markNames[markRename.path] ?? ''}
          onSave={(title) => {
            renameMark(markRename.path, title)
            setMarkRename(null)
          }}
          onClose={() => setMarkRename(null)}
        />
      )}

      {renameTargets && (
        <RenameDialog
          paths={renameTargets}
          onClose={() => setRenameTargets(null)}
          onApply={async (pairs) => {
            setRenameTargets(null)
            const res = await api.renameMany(pairs)
            setNote(
              res.errors.length
                ? `${fa(res.done)} تغییر نام، ${fa(res.errors.length)} خطا — ${res.errors[0]}`
                : `${fa(res.done)} تغییر نام انجام شد`
            )
            reloadAll()
          }}
        />
      )}

      {tabPrompt && (
        <div className="modal" onMouseDown={() => setTabPrompt(null)}>
          <div className="dialog" onMouseDown={(e) => e.stopPropagation()}>
            <SheetHead icon={<RenameIcon />} title={t('نام تازهٔ تب')} />
            <input
              autoFocus
              dir="auto"
              value={tabPrompt.value}
              onChange={(e) => setTabPrompt({ ...tabPrompt, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') applyTabName()
                if (e.key === 'Escape') setTabPrompt(null)
              }}
            />
            <div className="dlg-actions">
              <button onClick={applyTabName}>{t('ذخیره')}</button>
              <button onClick={() => setTabPrompt(null)}>{t('انصراف')}</button>
            </div>
          </div>
        </div>
      )}

      {prompt && (
        <div className="modal" onMouseDown={() => setPrompt(null)}>
          <div className="dialog" onMouseDown={(e) => e.stopPropagation()}>
            <SheetHead
              icon={
                prompt.kind === 'mkdir' ? (
                  <FolderPlusIcon />
                ) : prompt.kind === 'createFile' ? (
                  <FilePlusIcon />
                ) : (
                  <RenameIcon />
                )
              }
              title={
                prompt.kind === 'mkdir'
                  ? t('نام پوشهٔ نو')
                  : prompt.kind === 'createFile'
                    ? t('نام فایل جدید')
                    : t('نام تازه')
              }
              sub={
                prompt.kind === 'rename'
                  ? baseName(panes?.[active]?.sel[0] ?? '') || undefined
                  : prompt.kind === 'member'
                    ? (prompt.member?.name ?? undefined)
                    : curPath
              }
              subTitle={
                prompt.kind === 'rename'
                  ? (panes?.[active]?.sel[0] ?? '')
                  : prompt.kind === 'member'
                    ? (prompt.member?.archive ?? '')
                    : curPath
              }
            />
            <input
              ref={promptInputRef}
              autoFocus
              dir="auto"
              value={prompt.value}
              onChange={(e) => setPrompt({ ...prompt, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submitPrompt()
                if (e.key === 'Escape') setPrompt(null)
              }}
            />
            <div className="dlg-actions">
              <button onClick={() => void submitPrompt()}>{t('تأیید')}</button>
              <button onClick={() => setPrompt(null)}>{t('انصراف')}</button>
            </div>
          </div>
        </div>
      )}

      {newMenu && (
        <ContextMenu
          x={newMenu.x}
          y={newMenu.y}
          items={buildNewMenuItems(true)}
          onPick={handleNewPick}
          onClose={() => setNewMenu(null)}
        />
      )}
    </div>
  )
}

