import { promises as fs } from 'node:fs'
import type { FileHandle } from 'node:fs/promises'
import path from 'node:path'

/**
 * Random-access reader for very large text files (logs). Nothing is ever read whole: a one-pass
 * scan stores a checkpoint every `HUGE_STRIDE` lines, lines are read by byte offset, and search
 * streams 4 MB chunks so the main process keeps serving the UI while it works.
 */
export const HUGE_STRIDE = 200
export const HUGE_CHUNK = 4 * 1024 * 1024
export const HUGE_READ = 1 * 1024 * 1024
/** Longest line text handed to the renderer; a single 4 GB line must not become a 4 GB string. */
export const HUGE_LINE_CAP = 4000
export const HUGE_MAX_LINE_BYTES = 2 * 1024 * 1024
export const HUGE_MAX_MATCHES = 5000

export type HugeIndex = {
  /** checkpoints[k] = byte offset of line `k * HUGE_STRIDE` (lines are 0-based) */
  checkpoints: number[]
  newlines: number
  scanned: number
  lastNL: boolean
  done: boolean
}

export const newHugeIndex = (): HugeIndex => ({
  checkpoints: [0],
  newlines: 0,
  scanned: 0,
  lastNL: true,
  done: false
})

/** Count the newlines of one scanned chunk and record the checkpoints it crosses. */
export function feedHugeIndex(ix: HugeIndex, buf: Buffer, base: number): void {
  let from = 0
  let q: number
  while ((q = buf.indexOf(10, from)) >= 0) {
    ix.newlines++
    if (ix.newlines % HUGE_STRIDE === 0) ix.checkpoints[ix.newlines / HUGE_STRIDE] = base + q + 1
    from = q + 1
  }
  ix.scanned = Math.max(ix.scanned, base + buf.length)
  if (buf.length) ix.lastNL = buf[buf.length - 1] === 10
}

/** Number of lines the scanned prefix holds (a trailing newline does not add an empty line). */
export function hugeLineCount(ix: HugeIndex): number {
  if (ix.scanned === 0) return 0
  return ix.lastNL ? ix.newlines : ix.newlines + 1
}

export function hugeLineText(bytes: Buffer): string {
  const s = bytes.toString('utf8')
  return s.length > HUGE_LINE_CAP ? s.slice(0, HUGE_LINE_CAP) + '…' : s
}

export type HugeProgress = { scanned: number; size: number; lines: number; done: boolean }
export type HugeMatch = { line: number; text: string }
export type HugeSearchResult = {
  matches: HugeMatch[]
  truncated: boolean
  cancelled: boolean
}
export type HugeSearchOptions = {
  ignoreCase?: boolean
  maxMatches?: number
  /** test hook: search in smaller pieces so a chunk boundary falls inside a line */
  chunkSize?: number
  signal?: AbortSignal
  onProgress?: (p: HugeProgress) => void
}

// shortcut: case folding is ASCII-only; upgrade if log files ever need Unicode case-insensitive search
const asciiLower = (s: string): string =>
  s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32))

const countNewlines = (buf: Buffer, from: number, to: number): number => {
  let n = 0
  let at = from
  let q: number
  while ((q = buf.indexOf(10, at)) >= 0 && q < to) {
    n++
    at = q + 1
  }
  return n
}

const stripCR = (b: Buffer): Buffer => (b.length > 1 && b[b.length - 1] === 13 ? b.subarray(0, b.length - 1) : b)

export class HugeFile {
  readonly path: string
  readonly size: number
  readonly ix = newHugeIndex()
  private fd: FileHandle
  private closed = false

  private constructor(p: string, fd: FileHandle, size: number) {
    this.path = p
    this.fd = fd
    this.size = size
  }

  static async open(p: string): Promise<HugeFile | { error: string }> {
    if (!path.isAbsolute(p)) return { error: 'bad_path' }
    try {
      const st = await fs.stat(p)
      if (st.isDirectory()) return { error: 'not a file' }
      const fd = await fs.open(p, 'r')
      const fst = await fd.stat().catch(() => null)
      if (!fst) {
        await fd.close().catch(() => undefined)
        return { error: 'unreadable' }
      }
      return new HugeFile(p, fd, fst.size)
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) }
    }
  }

  lineCount(): number {
    return hugeLineCount(this.ix)
  }

  /** Scan once to build the sparse index, yielding to the event loop between chunks. */
  startIndex(onProgress?: (p: HugeProgress) => void): Promise<void> {
    const run = async (): Promise<void> => {
      const buf = Buffer.allocUnsafe(HUGE_CHUNK)
      let pos = 0
      let last = 0
      try {
        while (pos < this.size && !this.closed) {
          const { bytesRead } = await this.fd.read(buf, 0, Math.min(HUGE_CHUNK, this.size - pos), pos)
          if (!bytesRead) break
          feedHugeIndex(this.ix, buf.subarray(0, bytesRead), pos)
          pos += bytesRead
          if (Date.now() - last >= 120) {
            last = Date.now()
            onProgress?.({ scanned: pos, size: this.size, lines: hugeLineCount(this.ix), done: false })
          }
          // a cached read resolves as a microtask; without this the IPC queue starves
          await new Promise<void>((r) => setImmediate(r))
        }
      } catch {
        // the viewer was closed while scanning; the partial index is simply dropped
      }
      this.ix.done = true
      onProgress?.({ scanned: pos, size: this.size, lines: hugeLineCount(this.ix), done: true })
    }
    const p = run()
    void p
    return p
  }

  /** Lines [start, start+count) as display text (0-based, capped length). */
  async lines(start: number, count: number): Promise<string[]> {
    if (this.closed || !Number.isFinite(start) || start < 0 || !Number.isFinite(count) || count <= 0) return []
    start = Math.floor(start)
    count = Math.min(Math.floor(count), 2000)
    while (!this.ix.done && !this.closed && hugeLineCount(this.ix) <= start) {
      await new Promise((r) => setTimeout(r, 15))
    }
    const total = hugeLineCount(this.ix)
    if (start >= total) return []
    count = Math.min(count, total - start)
    let k = Math.floor(start / HUGE_STRIDE)
    while (k > 0 && this.ix.checkpoints[k] === undefined) k--
    const skipCount = start - k * HUGE_STRIDE
    let pos = this.ix.checkpoints[k]
    let buf = Buffer.alloc(0)
    let eof = false
    let skip = skipCount
    const out: string[] = []

    const readMore = async (): Promise<boolean> => {
      if (this.closed || pos >= this.size) return false
      const want = Math.min(HUGE_READ, this.size - pos)
      const chunk = Buffer.allocUnsafe(want)
      const { bytesRead } = await this.fd.read(chunk, 0, want, pos)
      if (!bytesRead) return false
      pos += bytesRead
      const part = chunk.subarray(0, bytesRead)
      buf = buf.length ? Buffer.concat([buf, part]) : Buffer.from(part)
      return true
    }

    /** Next line's bytes (or null at end of file); a line past the cap is drained and truncated. */
    const nextLine = async (): Promise<Buffer | null> => {
      for (;;) {
        const q = buf.indexOf(10)
        if (q >= 0) {
          const line = stripCR(buf.subarray(0, q))
          buf = buf.subarray(q + 1)
          return line
        }
        if (eof) {
          if (!buf.length) return null
          const line = buf
          buf = Buffer.alloc(0)
          return stripCR(line)
        }
        if (buf.length >= HUGE_MAX_LINE_BYTES) {
          const head = buf.subarray(0, 16384)
          buf = Buffer.alloc(0)
          // drain the rest of this oversized line up to its newline
          for (;;) {
            const q2 = buf.indexOf(10)
            if (q2 >= 0) {
              buf = buf.subarray(q2 + 1)
              break
            }
            buf = Buffer.alloc(0)
            if (!(await readMore())) {
              eof = true
              break
            }
          }
          return head
        }
        if (!(await readMore())) {
          eof = true
          continue
        }
      }
    }

    while (out.length < count && !this.closed) {
      const line = await nextLine()
      if (line === null) break
      if (skip > 0) {
        skip--
        continue
      }
      out.push(hugeLineText(line))
    }
    return out
  }

  /** Stream the whole file looking for a literal string; yields to the event loop per chunk. */
  async search(query: string, opts: HugeSearchOptions = {}): Promise<HugeSearchResult> {
    const empty: HugeSearchResult = { matches: [], truncated: false, cancelled: false }
    if (!query || this.closed) return empty
    const max = opts.maxMatches ?? HUGE_MAX_MATCHES
    const chunkSize = Math.max(16, opts.chunkSize ?? HUGE_CHUNK)
    const raw = Buffer.from(query, 'utf8').toString('latin1')
    const needle = opts.ignoreCase ? asciiLower(raw) : raw
    const nlen = needle.length
    const matches: HugeMatch[] = []
    let truncated = false
    let buf = Buffer.alloc(0)
    let line = 0
    let read = 0
    let last = 0

    while (read < this.size) {
      if (this.closed || opts.signal?.aborted) return { matches, truncated, cancelled: true }
      const want = Math.min(chunkSize, this.size - read)
      const chunk = Buffer.allocUnsafe(want)
      const { bytesRead } = await this.fd.read(chunk, 0, want, read)
      if (!bytesRead) break
      read += bytesRead
      const part = chunk.subarray(0, bytesRead)
      buf = buf.length ? Buffer.concat([buf, part]) : Buffer.from(part)
      let hay = buf.toString('latin1')
      if (opts.ignoreCase) hay = asciiLower(hay)
      // the last nlen-1 bytes of buf may begin a match that only completes in the next chunk
      const cut = Math.max(0, buf.length - (nlen - 1))
      let nlPos = 0
      let at = 0
      while (true) {
        const idx = hay.indexOf(needle, at)
        if (idx < 0 || idx >= cut) break
        line += countNewlines(buf, nlPos, idx)
        nlPos = idx
        matches.push({ line, text: lineSnippet(buf, idx) })
        if (matches.length >= max) {
          truncated = true
          break
        }
        at = idx + nlen
      }
      if (truncated) break
      line += countNewlines(buf, nlPos, cut)
      buf = Buffer.from(buf.subarray(cut))
      if (Date.now() - last >= 150) {
        last = Date.now()
        opts.onProgress?.({ scanned: read, size: this.size, lines: 0, done: false })
      }
      await new Promise<void>((r) => setImmediate(r))
    }
    opts.onProgress?.({ scanned: read, size: this.size, lines: 0, done: true })
    return { matches, truncated, cancelled: false }
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.ix.done = true
    await this.fd.close().catch(() => undefined)
  }
}

const lineSnippet = (buf: Buffer, idx: number): string => {
  const s = idx > 0 ? buf.lastIndexOf(10, idx - 1) + 1 : 0
  const nl = buf.indexOf(10, idx)
  const e = nl < 0 ? Math.min(buf.length, s + 1200) : Math.min(nl, s + 1200)
  const raw = (nl < 0 ? utf8Tail(buf.subarray(s, e)) : buf.subarray(s, e).toString('utf8'))
  return raw.length > 300 ? raw.slice(0, 300) + '…' : raw
}

/** Decode bytes that may end mid-character (the chunk boundary falls inside the line). */
const utf8Tail = (b: Buffer): string => {
  let i = b.length - 1
  while (i >= 0 && (b[i] & 0xc0) === 0x80) i--
  let end = b.length
  if (i >= 0) {
    const lead = b[i]
    const need = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1
    if (i + need > b.length) end = i
  }
  return b.subarray(0, end).toString('utf8')
}
