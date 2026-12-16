import { t } from './i18n.ts'
import { COMMANDS, COMMAND_BY_ID, DEFAULT_SHORTCUTS } from './commands.ts'
import { DEFAULT_COLOR_THEME, isColorTheme } from './themes.ts'
import { cleanPairDirs, cleanSyncJobs, type SyncJob, type SyncMode } from '../../shared/sync.ts'
import { conflictOf, isConflictPolicy, type ConflictPolicy } from '../../shared/conflict.ts'

/** The toolbar the app ships with; the user can change it in preferences. */
export const DEFAULT_TOOLBAR = [
  'newItem',
  'copy',
  'move',
  'sync',
  'edit',
  'rename',
  'trash',
  'size',
  'zoomOut',
  'zoomIn',
  'look',
  'previewPane',
  'undo',
  'newTab',
  'flat',
  'dupes',
  'terminal'
]

export type Lang = 'en' | 'fa'

/** The sidebar sections the user may reorder or turn off entirely (advanced settings). */
export type SidebarSectionId = 'tabs' | 'places' | 'remote' | 'cloud' | 'bookmarks' | 'recents'

/** Persian stays the key; translated at render time so a language switch applies. */
export const SIDEBAR_SECTIONS: { id: SidebarSectionId; label: string }[] = [
  { id: 'tabs', label: 'تب‌های عمودی' },
  { id: 'places', label: 'مکان‌ها' },
  { id: 'remote', label: 'دور' },
  { id: 'cloud', label: 'ابرها' },
  { id: 'bookmarks', label: 'نشان‌شده‌ها' },
  { id: 'recents', label: 'اخیرها' }
]

export const DEFAULT_SIDEBAR_ORDER: SidebarSectionId[] = SIDEBAR_SECTIONS.map((s) => s.id)

/** The inline viewers a recent file can be reopened in (same ids as the pane's dock). */
export type RecentKind = 'pdf' | 'office' | 'code' | 'epub' | 'text' | 'media' | 'music' | 'gallery' | 'huge'

export type RecentFile = { path: string; kind: RecentKind }

const RECENT_KINDS = new Set<string>(['pdf', 'office', 'code', 'epub', 'text', 'media', 'music', 'gallery', 'huge'])
export type View = 'list' | 'grid' | 'compact' | 'columns'
export type Layout = 'dual' | 'single'
export type DoubleClick = 'open' | 'gallery' | 'preview'
export type ColId = 'ext' | 'type' | 'size' | 'date' | 'mode' | 'owner' | 'links' | 'dims' | 'rating'

/** Optional columns, in the order the user arranged them (name is always first). */
export const colLabel = (id: string): string => {
  const c = COLUMNS.find((x) => x.id === id)
  return c ? t(c.label) : id
}

/** Persian stays the key; `colLabel` translates it at render time so a language switch applies. */
export const COLUMNS: { id: ColId; label: string }[] = [
  { id: 'ext', label: 'پسوند' },
  { id: 'type', label: 'نوع' },
  { id: 'size', label: 'اندازه' },
  { id: 'date', label: 'تاریخ' },
  { id: 'mode', label: 'مجوز' },
  { id: 'owner', label: 'مالک' },
  { id: 'links', label: 'لینک' },
  { id: 'dims', label: 'ابعاد' },
  { id: 'rating', label: 'امتیاز' }
]

/**
 * Every user-facing option in one place, mirroring the categories Directory Opus, Krusader and
 * FreeCommander use (see docs/PREFERENCES.md). Anything not listed here is not configurable yet.
 */
export type Prefs = {
  /** schema version, so a changed default binding can migrate exactly once */
  prefsVersion: number
  /** UI language; English is the default */
  lang: Lang
  // appearance
  /** 'system' follows the OS light/dark preference live */
  theme: 'dark' | 'light' | 'system'
  /** palette family id from themes.ts, applied on top of light/dark */
  colorTheme: string
  /** CSS family list for the whole UI; '' keeps the bundled Vazirmatn stack */
  fontFamily: string
  view: View
  foldersFirst: boolean
  showHidden: boolean
  /** show link indicator badge next to symbolic links (default false) */
  showSymlink: boolean
  /** share of the side preview/editor in single layout (0.25–0.8) */
  sideWidth: number
  /** share of the first pane in dual layout (0.2–0.8, default 0.5) */
  dualSplit: number
  /** the optional EmbedPDF editor for PDFs (annotations saved back into the file) */
  pdfEditor: boolean
  /** share of the editor's PDF half when the split pane shows the PDF (0.25–0.8) */
  pdfSplit: number
  /** the optional DOCX/PPTX/XLSX viewer/editor (the same module in the preview and its own window) */
  officeEditor: boolean
  /** نمایشگر/ویرایشگر ODF (ZetaOffice WASM — در اولین فعال‌سازی دریافت می‌شود) */
  odfEditor: boolean
  /** نمایشگر/ویرایشگر جدول CSV/TSV (Glide Data Grid) */
  csvEditor: boolean
  /** the optional Monaco editor for programming files (its own window) */
  codeEditor: boolean
  /** the optional foliate EPUB reader (its own window) */
  epubReader: boolean
  /** reading look, kept from the reader's own settings panel */
  epubFont: string
  /** 0 keeps the book's own size/spacing/margins */
  epubSize: number
  epubLine: number
  epubMargin: number
  epubJustify: boolean
  /** open every document viewer/editor inside the file manager window instead of its own */
  inlineViewers: boolean
  columns: ColId[]
  /** pixel width per optional column; a missing entry uses the built-in width */
  colWidths: Record<string, number>
  /** fields shown small under a grid tile's name (same ids as the columns) */
  gridMeta: ColId[]
  sizeFormat: 'human' | 'bytes'
  dateFormat: 'iso' | 'jalali' | 'short'
  showSeconds: boolean
  /** lines a grid tile may use for its name (1..4); the tile grows with it */
  gridNameLines: number
  /** grid tile width in px (80..240); thumbnail and name box scale with it */
  tileSize: number
  /** file/folder icons: the bundled Pure set, the desktop icon theme, or our own line glyphs */
  fileIcons: 'pure' | 'system' | 'line'
  // window
  titlebar: 'app' | 'system'
  /** caption-button look; only used with the app's own title bar */
  titlebarButtons: 'default' | 'mcmojave' | 'windows' | 'minimal'
  /** physical side of the caption buttons */
  titlebarSide: 'left' | 'right'
  /** where a pane's tab strip sits: above the listing (today's behaviour) or under it */
  tabsPlace: 'top' | 'bottom'
  /** draw the tabs as a vertical column inside the sidebar; single layout only */
  tabsVertical: boolean
  /** side of the docked sidebar relative to the inline axis of the row */
  sidebarSide: 'left' | 'right'
  rounded: boolean
  /** tab shape: joined-to-the-strip tabs (classic) or separate rounded pills */
  tabShape: 'classic' | 'pill'
  layout: Layout
  sidebar: 'docked' | 'float'
  sidebarOpen: boolean
  sidebarWidth: number
  /** 0 = no tint at all (same surface as the header); 6 = most vivid */
  sidebarTone: 0 | 1 | 2 | 3 | 4 | 5 | 6
  /** file-area surface: 0 = today's panel, 3 = exactly the header surface */
  contentTone: 0 | 1 | 2 | 3
  /** the operations strip is folded into its header row */
  jobsCollapsed: boolean
  /** progress lives in a Windows-style dialog by default; `strip` keeps the bottom bar */
  jobsDisplay: 'dialog' | 'strip'
  /** ids of sidebar sections currently collapsed ('places' | 'bookmarks' | 'labels' | 'drives') */
  sidebarCollapsed: string[]
  /** order of the configurable sidebar sections (tabs, places, remote, cloud, bookmarks) */
  sidebarOrder: SidebarSectionId[]
  /** section ids turned off entirely so they never render in the sidebar */
  sidebarHidden: SidebarSectionId[]
  /** files opened recently in an inline viewer/editor, newest first */
  recentInline: RecentFile[]
  /** how many of `recentInline` the sidebar shows (1..30, default 8) */
  sidebarRecentCount: number
  /** show the removable-devices section in the sidebar */
  sidebarDrives: boolean
  /** folders left expanded in the Places tree (absolute paths) */
  sidebarTreeOpen: string[]
  /** command id → accelerator text; '' means the command has no key */
  shortcuts: Record<string, string>
  /** command ids shown as buttons in the toolbar, in order */
  toolbar: string[]
  /** the header's link to the desktop's own settings app (Control Panel / System Settings) */
  headerSystemSettings: boolean
  /** toolbar button look: icon only, icon with its label, or the label alone */
  toolbarMode: 'icon' | 'icon-text' | 'text'
  /** `office` is the grouped ribbon; `compact` is the single measured row */
  toolbarStyle: 'compact' | 'office'
  /** the command bar is hidden; the header ⋮ menu carries the same commands */
  toolbarVisible: boolean
  /** show the bookmark bar under the command bar (the sidebar's bookmarks as a strip) */
  bookmarkBar: boolean
  // tabs
  newTabPos: 'end' | 'next'
  middleClickClosesTab: boolean
  /** a pane with a single tab needs no tab strip */
  hideSingleTab: boolean
  /** show each tab folder's own icon next to its name */
  tabIcons: boolean
  /** folder path → tab colour (hex) chosen from the tab menu */
  tabColors: Record<string, string>
  // archives, gallery and preview
  /** the archive engine (browse/create/extract) is off until the user enables it */
  archiveEnabled: boolean
  /** automatic archive browsing on double-click is limited to ZIP files up to this size */
  archiveZipMaxMB: number
  zipLevel: number
  /** last archive format chosen in the compress dialog */
  archiveFormat: 'zip' | 'tar' | 'tar.gz' | 'tar.zst'
  /** last zip encryption chosen; the password itself is never stored */
  archiveEncryption: 'aes256' | 'aes192' | 'aes128' | 'zipcrypto'
  /** last extract answers, reused as the dialog default */
  archiveConflict: ConflictPolicy
  archiveSubfolder: boolean
  archiveSymlinks: boolean
  imageFormat: 'png' | 'jpeg' | 'webp'
  /** 50..100, only used for jpeg/webp */
  imageQuality: number
  slideshowSec: number
  galleryLoop: boolean
  previewMaxKB: number
  /** embedded music player + playlist in the preview panel; off by default, and off means nothing is created */
  musicPlayer: boolean
  /** playlist written only when the user presses save in the player */
  musicPlaylist: string[]
  /** named window layouts (Opus «Layouts/Styles») */
  layouts: Record<string, NamedLayout>
  /** named name filters shown in the presets dialog */
  filters: Record<string, string>
  /** extension → colour for the small type dot */
  fileTypes: Record<string, string>
  /** folders the indexer walks (empty = the OS defaults at runtime) */
  searchRoots: string[]
  /** glob-ish names/paths the indexer skips */
  searchExclude: string[]
  /** double-tapping Shift opens the global search overlay */
  doubleShiftSearch: boolean
  /** show a folder tree inside every pane (Opus «Dual Tree») */
  paneTree: boolean
  /** the separate folder-tree pane: off, docked left or docked right */
  treePane: 'off' | 'left' | 'right'
  /** tree pane width in px (160..520) */
  treeWidth: number
  /** the tree follows the active pane's folder */
  treeAutoFocus: boolean
  /** the gallery's information/edit sidebar is visible when the viewer opens */
  galleryInfo: boolean
  /** default grouping for folders that have no format of their own */
  groupBy: 'none' | 'name' | 'type' | 'size' | 'date' | 'ext'
  /** remember each folder's list/grid choice in that folder's own `.mfm.json` (default on) */
  rememberFolderView: boolean
  /** file names hidden from every listing (glob allowed); metadata files by default */
  ignoreFiles: string[]
  /** rows read and sent per page in a folder; 0 turns paging off (a huge folder then loads whole) */
  pageSize: number
  /** show the git branch/status of a local repository and mark its files (default on) */
  gitBadges: boolean
  /** hide the files git ignores in that repository */
  gitHideIgnored: boolean
  /** only the changed files of a repository, folders always stay */
  gitOnlyChanged: boolean
  /** user commands: name → shell line, `{path}` and `{dir}` are substituted */
  scripts: Record<string, string>
  // transfer filters
  /** what a copy/move does when the destination name is already taken */
  transferConflict: ConflictPolicy
  /** KB/s ceiling for transfers, 0 = unlimited */
  speedLimitKB: number
  /** read every local copy back and compare its SHA-256 before calling it done */
  transferVerify: boolean
  // file operations
  doubleClick: DoubleClick
  confirmDelete: boolean
  trashByDefault: boolean
  // launching
  /** provide the XDG file chooser used by Firefox and other portal-aware apps */
  portalPicker: boolean
  /** last folder accepted in the portal picker */
  pickerLastDir: string
  singleInstance: boolean
  /** hide the window in the tray when minimized / closed (needs single instance) */
  minimizeToTray: boolean
  closeToTray: boolean
  /** restore the last tabs, open one folder, or start on the This PC page */
  startup: 'session' | 'folder' | 'thisPc'
  hotkey: string
  hotkeyEnabled: boolean
  /** Alt+Space by default; empty turns the launcher off. Registered beside the Win+E hotkey. */
  launcherKey: string
  /** Alt+Q by default: opens the selected file in a standalone preview window */
  quickLookKey: string
  /** Windows: Win+E opens this window instead of Explorer (needs the keyboard-hook helper) */
  winE: boolean
  /** Windows: keep that helper running after the app quits (starts at sign-in) */
  winEAutostart: boolean
  /** '' means: reopen the last session */
  startFolder: string
  /** extension → app that opens it, overriding the OS default */
  defaultApps: Record<string, { id: string; name: string }>
  /** custom background commands with %f substitution for file extensions or folders */
  customCommands: CustomCommand[]
  /** «Open in terminal» program: 'auto' (platform default) or an id from the terminal list */
  terminal: string
  // icon packs (folder look)
  iconDirs: string[]
  iconTheme: string
  /** saved sync jobs; `cleanSyncJobs` is the only validation, so a bad disk value cannot boot-fail */
  syncJobs: SyncJob[]
  /** the direction the divider pill last chose for a pair of panes (pairKey → direction) */
  syncPairDirs: Record<string, SyncMode>
}

export type CustomCommand = {
  id: string
  label: string
  pattern: string
  command: string
}

/**
 * Metadata files and OS junk folders nobody wants to see; the user can extend or clear the list.
 * `.directory`/`desktop.ini` are the metadata files KDE and Windows leave behind; `$RECYCLE.BIN`
 * (Windows recycle bin at every drive root), `lost+found` (Linux/ext4 repair folder) and
 * `msdownld.tmp` (IE download staging) are the system folders that would otherwise sit in a listing.
 */
export const DEFAULT_IGNORE_FILES = [
  '.directory',
  'desktop.ini',
  '$RECYCLE.BIN',
  'lost+found',
  'msdownld.tmp'
]

const SIDEBAR_SECTION_IDS = new Set<string>(DEFAULT_SIDEBAR_ORDER)

/** Known ids only, deduped; any section missing from a saved order is appended at its default place. */
function normalSidebarOrder(raw: unknown): SidebarSectionId[] {
  const out: SidebarSectionId[] = []
  if (Array.isArray(raw)) {
    for (const id of raw) {
      if (typeof id === 'string' && SIDEBAR_SECTION_IDS.has(id) && !out.includes(id as SidebarSectionId)) {
        out.push(id as SidebarSectionId)
      }
    }
  }
  for (const id of DEFAULT_SIDEBAR_ORDER) if (!out.includes(id)) out.push(id)
  return out
}

function normalSidebarHidden(raw: unknown): SidebarSectionId[] {
  if (!Array.isArray(raw)) return []
  const out: SidebarSectionId[] = []
  for (const id of raw) {
    if (typeof id === 'string' && SIDEBAR_SECTION_IDS.has(id) && !out.includes(id as SidebarSectionId)) {
      out.push(id as SidebarSectionId)
    }
  }
  return out
}

/** Recent inline files: absolute paths only, known kinds, deduped, newest first, capped. */
function cleanRecentInline(raw: unknown): RecentFile[] {
  if (!Array.isArray(raw)) return []
  const out: RecentFile[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as { path?: unknown; kind?: unknown }
    if (typeof rec.path !== 'string' || typeof rec.kind !== 'string') continue
    const p = rec.path.trim()
    if (!p || p.length > 4096) continue
    if (!p.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(p)) continue
    if (!RECENT_KINDS.has(rec.kind)) continue
    const key = p.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ path: p, kind: rec.kind as RecentKind })
    if (out.length >= 50) break
  }
  return out
}

/** Expanded Places-tree nodes: absolute paths only, deduped, capped (a tree is not a state file). */
const cleanTreeOpen = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const value of raw) {
    if (typeof value !== 'string') continue
    const p = value.trim()
    const absolute = p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p)
    if (!absolute || p.length > 4096) continue
    if (!out.includes(p)) out.push(p)
    if (out.length >= 300) break
  }
  return out
}

const cleanIgnoreFiles = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) return [...DEFAULT_IGNORE_FILES]
  const out: string[] = []
  for (const value of raw) {
    if (typeof value !== 'string') continue
    const name = value.trim().slice(0, 80)
    // a name, not a path: separation is what the folder listing uses anyway
    if (!name || /[\\/]/.test(name)) continue
    if (!out.some((x) => x.toLowerCase() === name.toLowerCase())) out.push(name)
    if (out.length >= 100) break
  }
  return out
}

/**
 * The default before `$RECYCLE.BIN`/`lost+found`/`msdownld.tmp` joined it. A saved list that is
 * still exactly this one was never edited, so it grows into the new default instead of keeping an
 * install that predates the change on the old two entries forever.
 */
const LEGACY_DEFAULT_IGNORE_FILES = ['.directory', 'desktop.ini']

const migratedIgnoreFiles = (raw: unknown): string[] => {
  const list = cleanIgnoreFiles(raw)
  const untouched =
    list.length === LEGACY_DEFAULT_IGNORE_FILES.length &&
    list.every((x, i) => x.toLowerCase() === LEGACY_DEFAULT_IGNORE_FILES[i])
  return untouched ? [...DEFAULT_IGNORE_FILES] : list
}

export const DEFAULT_FONT_FAMILY = "Vazirmatn, system-ui, 'Noto Sans', sans-serif"

/** A single family gets Vazirmatn as a Persian-capable fallback; a full stack is left alone. */
export const fontStack = (family: string): string => {
  const v = cleanFontFamily(family)
  if (!v) return DEFAULT_FONT_FAMILY
  return v.includes(',') ? v : `${v}, ${DEFAULT_FONT_FAMILY}`
}

/** Whatever the user typed must stay a family list, never break out of the CSS declaration. */
export const cleanFontFamily = (raw: unknown): string => {
  if (typeof raw !== 'string') return ''
  return raw
    .replace(/[;{}()<>\\/\u0000-\u001f]/g, '')
    .trim()
    .slice(0, 120)
}

export const DEFAULTS: Prefs = {
  prefsVersion: 3,
  lang: 'en',
  theme: 'dark',
  colorTheme: DEFAULT_COLOR_THEME,
  fontFamily: '',
  view: 'list',
  foldersFirst: true,
  showHidden: false,
  showSymlink: false,
  sideWidth: 0.5,
  dualSplit: 0.5,
  pdfEditor: false,
  pdfSplit: 0.5,
  officeEditor: false,
  odfEditor: false,
  csvEditor: false,
  codeEditor: false,
  epubReader: false,
  epubFont: '',
  epubSize: 0,
  epubLine: 0,
  epubMargin: 0,
  epubJustify: false,
  inlineViewers: false,
  columns: ['type', 'size', 'date'],
  colWidths: {},
  gridMeta: ['size'],
  sizeFormat: 'human',
  dateFormat: 'iso',
  showSeconds: false,
  gridNameLines: 2,
  tileSize: 108,
  fileIcons: 'pure',
  titlebar: 'app',
  titlebarButtons: 'default',
  titlebarSide: 'right',
  tabsPlace: 'top',
  tabsVertical: false,
  sidebarSide: 'left',
  rounded: true,
  tabShape: 'classic',
  layout: 'dual',
  sidebar: 'docked',
  sidebarOpen: true,
  sidebarWidth: 208,
  sidebarTone: 0,
  contentTone: 0,
  jobsCollapsed: false,
  jobsDisplay: 'dialog',
  sidebarCollapsed: [],
  sidebarOrder: DEFAULT_SIDEBAR_ORDER,
  sidebarHidden: [],
  recentInline: [],
  sidebarRecentCount: 8,
  sidebarDrives: true,
  sidebarTreeOpen: [],
  shortcuts: DEFAULT_SHORTCUTS,
  toolbar: DEFAULT_TOOLBAR,
  headerSystemSettings: true,
  toolbarMode: 'icon-text',
  toolbarStyle: 'compact',
  toolbarVisible: true,
  bookmarkBar: true,
  newTabPos: 'next',
  middleClickClosesTab: true,
  hideSingleTab: true,
  tabIcons: true,
  tabColors: {},
  doubleClick: 'gallery',
  archiveEnabled: false,
  archiveZipMaxMB: 100,
  zipLevel: 6,
  archiveFormat: 'zip',
  archiveEncryption: 'aes256',
  archiveConflict: 'keep',
  archiveSubfolder: false,
  archiveSymlinks: false,
  imageFormat: 'png',
  imageQuality: 90,
  slideshowSec: 3,
  galleryLoop: true,
  previewMaxKB: 200,
  musicPlayer: false,
  musicPlaylist: [],
  layouts: {},
  filters: {},
  fileTypes: {},
  searchRoots: [],
  searchExclude: ['node_modules', '.git', '.cache', '.venv', 'dist', 'build', '*.tmp', '.Trash', 'snap'],
  doubleShiftSearch: true,
  paneTree: false,
  treePane: 'off',
  treeWidth: 232,
  treeAutoFocus: true,
  galleryInfo: true,
  groupBy: 'none',
  rememberFolderView: true,
  ignoreFiles: DEFAULT_IGNORE_FILES,
  pageSize: 2000,
  gitBadges: true,
  gitHideIgnored: false,
  gitOnlyChanged: false,
  scripts: {},
  transferConflict: 'keep',
  speedLimitKB: 0,
  transferVerify: false,
  confirmDelete: true,
  trashByDefault: true,
  portalPicker: false,
  pickerLastDir: '',
  singleInstance: true,
  minimizeToTray: false,
  closeToTray: false,
  startup: 'session',
  hotkey: 'Super+E',
  hotkeyEnabled: false,
  launcherKey: 'Alt+Space',
  quickLookKey: 'Alt+Q',
  winE: true,
  winEAutostart: true,
  startFolder: '',
  defaultApps: {},
  customCommands: [],
  terminal: 'auto',
  iconDirs: [],
  iconTheme: '',
  syncJobs: [],
  syncPairDirs: {}
}

/**
 * The per-folder format as the app may honor it. With `rememberFolderView` off the stored `view`
 * is dropped, so the global default (`prefs.view`) wins on load — and a later sort/group save can
 * never write an old view back into `.mfm.json`.
 */
export function folderFormatFor<T extends { view?: unknown }>(fmt: T, rememberFolderView: boolean): T {
  if (rememberFolderView) return fmt
  const next = { ...fmt }
  delete next.view
  return next
}

export type NamedLayout = {
  layout?: 'dual' | 'single'
  sidebar?: 'docked' | 'float'
  sidebarOpen?: boolean
  sidebarWidth?: number
  view?: 'list' | 'grid' | 'compact' | 'columns'
  columns?: string[]
  toolbar?: string[]
}

const COLS = new Set<string>(COLUMNS.map((c) => c.id))

function normalLayouts(raw: unknown): Record<string, NamedLayout> {
  const out: Record<string, NamedLayout> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [name, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!name.trim() || !v || typeof v !== 'object') continue
    const l = v as NamedLayout
    const keep: NamedLayout = {}
    if (l.layout === 'dual' || l.layout === 'single') keep.layout = l.layout
    if (l.sidebar === 'docked' || l.sidebar === 'float') keep.sidebar = l.sidebar
    if (typeof l.sidebarOpen === 'boolean') keep.sidebarOpen = l.sidebarOpen
    if (typeof l.sidebarWidth === 'number' && Number.isFinite(l.sidebarWidth))
      keep.sidebarWidth = Math.min(600, Math.max(160, Math.round(l.sidebarWidth)))
    if (l.view === 'list' || l.view === 'grid' || l.view === 'compact') keep.view = l.view
    if (Array.isArray(l.columns)) keep.columns = l.columns.filter((c) => COLS.has(c))
    if (Array.isArray(l.toolbar)) keep.toolbar = l.toolbar.filter((c) => typeof c === 'string')
    out[name.slice(0, 60)] = keep
  }
  return out
}

function normalFilters(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [name, v] of Object.entries(raw as Record<string, unknown>)) {
    if (name.trim() && typeof v === 'string' && v.trim()) out[name.slice(0, 60)] = v.slice(0, 200)
  }
  return out
}

function normalScripts(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [name, cmd] of Object.entries(raw as Record<string, unknown>)) {
    if (name.trim() && typeof cmd === 'string' && cmd.trim()) out[name.slice(0, 40)] = cmd.slice(0, 500)
  }
  return out
}

function normalFileTypes(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [ext, color] of Object.entries(raw as Record<string, unknown>)) {
    const e = ext.trim().toLowerCase().replace(/^\./, '')
    if (!/^[a-z0-9_+-]{1,16}$/.test(e)) continue
    if (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) out[e] = color
  }
  return out
}

/** the toolbar the app shipped before the zoom pair; recognised so that default upgrades as one */
const PRE_ZOOM_DEFAULT_TOOLBAR = [
  'newItem',
  'copy',
  'move',
  'sync',
  'edit',
  'rename',
  'trash',
  'size',
  'look',
  'previewPane',
  'undo',
  'newTab',
  'flat',
  'dupes',
  'terminal'
]

const LEGACY_DEFAULT_TOOLBAR = [
  'newItem',
  'copy',
  'move',
  'edit',
  'rename',
  'trash',
  'size',
  'look',
  'previewPane',
  'undo',
  'newTab',
  'flat',
  'dupes',
  'terminal'
]

/** Only known commands survive; a missing or garbage value falls back to the default toolbar. */
function normalToolbar(raw: unknown): string[] {
  if (!Array.isArray(raw)) return DEFAULT_TOOLBAR
  let ids = raw.filter((id): id is string => typeof id === 'string' && !!COMMAND_BY_ID[id])
  if (ids.length === 0) return DEFAULT_TOOLBAR

  // Replace legacy 'mkdir' with 'newItem' (since 'newItem' already includes new folder)
  if (ids.includes('mkdir')) {
    ids = ids.filter((id) => id !== 'mkdir')
  }
  if (!ids.includes('newItem')) {
    ids = ['newItem', ...ids]
  }
  const isDefault = (known: string[]) => ids.length === known.length && ids.every((id, i) => id === known[i])
  if (isDefault(LEGACY_DEFAULT_TOOLBAR) || isDefault(PRE_ZOOM_DEFAULT_TOOLBAR)) return DEFAULT_TOOLBAR
  return ids
}

/** Only known commands survive; a missing or garbage value falls back to the default key. */
function normalShortcuts(raw: unknown): Record<string, string> {
  const out: Record<string, string> = { ...DEFAULT_SHORTCUTS }
  if (raw && typeof raw === 'object') {
    for (const c of COMMANDS) {
      const v = (raw as Record<string, unknown>)[c.id]
      if (typeof v === 'string') out[c.id] = v.trim()
    }
  }
  return out
}

/** Tab colours are keyed by an absolute folder path and must stay real hex colours. */
function cleanTabColors(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v) && (k.startsWith('/') || /^[A-Za-z]:[\\/]/.test(k))) {
      out[k] = v
    }
  }
  return out
}

/** Extension → app, restricted to a plain extension and an absolute .desktop path. */
function cleanDefaultApps(raw: unknown): Record<string, { id: string; name: string }> {
  const out: Record<string, { id: string; name: string }> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [rawExt, v] of Object.entries(raw as Record<string, unknown>)) {
    const ext = rawExt.toLowerCase().replace(/^\./, '').trim()
    if (!/^[a-z0-9._+-]{1,24}$/.test(ext)) continue
    if (!v || typeof v !== 'object') continue
    const app = v as { id?: unknown; name?: unknown }
    if (typeof app.id !== 'string' || !(app.id.startsWith('/') || /^[A-Za-z]:[\\/]/.test(app.id))) continue
    if (typeof app.name !== 'string' || !app.name.trim()) continue
    out[ext] = { id: app.id, name: app.name.trim().slice(0, 120) }
  }
  return out
}

function cleanCustomCommands(raw: unknown): CustomCommand[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((x): x is CustomCommand =>
      Boolean(
        x &&
        typeof x === 'object' &&
        typeof (x as CustomCommand).label === 'string' &&
        typeof (x as CustomCommand).pattern === 'string' &&
        typeof (x as CustomCommand).command === 'string'
      )
    )
    .map((x, i) => ({
      id: typeof x.id === 'string' && x.id.trim() ? x.id.trim() : `cmd_${Date.now()}_${i}`,
      label: x.label.trim().slice(0, 100),
      pattern: x.pattern.trim().slice(0, 100),
      command: x.command.trim().slice(0, 1000)
    }))
    .filter((x) => x.label && x.pattern && x.command)
}

/**
 * A terminal id is a shell name (`powershell`, `cmd`) or an emulator name (`konsole`); anything
 * else on disk falls back to `auto`, which is the platform default.
 */
const cleanTerminalId = (raw: unknown): string => {
  if (typeof raw !== 'string') return 'auto'
  const id = raw.trim()
  if (!id || id === 'auto') return 'auto'
  return /^[A-Za-z0-9._-]{1,40}$/.test(id) ? id : 'auto'
}

/** Coerces whatever is on disk into a valid Prefs object — a bad value must never crash a boot. */
export function mergePrefs(
  raw:
    | (Partial<Prefs> & {
        showTypeColumn?: boolean
        /** retired in favour of `transferConflict`; read once so old settings keep their meaning */
        transferSkipExisting?: boolean
        transferNewerOnly?: boolean
      })
    | null
    | undefined
): Prefs {
  const p = { ...DEFAULTS, ...(raw ?? {}) }
  const stored = (raw ?? {}) as { transferConflict?: unknown }
  const rawVersion = Number((raw as { prefsVersion?: unknown } | null | undefined)?.prefsVersion)
  const version = Number.isFinite(rawVersion) && rawVersion > 0 ? rawVersion : 1
  const shortcuts = normalShortcuts(p.shortcuts)
  // v2 moved global search from Ctrl+Shift+K to Ctrl+K; only an unmodified old default is touched
  if (version < 2 && shortcuts.searchIndex === 'Ctrl+Shift+K') shortcuts.searchIndex = 'Ctrl+K'
  const toolbar = normalToolbar(p.toolbar)
  // v3 added the zoom pair; put it at the head of the view group so it stays reachable in the ribbon
  if (version < 3) {
    const add = ['zoomOut', 'zoomIn'].filter((id) => !toolbar.includes(id))
    if (add.length) {
      const at = toolbar.findIndex((id) => COMMAND_BY_ID[id]?.group === 'view')
      toolbar.splice(at < 0 ? toolbar.length : at, 0, ...add)
    }
  }
  return {
    prefsVersion: Math.max(3, version),
    lang: p.lang === 'fa' ? 'fa' : 'en',
    theme: p.theme === 'light' || p.theme === 'system' ? p.theme : 'dark',
    colorTheme: isColorTheme(p.colorTheme) ? p.colorTheme : DEFAULT_COLOR_THEME,
    fontFamily: cleanFontFamily(p.fontFamily),
    view: p.view === 'grid' || p.view === 'compact' || p.view === 'columns' ? p.view : 'list',
    foldersFirst: p.foldersFirst !== false,
    showHidden: p.showHidden === true,
    showSymlink: p.showSymlink === true,
    sideWidth:
      typeof p.sideWidth === 'number' && Number.isFinite(p.sideWidth)
        ? Math.min(0.8, Math.max(0.25, p.sideWidth))
        : 0.5,
    dualSplit:
      typeof p.dualSplit === 'number' && Number.isFinite(p.dualSplit)
        ? Math.min(0.8, Math.max(0.2, p.dualSplit))
        : 0.5,
    columns: normalColumns(p.columns, p.showTypeColumn),
    colWidths: normalWidths(p.colWidths),
    gridMeta: normalGridMeta(p.gridMeta),
    sizeFormat: p.sizeFormat === 'bytes' ? 'bytes' : 'human',
    dateFormat: p.dateFormat === 'jalali' || p.dateFormat === 'short' ? p.dateFormat : 'iso',
    showSeconds: p.showSeconds === true,
    gridNameLines:
      typeof p.gridNameLines === 'number' && p.gridNameLines >= 1 && p.gridNameLines <= 4
        ? Math.round(p.gridNameLines)
        : 2,
    tileSize:
      typeof p.tileSize === 'number' && p.tileSize >= 80 && p.tileSize <= 240
        ? Math.round(p.tileSize)
        : 108,
    // old `theme` meant "the desktop icon theme"; keep that intent, everything else defaults to Pure
    fileIcons:
      p.fileIcons === 'line'
        ? 'line'
        : p.fileIcons === 'system' || (p.fileIcons as string) === 'theme'
          ? 'system'
          : 'pure',
    titlebar: p.titlebar === 'system' ? 'system' : 'app',
    titlebarButtons:
      p.titlebarButtons === 'mcmojave' || p.titlebarButtons === 'windows' || p.titlebarButtons === 'minimal'
        ? p.titlebarButtons
        : 'default',
    titlebarSide: p.titlebarSide === 'left' ? 'left' : 'right',
    tabsPlace: p.tabsPlace === 'bottom' ? 'bottom' : 'top',
    tabsVertical: p.tabsVertical === true,
    sidebarSide: p.sidebarSide === 'right' ? 'right' : 'left',
    rounded: p.rounded !== false,
    tabShape: p.tabShape === 'pill' ? 'pill' : 'classic',
    layout: p.layout === 'single' ? 'single' : 'dual',
    pdfEditor: p.pdfEditor === true,
    officeEditor: p.officeEditor === true,
    odfEditor: p.odfEditor === true,
    csvEditor: p.csvEditor === true,
    codeEditor: p.codeEditor === true,
    epubReader: p.epubReader === true,
    epubFont: typeof p.epubFont === 'string' ? p.epubFont.slice(0, 120) : '',
    epubSize:
      typeof p.epubSize === 'number' && p.epubSize >= 12 && p.epubSize <= 36
        ? Math.round(p.epubSize)
        : 0,
    epubLine:
      typeof p.epubLine === 'number' && p.epubLine >= 1.2 && p.epubLine <= 2.4 ? p.epubLine : 0,
    epubMargin:
      typeof p.epubMargin === 'number' && p.epubMargin >= 0 && p.epubMargin <= 80
        ? Math.round(p.epubMargin)
        : 0,
    epubJustify: p.epubJustify === true,
    inlineViewers: p.inlineViewers === true,
    pdfSplit:
      typeof p.pdfSplit === 'number' && Number.isFinite(p.pdfSplit)
        ? Math.min(0.8, Math.max(0.25, p.pdfSplit))
        : 0.5,
    sidebar: p.sidebar === 'float' ? 'float' : 'docked',
    sidebarOpen: p.sidebarOpen !== false,
    sidebarWidth:
      typeof p.sidebarWidth === 'number' && Number.isFinite(p.sidebarWidth)
        ? Math.min(600, Math.max(160, Math.round(p.sidebarWidth)))
        : 208,
    sidebarTone:
      typeof p.sidebarTone === 'number' && [0, 1, 2, 3, 4, 5, 6].includes(p.sidebarTone)
        ? (p.sidebarTone as 0 | 1 | 2 | 3 | 4 | 5 | 6)
        : 0,
    contentTone:
      typeof p.contentTone === 'number' && [0, 1, 2, 3].includes(p.contentTone)
        ? (p.contentTone as 0 | 1 | 2 | 3)
        : 0,
    jobsCollapsed: p.jobsCollapsed === true,
    jobsDisplay: p.jobsDisplay === 'strip' ? 'strip' : 'dialog',
    sidebarCollapsed:
      Array.isArray(p.sidebarCollapsed)
        ? p.sidebarCollapsed.filter((x): x is string => typeof x === 'string')
        : [],
    sidebarOrder: normalSidebarOrder(p.sidebarOrder),
    sidebarHidden: normalSidebarHidden(p.sidebarHidden),
    recentInline: cleanRecentInline(p.recentInline),
    sidebarRecentCount:
      typeof p.sidebarRecentCount === 'number' && Number.isFinite(p.sidebarRecentCount)
        ? Math.min(30, Math.max(1, Math.round(p.sidebarRecentCount)))
        : 8,
    sidebarDrives: p.sidebarDrives !== false,
    sidebarTreeOpen: cleanTreeOpen(p.sidebarTreeOpen),
    shortcuts,
    toolbar,
    headerSystemSettings: p.headerSystemSettings !== false,
    toolbarMode:
      p.toolbarMode === 'icon' || p.toolbarMode === 'text' ? p.toolbarMode : 'icon-text',
    toolbarStyle: p.toolbarStyle === 'office' ? 'office' : 'compact',
    toolbarVisible: p.toolbarVisible !== false,
    bookmarkBar: p.bookmarkBar !== false,
    newTabPos: p.newTabPos === 'end' ? 'end' : 'next',
    middleClickClosesTab: p.middleClickClosesTab !== false,
    hideSingleTab: p.hideSingleTab !== false,
    tabIcons: p.tabIcons !== false,
    tabColors: cleanTabColors(p.tabColors),
    doubleClick: p.doubleClick === 'gallery' || p.doubleClick === 'preview' ? p.doubleClick : 'open',
    archiveEnabled: p.archiveEnabled === true,
    archiveZipMaxMB:
      typeof p.archiveZipMaxMB === 'number' && p.archiveZipMaxMB >= 0 && p.archiveZipMaxMB <= 10240
        ? Math.round(p.archiveZipMaxMB)
        : 100,
    zipLevel:
      typeof p.zipLevel === 'number' && p.zipLevel >= 0 && p.zipLevel <= 9 ? Math.floor(p.zipLevel) : 6,
    archiveFormat:
      p.archiveFormat === 'tar' || p.archiveFormat === 'tar.gz' || p.archiveFormat === 'tar.zst'
        ? p.archiveFormat
        : 'zip',
    archiveEncryption:
      p.archiveEncryption === 'aes192' ||
      p.archiveEncryption === 'aes128' ||
      p.archiveEncryption === 'zipcrypto'
        ? p.archiveEncryption
        : 'aes256',
    archiveConflict: isConflictPolicy(p.archiveConflict) ? p.archiveConflict : 'keep',
    archiveSubfolder: p.archiveSubfolder === true,
    archiveSymlinks: p.archiveSymlinks === true,
    imageFormat:
      p.imageFormat === 'jpeg' || p.imageFormat === 'webp' ? p.imageFormat : 'png',
    imageQuality:
      typeof p.imageQuality === 'number' && p.imageQuality >= 50 && p.imageQuality <= 100
        ? Math.round(p.imageQuality)
        : 90,
    slideshowSec:
      typeof p.slideshowSec === 'number' && p.slideshowSec >= 1 && p.slideshowSec <= 60
        ? Math.round(p.slideshowSec)
        : 3,
    galleryLoop: p.galleryLoop !== false,
    previewMaxKB:
      typeof p.previewMaxKB === 'number' && p.previewMaxKB >= 16 && p.previewMaxKB <= 8192
        ? Math.round(p.previewMaxKB)
        : 200,
    musicPlayer: p.musicPlayer === true,
    musicPlaylist: Array.isArray(p.musicPlaylist)
      ? p.musicPlaylist
          .filter(
            (x): x is string => typeof x === 'string' && (x.startsWith('/') || /^[A-Za-z]:[\\/]/.test(x))
          )
          .slice(0, 5000)
      : [],
    layouts: normalLayouts(p.layouts),
    filters: normalFilters(p.filters),
    fileTypes: normalFileTypes(p.fileTypes),
    searchRoots: Array.isArray(p.searchRoots)
      ? p.searchRoots.filter((r) => typeof r === 'string' && r.startsWith('/'))
      : [],
    searchExclude: Array.isArray(p.searchExclude)
      ? p.searchExclude.filter((r) => typeof r === 'string' && r.trim())
      : DEFAULTS.searchExclude,
    doubleShiftSearch: p.doubleShiftSearch !== false,
    paneTree: p.paneTree === true,
    treePane: p.treePane === 'left' || p.treePane === 'right' ? p.treePane : 'off',
    treeWidth:
      typeof p.treeWidth === 'number' && Number.isFinite(p.treeWidth)
        ? Math.min(520, Math.max(160, Math.round(p.treeWidth)))
        : 232,
    treeAutoFocus: p.treeAutoFocus !== false,
    galleryInfo: p.galleryInfo !== false,
    groupBy: (['none', 'name', 'type', 'size', 'date', 'ext'] as const).includes(
      p.groupBy as 'none'
    )
      ? (p.groupBy as Prefs['groupBy'])
      : 'none',
    rememberFolderView: p.rememberFolderView !== false,
    ignoreFiles: migratedIgnoreFiles(p.ignoreFiles),
    pageSize:
      typeof p.pageSize === 'number' && Number.isFinite(p.pageSize)
        ? Math.max(0, Math.min(50_000, Math.round(p.pageSize)))
        : 2000,
    gitBadges: p.gitBadges !== false,
    gitHideIgnored: p.gitHideIgnored === true,
    gitOnlyChanged: p.gitOnlyChanged === true,
    scripts: normalScripts(p.scripts),
    // the two old checkboxes fold into one policy; a stored policy wins. Read the raw object,
    // because DEFAULTS already fills transferConflict and would hide a state written before it.
    transferConflict: conflictOf({
      conflict: isConflictPolicy(stored.transferConflict) ? stored.transferConflict : undefined,
      skipExisting: p.transferSkipExisting === true,
      newerOnly: p.transferNewerOnly === true
    }),
    speedLimitKB:
      typeof p.speedLimitKB === 'number' && p.speedLimitKB > 0 && p.speedLimitKB < 10_000_000
        ? Math.floor(p.speedLimitKB)
        : 0,
    transferVerify: p.transferVerify === true,
    confirmDelete: p.confirmDelete !== false,
    trashByDefault: p.trashByDefault !== false,
    portalPicker: p.portalPicker === true,
    pickerLastDir:
      typeof p.pickerLastDir === 'string' && p.pickerLastDir.startsWith('/') ? p.pickerLastDir : '',
    singleInstance: p.singleInstance !== false,
    minimizeToTray: p.minimizeToTray === true,
    closeToTray: p.closeToTray === true,
    startup: p.startup === 'folder' || p.startup === 'thisPc' ? p.startup : 'session',
    hotkey: typeof p.hotkey === 'string' && p.hotkey.trim() ? p.hotkey.trim() : 'Super+E',
    hotkeyEnabled: p.hotkeyEnabled === true,
    launcherKey:
      typeof p.launcherKey === 'string'
        ? p.launcherKey.trim()
        : (p as { launcher?: unknown }).launcher === false
          ? ''
          : 'Alt+Space',
    quickLookKey: typeof p.quickLookKey === 'string' ? p.quickLookKey.trim() : 'Alt+Q',
    winE: p.winE !== false,
    winEAutostart: p.winEAutostart !== false,
    startFolder: typeof p.startFolder === 'string' ? p.startFolder : '',
    defaultApps: cleanDefaultApps(p.defaultApps),
    customCommands: cleanCustomCommands(p.customCommands),
    terminal: cleanTerminalId(p.terminal),
    iconDirs: Array.isArray(p.iconDirs) ? p.iconDirs.filter((d) => typeof d === 'string' && d) : [],
    iconTheme: typeof p.iconTheme === 'string' ? p.iconTheme : '',
    syncJobs: cleanSyncJobs(p.syncJobs),
    syncPairDirs: cleanPairDirs(p.syncPairDirs)
  }
}

/** Old state files kept theme/view/hidden/chrome/ui at the top level; fold them into prefs. */
export function migrateLegacy(s: any): Partial<Prefs> {
  const p: Partial<Prefs> = {}
  if (s?.theme === 'light' || s?.theme === 'dark' || s?.theme === 'system') p.theme = s.theme
  if (s?.view === 'grid' || s?.view === 'list' || s?.view === 'compact') p.view = s.view
  if (typeof s?.hidden === 'boolean') p.showHidden = s.hidden
  if (s?.chrome) {
    p.titlebar = s.chrome.customTitlebar === false ? 'system' : 'app'
    p.rounded = s.chrome.rounded !== false
  }
  if (s?.ui) {
    if (s.ui.sidebar === 'float') p.sidebar = 'float'
    if (s.ui.sidebarOpen === false) p.sidebarOpen = false
    if (typeof s.ui.sidebarWidth === 'number') p.sidebarWidth = s.ui.sidebarWidth
    if (typeof s.ui.sidebarTone === 'number' && [1, 2, 3, 4, 5, 6].includes(s.ui.sidebarTone)) {
      p.sidebarTone = s.ui.sidebarTone as 1 | 2 | 3 | 4 | 5 | 6
    } else if (s.ui.sidebarDarker === true) {
      p.sidebarTone = 4
    }
    if (Array.isArray(s.ui.iconDirs)) p.iconDirs = s.ui.iconDirs.filter((d: unknown) => typeof d === 'string')
    if (typeof s.ui.iconTheme === 'string') p.iconTheme = s.ui.iconTheme
  }
  return p
}

/** Unknown ids are dropped and widths are clamped, so a junk state file cannot break the grid. */
const knownColumn = (id: unknown): id is ColId =>
  typeof id === 'string' && COLUMNS.some((c) => c.id === id)

function normalWidths(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (knownColumn(id) && typeof value === 'number' && Number.isFinite(value)) {
      out[id] = Math.round(Math.min(420, Math.max(48, value)))
    }
  }
  return out
}

function normalGridMeta(raw: unknown): ColId[] {
  if (!Array.isArray(raw)) return ['size']
  return [...new Set(raw.filter(knownColumn))].slice(0, 4)
}

function normalColumns(raw: unknown, legacyShowType: unknown): ColId[] {
  const known = new Set(COLUMNS.map((c) => c.id))
  const list = Array.isArray(raw) ? raw.filter((c): c is ColId => known.has(c as ColId)) : []
  const unique = [...new Set(list)]
  if (unique.length) return unique
  // old state files only had showTypeColumn
  return legacyShowType === false ? ['size', 'date'] : ['type', 'size', 'date']
}
