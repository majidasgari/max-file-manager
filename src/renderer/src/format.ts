import { getLang, t } from './i18n.ts'
import { isHtmlPath } from './html.ts'
import {
  formatRemote,
  isRemotePath,
  parseRemote,
  remoteDir,
  remoteJoin,
  remoteName,
  remoteProtocolLabel,
  remoteRoot,
  remoteRootLabel
} from '../../shared/remote-path.ts'
import type { Entry } from './api.ts'

export { isRemotePath, remoteProtocolLabel, remoteRootLabel }

export type SortKey =
  | 'name'
  | 'size'
  | 'mtime'
  | 'ext'
  | 'mode'
  | 'owner'
  | 'links'
  | 'dims'
  | 'rating'

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹'

/** Persian digits for anything the user reads; paths and file names stay untouched. */
export const fa = (s: string | number): string =>
  getLang() === 'fa' ? String(s).replace(/[0-9]/g, (d) => FA_DIGITS[+d]) : String(s)

const UNITS = ['بایت', 'کیلوبایت', 'مگابایت', 'گیگابایت', 'ترابایت', 'پتابایت']

/** Persian civil (Jalali) date from a unix ms timestamp — the conversion users actually read. */
export function toJalali(ms: number): [number, number, number] {
  const d = new Date(ms)
  let gy = d.getFullYear()
  const gm = d.getMonth() + 1
  const gd = d.getDate()
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]
  let jy = gy <= 1600 ? 0 : 979
  gy -= gy <= 1600 ? 621 : 1600
  const gy2 = gm > 2 ? gy + 1 : gy
  let days =
    365 * gy +
    Math.floor((gy2 + 3) / 4) -
    Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) -
    80 +
    gd +
    gdm[gm - 1]
  jy += 33 * Math.floor(days / 12053)
  days %= 12053
  jy += 4 * Math.floor(days / 1461)
  days %= 1461
  if (days > 365) {
    jy += Math.floor((days - 1) / 365)
    days = (days - 1) % 365
  }
  const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30)
  const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30)
  return [jy, jm, jd]
}

export type SizeFormat = 'human' | 'bytes'
export type DateFormat = 'iso' | 'jalali' | 'short'

/** Human size; folders report nothing unless their size was computed. */
export function fmtSize(bytes: number, dir: boolean, format: SizeFormat = 'human'): string {
  if (dir) return ''
  if (format === 'bytes') return `${fa(bytes)} ${t('بایت')}`
  if (!bytes) return `${fa(0)} ${t(UNITS[0])}`
  const i = Math.min(UNITS.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const v = bytes / 1024 ** i
  const n = i === 0 ? String(v) : v.toFixed(v < 10 ? 1 : 0).replace('.', getLang() === 'fa' ? t('٫') : '.')
  return `${fa(n)} ${t(UNITS[i])}`
}

/** ۲۰۲۶-۱۱-۱۱ ۰۱:۰۵ (میلادی) · ۱۴۰۵-۰۸-۲۰ (شمسی) · ۰۱:۰۵ امروز (کوتاه) */
export function fmtDate(ms: number, format: DateFormat = 'iso', seconds = false): string {
  if (!ms) return ''
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  const time = `${p(d.getHours())}:${p(d.getMinutes())}${seconds ? ':' + p(d.getSeconds()) : ''}`
  if (format === 'jalali') {
    const [jy, jm, jd] = toJalali(ms)
    return fa(`${jy}-${p(jm)}-${p(jd)} ${time}`)
  }
  if (format === 'short') return fa(time)
  return fa(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${time}`)
}

/** mm:ss, or h:mm:ss past an hour; non-finite/negative reads as 00:00 */
export const clock = (seconds: number): string => {
  const s = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(sec).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

/** a seek target clamped into 0..dur; 0 when the duration is unknown yet */
export const seekTarget = (sec: number, dur: number): number =>
  Number.isFinite(dur) && dur > 0 ? Math.min(dur, Math.max(0, sec)) : 0

export type PermLevel = 'rw' | 'r' | 'none'

const PERM_SHIFT = [6, 3, 0]

/** One permission class (0 owner, 1 group, 2 others) as the permissions table shows it. */
export function permLevel(mode: number, cls: 0 | 1 | 2): PermLevel {
  const shift = PERM_SHIFT[cls]
  const read = (mode >> shift) & 4
  const write = (mode >> shift) & 2
  return read && write ? 'rw' : read ? 'r' : 'none'
}

/**
 * New mode for one class. Folders need x to be entered, so it follows read; on files the
 * existing execute bit is kept (the dialog has a separate «Is executable» switch).
 */
export function permMode(mode: number, cls: 0 | 1 | 2, level: PermLevel, dir: boolean): number {
  const shift = PERM_SHIFT[cls]
  const base = level === 'rw' ? 6 : level === 'r' ? 4 : 0
  const exec = level === 'none' ? 0 : dir ? 1 : (mode >> shift) & 1
  return (mode & ~(7 << shift)) | ((base | exec) << shift)
}

/** Unix mode bits → rwxr-xr-x */
export function modeString(mode: number): string {
  const bits = ['r', 'w', 'x']
  let out = ''
  for (let i = 8; i >= 0; i--) out += mode & (1 << i) ? bits[(8 - i) % 3] : '-'
  return out
}

export type Crumb = { name: string; path: string }

/** Breadcrumb segments for POSIX and Windows paths, and for remote URIs. */
export function crumbs(p: string): Crumb[] {
  if (isRemotePath(p)) {
    const loc = parseRemote(p)
    if (!loc) return []
    const root = remoteRoot(p)
    const out: Crumb[] = [{ name: remoteRootLabel(p), path: root }]
    let acc = root
    const segments = loc.scheme === 's3' ? loc.path.split('/').filter(Boolean) : loc.path.split('/').filter(Boolean)
    for (const seg of segments) {
      acc = remoteJoin(acc, seg)
      out.push({ name: seg, path: acc })
    }
    return out
  }
  const win = /^[A-Za-z]:[\\/]/.test(p)
  const parts = p.split(/[\\/]+/).filter(Boolean)
  if (win) {
    const out: Crumb[] = [{ name: parts[0], path: parts[0] + '\\' }]
    let acc = parts[0] + '\\'
    for (const s of parts.slice(1)) {
      acc = acc.endsWith('\\') ? acc + s : acc + '\\' + s
      out.push({ name: s, path: acc })
    }
    return out
  }
  const out: Crumb[] = [{ name: '/', path: '/' }]
  let acc = ''
  for (const s of parts) {
    acc += '/' + s
    out.push({ name: s, path: acc })
  }
  return out
}

const COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** Folders always first (Directory Opus default), then the chosen column. */
export function sortEntries(
  entries: Entry[],
  key: SortKey,
  asc: boolean,
  foldersFirst = true,
  ratings?: Record<string, number>
): Entry[] {
  const dir = asc ? 1 : -1
  const num = (x: number | undefined) => x ?? 0
  return [...entries].sort((a, b) => {
    if (foldersFirst && a.dir !== b.dir) return a.dir ? -1 : 1
    if (key === 'size' && a.size !== b.size) return (a.size - b.size) * dir
    if (key === 'mtime' && a.mtime !== b.mtime) return (a.mtime - b.mtime) * dir
    if (key === 'ext' && a.ext !== b.ext) return COLLATOR.compare(a.ext, b.ext) * dir
    if (key === 'mode' && num(a.mode) !== num(b.mode)) return (num(a.mode) - num(b.mode)) * dir
    if (key === 'owner' && num(a.uid) !== num(b.uid)) return (num(a.uid) - num(b.uid)) * dir
    if (key === 'links' && num(a.nlink) !== num(b.nlink)) return (num(a.nlink) - num(b.nlink)) * dir
    if (key === 'dims' && num(a.w) * num(a.h) !== num(b.w) * num(b.h)) {
      return (num(a.w) * num(a.h) - num(b.w) * num(b.h)) * dir
    }
    if (key === 'rating' && num(ratings?.[a.name]) !== num(ratings?.[b.name])) {
      return (num(ratings?.[a.name]) - num(ratings?.[b.name])) * dir
    }
    return COLLATOR.compare(a.name, b.name) * (key === 'name' ? dir : 1)
  })
}

/** What the pane shows: live name filter, then sort. */
export function orderEntries(
  entries: Entry[],
  key: SortKey,
  asc: boolean,
  filter = '',
  foldersFirst = true,
  pins?: Set<string>,
  labels?: Record<string, string>,
  ratings?: Record<string, number>
): Entry[] {
  const q = filter.trim().toLowerCase()
  // `#red` keeps only that label; `*3` keeps files rated 3 or more
  let kept = q
    ? entries.filter((e) => {
        if (q.startsWith('#')) return (labels?.[e.name] ?? '').includes(q.slice(1))
        if (q.startsWith('*')) {
          const min = Number(q.slice(1)) || 0
          return (ratings?.[e.name] ?? 0) >= min
        }
        return e.name.toLowerCase().includes(q)
      })
    : entries
  // folders first is meaningful for name and size; date/owner/… interleave everything
  const groupFolders = key === 'name' || key === 'size'
  const sorted = sortEntries(kept, key, asc, groupFolders ? foldersFirst : false, ratings)
  if (!pins || !pins.size) return sorted
  // pinned names float to the very top, keeping the sort order among themselves
  const pinned = sorted.filter((e) => pins.has(e.name))
  if (!pinned.length) return sorted
  return [...pinned, ...sorted.filter((e) => !pins.has(e.name))]
}

export function baseName(p: string): string {
  if (isRemotePath(p)) return remoteName(p)
  const s = p.replace(/[\\/]+$/, '')
  return s.split(/[\\/]/).pop() || s
}

/**
 * Small cached thumbnail for grid tiles; falls back to mfm:// for non-images.
 *
 * `version` is the entry's mtime+size. Putting it in the URL is what makes a replaced file show a
 * new picture: the browser keys its image cache by URL, so with a bare path it served the old
 * thumbnail for a day. The server's cache key already includes mtime/size, so an unchanged file
 * never regenerates anything — no polling and no watcher needed.
 */
export function thumbUrl(p: string, side = 256, version = ''): string {
  if (isRemotePath(p)) {
    return `thumb://remote/${encodeURIComponent(p)}?s=${side}${version ? `&v=${encodeURIComponent(version)}` : ''}`
  }
  const segs = p.split(/[\\/]/).map((s) => (/^[A-Za-z]:$/.test(s) ? s : encodeURIComponent(s)))
  const tail = segs.join('/')
  // same trap as `mediaUrl`: `thumb://localD:/x` parses `localD` as the host, so the drive path
  // must start with a slash or the handler sees `/x` and rejects it as relative
  return `thumb://local${tail.startsWith('/') ? '' : '/'}${tail}?s=${side}${version ? `&v=${encodeURIComponent(version)}` : ''}`
}

/** Local file → the mfm:// URL the renderer may load in <img>; remote files get cached in main. */
export function mediaUrl(p: string, version = ''): string {
  if (isRemotePath(p)) {
    return `mfm://remote/${encodeURIComponent(p)}${version ? `?v=${encodeURIComponent(version)}` : ''}`
  }
  const segs = p.split(/[\\/]/).map((s) => (/^[A-Za-z]:$/.test(s) ? s : encodeURIComponent(s)))
  const tail = segs.join('/')
  return `mfm://local${tail.startsWith('/') ? '' : '/'}${tail}`
}

/** Which entries a context-menu action applies to: the whole selection or the row clicked. */
export function menuTargets(selection: string[], path: string | null): string[] {
  if (!path) return selection
  return selection.includes(path) ? selection : [path]
}

/** Local path → the `file://` URI external apps expect on a drag (`text/uri-list`). */
export function fileUri(p: string): string {
  // a remote entry has no file:// URI; main has to download it before a native drag can start
  if (isRemotePath(p)) return ''
  const segs = p.split(/[\\/]/).map((s) => (/^[A-Za-z]:$/.test(s) ? s : encodeURIComponent(s)))
  const tail = segs.join('/')
  return `file://${tail.startsWith('/') ? '' : '/'}${tail}`
}

/**
 * Chrome's non-standard `DownloadURL` drag type. Native apps (Telegram, Dolphin) read the
 * `text/uri-list`, but a browser drop zone only fills `dataTransfer.files` when the drag also
 * offers this — a `text/uri-list` from another Chromium window stays plain text for security.
 * VSCode uses the same type to keep in-app HTML5 drops working.
 */
export function downloadUrl(p: string): string {
  const name = (p.split(/[\\/]/).pop() || 'file').replace(/:/g, '_')
  return `application/octet-stream:${name}:${fileUri(p)}`
}

export type Kind = 'dir' | 'image' | 'video' | 'audio' | 'archive' | 'text' | 'doc' | 'pdf' | 'sheet' | 'slides' | 'code' | 'file'

const KIND: Record<string, Kind> = {
  png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', svg: 'image',
  bmp: 'image', avif: 'image', ico: 'image',
  mp4: 'video', m4v: 'video', mkv: 'video', mov: 'video', webm: 'video', avi: 'video',
  wmv: 'video', flv: 'video', ogv: 'video', m2ts: 'video', mpg: 'video', mpeg: 'video', '3gp': 'video',
  mp3: 'audio', flac: 'audio', wav: 'audio', ogg: 'audio', m4a: 'audio', opus: 'audio',
  zip: 'archive', tar: 'archive', gz: 'archive', xz: 'archive', '7z': 'archive',
  rar: 'archive', bz2: 'archive', zst: 'archive',
  txt: 'text', md: 'text', log: 'text', ttl: 'text', rtf: 'text',
  doc: 'doc', docx: 'doc', odt: 'doc', pdf: 'pdf',
  xls: 'sheet', xlsx: 'sheet', csv: 'sheet', ods: 'sheet',
  ppt: 'slides', pptx: 'slides', odp: 'slides',
  ts: 'code', tsx: 'code', js: 'code', jsx: 'code', py: 'code', rs: 'code', c: 'code', h: 'code',
  cpp: 'code', hpp: 'code', java: 'code', go: 'code', rb: 'code', sh: 'code', css: 'code',
  html: 'code', json: 'code', yml: 'code', yaml: 'code', toml: 'code', sql: 'code'
}

export const kindOfExt = (ext: string): Kind => KIND[ext.toLowerCase()] ?? 'file'
export const kindOf = (e: Entry): Kind => (e.dir ? 'dir' : kindOfExt(e.ext))

/** Persian source names; translated at call time so the language can change at runtime. */
const LABEL: Record<Kind, string> = {
  dir: 'پوشه', image: 'تصویر', video: 'ویدئو', audio: 'صدا', archive: 'بایگانی',
  text: 'متن', doc: 'سند', pdf: 'PDF', sheet: 'صفحه گسترده', slides: 'ارائه',
  code: 'کد', file: 'فایل'
}

/** Persian type name; unknown extensions show themselves instead of a useless «فایل». */
export function typeLabel(e: Entry): string {
  const k = kindOf(e)
  return k === 'file' && e.ext ? e.ext.toUpperCase() : kindLabel(k)
}

/** Translated name of a kind, for aggregated charts where there is no single entry. */
export const kindLabel = (k: Kind): string => t(LABEL[k])

export const isImage = (ext: string): boolean => KIND[ext] === 'image'
export const isVideo = (ext: string): boolean => KIND[ext] === 'video'

/** Which embedded office editor opens a file. */
export type OfficeKind = 'docx' | 'pptx' | 'xlsx' | 'odf' | 'csv'
const OFFICE: Record<string, OfficeKind> = {
  docx: 'docx',
  pptx: 'pptx',
  xlsx: 'xlsx',
  odt: 'odf',
  ods: 'odf',
  odp: 'odf',
  csv: 'csv',
  tsv: 'csv'
}
export const officeKindOf = (ext: string): OfficeKind | null => OFFICE[(ext || '').toLowerCase()] ?? null

/** Returns the office editor kind only if the corresponding preference toggle is enabled. */
export function enabledOfficeKind(
  ext: string,
  opts: { office?: boolean; odf?: boolean; csv?: boolean }
): OfficeKind | null {
  const kind = officeKindOf(ext)
  if (!kind) return null
  if (kind === 'odf') return opts.odf ? kind : null
  if (kind === 'csv') return opts.csv ? kind : null
  return opts.office ? kind : null
}

/**
 * Programming files the optional Monaco window edits, keyed by extension to a Monaco language id.
 * The set is explicit on purpose: `monaco` also tokenizes markdown and plain text, and those stay
 * in the built-in text editor.
 */
const CODE_LANG: Record<string, string> = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', es6: 'javascript',
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  py: 'python', pyw: 'python', pyi: 'python', rpy: 'python',
  rb: 'ruby', gemspec: 'ruby', rake: 'ruby',
  php: 'php', php4: 'php', php5: 'php', phtml: 'php',
  java: 'java', kt: 'kotlin', kts: 'kotlin', scala: 'scala', sc: 'scala', sbt: 'scala',
  c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', hh: 'cpp', hxx: 'cpp',
  ipp: 'cpp', ino: 'cpp',
  cs: 'csharp', csx: 'csharp', cake: 'csharp',
  go: 'go', rs: 'rust', rlib: 'rust', swift: 'swift', dart: 'dart',
  sh: 'shell', bash: 'shell', zsh: 'shell', ksh: 'shell', fish: 'shell',
  ps1: 'powershell', psm1: 'powershell', psd1: 'powershell',
  bat: 'bat', cmd: 'bat',
  lua: 'lua', pl: 'perl', pm: 'perl', r: 'r',
  sql: 'sql', graphql: 'graphql', gql: 'graphql',
  proto: 'proto', tf: 'hcl', tfvars: 'hcl', hcl: 'hcl',
  json: 'json', jsonc: 'json', json5: 'json', jsonl: 'json',
  yaml: 'yaml', yml: 'yaml',
  // Monaco has no TOML tokenizer; the ini one highlights the same `key = value` shape
  toml: 'ini', ini: 'ini', cfg: 'ini', conf: 'ini', properties: 'ini', env: 'ini',
  editorconfig: 'ini',
  xml: 'xml', xsd: 'xml', xsl: 'xml', xslt: 'xml', plist: 'xml', csproj: 'xml', xaml: 'xml',
  props: 'xml', targets: 'xml',
  html: 'html', htm: 'html', xhtml: 'html', vue: 'html', svelte: 'html', astro: 'html',
  css: 'css', scss: 'scss', sass: 'scss', less: 'less',
  ex: 'elixir', exs: 'elixir',
  clj: 'clojure', cljs: 'clojure', cljc: 'clojure', edn: 'clojure',
  fs: 'fsharp', fsi: 'fsharp', fsx: 'fsharp',
  jl: 'julia', vb: 'vb', vbs: 'vb', pas: 'pascal', pp: 'pascal',
  sol: 'sol', coffee: 'coffeescript', scm: 'scheme', ss: 'scheme', rkt: 'scheme',
  tcl: 'tcl', m: 'objective-c', mm: 'objective-c',
  asm: 'mips', s: 'mips',
  hbs: 'handlebars', jade: 'pug', pug: 'pug', twig: 'twig',
  sv: 'systemverilog', svh: 'systemverilog'
}

/** Extension-less files Monaco does know by name. */
const CODE_NAME: Record<string, string> = {
  dockerfile: 'dockerfile',
  containerfile: 'dockerfile'
}

/** Monaco language id for a file name or path, or `null` when it is not a code file. */
export function codeLanguageOf(nameOrPath: string): string | null {
  const name = baseName(nameOrPath).toLowerCase()
  if (CODE_NAME[name]) return CODE_NAME[name]
  const i = name.lastIndexOf('.')
  return i > 0 ? CODE_LANG[name.slice(i + 1)] ?? null : null
}

/** Whether a double click may hand this file to the optional Monaco window. */
export const opensInCode = (e: Pick<Entry, 'dir' | 'name'>): boolean =>
  !e.dir && codeLanguageOf(e.name) !== null

/** EPUB books belong to the optional foliate reader, never to a text/office editor. */
export const isEpubName = (name: string): boolean => /\.epub$/i.test(name)

/** The extension of a path (no dot, lowercase); `''` when there is none. */
export const extOfPath = (p: string): string => {
  const name = baseName(p)
  const i = name.lastIndexOf('.')
  return i > 0 ? name.slice(i + 1).toLowerCase() : ''
}

/** Files the built-in editor is the right default app for; no extension counts as text. */
const EDITOR_EXT = new Set(['txt', 'text', 'log', 'ttl', 'md', 'markdown', 'mdx', 'rst'])

export const opensInEditor = (e: Pick<Entry, 'dir' | 'ext'>): boolean =>
  !e.dir && (e.ext === '' || EDITOR_EXT.has(e.ext.toLowerCase()))

/** Text past the editor's 8 MB ceiling opens in the streaming large-file viewer instead. */
export const HUGE_FILE_MIN = 8_000_000
export const opensInHuge = (
  e: Pick<Entry, 'dir' | 'name' | 'ext' | 'size'>,
  remote: boolean
): boolean =>
  !e.dir && !remote && e.size >= HUGE_FILE_MIN && (opensInEditor(e) || opensInCode(e))

/** Markdown, the one text type whose double-click edits even when the preference is «Run». */
const MARKDOWN_EXT = new Set(['md', 'markdown', 'mdx'])

export const isMarkdownDoc = (e: Pick<Entry, 'dir' | 'ext'>): boolean =>
  !e.dir && MARKDOWN_EXT.has(e.ext.toLowerCase())

/** One keystroke of list/grid navigation. */
export type NavMove = 'up' | 'down' | 'left' | 'right' | 'pageUp' | 'pageDown' | 'first' | 'last'

/**
 * Next focused entry: in a grid `cols` rows step sideways, a page is one viewport.
 * Always clamped, so End/PgDn on the last row never runs past the list.
 */
export function navIndex(cur: number, move: NavMove, count: number, cols = 1, pageRows = 1): number {
  if (count <= 0) return -1
  if (cur < 0) return move === 'last' ? count - 1 : 0
  const step = Math.max(1, Math.min(cols, count))
  const page = Math.max(1, pageRows) * step
  const target: Record<NavMove, number> = {
    up: cur - step,
    down: cur + step,
    left: cur - 1,
    right: cur + 1,
    pageUp: cur - page,
    pageDown: cur + page,
    first: 0,
    last: count - 1
  }
  return Math.max(0, Math.min(count - 1, target[move]))
}

/**
 * Which cell step a horizontal arrow means.
 *
 * A grid lays its first cell out on the right in an RTL pane, so the same physical key walks the
 * list the other way; `navIndex` always counts in layout order.
 */
export const sidewaysMove = (key: 'ArrowLeft' | 'ArrowRight', rtl: boolean): NavMove =>
  key === (rtl ? 'ArrowLeft' : 'ArrowRight') ? 'right' : 'left'

/** Formats the archive reader understands (zip + tar family). */
const ARCHIVE_EXT_RE = /\.(zip|cbz|tar|tgz|tar\.gz|tar\.bz2|tbz2|tbz|tar\.xz|txz|tar\.zst|tzst)$/i

export const isArchiveName = (name: string): boolean => ARCHIVE_EXT_RE.test(name)

/** What «extract into a folder named after the archive» shows: the name minus its format suffix. */
export const archiveStemName = (name: string): string => {
  const stem = name.replace(ARCHIVE_EXT_RE, '')
  return stem && stem !== '.' && stem !== '..' ? stem : 'archive'
}

export const isZipName = (name: string): boolean => /\.(zip|cbz)$/i.test(name)

/** `archive!inner/dir` pseudo-paths: the archive file, then the entry path inside it. */
const archivePrefix = (archive: string): string => archive + '!'

/**
 * The entries to show for an archive folder.
 *
 * An archive listing is one flat list of every member, so a folder only exists by showing up in
 * the paths of its children. This narrows that list to the direct children of `inner` (`''` is
 * the root) and synthesises a folder row for every level that has no directory entry of its own —
 * most ZIP writers store files only. Explicit directory entries win, and a folder's date is the
 * newest date under it, so the date column says something.
 */
export function archiveChildren(entries: Entry[], archive: string, inner: string): Entry[] {
  const prefix = archivePrefix(archive)
  const base = inner.replace(/^\/+|\/+$/g, '')
  const scope = base ? `${base}/` : ''
  const explicit: Entry[] = []
  /** folder path inside the archive → newest mtime under it */
  const dirs = new Map<string, number>()
  for (const e of entries) {
    if (!e.path.startsWith(prefix)) continue
    const rel = e.path.slice(prefix.length)
    if (scope && !rel.startsWith(scope)) continue
    const rest = rel.slice(scope.length)
    if (!rest) continue
    const cut = rest.indexOf('/')
    if (cut < 0) {
      // the member list names an entry by its whole path inside the archive; a row shows the name
      explicit.push(e.name === rest ? e : { ...e, name: rest })
      continue
    }
    const path = `${prefix}${scope}${rest.slice(0, cut)}`
    dirs.set(path, Math.max(dirs.get(path) ?? 0, e.mtime || 0))
  }
  const seen = new Set(explicit.map((e) => e.path))
  const out = [...explicit]
  for (const [path, mtime] of dirs) {
    if (seen.has(path)) continue
    const name = path.slice(prefix.length + scope.length)
    out.push({ name, path, dir: true, size: 0, mtime, ext: '' })
  }
  return out
}

/**
 * What a pane actually lists: a virtual listing replaces the folder, and an archive view is
 * narrowed to the folder that is open inside it. App and Pane both go through this, so the
 * keyboard cursor, the grouping and the rows can never disagree.
 */
export function paneEntries(pane: {
  virtual: { kind: string } | null
  results: Entry[] | null
  listing: { entries: Entry[] } | null
  archive?: string | null
  archiveDir?: string
  /** the folder's git state; the pane's two switches narrow this list for both the app and the view */
  git?: { hideIgnored: boolean; onlyChanged: boolean; states: Record<string, string> } | null
}): Entry[] {
  const source = pane.virtual && pane.results ? pane.results : (pane.listing?.entries ?? [])
  const list =
    pane.virtual?.kind !== 'archive' || !pane.archive
      ? source
      : archiveChildren(source, pane.archive, pane.archiveDir ?? '')
  const g = pane.git
  if (!g || (!g.hideIgnored && !g.onlyChanged)) return list
  return list.filter((e) => {
    const state = g.states[e.name]
    if (g.hideIgnored && state === 'ignored') return false
    // a folder carries the strongest state found inside it, so «only changed» can drop it too
    if (g.onlyChanged && !state) return false
    return true
  })
}

/**
 * Double-click browsing is limited for ZIP only: a huge ZIP is still a normal file, and the
 * explicit «Browse archive» menu item bypasses this check. `0` means no limit.
 */
export function archiveBrowseAllowed(name: string, size: number, maxMB: number): boolean {
  if (!isZipName(name)) return true
  if (!(maxMB > 0)) return true
  if (!Number.isFinite(size) || size <= 0) return true
  return size <= maxMB * 1024 * 1024
}

export type OpenAction =
  | 'navigate'
  | 'external'
  | 'archive'
  | 'preview'
  | 'gallery'
  /** the document belongs in its own window, not in the pane or a side panel */
  | 'editorWindow'
  | 'playlist'

/**
 * What a double-click on an entry should do.
 *
 * Kept pure so the preference can be tested. A text document belongs to the built-in editor in every
 * mode — the pane or its own window is `App`'s decision («open in this window») — and Markdown
 * overrides «Run» as well, because editing it is what its double-click is for. «Run» still wins for
 * every other text type and for the HTML preview; Preview and Gallery keep their specialised
 * behaviour for everything that is not an image or a document.
 */
export function openAction(
  e: Pick<Entry, 'dir' | 'name' | 'ext' | 'path' | 'size'>,
  mode: 'open' | 'gallery' | 'preview',
  opts: {
    hasDefaultApp?: boolean
    virtual?: boolean
    playlist?: boolean
    /** the archive engine is on; false turns a ZIP/TAR into an ordinary file */
    archive?: boolean
    /** automatic browsing cap for ZIP/CBZ, in megabytes (`0` = unlimited) */
    archiveZipMaxMB?: number
  } = {}
): OpenAction {
  if (e.dir) return 'navigate'
  // ahead of the default app: with the music module on, a playlist belongs to the player, not to
  // whatever the desktop would launch
  if (opts.playlist && !opts.virtual && isPlaylistName(e.name)) return 'playlist'
  if (opts.hasDefaultApp) return 'external'
  // An archive the reader can take is entered in every mode. «Gallery» used to stop at a preview
  // of the names even for a 17 MB ZIP: a preview is what a too-big archive falls back to, not
  // what every archive gets.
  if (opts.archive !== false && isArchiveName(e.name)) {
    if (archiveBrowseAllowed(e.name, e.size, opts.archiveZipMaxMB ?? 0)) return 'archive'
    // over the limit: Gallery keeps it in the preview panel, «Open» hands it to the desktop app
    if (mode === 'gallery' && !opts.virtual) return 'preview'
  }
  // a text document is the editor's job in every mode; «Run» hands everything else to the desktop
  // app, except Markdown, whose double-click is expected to edit
  if (!opts.virtual && opensInEditor(e) && (mode !== 'open' || isMarkdownDoc(e))) return 'editorWindow'

  if (mode === 'open') return 'external'
  if (mode === 'preview') return 'preview'
  if (isHtmlPath(e.path) && !opts.virtual) return 'preview'
  if (isImage(e.ext) && mode === 'gallery') return 'gallery'
  return 'external'
}

/**
 * Tracks of an `.m3u`/`.m3u8` playlist: comments and blanks skipped, relative entries resolved
 * from `dir`, network URLs dropped (the player serves local files only). Order kept, duplicates
 * dropped because the same track twice is never what was meant.
 */
export function parsePlaylist(text: string, dir: string): string[] {
  const out: string[] = []
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const local = isAbsolutePath(line) || !/^[a-z][a-z0-9+.-]*:/i.test(line)
    if (!local) continue
    const full = normalizePath(isAbsolutePath(line) ? line : joinPath(dir, line))
    if (full && !out.includes(full)) out.push(full)
  }
  return out
}

/** POSIX, Windows or remote: parent folder of a path. */
export function dirOf(p: string): string {
  if (isRemotePath(p)) return remoteDir(p)
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))
  if (i < 0) return ''
  const head = p.slice(0, Math.max(1, i))
  // a drive root keeps its separator: bare `C:` is a relative path on Windows
  return /^[A-Za-z]:$/.test(head) ? head + p[i] : head
}

/**
 * A path the main process will accept as absolute: POSIX, `C:\…`, `C:/…` or a UNC share
 * (`\\server\share`). Windows paths are what made «Add folder» stay greyed out.
 */
export function isAbsolutePath(p: string): boolean {
  const s = String(p ?? '').trim()
  return s.startsWith('/') || /^[A-Za-z]:[\\/]/.test(s) || /^\\\\[^\\]/.test(s)
}

/** Local absolute path *or* a remote URI: what navigation and the transfer engine accept. */
export function isNavigablePath(p: string): boolean {
  return isRemotePath(p) || isAbsolutePath(p)
}

export function joinPath(dir: string, name: string): string {
  if (!dir) return name
  if (isRemotePath(dir)) {
    try {
      return remoteJoin(dir, name)
    } catch {
      return dir
    }
  }
  return /[\\/]$/.test(dir) ? dir + name : dir + (dir.includes('\\') ? '\\' : '/') + name
}

/**
 * The folder «terminal here» must start in. A clicked folder wins; a file always means its own
 * folder (flat and search results can point outside the tab), and inside an archive listing the
 * archive's own folder is the only real directory. No target at all is a right-click on the empty
 * area of the listing, which means the tab's folder itself — not its parent.
 */
export function terminalDir(
  path: string | null,
  isDir: boolean,
  archive: string | null,
  tabPath: string
): string {
  if (path && isDir) return path
  if (archive) return dirOf(archive)
  return path ? dirOf(path) : tabPath
}


/** Group number for duplicate results; anything else shows its type. */
export const groupLabel = (e: Entry): string =>
  e.group ? t('گروه {n}', { n: fa(e.group) }) : typeLabel(e)

export type RenameMode = 'template' | 'regex'
export type RenameOpts = {
  mode: RenameMode
  /** template tokens: {name} {ext} {n} {nn} */
  template: string
  find: string
  replace: string
  start: number
  pad: number
  /** per-file tags (ID3/EXIF) for `{title} {artist} {album} {year} {date} {camera}` */
  tags?: Record<string, Record<string, string>>
}

/**
 * Batch-rename planner: takes base names, returns the new base names in the same order.
 * Pure so the dialog can preview exactly what will happen before touching a file.
 */
export function planRename(names: string[], o: RenameOpts): string[] {
  if (o.mode === 'regex') {
    let re: RegExp
    try {
      re = new RegExp(o.find, 'g')
    } catch {
      return [...names] // an invalid pattern must not rename anything
    }
    return names.map((n) => n.replace(re, o.replace))
  }
  return names.map((n, i) => {
    const dot = n.lastIndexOf('.')
    const base = dot > 0 ? n.slice(0, dot) : n
    const ext = dot > 0 ? n.slice(dot + 1) : ''
    const num = o.start + i
    const tag = o.tags?.[n] ?? {}
    const out = o.template
      .replace(/\{name\}/g, base)
      .replace(/\{ext\}/g, ext)
      .replace(/\{title\}/g, tag.title ?? base)
      .replace(/\{artist\}/g, tag.artist ?? '')
      .replace(/\{album\}/g, tag.album ?? '')
      .replace(/\{year\}/g, tag.year ?? '')
      .replace(/\{date\}/g, (tag.date ?? '').slice(0, 10))
      .replace(/\{camera\}/g, tag.camera ?? '')
      .replace(/\{nn\}/g, String(num).padStart(Math.max(1, o.pad), '0'))
      .replace(/\{n\}/g, String(num))
    return ext && !out.toLowerCase().endsWith('.' + ext.toLowerCase()) ? `${out}.${ext}` : out
  })
}



/** The folders every desktop expects to be searchable by default. */
export function defaultSearchRoots(home: string): string[] {
  if (!home) return []
  return ['Documents', 'Downloads', 'Desktop', 'Pictures', 'Music', 'Videos'].map((d) => joinPath(home, d))
}

/** Reorders an item in an array by placing it before or after a target index. */
export function reorderItem<T>(list: T[], from: number, to: number, place: 'before' | 'after'): T[] {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length) return list
  if (from === to) return list
  const next = [...list]
  const [item] = next.splice(from, 1)
  let targetIndex = to
  if (from < to) {
    targetIndex = place === 'before' ? to - 1 : to
  } else {
    targetIndex = place === 'before' ? to : to + 1
  }
  targetIndex = Math.max(0, Math.min(next.length, targetIndex))
  next.splice(targetIndex, 0, item)
  return next
}

/** Matches a file or directory path against a custom command pattern (extension, folder, or wildcard). */
export function matchCustomCommand(cmd: { pattern: string }, targetPath: string, isDir: boolean): boolean {
  if (!cmd?.pattern) return false
  const rawPatterns = cmd.pattern
    .split(/[,;\s]+/)
    .map((p) => p.trim().toLowerCase().replace(/^\./, ''))
    .filter(Boolean)
  if (isDir) {
    return rawPatterns.some((p) => p === 'folder' || p === 'dir' || p === 'directory' || p === '*' || p === 'پوشه')
  }
  const ext = targetPath.split('.').pop()?.toLowerCase() ?? ''
  return rawPatterns.some((p) => p === ext || p === '*' || p === 'all' || p === 'file')
}

export type GroupKey = 'none' | 'name' | 'type' | 'size' | 'date' | 'ext'
export type EntryGroup = { key: string; label: string; entries: Entry[] }

const NAME_GROUPS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/** Dolphin-style grouping: «A»…«Z» and a bucket for digits/symbols. */
function nameGroupOf(name: string): string {
  const first = [...name.trim()][0]?.toUpperCase() ?? ''
  return NAME_GROUPS.includes(first) ? first : '#'
}

function sizeGroupOf(bytes: number): string {
  const mb = bytes / (1024 * 1024)
  if (mb < 1) return 'lt1'
  if (mb < 10) return 'lt10'
  if (mb < 100) return 'lt100'
  if (mb < 1024) return 'lt1024'
  return 'gte1024'
}

function dateGroupOf(ms: number, now: number): string {
  const day = 86_400_000
  const date = new Date(ms)
  const today = new Date(now)
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
  if (ms >= startOfToday) return 'today'
  if (ms >= startOfToday - day) return 'yesterday'
  if (ms >= startOfToday - 7 * day) return 'week'
  if (date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth()) return 'month'
  if (date.getFullYear() === today.getFullYear()) return 'year'
  return 'older'
}

const SIZE_LABELS: Record<string, string> = {
  folders: 'پوشه‌ها',
  lt1: 'کمتر از ۱ مگابایت',
  lt10: '۱ تا ۱۰ مگابایت',
  lt100: '۱۰ تا ۱۰۰ مگابایت',
  lt1024: '۱۰۰ مگابایت تا ۱ گیگابایت',
  gte1024: 'بیشتر از ۱ گیگابایت'
}
const SIZE_ORDER = ['folders', 'lt1', 'lt10', 'lt100', 'lt1024', 'gte1024']

const DATE_LABELS: Record<string, string> = {
  today: 'امروز',
  yesterday: 'دیروز',
  week: '۷ روز گذشته',
  month: 'این ماه',
  year: 'امسال',
  older: 'قدیمی‌تر'
}
const DATE_ORDER = ['today', 'yesterday', 'week', 'month', 'year', 'older']

const groupKeyFor = (e: Entry, mode: GroupKey, now: number): string => {
  if (mode === 'name') return nameGroupOf(e.name)
  if (mode === 'type') return e.dir ? 'dir' : kindOf(e)
  if (mode === 'ext') return e.dir ? 'dir' : (e.ext || 'none').toLowerCase()
  if (mode === 'size') return e.dir ? 'folders' : sizeGroupOf(e.size)
  if (mode === 'date') return dateGroupOf(e.mtime, now)
  return ''
}

export const groupHeading = (key: string, mode: GroupKey): string => {
  if (mode === 'name') return key
  if (mode === 'type') return key === 'dir' ? t('پوشه') : kindLabel(key as Kind)
  if (mode === 'ext') return key === 'dir' ? t('پوشه') : key === 'none' ? t('بدون پسوند') : key.toUpperCase()
  if (mode === 'size') return t(SIZE_LABELS[key] ?? key)
  if (mode === 'date') return t(DATE_LABELS[key] ?? key)
  return key
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/**
 * Split an already-sorted listing into contiguous groups. Order inside a group is preserved, and
 * the group order is the one people expect (A…Z, today → older, small → large), not alphabetical.
 */
export function groupEntries(entries: Entry[], mode: GroupKey, now = Date.now()): EntryGroup[] {
  if (mode === 'none') return entries.length ? [{ key: '', label: '', entries }] : []
  const buckets = new Map<string, Entry[]>()
  for (const e of entries) {
    const key = groupKeyFor(e, mode, now)
    const row = buckets.get(key)
    if (row) row.push(e)
    else buckets.set(key, [e])
  }
  const keys = [...buckets.keys()]
  let ordered: string[]
  if (mode === 'name') ordered = keys.sort((a, b) => (a === '#' ? -1 : b === '#' ? 1 : collator.compare(a, b)))
  else if (mode === 'size') ordered = SIZE_ORDER.filter((k) => buckets.has(k))
  else if (mode === 'date') ordered = DATE_ORDER.filter((k) => buckets.has(k))
  else if (mode === 'type' || mode === 'ext') {
    // folders are their own group and always come first, exactly like the listing itself
    ordered = keys.sort((a, b) =>
      a === 'dir' ? -1 : b === 'dir' ? 1 : collator.compare(groupHeading(a, mode), groupHeading(b, mode))
    )
  } else ordered = keys.sort((a, b) => collator.compare(groupHeading(a, mode), groupHeading(b, mode)))
  return ordered.map((key) => ({ key, label: groupHeading(key, mode), entries: buckets.get(key)! }))
}

/**
 * Global «ignore these file names» list (Settings → File display). Dolphin and Explorer leave
 * metadata files behind — .directory, desktop.ini — that nobody wants to see in a listing.
 * Patterns are file names, not paths, and `*`/`?` are allowed.
 */
export function isIgnoredName(name: string, patterns: string[]): boolean {
  if (!name || !patterns.length) return false
  const lower = name.toLowerCase()
  for (const raw of patterns) {
    const p = raw.trim().toLowerCase()
    if (!p) continue
    if (!/[*?]/.test(p)) {
      if (lower === p) return true
      continue
    }
    const rx = new RegExp(
      '^' +
        p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') +
        '$'
    )
    if (rx.test(lower)) return true
  }
  return false
}

/**
 * Custom bookmark titles, keyed by the folder path. They are display names only — the bookmark
 * itself stays a path, so renaming one never touches the disk.
 */
export function cleanMarkNames(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value !== 'string') continue
    const name = value.trim().slice(0, 80)
    if (!key || !name || key.length > 4096) continue
    out[key] = name
    if (Object.keys(out).length >= 500) break
  }
  return out
}

/** Every extension the preview panel plays as audio (main's `preview.ts` AUDIO set). */
export const isAudioFile = (p: string): boolean => /\.(mp3|flac|wav|ogg|m4a|opus)$/i.test(p)

/** Both playlist extensions are the same text format; one parser serves both. */
export const isPlaylistName = (p: string): boolean => /\.m3u8?$/i.test(p)

/** Collapses `.` and `..` in a local path; a UNC share is returned untouched. */
export function normalizePath(p: string): string {
  const s = String(p ?? '')
  if (s.startsWith('\\\\')) return s
  const win = /^[A-Za-z]:/.test(s)
  const sep = s.includes('\\') && !s.includes('/') ? '\\' : '/'
  const abs = win || s.startsWith(sep)
  const drive = win ? s.slice(0, 2) : ''
  const parts = s.slice(drive.length).split(/[\\/]+/)
  const out: string[] = []
  for (const seg of parts) {
    if (!seg || seg === '.') continue
    if (seg === '..') {
      if (out.length) out.pop()
      continue
    }
    out.push(seg)
  }
  const body = out.join(sep)
  if (drive) return drive + sep + body
  return abs ? sep + body : body
}

/**
 * The direct child of `parent` that lies on the way to `from`, or null when `from` is not below
 * `parent`. Going up with Backspace selects that folder on the parent listing, so the keyboard
 * cursor continues where the user came from instead of starting over.
 */
export function childPathIn(parent: string, from: string): string | null {
  if (!parent || !from) return null
  const sep = parent.includes('\\') && !isRemotePath(parent) ? '\\' : '/'
  const p = parent.replace(/[\\/]+$/, '')
  const f = from.replace(/[\\/]+$/, '')
  if (!p || f === p) return null
  if (!f.startsWith(p + sep) && !(sep === '\\' && f.startsWith(p + '/'))) return null
  const rest = f.slice(p.length + 1)
  const child = rest.split(/[\\/]/)[0]
  return child && child !== '..' ? joinPath(p, child) : null
}

/**
 * Right-click target for the audio tag editor: a row that is part of the selection means the whole
 * selection (Explorer's rule), a row outside it means only that row.
 * `match` widens it to every playable audio file; the default stays mp3 because only mp3 is writable.
 */
export function audioTargets(
  path: string | null,
  sel: string[],
  match: (p: string) => boolean = (p) => /\.mp3$/i.test(p)
): string[] {
  const selected = [...new Set((sel ?? []).filter((p): p is string => typeof p === 'string' && match(p)))]
  if (path && match(path) && !selected.includes(path)) return [path]
  if (selected.length) return selected
  return path && match(path) ? [path] : []
}

/**
 * Electron prefixes a rejected IPC call with `Error invoking remote method 'x': Error: `. That
 * wrapper is noise in a dialog, so the reason is all the user sees.
 */
export function errText(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e)
  return raw.replace(/^Error invoking remote method '[^']+':\s*(?:[A-Za-z]*Error:\s*)?/, '')
}

/** `1..n` is the track to show straight away, `0` means subtitles start off. */
export function defaultSubtitleTrack(tracks: { label: string; lang: string }[]): number {
  const persian = tracks.findIndex(
    (t) => /^(fa|fas|per|pes)([-_]|$)/i.test(t.lang) || /persian|فارسی/i.test(t.label)
  )
  if (persian >= 0) return persian + 1
  // a lone track (usually a subtitle file shipped with the video) needs no decision from the user
  return tracks.length === 1 ? 1 : 0
}
