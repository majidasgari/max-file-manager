/**
 * HTTP downloads, the app's own engine: several byte ranges of one file at once, resumed where they
 * stopped, queued with configurable concurrency, persisted across restarts, and a hard rule that a
 * finished file only takes its name once every range is whole.
 *
 * No torrents, no scraping, no proxy: one URL → one file in a folder the user picked, nothing else
 * leaves the machine. `Range` is what makes both the parallelism and the resume possible; a server
 * that refuses it is downloaded in one stream instead of failing.
 */
import fsSync, { promises as fs, createWriteStream } from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { freeName } from './ops.ts'
import type { Download, DownloadConfig, DownloadState } from '../shared/download.ts'

export type { Download, DownloadConfig, DownloadState } from '../shared/download.ts'

type Lane = { start: number; end: number; have: number; part: string }

type Job = {
  d: Download
  lanes: Lane[]
  ac: AbortController | null
  startedAt: number
  /** bytes at the last speed sample */
  sampleAt: number
  sampleBytes: number
}

type PersistedState = {
  maxConcurrent?: number
  items?: Array<{ d: Download; lanes: Lane[] }>
}

export type DownloadStartRequest = {
  url: string
  dir: string
  name?: string
  lanes?: number
  queueOnly?: boolean
}

export type DownloadEngine = {
  start(req: DownloadStartRequest): Promise<Download>
  pause(id: string): boolean
  resume(id: string, force?: boolean): Promise<Download | null>
  startNow(id: string): Promise<Download | null>
  cancel(id: string): Promise<boolean>
  move(id: string, dir: 'up' | 'down'): Download[]
  pauseAll(): Download[]
  resumeAll(): Promise<Download[]>
  clearDone(): Download[]
  getConfig(): DownloadConfig
  setConfig(cfg: Partial<DownloadConfig>): DownloadConfig
  list(): Download[]
}

const MIN_SPLIT = 4 * 1024 * 1024
const MAX_LANES = 8
const DEFAULT_CONCURRENT = 2
const MAX_CONCURRENT = 10

const sanitizeName = (raw: string): string => raw.replace(/[\\/:*?"<>|]+/g, '_').trim()

/** A name the URL suggests, without query strings, `${title} - YouTube` noise or a trailing dot. */
export function nameFromUrl(url: string): string {
  try {
    const u = new URL(url)
    const base = decodeURIComponent(path.posix.basename(u.pathname))
    const clean = sanitizeName(base)
    return clean && clean !== '.' && clean !== '/' ? clean : 'download'
  } catch {
    return 'download'
  }
}

/** Extract filename from a `Content-Disposition` header (`filename*=` or `filename=`). */
export function nameFromDisposition(header: string | null): string | null {
  if (!header) return null
  const extMatch = /filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;\s]+)/i.exec(header)
  if (extMatch) {
    try {
      const clean = sanitizeName(decodeURIComponent(extMatch[1].replace(/^["']|["']$/g, '')))
      if (clean && clean !== '.' && clean !== '..') return clean
    } catch {
      // fall through to plain filename=
    }
  }
  const plainMatch = /filename\s*=\s*(?:"([^"]+)"|'([^']+)'|([^;\s]+))/i.exec(header)
  const raw = plainMatch?.[1] ?? plainMatch?.[2] ?? plainMatch?.[3]
  if (!raw) return null
  const clean = sanitizeName(raw)
  return clean && clean !== '.' && clean !== '..' ? clean : null
}

const parseLength = (v: string | null): number | null => {
  const n = Number(v ?? '')
  return Number.isFinite(n) && n > 0 ? n : null
}

/** `bytes START-END/TOTAL` → the range the server actually granted. */
export function parseContentRange(v: string | null): { start: number; end: number; total: number } | null {
  const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(String(v ?? '').trim())
  if (!m) return null
  const start = Number(m[1])
  const end = Number(m[2])
  const total = Number(m[3])
  return start <= end && Number.isFinite(total) ? { start, end, total } : null
}

const clampConcurrent = (n: unknown): number => {
  const v = Math.round(Number(n))
  return Number.isFinite(v) ? Math.max(1, Math.min(MAX_CONCURRENT, v)) : DEFAULT_CONCURRENT
}

export function createDownloads(
  emit: (d: Download) => void,
  fetchImpl: typeof fetch = fetch,
  opts?: { storePath?: string; maxConcurrent?: number }
): DownloadEngine {
  const jobs = new Map<string, Job>()
  const storePath = opts?.storePath
  let maxConcurrent = clampConcurrent(opts?.maxConcurrent ?? DEFAULT_CONCURRENT)
  let saveTimer: ReturnType<typeof setTimeout> | null = null

  const writeStoreNow = (): void => {
    if (!storePath) return
    try {
      const payload: PersistedState = {
        maxConcurrent,
        items: [...jobs.values()].map((j) => ({
          d: { ...j.d, speed: 0 },
          lanes: j.lanes.map((l) => ({ ...l }))
        }))
      }
      fsSync.mkdirSync(path.dirname(storePath), { recursive: true })
      const tmp = `${storePath}.tmp-${process.pid}`
      fsSync.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8')
      fsSync.renameSync(tmp, storePath)
    } catch {
      // ignore persistence errors so downloads still work in read-only environments
    }
  }

  const scheduleSave = (immediate = false): void => {
    if (!storePath) return
    if (immediate) {
      if (saveTimer) {
        clearTimeout(saveTimer)
        saveTimer = null
      }
      writeStoreNow()
      return
    }
    if (saveTimer) return
    saveTimer = setTimeout(() => {
      saveTimer = null
      writeStoreNow()
    }, 400)
  }

  // Restore persisted downloads on startup, reconciling `.part` sizes from disk
  if (storePath) {
    try {
      const raw = fsSync.readFileSync(storePath, 'utf8')
      const parsed = JSON.parse(raw) as PersistedState
      if (parsed.maxConcurrent !== undefined && opts?.maxConcurrent === undefined) {
        maxConcurrent = clampConcurrent(parsed.maxConcurrent)
      }
      for (const item of parsed.items ?? []) {
        if (!item?.d?.id || !item?.d?.url || !Array.isArray(item.lanes)) continue
        const d: Download = {
          ...item.d,
          speed: 0,
          resumable: item.d.resumable ?? true,
          addedAt: item.d.addedAt ?? Date.now(),
          // Running or queued downloads from a closed session resume safely as paused
          state: item.d.state === 'running' || item.d.state === 'queued' ? 'paused' : item.d.state
        }
        const lanes: Lane[] = item.lanes.map((l) => {
          let onDisk = l.have
          if (d.state !== 'done' && d.state !== 'cancelled') {
            try {
              onDisk = fsSync.statSync(l.part).size
            } catch {
              onDisk = 0
            }
          }
          const capped = Math.min(onDisk, Math.max(0, l.end - l.start + 1))
          return { ...l, have: d.state === 'done' ? l.have : capped }
        })
        if (d.state !== 'done') {
          d.done = lanes.reduce((sum, l) => sum + l.have, 0)
        }
        jobs.set(d.id, {
          d,
          lanes,
          ac: null,
          startedAt: Date.now(),
          sampleAt: Date.now(),
          sampleBytes: d.done
        })
      }
    } catch {
      // missing or corrupt downloads.json — start fresh
    }
  }

  const snapshot = (job: Job): Download => {
    const d = job.d
    const now = Date.now()
    const spent = (now - job.sampleAt) / 1000
    if (spent >= 0.5) {
      d.speed = d.state === 'running' ? Math.max(0, (d.done - job.sampleBytes) / spent) : 0
      job.sampleAt = now
      job.sampleBytes = d.done
    }
    return { ...d }
  }

  const publish = (job: Job, persist = false): void => {
    emit(snapshot(job))
    if (persist) scheduleSave(true)
    else scheduleSave(false)
  }

  const runningCount = (): number => {
    let n = 0
    for (const j of jobs.values()) {
      if (j.d.state === 'running') n++
    }
    return n
  }

  const pump = (): void => {
    let active = runningCount()
    if (active >= maxConcurrent) return
    for (const job of jobs.values()) {
      if (active >= maxConcurrent) break
      if (job.d.state === 'queued') {
        active++
        void run(job)
      }
    }
  }

  /** One lane: continue its part file from wherever it stopped. */
  const runLane = async (job: Job, lane: Lane): Promise<void> => {
    const d = job.d
    if (d.state !== 'running' || !job.ac) return
    const from = lane.start + lane.have
    if (from > lane.end) return

    let res: Response
    let append = false

    if (d.resumable) {
      res = await fetchImpl(d.url, {
        headers: { Range: `bytes=${from}-${lane.end}` },
        signal: job.ac.signal
      })
      if (res.status === 206) {
        append = from > 0
      } else if (res.status === 200 && job.lanes.length === 1 && from === 0) {
        // Server accepted initial request without Range
        d.resumable = false
        append = false
      } else {
        throw new Error(`range ${from}-${lane.end}: HTTP ${res.status}`)
      }
    } else {
      // Non-resumable stream: always fetch from byte 0
      lane.have = 0
      d.done = 0
      res = await fetchImpl(d.url, { signal: job.ac.signal })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      append = false
    }

    if (!res.body) throw new Error('empty response body')
    const out = createWriteStream(lane.part, { flags: append ? 'a' : 'w' })
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        if (d.state !== 'running') break
        await new Promise<void>((resolve, reject) => out.write(chunk, (e) => (e ? reject(e) : resolve())))
        lane.have += chunk.byteLength
        d.done += chunk.byteLength
        publish(job)
      }
    } finally {
      await new Promise<void>((r) => out.end(r))
    }
  }

  const finish = async (job: Job): Promise<void> => {
    const d = job.d
    const final = d.target ?? path.join(d.dir, d.name)
    if (job.lanes.length > 1) {
      const dest = createWriteStream(final + '.joining')
      for (const lane of job.lanes) {
        const buf = await fs.readFile(lane.part).catch(() => Buffer.alloc(0))
        await new Promise<void>((resolve, reject) => dest.write(buf, (e) => (e ? reject(e) : resolve())))
      }
      await new Promise<void>((r) => dest.end(r))
      await fs.rename(final + '.joining', final)
      for (const lane of job.lanes) await fs.rm(lane.part, { force: true })
    } else {
      await fs.rename(job.lanes[0].part, final)
    }
    d.state = 'done'
    d.speed = 0
    d.done = d.total ?? d.done
    publish(job, true)
    pump()
  }

  const fail = (job: Job, e: unknown): void => {
    const msg = String((e as Error)?.message ?? e)
    // an abort is a pause or a cancel, and both are already the state we want to report
    if (job.d.state !== 'running') {
      publish(job, true)
      return
    }
    job.d.state = 'error'
    job.d.error = msg
    job.d.speed = 0
    publish(job, true)
    pump()
  }

  const run = async (job: Job): Promise<void> => {
    job.d.state = 'running'
    job.d.error = ''
    job.sampleAt = Date.now()
    job.sampleBytes = job.d.done
    job.ac = new AbortController()
    publish(job, true)
    try {
      await Promise.all(job.lanes.map((lane) => runLane(job, lane)))
      if (job.d.state !== 'running') return
      if (job.d.total !== null && job.d.done < job.d.total) {
        throw new Error('the server sent fewer bytes than it promised')
      }
      await finish(job)
    } catch (e) {
      fail(job, e)
    }
  }

  /** Reconcile lane `have` counts with actual `.part` file sizes on disk before resuming. */
  const syncPartsFromDisk = async (job: Job): Promise<void> => {
    if (!job.d.resumable) {
      for (const lane of job.lanes) lane.have = 0
      job.d.done = 0
      return
    }
    let totalDone = 0
    for (const lane of job.lanes) {
      const size = (await fs.stat(lane.part).catch(() => null))?.size ?? 0
      lane.have = Math.min(size, Math.max(0, lane.end - lane.start + 1))
      totalDone += lane.have
    }
    job.d.done = totalDone
  }

  return {
    async start(req) {
      const url = String(req.url ?? '').trim()
      const parsed = new URL(url) // throws on garbage: the caller reports it
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('only http and https')
      const dir = String(req.dir ?? '')
      if (!path.isAbsolute(dir)) throw new Error('an absolute folder is required')
      const wanted = Math.max(1, Math.min(MAX_LANES, Math.round(req.lanes ?? 4)))

      const probe = await fetchImpl(url, { headers: { Range: 'bytes=0-0' } })
      if (!probe.ok && probe.status !== 206) throw new Error(`HTTP ${probe.status}`)
      const ranged = probe.status === 206
      const dispName = nameFromDisposition(probe.headers.get('content-disposition'))
      const name = (req.name ?? '').trim() || dispName || nameFromUrl(url)
      const total = ranged
        ? parseContentRange(probe.headers.get('content-range'))?.total ?? parseLength(probe.headers.get('content-length'))
        : parseLength(probe.headers.get('content-length'))
      try {
        await probe.body?.cancel()
      } catch {
        // the probe body is one byte; a cancel failure changes nothing
      }

      const id = randomBytes(8).toString('hex')
      const lanes = ranged && total && total >= MIN_SPLIT ? Math.min(wanted, Math.ceil(total / MIN_SPLIT)) : 1
      const size = lanes > 1 && total ? Math.ceil(total / lanes) : total ?? 0
      const shouldQueue = Boolean(req.queueOnly) || runningCount() >= maxConcurrent
      const d: Download = {
        id,
        url,
        target: null,
        dir,
        name,
        state: shouldQueue ? 'queued' : 'running',
        total: total ?? null,
        done: 0,
        speed: 0,
        error: '',
        lanes,
        resumable: ranged,
        addedAt: Date.now()
      }
      // never overwrite: the free name is taken once, at the start, so the file it becomes is known
      d.target = await freeName(path.join(dir, name))
      const parts: Lane[] = []
      for (let i = 0; i < lanes; i++) {
        const start = i * size
        const end = lanes > 1 ? Math.min((i + 1) * size - 1, (total ?? 0) - 1) : (total ?? Number.MAX_SAFE_INTEGER) - 1
        const part = `${d.target}.part${i}`
        const have = (await fs.stat(part).catch(() => null))?.size ?? 0
        parts.push({ start, end, have: Math.min(have, end - start + 1), part })
        d.done += Math.min(have, end - start + 1)
      }
      const job: Job = {
        d,
        lanes: parts,
        ac: null,
        startedAt: Date.now(),
        sampleAt: Date.now(),
        sampleBytes: d.done
      }
      jobs.set(id, job)
      if (shouldQueue) {
        publish(job, true)
      } else {
        void run(job)
      }
      return snapshot(job)
    },

    pause(id) {
      const job = jobs.get(id)
      if (!job || (job.d.state !== 'running' && job.d.state !== 'queued')) return false
      const wasRunning = job.d.state === 'running'
      job.d.state = 'paused'
      job.d.speed = 0
      job.ac?.abort()
      publish(job, true)
      if (wasRunning) pump()
      return true
    },

    async resume(id, force = false) {
      const job = jobs.get(id)
      if (!job || (job.d.state !== 'paused' && job.d.state !== 'error')) return null
      await syncPartsFromDisk(job)
      job.d.error = ''
      if (force || runningCount() < maxConcurrent) {
        void run(job)
      } else {
        job.d.state = 'queued'
        publish(job, true)
      }
      return snapshot(job)
    },

    async startNow(id) {
      const job = jobs.get(id)
      if (!job) return null
      if (job.d.state === 'running' || job.d.state === 'done' || job.d.state === 'cancelled') {
        return snapshot(job)
      }
      await syncPartsFromDisk(job)
      job.d.error = ''
      void run(job)
      return snapshot(job)
    },

    async cancel(id) {
      const job = jobs.get(id)
      if (!job) return false
      const wasRunning = job.d.state === 'running'
      job.d.state = 'cancelled'
      job.d.speed = 0
      job.ac?.abort()
      for (const lane of job.lanes) await fs.rm(lane.part, { force: true })
      if (job.d.target) await fs.rm(job.d.target + '.joining', { force: true }).catch(() => {})
      publish(job, true)
      jobs.delete(id)
      scheduleSave(true)
      if (wasRunning) pump()
      return true
    },

    move(id, dir) {
      const entries = [...jobs.entries()]
      const idx = entries.findIndex(([k]) => k === id)
      if (idx < 0) return [...jobs.values()].map(snapshot)
      const targetIdx = dir === 'up' ? idx - 1 : idx + 1
      if (targetIdx < 0 || targetIdx >= entries.length) return [...jobs.values()].map(snapshot)
      const tmp = entries[idx]
      entries[idx] = entries[targetIdx]
      entries[targetIdx] = tmp
      jobs.clear()
      for (const [k, v] of entries) jobs.set(k, v)
      scheduleSave(true)
      return [...jobs.values()].map(snapshot)
    },

    pauseAll() {
      for (const job of jobs.values()) {
        if (job.d.state === 'running' || job.d.state === 'queued') {
          job.d.state = 'paused'
          job.d.speed = 0
          job.ac?.abort()
          emit(snapshot(job))
        }
      }
      scheduleSave(true)
      return [...jobs.values()].map(snapshot)
    },

    async resumeAll() {
      for (const job of jobs.values()) {
        if (job.d.state === 'paused' || job.d.state === 'error') {
          await syncPartsFromDisk(job)
          job.d.error = ''
          job.d.state = 'queued'
          emit(snapshot(job))
        }
      }
      pump()
      scheduleSave(true)
      return [...jobs.values()].map(snapshot)
    },

    clearDone() {
      for (const [id, job] of jobs.entries()) {
        if (job.d.state === 'done') jobs.delete(id)
      }
      scheduleSave(true)
      return [...jobs.values()].map(snapshot)
    },

    getConfig: () => ({ maxConcurrent }),

    setConfig(cfg) {
      if (cfg.maxConcurrent !== undefined) {
        maxConcurrent = clampConcurrent(cfg.maxConcurrent)
      }
      scheduleSave(true)
      pump()
      return { maxConcurrent }
    },

    list: () => [...jobs.values()].map(snapshot)
  }
}
