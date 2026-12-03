/**
 * The machine's own font faces, for the optional office module.
 *
 * The DOCX engine shapes text through HarfBuzz with the bytes a resolver hands it; it never
 * reads a system font by itself. This catalog lets the renderer supply the faces a document
 * actually names (B Titr, Vazirmatn, …) instead of falling back to a packaged substitute.
 *
 * Linux uses fontconfig (`fc-list`), which is what the desktop itself uses and covers user
 * fonts in `~/.local/share/fonts` and `~/.fonts`. Other platforms scan the standard font
 * folders and read the family out of the file (`familyFromFontData`). Nothing here is exposed
 * to the renderer by path: the renderer asks for a family/weight/style, the catalog picks the
 * file, and only the bytes travel over IPC.
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { familyFromFontData } from './fonts.ts'

export type FontFace = {
  file: string
  /** fontconfig's family list; every alias matches, the first one is canonical */
  families: string[]
  /** CSS numeric weight, approximately (400 regular, 700 bold) */
  weight: number
  italic: boolean
}

type Catalog = {
  at: number
  faces: FontFace[]
  families: string[]
}

const MAX_FONT_BYTES = 64 * 1024 * 1024
const CACHE_MS = 30_000
let cache: Catalog | null = null
/** The app's own imported fonts (`userData/fonts`); they win a tie against a system face. */
let userFontDir: string | null = null

export function setUserFontDir(dir: string): void {
  if (dir === userFontDir) return
  userFontDir = dir
  cache = null
}

/** The font list changed (an import): the next request rebuilds it. */
export function clearFontCatalog(): void {
  cache = null
}

const EXT = new Set(['.ttf', '.otf', '.ttc'])

/** fontconfig weight (0–210) to CSS, so requests and faces speak the same numbers. */
function cssWeight(fc: number): number {
  if (!Number.isFinite(fc) || fc <= 0) return 400
  if (fc <= 80) return Math.round(400 * (fc / 80))
  if (fc >= 200) return 700
  return Math.round(400 + ((fc - 80) / 120) * 300)
}

function parseFcList(stdout: string): FontFace[] {
  const faces: FontFace[] = []
  for (const line of stdout.split('\n')) {
    if (!line) continue
    const [familyField, file, , weightField, slantField] = line.split('|')
    if (!familyField || !file || !EXT.has(path.extname(file).toLowerCase())) continue
    const families = familyField
      .split(',')
      .map((f) => f.trim())
      .filter(Boolean)
    if (!families.length) continue
    faces.push({
      file,
      families,
      weight: cssWeight(Number(weightField)),
      italic: Number(slantField) > 0
    })
  }
  return faces
}

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(cmd, args, { maxBuffer: 32 * 1024 * 1024, timeout: 15_000 }, (err, stdout) => {
      resolve(err ? '' : String(stdout))
    })
  })
}

async function walkFonts(dir: string, out: string[], depth = 0): Promise<void> {
  if (depth > 4 || out.length > 5000) return
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      await walkFonts(full, out, depth + 1)
    } else if (EXT.has(path.extname(entry.name).toLowerCase())) {
      out.push(full)
    }
  }
}

/** The scan fallback: family from the file, style from the usual file-name words. */
async function facesFromFiles(files: readonly string[]): Promise<FontFace[]> {
  const faces: FontFace[] = []
  for (const file of files) {
    const bytes = await fs.readFile(file).catch(() => null)
    if (!bytes || bytes.byteLength > MAX_FONT_BYTES) continue
    const family = familyFromFontData(bytes).trim()
    if (!family) continue
    const lower = path.basename(file).toLowerCase()
    faces.push({
      file,
      families: [family],
      weight: /bold|black|heavy|semibold/.test(lower) ? 700 : 400,
      italic: /italic|oblique/.test(lower)
    })
  }
  return faces
}

async function scanFaces(): Promise<FontFace[]> {
  const dirs =
    process.platform === 'win32'
      ? [
          path.join(process.env['WINDIR'] ?? 'C:\\Windows', 'Fonts'),
          path.join(process.env['LOCALAPPDATA'] ?? '', 'Microsoft', 'Windows', 'Fonts')
        ]
      : process.platform === 'darwin'
        ? [
            '/System/Library/Fonts',
            '/System/Library/Fonts/Supplemental',
            '/Library/Fonts',
            path.join(os.homedir(), 'Library/Fonts')
          ]
        : [
            path.join(os.homedir(), '.fonts'),
            path.join(os.homedir(), '.local/share/fonts'),
            '/usr/share/fonts',
            '/usr/local/share/fonts'
          ]
  const files: string[] = []
  for (const dir of dirs) await walkFonts(dir, files)
  return facesFromFiles(files)
}

async function importedFaces(): Promise<FontFace[]> {
  if (!userFontDir) return []
  const files: string[] = []
  await walkFonts(userFontDir, files, 4)
  return facesFromFiles(files)
}

async function catalog(): Promise<Catalog> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache
  let faces: FontFace[] = []
  if (process.platform === 'linux') {
    const stdout = await run('fc-list', [
      '--format=%{family}|%{file}|%{style}|%{weight}|%{slant}\n'
    ])
    faces = parseFcList(stdout)
  }
  if (!faces.length) faces = await scanFaces()
  // imported fonts come first so a user's own copy wins a tie against the system one
  faces = [...(await importedFaces()), ...faces]
  // one face per file/weight/style; fc-list repeats a file for each family alias
  const seen = new Set<string>()
  faces = faces.filter((face) => {
    const key = `${face.file}|${face.weight}|${face.italic}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const families = [...new Set(faces.map((face) => face.families[0]))].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' })
  )
  cache = { at: Date.now(), faces, families }
  return cache
}

export async function systemFontFamilies(): Promise<string[]> {
  return (await catalog()).families
}

/** Pick the face that best answers a family/weight/style request, or null when it is not installed. */
export function pickFace(faces: readonly FontFace[], family: string, weight: number, italic: boolean): FontFace | null {
  const wanted = family.trim().toLowerCase()
  if (!wanted) return null
  let matches = faces.filter((face) =>
    face.families.some((alias) => alias.trim().toLowerCase() === wanted)
  )
  if (!matches.length) return null
  const styled = matches.filter((face) => face.italic === italic)
  if (styled.length) matches = styled
  const target = Math.max(1, Math.min(1000, weight))
  return matches.reduce((best, face) =>
    Math.abs(face.weight - target) < Math.abs(best.weight - target) ? face : best
  )
}

export async function loadSystemFont(
  family: string,
  weight: number,
  style: 'normal' | 'italic'
): Promise<{ bytes: Uint8Array; hash: string } | null> {
  const face = pickFace((await catalog()).faces, family, weight, style === 'italic')
  if (!face) return null
  const stat = await fs.stat(face.file).catch(() => null)
  if (!stat?.isFile() || stat.size > MAX_FONT_BYTES) return null
  const bytes = await fs.readFile(face.file).catch(() => null)
  if (!bytes) return null
  return {
    bytes: new Uint8Array(bytes),
    hash: `sha256:${createHash('sha256').update(bytes).digest('hex')}`
  }
}
