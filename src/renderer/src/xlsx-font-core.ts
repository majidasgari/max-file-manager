import { strFromU8, unzipSync } from 'fflate'

const MAX_FAMILIES = 24

/** Family names the workbook asks for, in the order they appear, capped. No DOM, so testable. */
export function workbookFontNames(bytes: Uint8Array): string[] {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes)
  } catch {
    return []
  }
  const text = (name: string): string => {
    const part = files[name]
    return part ? strFromU8(part) : ''
  }
  const names = new Set<string>()
  const add = (value: string | undefined): void => {
    const name = value?.trim()
    if (!name || name.startsWith('+') || names.size >= MAX_FAMILIES) return
    names.add(name)
  }
  for (const match of text('xl/styles.xml').matchAll(/<name\b[^>]*\bval="([^"]+)"/g)) {
    add(match[1])
  }
  const theme = text('xl/theme/theme1.xml')
  for (const match of theme.matchAll(/<a:(?:latin|cs)\b[^>]*\btypeface="([^"]+)"/g)) add(match[1])
  for (const match of theme.matchAll(/<a:font\b[^>]*\btypeface="([^"]+)"/g)) add(match[1])
  return [...names]
}

/** Merge current cell font, packaged choices and installed system families, deduped case-insensitively. */
export function mergeFontChoices(
  packaged: readonly string[],
  system: readonly string[],
  current?: string | null
): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const add = (value: string | null | undefined): void => {
    const name = value?.trim()
    if (!name) return
    const key = name.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    out.push(name)
  }
  add(current)
  for (const f of packaged) add(f)
  for (const f of system) add(f)
  return out
}

/** Pick the first installed family from a prioritized list of fallback candidates. */
export function pickFallbackFamily(
  installed: readonly string[],
  candidates: readonly string[]
): string | null {
  const byLower = new Map<string, string>()
  for (const f of installed) {
    const trimmed = f.trim()
    if (trimmed && !byLower.has(trimmed.toLowerCase())) byLower.set(trimmed.toLowerCase(), trimmed)
  }
  for (const candidate of candidates) {
    const hit = byLower.get(candidate.trim().toLowerCase())
    if (hit) return hit
  }
  return null
}

