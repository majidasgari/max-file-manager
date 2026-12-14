import { createReadStream, createWriteStream, promises as fs } from 'node:fs'
import { createHash } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { freeName, removePermanent } from './ops.ts'
import { runNativeCopy } from './fast-copy.ts'
import { hashFile } from './hash.ts'
import { conflictOf, type ConflictPolicy } from '../shared/conflict.ts'
import { isRemotePath, remoteJoin, remoteName, remoteOriginKey } from '../shared/remote-path.ts'
import type { RemoteControl, RemoteFs } from './remote-core.ts'
import type { Result } from './types.ts'

export type JobKind = 'copy' | 'move' | 'delete'
export type JobState = 'queued' | 'running' | 'paused' | 'done' | 'cancelled' | 'error'

/** One line of a job's file log: what happened to a single path. */
export type JobFile = {
  path: string
  state: 'copied' | 'removed' | 'skipped' | 'failed'
  size?: number
  /** this copy replaced a file that was already there */
  overwrote?: boolean
  /** a stable token ('exists' | 'newer') for a skip, or the error text of a failure */
  note?: string
}

/**
 * The per-file log of a transfer. Copied entries are a rolling window (a 40k-file folder must not
 * grow the strip's memory or IPC payload), while skips and failures are kept in full: they are the
 * lines the user actually goes looking for.
 */
export type JobLog = {
  copied: { entries: JobFile[]; total: number; dropped: number }
  skipped: { entries: JobFile[]; total: number }
  failed: { entries: JobFile[]; total: number }
}

export type Job = {
  id: string
  kind: JobKind
  label: string
  /** where the files are going, so the strip can name the target instead of guessing */
  dest: string
  state: JobState
  bytes: number
  done: number
  files: number
  filesDone: number
  speed: number
  current: string
  errors: string[]
  /** sources left alone by the conflict policy */
  skipped: number
  /** files that replaced an existing destination file */
  overwrites: number
  /** what this job does when the destination name is taken */
  conflict: ConflictPolicy
  /**
   * A job added to the queue on purpose waits here until the queue is released: `queued` + `hold`
   * is «در صف، نگه‌داشته» and the queue starts it only after «شروع صف».
   */
  hold?: boolean
  /** a delete job's flavour: permanent (true) or to the OS trash (false) */
  permanent?: boolean
}

/** Transfer options the user can set in preferences. */
export type JobOpts = {
  /** keep both (default), replace, skip, or replace only when the source is newer */
  conflict?: ConflictPolicy
  /** legacy aliases of conflict: 'skip' */
  skipExisting?: boolean
  /** legacy aliases of conflict: 'newer' */
  newerOnly?: boolean
  /** bytes per second ceiling, 0 or missing = unlimited */
  limitBps?: number
  /** read every copy back and compare its SHA-256 with the source before calling it done */
  verify?: boolean
  /** enqueue without starting: the job waits for the queue to be released («شروع صف») */
  hold?: boolean
}

/** What a delete job needs besides its paths. */
export type RemoveOpts = {
  /** permanent delete (default); false sends each item to the OS trash in one call */
  permanent?: boolean
  /** the trash driver — only the local platform has one */
  trash?: (p: string) => Promise<void>
}

type Ctl = { paused: boolean; cancelled: boolean; limitBps?: number; verify?: boolean }
type UndoRec = { label: string; pairs: [string, string][]; inverse: 'rename' | 'rmdir' | 'unlink' }

export type Engine = {
  start(kind: JobKind, sources: string[], dest: string, opts?: JobOpts): Job
  /**
   * Delete through the same queue as transfers, so the UI gets a percentage and a per-file log.
   * `result` settles when this job (not the whole queue) is finished.
   */
  remove(paths: string[], opts?: RemoveOpts): { job: Job; result: Promise<Result> }
  pause(id: string): void
  resume(id: string): void
  /** hold/release queued jobs — `null` means every job still in the queue */
  hold(ids: string[] | null, on: boolean): void
  cancel(id: string): void
  list(): Job[]
  /** the per-file log of one job, or null when it is unknown or already cleared */
  files(id: string): JobLog | null
  clear(): void
  renameMany(pairs: { from: string; to: string }[]): Promise<Result>
  makeDir(dir: string, name: string): Promise<Result>
  createFile(dir: string, name: string, content?: string): Promise<Result>
  undo(): Promise<{ done: number; label: string }>
  undoDepth(): number
  /** take back the last undo (moves and renames only: an undone creation cannot come back) */
  redo(): Promise<{ done: number; label: string }>
  redoDepth(): number
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Files at or above this size are scheduled largest-first so they set the pace while small files fill gaps. */
const BIG_FILE_BYTES = 8 * 1024 * 1024
/** Files below this size use kernel `fs.copyFile` (`copy_file_range` / `CopyFileW`) when no rate limit or verify is active. */
const FAST_COPY_MAX_BYTES = 4 * 1024 * 1024
const WALK_CONCURRENCY = 8

export type CopyTask = {
  src: string
  dest: string
  size: number
  isSymlink?: boolean
  atime?: Date
  mtime?: Date
}

/**
 * Schedules big files largest-first, then interleaves small files round-robin across destination
 * folders so parallel workers don't contend on the same directory lock.
 */
export function orderCopyTasks<T extends { dest: string; size: number }>(tasks: T[]): T[] {
  const big: T[] = []
  const folders: T[][] = []
  const byDir = new Map<string, number>()

  for (const t of tasks) {
    if (t.size >= BIG_FILE_BYTES) {
      big.push(t)
      continue
    }
    const dir = path.dirname(t.dest)
    let idx = byDir.get(dir)
    if (idx === undefined) {
      idx = folders.length
      byDir.set(dir, idx)
      folders.push([])
    }
    folders[idx].push(t)
  }

  big.sort((a, b) => b.size - a.size)

  const out: T[] = big
  const cursors = new Array<number>(folders.length).fill(0)
  let remaining = true
  while (remaining) {
    remaining = false
    for (let i = 0; i < folders.length; i++) {
      const c = cursors[i]
      if (c < folders[i].length) {
        out.push(folders[i][c])
        cursors[i] = c + 1
        if (cursors[i] < folders[i].length) remaining = true
      }
    }
  }
  return out
}

async function measure(p: string): Promise<{ bytes: number; files: number }> {
  const st = await fs.lstat(p).catch(() => null)
  if (!st) return { bytes: 0, files: 1 }
  if (!st.isDirectory()) return { bytes: st.size, files: 1 }
  let bytes = 0
  let files = 0
  const queue = [p]
  let idx = 0
  let active = 0
  let resolveDone!: () => void
  const done = new Promise<void>((r) => (resolveDone = r))

  const pump = () => {
    while (active < WALK_CONCURRENCY && idx < queue.length) {
      const d = queue[idx++]
      active++
      void (async () => {
        try {
          const kids = await fs.readdir(d, { withFileTypes: true }).catch(() => [])
          const statTargets: string[] = []
          for (const k of kids) {
            const q = path.join(d, k.name)
            if (k.isDirectory()) queue.push(q)
            else statTargets.push(q)
          }
          if (statTargets.length) {
            const stats = await Promise.all(statTargets.map((q) => fs.lstat(q).catch(() => null)))
            for (const s of stats) {
              if (s) {
                bytes += s.size
                files++
              }
            }
          }
        } finally {
          active--
          if (idx >= queue.length && active === 0) resolveDone()
          else pump()
        }
      })()
    }
  }
  pump()
  await done
  return { bytes, files }
}

/** Called once per file that made it to the destination, with enough to log it. */
type OnFile = (file?: { path: string; size: number; overwrote?: boolean }) => void

async function copyFile(
  src: string,
  dest: string,
  ctl: Ctl,
  onBytes: (n: number) => void,
  onFile: OnFile,
  checkExists = false,
  meta?: { size: number; atime: Date; mtime: Date }
): Promise<void> {
  while (ctl.paused && !ctl.cancelled) await sleep(100)
  if (ctl.cancelled) throw new Error('cancelled')

  const replaced = checkExists ? !!(await fs.lstat(dest).catch(() => null)) : false

  // Fast kernel-to-kernel path for small/medium files when no rate limit or SHA-256 verification is requested.
  if (!ctl.verify && !(ctl.limitBps && ctl.limitBps > 0) && meta && meta.size < FAST_COPY_MAX_BYTES) {
    await fs.copyFile(src, dest)
    onBytes(meta.size)
    await fs.utimes(dest, meta.atime, meta.mtime).catch(() => {})
    onFile({ path: src, size: meta.size, overwrote: replaced })
    return
  }

  const rs = createReadStream(src, { highWaterMark: 1 << 20 })
  const ws = createWriteStream(dest)
  // «verify» hashes the bytes as they leave the source; the copy is only done once the file on the
  // other end hashes to the same value.
  const digest = ctl.verify ? createHash('sha256') : null
  let aborted = false
  let sent = 0
  const startedAt = Date.now()
  try {
    for await (const chunk of rs) {
      if (ctl.cancelled) {
        aborted = true
        break
      }
      while (ctl.paused && !ctl.cancelled) await sleep(100)
      if (ctl.cancelled) {
        aborted = true
        break
      }
      const buf = chunk as Buffer
      if (!ws.write(buf)) await new Promise<void>((r) => ws.once('drain', () => r()))
      digest?.update(buf)
      onBytes(buf.length)
      // shortcut: pacing is a sleep after each chunk, so the rate is a rough average, fine for a UI limit
      if (ctl.limitBps && ctl.limitBps > 0) {
        sent += buf.length
        const due = (sent / ctl.limitBps) * 1000
        const spent = Date.now() - startedAt
        if (due > spent) await sleep(Math.min(500, due - spent))
      }
    }
  } finally {
    if (aborted) {
      rs.destroy()
      ws.destroy()
      await fs.unlink(dest).catch(() => {})
      throw new Error('cancelled')
    }
  }
  await new Promise<void>((resolve, reject) => {
    ws.end(() => resolve())
    ws.on('error', reject)
  })
  const st = meta ?? (await fs.stat(src).catch(() => null))
  if (st) await fs.utimes(dest, st.atime, st.mtime).catch(() => {})
  if (digest) {
    const want = digest.digest('hex')
    const got = await hashFile(dest)
    if (got !== want) {
      // a copy that does not read back identical is not a copy: leaving it there would look like one
      await fs.unlink(dest).catch(() => {})
      throw new Error(`تأیید کپی نشد: ${path.basename(src)}`)
    }
  }
  onFile({ path: src, size: st?.size ?? 0, overwrote: replaced })
}

async function copyTree(
  src: string,
  dest: string,
  ctl: Ctl,
  onBytes: (n: number) => void,
  onFile: OnFile,
  checkExists = false
): Promise<void> {
  if (ctl.cancelled) throw new Error('cancelled')
  const st = await fs.lstat(src)
  if (st.isSymbolicLink()) {
    await fs.symlink(await fs.readlink(src), dest)
    onFile({ path: src, size: 0 })
    return
  }
  if (!st.isDirectory()) {
    if (!ctl.verify && !(ctl.limitBps && ctl.limitBps > 0) && st.size >= FAST_COPY_MAX_BYTES) {
      const handled = await runNativeCopy(
        [{ src, dest, size: st.size }],
        ctl,
        { threads: 1, checkExists },
        onBytes,
        onFile
      )
      if (handled) return
    }
    await copyFile(src, dest, ctl, onBytes, onFile, checkExists, {
      size: st.size,
      atime: st.atime,
      mtime: st.mtime
    })
    return
  }

  // 1. Walk the tree concurrently to collect directories by depth and file copy tasks.
  const dirLevels: string[][] = [[dest]]
  const tasks: CopyTask[] = []
  const dirQueue: { s: string; d: string; depth: number }[] = [{ s: src, d: dest, depth: 0 }]
  let qIdx = 0
  let activeWalk = 0
  let walkErr: unknown = null
  let resolveWalk!: () => void
  const walkDone = new Promise<void>((r) => (resolveWalk = r))

  const pumpWalk = () => {
    while (activeWalk < WALK_CONCURRENCY && qIdx < dirQueue.length && !ctl.cancelled && !walkErr) {
      const item = dirQueue[qIdx++]
      activeWalk++
      void (async () => {
        try {
          const entries = await fs.readdir(item.s, { withFileTypes: true })
          const nonDirs: { s: string; d: string; isSymlink: boolean }[] = []
          for (const ent of entries) {
            const s = path.join(item.s, ent.name)
            const d = path.join(item.d, ent.name)
            if (ent.isDirectory()) {
              const nextDepth = item.depth + 1
              while (dirLevels.length <= nextDepth) dirLevels.push([])
              dirLevels[nextDepth].push(d)
              dirQueue.push({ s, d, depth: nextDepth })
            } else {
              nonDirs.push({ s, d, isSymlink: ent.isSymbolicLink() })
            }
          }
          if (nonDirs.length) {
            const stats = await Promise.all(
              nonDirs.map((n) => (n.isSymlink ? Promise.resolve(null) : fs.lstat(n.s)))
            )
            for (let i = 0; i < nonDirs.length; i++) {
              const n = nonDirs[i]
              const s = stats[i]
              if (n.isSymlink || !s) {
                tasks.push({ src: n.s, dest: n.d, size: 0, isSymlink: true })
              } else {
                tasks.push({
                  src: n.s,
                  dest: n.d,
                  size: s.size,
                  atime: s.atime,
                  mtime: s.mtime
                })
              }
            }
          }
        } catch (err) {
          if (!walkErr) walkErr = err
        } finally {
          activeWalk--
          if ((qIdx >= dirQueue.length || ctl.cancelled || walkErr) && activeWalk === 0) resolveWalk()
          else pumpWalk()
        }
      })()
    }
    if (activeWalk === 0 && (ctl.cancelled || walkErr)) resolveWalk()
  }
  pumpWalk()
  await walkDone
  if (ctl.cancelled) throw new Error('cancelled')
  if (walkErr) throw walkErr

  // 2. Pre-create all destination directories level-by-level so copy workers never contend on mkdir.
  await fs.mkdir(dest, { recursive: true })
  for (let depth = 1; depth < dirLevels.length; depth++) {
    const level = dirLevels[depth]
    for (let i = 0; i < level.length; i += 16) {
      if (ctl.cancelled) throw new Error('cancelled')
      await Promise.all(level.slice(i, i + 16).map((d) => fs.mkdir(d, { recursive: true })))
    }
  }

  if (tasks.length === 0) return

  // 3. Order big files first and interleave small files across folders, then run native helper or JS pool.
  const ordered = orderCopyTasks(tasks)
  const concurrency =
    ctl.limitBps && ctl.limitBps > 0
      ? 1
      : Math.min(ordered.length, Math.max(4, Math.min(12, os.cpus().length)))

  if (!ctl.verify && !(ctl.limitBps && ctl.limitBps > 0)) {
    const symlinks = ordered.filter((t) => t.isSymlink)
    const files = ordered.filter((t) => !t.isSymlink)
    const worthSpawning =
      files.length >= 4 || files.some((f) => f.size >= FAST_COPY_MAX_BYTES)
    if (worthSpawning) {
      const handled = await runNativeCopy(
        files,
        ctl,
        { threads: concurrency, checkExists },
        onBytes,
        onFile
      )
      if (handled) {
        for (const s of symlinks) {
          if (ctl.cancelled) throw new Error('cancelled')
          await fs.symlink(await fs.readlink(s.src), s.dest)
          onFile({ path: s.src, size: 0 })
        }
        return
      }
    }
  }

  let nextIdx = 0
  let firstErr: unknown = null
  const worker = async () => {
    while (true) {
      while (ctl.paused && !ctl.cancelled) await sleep(100)
      if (ctl.cancelled || firstErr) return
      const i = nextIdx++
      if (i >= ordered.length) return
      const t = ordered[i]
      try {
        if (t.isSymlink) {
          await fs.symlink(await fs.readlink(t.src), t.dest)
          onFile({ path: t.src, size: 0 })
        } else {
          await copyFile(
            t.src,
            t.dest,
            ctl,
            onBytes,
            onFile,
            checkExists,
            t.atime && t.mtime ? { size: t.size, atime: t.atime, mtime: t.mtime } : undefined
          )
        }
      } catch (err) {
        if (!firstErr) firstErr = err
        return
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()))
  if (ctl.cancelled) throw new Error('cancelled')
  if (firstErr) throw firstErr
}

// shortcut: cancelled transfers leave a partially filled directory (files are removed, dirs are not) and undo only covers move/rename/mkdir; upgrade when transfers get a journal.
export function createEngine(emit: (job: Job) => void, remote?: RemoteFs): Engine {
  const jobs = new Map<string, Job>()
  const ctls = new Map<string, Ctl>()
  const undoStack: UndoRec[] = []
  const redoStack: UndoRec[] = []
  let chained: Promise<void> = Promise.resolve()
  let seq = 0

  const clone = (j: Job): Job => ({ ...j, errors: [...j.errors] })

  /** Local or remote: one naming rule for label/current/free-name/recursion. */
  const baseOf = (p: string): string => (isRemotePath(p) ? remoteName(p) : path.basename(p))
  const joinAny = (dir: string, name: string): string =>
    isRemotePath(dir) ? remoteJoin(dir, name) : path.join(dir, name)
  const requireRemote = (): RemoteFs => {
    if (!remote) throw new Error('remote support is not available in this window')
    return remote
  }
  const statAny = async (
    p: string
  ): Promise<{ size: number; mtime: number; dir: boolean } | null> => {
    if (isRemotePath(p)) {
      const st = await requireRemote().stat(p)
      return st ? { size: st.size, mtime: st.mtime, dir: st.dir } : null
    }
    const st = await fs.stat(p).catch(() => null)
    return st ? { size: st.size, mtime: st.mtimeMs, dir: st.isDirectory() } : null
  }
  const measureAny = async (p: string): Promise<{ bytes: number; files: number }> => {
    if (!isRemotePath(p)) return measure(p)
    const m = await requireRemote().measure(p)
    return { bytes: m.bytes, files: m.files }
  }
  const removeAny = async (p: string): Promise<void> => {
    if (isRemotePath(p)) {
      await requireRemote().remove(p)
      return
    }
    await fs.rm(p, { recursive: true, force: true })
  }
  const freeNameAny = async (natural: string): Promise<string> =>
    isRemotePath(natural) ? requireRemote().freeName(natural) : freeName(natural)

  function controlOf(ctl: Ctl, onBytes: (n: number) => void, onFile: () => void): RemoteControl {
    return {
      onBytes,
      cancelled: () => ctl.cancelled,
      paused: () => ctl.paused,
      waitIfPaused: async () => {
        while (ctl.paused && !ctl.cancelled) await sleep(100)
      }
    }
  }

  /**
   * Move a local file/folder between any two stores. Same-store renames stay a rename; everything
   * else goes through the transfer path, which is also what undo uses to put a moved item back.
   */
  async function moveAny(from: string, to: string): Promise<void> {
    const aRemote = isRemotePath(from)
    const bRemote = isRemotePath(to)
    if (aRemote && bRemote && remoteOriginKey(from) === remoteOriginKey(to)) {
      await requireRemote().rename(from, to)
      return
    }
    if (!aRemote && !bRemote) {
      try {
        await fs.rename(from, to)
        return
      } catch (e) {
        if ((e as NodeJS.ErrnoException)?.code !== 'EXDEV') throw e
      }
    }
    const ctl: Ctl = { paused: false, cancelled: false }
    await transferTree(from, to, ctl, () => undefined, () => undefined)
    await removeAny(from)
  }

  /**
   * Copy one tree in any direction: local↔local (the original fast path), remote→local,
   * local→remote and remote→remote (through a temp file). Symlinks are preserved locally and
   * refused for a remote destination; a remote symlink is transferred as the file it points at.
   */
  async function transferTree(
    src: string,
    dest: string,
    ctl: Ctl,
    onBytes: (n: number) => void,
    onFile: OnFile,
    checkExists = false
  ): Promise<void> {
    if (ctl.cancelled) throw new Error('cancelled')
    const srcRemote = isRemotePath(src)
    const destRemote = isRemotePath(dest)
    if (!srcRemote && !destRemote) {
      await copyTree(src, dest, ctl, onBytes, onFile, checkExists)
      return
    }
    const rfs = requireRemote()
    const control = controlOf(ctl, onBytes, onFile)
    if (srcRemote) {
      const st = await rfs.stat(src)
      if (!st) throw new Error('the remote source does not exist')
      if (st.dir) {
        if (destRemote) await rfs.mkdir(dest).catch(() => undefined)
        else await fs.mkdir(dest, { recursive: true })
        const listing = await rfs.list(src, true)
        for (const entry of listing.entries) {
          if (ctl.cancelled) throw new Error('cancelled')
          await transferTree(entry.path, joinAny(dest, entry.name), ctl, onBytes, onFile, checkExists)
        }
        return
      }
      if (destRemote) {
        const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'mfm-remote-'))
        const local = path.join(tmp, 'item')
        try {
          await rfs.downloadFile(src, local, control)
          // progress was already counted on the download leg; do not count the same bytes twice
          await rfs.uploadFile(local, dest, controlOf(ctl, () => undefined, onFile))
        } finally {
          await fs.rm(tmp, { recursive: true, force: true }).catch(() => undefined)
        }
      } else {
        await rfs.downloadFile(src, dest, control)
      }
      onFile({ path: src, size: st.size })
      return
    }
    const st = await fs.lstat(src)
    if (st.isSymbolicLink()) {
      if (destRemote) throw new Error('symbolic links cannot be copied to a remote folder')
      await fs.symlink(await fs.readlink(src), dest)
      onFile({ path: src, size: 0 })
      return
    }
    if (st.isDirectory()) {
      if (destRemote) await rfs.mkdir(dest)
      else await fs.mkdir(dest, { recursive: true })
      for (const name of await fs.readdir(src)) {
        if (ctl.cancelled) throw new Error('cancelled')
        await transferTree(path.join(src, name), joinAny(dest, name), ctl, onBytes, onFile, checkExists)
      }
      return
    }
    if (destRemote) {
      const replaced = checkExists && !!(await rfs.stat(dest))
      await rfs.uploadFile(src, dest, control)
      onFile({ path: src, size: st.size, overwrote: replaced })
    } else await copyFile(src, dest, ctl, onBytes, onFile, checkExists)
  }

  const lastEmit = new Map<string, number>()
  const push = (job: Job, force = false) => {
    const now = Date.now()
    if (!force && now - (lastEmit.get(job.id) ?? 0) < 120) return
    lastEmit.set(job.id, now)
    emit(clone(job))
  }
  /** copied lines are capped (rolling); skips and failures are kept whole */
  const LOG_CAP = 2000
  const logs = new Map<string, JobLog>()
  const logFor = (id: string): JobLog => {
    let l = logs.get(id)
    if (!l) {
      l = {
        copied: { entries: [], total: 0, dropped: 0 },
        skipped: { entries: [], total: 0 },
        failed: { entries: [], total: 0 }
      }
      logs.set(id, l)
    }
    return l
  }
  const record = (job: Job, entry: JobFile): void => {
    const l = logFor(job.id)
    if (entry.state === 'copied' || entry.state === 'removed') {
      l.copied.total++
      l.copied.entries.push(entry)
      // prune in one go instead of shifting on every file
      if (l.copied.entries.length > LOG_CAP + 512) {
        const drop = l.copied.entries.length - LOG_CAP
        l.copied.entries.splice(0, drop)
        l.copied.dropped += drop
      }
      return
    }
    const bucket = entry.state === 'skipped' ? l.skipped : l.failed
    bucket.total++
    if (bucket.entries.length < LOG_CAP) bucket.entries.push(entry)
  }
  const undoPush = (label: string, pairs: [string, string][], inverse: UndoRec['inverse'] = 'rename') => {
    undoStack.push({ label, pairs, inverse })
    if (undoStack.length > 20) undoStack.shift()
    // new work invalidates a redo: it belongs to a tree that no longer exists
    redoStack.length = 0
  }

  /** The inverse of one record; shared by undo and redo, which only differ in direction. */
  async function applyInverse(rec: UndoRec): Promise<number> {
    let done = 0
    for (const [from, to] of [...rec.pairs].reverse()) {
      try {
        if (rec.inverse === 'rmdir') {
          if (isRemotePath(from)) await requireRemote().remove(from)
          else await fs.rmdir(from)
        } else if (rec.inverse === 'unlink') {
          if (isRemotePath(from)) await requireRemote().remove(from)
          else await fs.unlink(from)
        } else {
          await moveAny(to, from)
        }
        done++
      } catch {
        // keep going: one unrestorable item must not block the rest
      }
    }
    return done
  }

  function start(kind: JobKind, sources: string[], dest: string, opts: JobOpts = {}): Job {
    const job: Job = {
      id: 'j' + ++seq,
      kind,
      // named from the start, so a queued row in the strip is not a bare “…”
      label: sources.length === 1 ? baseOf(sources[0]) : `${sources.length} مورد`,
      dest,
      state: 'queued',
      bytes: 0,
      done: 0,
      files: 0,
      filesDone: 0,
      speed: 0,
      current: '',
      errors: [],
      skipped: 0,
      overwrites: 0,
      conflict: 'keep',
      hold: opts.hold === true
    }
    const ctl: Ctl = {
      paused: false,
      cancelled: false,
      limitBps: opts.limitBps ?? 0,
      verify: opts.verify === true
    }
    jobs.set(job.id, job)
    ctls.set(job.id, ctl)
    push(job, true)

    const policy = conflictOf(opts)
    job.conflict = policy

    chained = chained.then(async () => {
      // a held job waits here, not inside a file loop: nothing is touched until the queue is released
      while (job.hold && !ctl.cancelled) await sleep(100)
      if (ctl.cancelled) {
        job.state = 'cancelled'
        push(job, true)
        return
      }
      job.state = 'running'
      push(job, true)

      const pairs: { src: string; target: string; bytes: number; files: number }[] = []
      try {
        const remoteDest = isRemotePath(dest)
        if (remoteDest) {
          const target = await requireRemote().stat(dest)
          if (!target?.dir) throw new Error('the destination is not a remote folder')
        } else if (!path.isAbsolute(dest)) {
          throw new Error('no destination')
        }
        for (const s of sources) {
          const natural = joinAny(dest, baseOf(s))
          // keep both is the one policy that never needs to look: freeName answers for a free name too
          let target = policy === 'keep' ? await freeNameAny(natural) : natural
          if (policy !== 'keep') {
            const there = await statAny(natural)
            if (there) {
              if (policy === 'skip') {
                job.skipped++
                record(job, { path: s, state: 'skipped', note: 'exists' })
                continue
              }
              if (policy === 'newer') {
                const here = await statAny(s)
                if (here && there.mtime >= here.mtime) {
                  job.skipped++
                  record(job, { path: s, state: 'skipped', note: 'newer' })
                  continue
                }
              }
              // overwrite (or newer with an older destination): this run replaces it on purpose
            }
          }
          const m = await measureAny(s)
          pairs.push({ src: s, target, bytes: m.bytes, files: m.files })
          job.bytes += m.bytes
          job.files += m.files
        }
      } catch (e: any) {
        job.state = 'error'
        job.errors.push(String(e?.message ?? e))
        push(job, true)
        return
      }
      push(job, true)

      let lastBytes = 0
      let lastAt = Date.now()
      const timer = setInterval(() => {
        const now = Date.now()
        job.speed = Math.round((job.done - lastBytes) / Math.max(0.2, (now - lastAt) / 1000))
        lastBytes = job.done
        lastAt = now
        push(job)
      }, 500)

      const movedPairs: [string, string][] = []
      try {
        for (const pair of pairs) {
          const { src, target } = pair
          if (ctl.cancelled) break
          job.current = baseOf(src)
          // throttled on purpose: one forced emit per source is 1800 IPC messages and 1800 App
          // renders per second for a multi-selection, and the window stops answering
          push(job)
          try {
            // A move inside one filesystem is a rename: not a byte is read, so it costs only the
            // measurement walk above. A taken name (policies that replace) or another filesystem
            // (EXDEV) still goes through the copy route, which reports overwrites and merges folders.
            let renamed = false
            if (kind === 'move' && !isRemotePath(src) && !isRemotePath(target)) {
              if (!(await fs.lstat(target).catch(() => null))) {
                renamed = await fs.rename(src, target).then(
                  () => true,
                  () => false
                )
              }
            }
            if (renamed) {
              job.done += pair.bytes
              job.filesDone += pair.files
              record(job, { path: src, state: 'copied', size: pair.bytes })
              movedPairs.push([src, target])
              continue
            }
            await transferTree(
              src,
              target,
              ctl,
              (n) => {
                job.done += n
                push(job)
              },
              (file) => {
                job.filesDone++
                if (file) {
                  if (file.overwrote) job.overwrites++
                  record(job, {
                    path: file.path,
                    state: 'copied',
                    size: file.size,
                    overwrote: file.overwrote
                  })
                }
                push(job)
              },
              // overwrite and newer may replace an existing file, so the copy reports it
              policy === 'overwrite' || policy === 'newer'
            )
            if (kind === 'move') {
              await removeAny(src)
              movedPairs.push([src, target])
            }
          } catch (e: any) {
            if (ctl.cancelled) break
            const note = String(e?.message ?? e)
            job.errors.push(`${baseOf(src)}: ${note}`)
            record(job, { path: src, state: 'failed', note })
          }
        }
        if (movedPairs.length) undoPush(`انتقال ${movedPairs.length} مورد`, movedPairs)
        job.state = ctl.cancelled ? 'cancelled' : job.errors.length ? 'error' : 'done'
      } catch (e: any) {
        job.state = 'error'
        job.errors.push(String(e?.message ?? e))
      } finally {
        clearInterval(timer)
        job.speed = 0
        push(job, true)
      }
    })
    return clone(job)
  }

  function remove(
    paths: string[],
    opts: RemoveOpts = {}
  ): { job: Job; result: Promise<Result> } {
    const permanent = opts.permanent !== false
    // the same guard every store gets: no relative paths, no empty strings
    const list = paths.filter((p) => typeof p === 'string' && (isRemotePath(p) || path.isAbsolute(p)))
    const job: Job = {
      id: 'j' + ++seq,
      kind: 'delete',
      label: list.length === 1 ? baseOf(list[0]) : `${list.length} مورد`,
      dest: '',
      state: 'queued',
      bytes: 0,
      done: 0,
      files: 0,
      filesDone: 0,
      speed: 0,
      current: '',
      errors: [],
      skipped: 0,
      overwrites: 0,
      conflict: 'keep',
      permanent
    }
    const ctl: Ctl = { paused: false, cancelled: false }
    jobs.set(job.id, job)
    ctls.set(job.id, ctl)
    push(job, true)

    let finished = 0
    let finish!: (r: Result) => void
    const result = new Promise<Result>((r) => (finish = r))

    chained = chained.then(async () => {
      // same gate as a transfer: a queued delete that was held must not run behind the user's back
      while (job.hold && !ctl.cancelled) await sleep(100)
      if (ctl.cancelled) {
        job.state = 'cancelled'
        push(job, true)
        finish({ done: 0, errors: [] })
        return
      }
      job.state = 'running'
      push(job, true)

      // a percentage needs a total first; for a trashed folder this walk is also the only
      // per-file figure the OS call will ever reveal
      const measured: { bytes: number; files: number }[] = []
      for (const p of list) {
        const m = await measureAny(p).catch(() => ({ bytes: 0, files: 0 }))
        measured.push(m)
        job.bytes += m.bytes
        job.files += m.files
      }
      push(job, true)

      let lastBytes = 0
      let lastAt = Date.now()
      const timer = setInterval(() => {
        const now = Date.now()
        job.speed = Math.round((job.done - lastBytes) / Math.max(0.2, (now - lastAt) / 1000))
        lastBytes = job.done
        lastAt = now
        push(job)
      }, 500)

      try {
        for (let i = 0; i < list.length; i++) {
          const p = list[i]
          if (ctl.cancelled) break
          job.current = baseOf(p)
          // same as a transfer: a forced emit per item floods the renderer during a bulk delete
          push(job)
          try {
            if (isRemotePath(p)) {
              // a remote store has no recycle bin: this call is permanent whatever the flag says
              await requireRemote().remove(p)
            } else if (!permanent) {
              if (!opts.trash) throw new Error('the trash is not available in this window')
              await opts.trash(p)
            } else {
              await removePermanent(p, {
                onFile: (file, size) => {
                  job.filesDone++
                  record(job, { path: file, state: 'removed', size })
                  push(job)
                },
                onBytes: (n) => {
                  job.done += n
                  push(job)
                },
                cancelled: () => ctl.cancelled,
                waitIfPaused: async () => {
                  while (ctl.paused && !ctl.cancelled) await sleep(100)
                }
              })
              finished++
              // the per-file lines came from the walk above; the item itself needs no extra line
              continue
            }
            // one opaque OS call: credit the whole measured item at once
            job.filesDone += measured[i].files
            job.done += measured[i].bytes
            record(job, { path: p, state: 'removed', size: measured[i].bytes })
            finished++
          } catch (e: any) {
            if (ctl.cancelled) break
            const note = String(e?.message ?? e)
            job.errors.push(`${baseOf(p)}: ${note}`)
            record(job, { path: p, state: 'failed', note })
          }
        }
        job.state = ctl.cancelled ? 'cancelled' : job.errors.length ? 'error' : 'done'
        if (job.state === 'done') job.done = job.bytes
      } catch (e: any) {
        job.state = 'error'
        job.errors.push(String(e?.message ?? e))
      } finally {
        clearInterval(timer)
        job.speed = 0
        push(job, true)
        finish({ done: finished, errors: [...job.errors] })
      }
    })
    return { job: clone(job), result }
  }

  function setPause(id: string, paused: boolean) {
    const ctl = ctls.get(id)
    const job = jobs.get(id)
    if (!ctl || !job) return
    // a job that has not started has nothing to pause: it holds its place in the queue instead
    if (job.state === 'queued') {
      job.hold = paused
      push(job, true)
      return
    }
    if (job.state !== 'running' && job.state !== 'paused') return
    ctl.paused = paused
    job.state = paused ? 'paused' : 'running'
    push(job, true)
  }

  /** Release or hold what is still waiting; the running job is untouched either way. */
  function holdQueued(ids: string[] | null, on: boolean) {
    for (const job of jobs.values()) {
      if (job.state !== 'queued') continue
      if (ids && !ids.includes(job.id)) continue
      job.hold = on
      push(job, true)
    }
  }

  return {
    start,
    remove,
    pause: (id) => setPause(id, true),
    resume: (id) => setPause(id, false),
    hold: holdQueued,
    cancel: (id) => {
      const ctl = ctls.get(id)
      if (!ctl) return
      ctl.cancelled = true
      // a job that never started leaves the queue now; a running one stops at the next chunk
      const job = jobs.get(id)
      if (job && job.state === 'queued') {
        job.state = 'cancelled'
        job.hold = false
        push(job, true)
      }
    },
    list: () => [...jobs.values()].map(clone),
    files: (id) => {
      const l = logs.get(id)
      if (!l) return null
      return {
        copied: { entries: [...l.copied.entries], total: l.copied.total, dropped: l.copied.dropped },
        skipped: { entries: [...l.skipped.entries], total: l.skipped.total },
        failed: { entries: [...l.failed.entries], total: l.failed.total }
      }
    },
    clear: () => {
      // finished only: a queued job is still in the chain, so dropping it would hide a run that happens
      for (const [id, j] of jobs)
        if (j.state !== 'running' && j.state !== 'paused' && j.state !== 'queued') {
          jobs.delete(id)
          logs.delete(id)
        }
    },
    renameMany: async (pairs) => {
      const errors: string[] = []
      const donePairs: [string, string][] = []
      for (const { from, to } of pairs) {
        try {
          const aRemote = isRemotePath(from)
          const bRemote = isRemotePath(to)
          if (aRemote !== bRemote) throw new Error('a rename cannot cross local and remote')
          if (aRemote) {
            await requireRemote().rename(from, to)
          } else {
            if (!path.isAbsolute(from) || !path.isAbsolute(to)) throw new Error('not an absolute path')
            await fs.rename(from, to)
          }
          donePairs.push([from, to])
        } catch (e: any) {
          errors.push(`${baseOf(from)}: ${e?.message ?? String(e)}`)
        }
      }
      if (donePairs.length) undoPush(`${donePairs.length} تغییر نام`, donePairs)
      return { done: donePairs.length, errors }
    },
    makeDir: async (dir, name) => {
      try {
        const remoteDir = isRemotePath(dir)
        if (!remoteDir && !path.isAbsolute(dir)) throw new Error('not an absolute path')
        const target = joinAny(dir, name)
        if (remoteDir) await requireRemote().mkdir(target)
        else await fs.mkdir(target)
        undoPush(`پوشهٔ ${name}`, [[target, target]], 'rmdir')
        return { done: 1, errors: [] }
      } catch (e: any) {
        return { done: 0, errors: [`${name}: ${e?.message ?? String(e)}`] }
      }
    },
    createFile: async (dir, name, content = '') => {
      try {
        const remoteDirPath = isRemotePath(dir)
        if (!remoteDirPath && !path.isAbsolute(dir)) throw new Error('not an absolute path')
        const target = joinAny(dir, name)
        const data =
          typeof content === 'string' && content.startsWith('base64:')
            ? Buffer.from(content.slice(7), 'base64')
            : content
        if (remoteDirPath) {
          const rfs = requireRemote()
          if (await rfs.exists(target)) throw new Error('این نام از قبل وجود دارد')
          await rfs.writeBuffer(target, Buffer.isBuffer(data) ? data : Buffer.from(data))
        } else {
          await fs.writeFile(target, data, { flag: 'wx' })
        }
        undoPush(`فایل ${name}`, [[target, target]], 'unlink')
        return { done: 1, errors: [] }
      } catch (e: any) {
        const msg =
          e?.code === 'EEXIST' || /وجود دارد/.test(String(e?.message))
            ? 'این نام از قبل وجود دارد'
            : (e?.message ?? String(e))
        return { done: 0, errors: [`${name}: ${msg}`] }
      }
    },
    undo: async () => {
      const rec = undoStack.pop()
      if (!rec) return { done: 0, label: '' }
      const done = await applyInverse(rec)
      // only a move/rename can be redone: an undone creation would come back as an empty
      // file or folder, which is data loss dressed as an undo
      if (rec.inverse === 'rename') {
        redoStack.push({ ...rec, pairs: rec.pairs.map(([a, b]) => [b, a]) })
        if (redoStack.length > 20) redoStack.shift()
      }
      return { done, label: rec.label }
    },
    undoDepth: () => undoStack.length,
    redo: async () => {
      const rec = redoStack.pop()
      if (!rec) return { done: 0, label: '' }
      const done = await applyInverse(rec)
      undoStack.push({ ...rec, pairs: rec.pairs.map(([a, b]) => [b, a]) })
      if (undoStack.length > 20) undoStack.shift()
      return { done, label: rec.label }
    },
    redoDepth: () => redoStack.length
  }
}
