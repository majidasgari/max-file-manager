/**
 * Pure RFC 4180 CSV/TSV parser and serializer. No DOM, so testable under node:test.
 */

export type ParsedCsv = {
  delimiter: string
  bom: boolean
  headers: string[]
  rows: string[][]
}

const CANDIDATES = [',', '\t', ';'] as const

/** Detect the most likely delimiter from the first few non-empty lines outside quotes. */
export function detectDelimiter(text: string, hintExt?: string): string {
  if (hintExt?.toLowerCase() === 'tsv') return '\t'
  const sample = text.slice(0, 8192)
  const counts: Record<string, number> = { ',': 0, '\t': 0, ';': 0 }
  let inQuotes = false
  let lines = 0
  for (let i = 0; i < sample.length && lines < 10; i++) {
    const ch = sample[i]
    if (ch === '"') {
      inQuotes = !inQuotes
    } else if (!inQuotes) {
      if (ch === '\n') lines++
      else if (ch in counts) counts[ch]++
    }
  }
  let best: string = ','
  let bestCount = 0
  for (const c of CANDIDATES) {
    if (counts[c] > bestCount) {
      bestCount = counts[c]
      best = c
    }
  }
  return best
}

/** Parse CSV/TSV text into headers + normalized rows. */
export function parseCsv(raw: string, delimiter?: string, hintExt?: string): ParsedCsv {
  const bom = raw.startsWith('\uFEFF')
  const text = bom ? raw.slice(1) : raw
  const sep = delimiter ?? detectDelimiter(text, hintExt)

  const records: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        cell += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === sep) {
      row.push(cell)
      cell = ''
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++
      row.push(cell)
      records.push(row)
      row = []
      cell = ''
    } else if (ch === '\n') {
      row.push(cell)
      records.push(row)
      row = []
      cell = ''
    } else {
      cell += ch
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell)
    records.push(row)
  }

  // drop trailing completely empty line if the file ended with newline
  while (records.length > 0 && records[records.length - 1].length === 1 && records[records.length - 1][0] === '') {
    records.pop()
  }

  if (records.length === 0) {
    return { delimiter: sep, bom, headers: ['Column 1'], rows: [] }
  }

  const colCount = Math.max(1, ...records.map((r) => r.length))
  const pad = (r: string[]): string[] => {
    if (r.length === colCount) return r
    const copy = r.slice()
    while (copy.length < colCount) copy.push('')
    return copy
  }

  const headers = pad(records[0]).map((h, i) => h || `Column ${i + 1}`)
  const rows = records.slice(1).map(pad)
  return { delimiter: sep, bom, headers, rows }
}

function escapeCell(value: string, delimiter: string): string {
  if (
    value.includes(delimiter) ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r')
  ) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

/** Serialize headers + rows back to RFC 4180 CSV/TSV. */
export function serializeCsv(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  delimiter: string,
  bom: boolean
): string {
  const lines = [
    headers.map((h) => escapeCell(h, delimiter)).join(delimiter),
    ...rows.map((r) => r.map((c) => escapeCell(c, delimiter)).join(delimiter))
  ]
  const body = lines.join('\n') + '\n'
  return bom ? `\uFEFF${body}` : body
}
