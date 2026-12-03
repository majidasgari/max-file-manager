/**
 * The workbook's own fonts, served from the machine.
 *
 * The XLSX engine paints the grid into a canvas with HarfBuzz metrics, and its `fonts` prop is
 * a list (not an on-demand resolver). It has no way to tell the host which families the file
 * names, so this module reads them out of the package before the engine opens it: each
 * `<font><name>` in `xl/styles.xml` plus the theme's major/minor typefaces. Missing non-packaged
 * families (such as Tahoma or Persian fonts on Linux) are aliased to an installed Unicode/Persian
 * system font so HarfBuzz has real glyph metrics, and additional system fonts can be loaded on
 * demand when picked from the toolbar.
 */
import { FONT_FAMILY_CHOICES, loadSubstituteFonts } from '@xlsx-editor.dev/core/editor'
import type { FontSource } from '@xlsx-editor.dev/core'
import { api } from './api'
import { systemFontFamilies } from './office-fonts'
import { pickFallbackFamily, workbookFontNames } from './xlsx-font-core'

const VARIANTS: readonly { bold: boolean; italic: boolean; weight: number; style: 'normal' | 'italic' }[] = [
  { bold: false, italic: false, weight: 400, style: 'normal' },
  { bold: true, italic: false, weight: 700, style: 'normal' },
  { bold: false, italic: true, weight: 400, style: 'italic' },
  { bold: true, italic: true, weight: 700, style: 'italic' }
]

const PACKAGED_FAMILIES = new Set(FONT_FAMILY_CHOICES.map((f) => f.trim().toLowerCase()))

const PERSIAN_FALLBACK_CANDIDATES = [
  'Vazirmatn',
  'Vazirmatn UI',
  'Noto Sans Arabic',
  'Noto Naskh Arabic',
  'B Nazanin',
  'IRANSans',
  'DejaVu Sans',
  'FreeSans'
]

const cache = new Map<string, FontSource | null>()

async function face(
  family: string,
  weight: number,
  style: 'normal' | 'italic',
  bold: boolean,
  italic: boolean
): Promise<FontSource | null> {
  const key = `${family.trim().toLowerCase()}|${weight}|${style}`
  const hit = cache.get(key)
  if (hit !== undefined) return hit
  const result = await api.office.fontFace(family, weight, style).catch(() => null)
  const source: FontSource | null =
    result && 'bytes' in result
      ? { family, bold, italic, bytes: result.bytes, origin: 'system' }
      : null
  cache.set(key, source)
  return source
}

async function loadFamilyFaces(family: string): Promise<FontSource[]> {
  const out: FontSource[] = []
  for (const variant of VARIANTS) {
    const source = await face(family, variant.weight, variant.style, variant.bold, variant.italic)
    if (source) out.push(source)
  }
  return out
}

/** Every face the workbook names plus the packaged substitutes, ready for `XlsxEditor`. */
export async function loadWorkbookFonts(bytes: Uint8Array): Promise<readonly FontSource[]> {
  const out: FontSource[] = []
  const seen = new Set<string>()
  const add = (source: FontSource): void => {
    const key = `${source.family.trim().toLowerCase()}|${source.bold}|${source.italic}`
    if (seen.has(key)) return
    seen.add(key)
    out.push(source)
  }

  const names = workbookFontNames(bytes)
  const missing: string[] = []

  // Register each installed face under the family the workbook names. The engine asks for that
  // family first and only then walks its substitute table, so the system face wins without
  // stealing another family's substitute (Arial, Helvetica and Segoe UI all share Liberation
  // Sans; overwriting it would paint one of them with the wrong bytes).
  for (const family of names) {
    const loaded = await loadFamilyFaces(family)
    if (loaded.length > 0) {
      for (const source of loaded) add(source)
    } else if (!PACKAGED_FAMILIES.has(family.trim().toLowerCase())) {
      missing.push(family)
    }
  }

  const installed = await systemFontFamilies().catch(() => [] as string[])
  const fallbackFamily = pickFallbackFamily(installed, PERSIAN_FALLBACK_CANDIDATES)
  if (fallbackFamily) {
    const fallbackFaces = await loadFamilyFaces(fallbackFamily)
    for (const source of fallbackFaces) add(source)
    for (const missingFamily of missing) {
      for (const source of fallbackFaces) {
        add({ ...source, family: missingFamily, origin: 'host-substitute' })
      }
    }
  }

  const substitutes = await loadSubstituteFonts()
    .then((r) => r.sources)
    .catch(() => [])
  for (const source of substitutes) add(source)
  return out
}

/**
 * Load a system font family on demand when the user picks it (or focuses a cell using it).
 * Returns a new FontSource array when new faces were added, or `null` if already present or unavailable.
 */
export async function ensureXlsxFamilyLoaded(
  existing: readonly FontSource[],
  family: string
): Promise<readonly FontSource[] | null> {
  const key = family.trim().toLowerCase()
  if (!key) return null
  if (existing.some((f) => f.family.trim().toLowerCase() === key)) return null
  const loaded = await loadFamilyFaces(family)
  if (loaded.length === 0) return null
  return [...existing, ...loaded]
}
