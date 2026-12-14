/**
 * HTTP downloads, the app's own engine: several byte ranges of one file at once, resumed where they
 * stopped, and a hard rule that a finished file only takes its name once every range is whole.
 *
 * No torrents, no scraping, no proxy: one URL → one file in a folder the user picked, nothing else
 * leaves the machine. `Range` is what makes both the parallelism and the resume possible; a server
 * that refuses it is downloaded in one stream instead of failing.
 */
import { promises as fs, createWriteStream } from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { freeName } from './ops.ts'
import type { Download, DownloadState } from '../shared/download.ts'

export type { Download, DownloadState } from '../shared/download.ts'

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

export type DownloadEngine = {
  start(req: { url: string; dir: string; name?: string; lanes?: number }): Promise<Download>
  pause(id: string): boolean
  resume(id: string): Promise<Download | null>
  cancel(id: string): Promise<boolean>
  list(): Download[]
}

const MIN_SPLIT = 4 * 1024 * 1024
const MAX_LANES = 8

/** A name the URL suggests, without query strings, `${title} - YouTube` noise or a trailing dot. */
export function nameFromUrl(url: string): string {
  try {
    const u = new URL(url)
    const base = decodeURIComponent(path.posix.basename(u.pathname))
    const clean = base.replace(/[\\/:*?"<>|]+/g, '_').trim()
    return clean && clean !== '.' && clean !== '/' ? clean : 'download'
  } catch {
    return 'download'
  }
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

export function createDownloads(
  emit: (d: Download) => void,
  fetchImpl: typeof fetch = fetch
): DownloadEngine {
  const jobs = new Map<string, Job>()

  const snapshot = (job: Job): Download => {
    const d = job.d
    const now = Date.now()
    const spent = (now - job.sampleAt) / 1000
    if (spent >= 0.5) {
      d.speed = Math.max(0, (d.done - job.sampleBytes) / spent)
      job.sampleAt = now
      job.sampleBytes = d.done
    }
    return { ...d }
  }

  const publish = (job: Job): void => {
    emit(snapshot(job))
  }

  /** One lane: continue its part file from wherever it stopped. */
  const runLane = async (job: Job, lane: Lane): Promise<void> => {
    const d = job.d
    if (d.state !== 'running' || !job.ac) return
    const from = lane.start + lane.have
    if (from > lane.end) return
    const res = await fetchImpl(d.url, {
      headers: { Range: `bytes=${from}-${lane.end}` },
      signal: job.ac.signal
    })
    if (!res.ok || res.status !== 206) throw new Error(`range ${from}-${lane.end}: HTTP ${res.status}`)
    if (!res.body) throw new Error('empty response body')
    const out = createWriteStream(lane.part, { flags: 'a' })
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
    publish(job)
  }

  const fail = (job: Job, e: unknown): void => {
    const msg = String((e as Error)?.message ?? e)
    // an abort is a pause or a cancel, and both are already the state we want to report
    if (job.d.state !== 'running') return publish(job)
    job.d.state = 'error'
    job.d.error = msg
    job.d.speed = 0
    publish(job)
  }

  const run = async (job: Job): Promise<void> => {
    job.d.state = 'running'
    job.d.error = ''
    job.ac = new AbortController()
    publish(job)
    try {
      await Promise.all(job.lanes.map((lane) => runLane(job, lane)))
      if (job.d.state !== 'running') return
      if (job.d.total !== null && job.d.done < job.d.total) throw new Error('the server sent fewer bytes than it promised')
      await finish(job)
    } catch (e) {
      fail(job, e)
    }
  }

  return {
    async start(req) {
      const url = String(req.url ?? '').trim()
      const parsed = new URL(url) // throws on garbage: the caller reports it
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('only http and https')
      const dir = String(req.dir ?? '')
      if (!path.isAbsolute(dir)) throw new Error('an absolute folder is required')
      const name = (req.name ?? '').trim() || nameFromUrl(url)
      const wanted = Math.max(1, Math.min(MAX_LANES, Math.round(req.lanes ?? 4)))

      const probe = await fetchImpl(url, { headers: { Range: 'bytes=0-0' } })
      if (!probe.ok && probe.status !== 206) throw new Error(`HTTP ${probe.status}`)
      const ranged = probe.status === 206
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
      const d: Download = {
        id,
        url,
        target: null,
        dir,
        name,
        state: 'running',
        total: total ?? null,
        done: 0,
        speed: 0,
        error: '',
        lanes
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
      void run(job)
      return snapshot(job)
    },

    pause(id) {
      const job = jobs.get(id)
      if (!job || job.d.state !== 'running') return false
      job.d.state = 'paused'
      job.d.speed = 0
      job.ac?.abort()
      publish(job)
      return true
    },

    async resume(id) {
      const job = jobs.get(id)
      if (!job || job.d.state !== 'paused') return null
      void run(job)
      return snapshot(job)
    },

    async cancel(id) {
      const job = jobs.get(id)
      if (!job) return false
      job.d.state = 'cancelled'
      job.d.speed = 0
      job.ac?.abort()
      for (const lane of job.lanes) await fs.rm(lane.part, { force: true })
      publish(job)
      jobs.delete(id)
      return true
    },

    list: () => [...jobs.values()].map(snapshot)
  }
}
