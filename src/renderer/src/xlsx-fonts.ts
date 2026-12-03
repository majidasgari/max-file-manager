/**
 * The workbook's own fonts, served from the machine.
 *
 * The XLSX engine paints the grid into a canvas with HarfBuzz metrics, and its `fonts` prop is
 * a list (not an on-demand resolver). It has no way to tell the host which families the file
 * names, so this module reads them out of the package before the engine opens it: each
 * `<font><name>` in `xl/styles.xml` plus the theme's major/minor typefaces. Only installed
 * families are read; the packaged substitutes still cover the rest.
 */
import { loadSubstituteFonts } from '@xlsx-editor.dev/core/editor'
import type { FontSource } from '@xlsx-editor.dev/core'
import { api } from './api'
import { workbookFontNames } from './xlsx-font-core'

const VARIANTS: readonly { bold: boolean; italic: boolean; weight: number; style: 'normal' | 'italic' }[] = [
  { bold: false, italic: false, weight: 400, style: 'normal' },
  { bold: true, italic: false, weight: 700, style: 'normal' },
  { bold: false, italic: true, weight: 400, style: 'italic' },
  { bold: true, italic: true, weight: 700, style: 'italic' }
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
  // Register each installed face under the family the workbook names. The engine asks for that
  // family first and only then walks its substitute table, so the system face wins without
  // stealing another family's substitute (Arial, Helvetica and Segoe UI all share Liberation
  // Sans; overwriting it would paint one of them with the wrong bytes).
  for (const family of names) {
    for (const variant of VARIANTS) {
      const source = await face(family, variant.weight, variant.style, variant.bold, variant.italic)
      if (source) add(source)
    }
  }
  const substitutes = await loadSubstituteFonts()
    .then((r) => r.sources)
    .catch(() => [])
  for (const source of substitutes) add(source)
  return out
}
