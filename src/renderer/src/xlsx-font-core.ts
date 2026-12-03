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
