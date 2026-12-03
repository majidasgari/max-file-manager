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
import { DEFAULT_FALLBACK_FAMILY, FONT_SUBSTITUTES } from '@xlsx-editor.dev/core/layout'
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

/** The face family the engine will actually ask for, given the workbook's family. */
function targetFamily(family: string): string {
  return FONT_SUBSTITUTES[family.trim().toLowerCase()]?.[0] ?? DEFAULT_FALLBACK_FAMILY
}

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
  const known = (family: string): boolean => FONT_SUBSTITUTES[family.trim().toLowerCase()] !== undefined
  // Unknown families are the ones the substitute table sends to the generic fallback; a
  // workbook's Persian face (B Nazanin, IRTitr, …) is such a family. Try those first so a
  // Latin family that shares the fallback (Arial → Liberation Sans) cannot take its slot.
  const ordered = [...names].sort((a, b) => Number(known(a)) - Number(known(b)))
  const usedTargets = new Set<string>()
  for (const family of ordered) {
    const target = targetFamily(family)
    if (usedTargets.has(target)) continue
    for (const variant of VARIANTS) {
      const source = await face(family, variant.weight, variant.style, variant.bold, variant.italic)
      // the engine resolves every workbook family to its substitute family, so the system
      // bytes must be registered under that name to be the face it paints
      if (source) add({ ...source, family: target })
    }
    if (out.some((source) => source.family === target)) usedTargets.add(target)
  }
  const substitutes = await loadSubstituteFonts()
    .then((r) => r.sources)
    .catch(() => [])
  for (const source of substitutes) add(source)
  return out
}
