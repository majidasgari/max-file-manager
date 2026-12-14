/**
 * Extracting a single archive member for viewing.
 *
 * The pane browses an archive through a virtual listing, so its members have no path of their own.
 * «Open» on one therefore means: unpack that member alone into a cache folder and hand the real
 * file to the normal viewer. The cache key covers the archive mtime/size, so a changed archive or a
 * different member never shows a stale file.
 */
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { archiveKind, extract, isSevenKind } from './archives.ts'
import { extractSeven } from './seven.ts'
import { safeArchiveName } from './zip-archive.ts'

export type ExtractedMember = { path: string } | { error: string }

/** A day of viewed members is plenty; the OS temp folder is not a library. */
const MAX_AGE_MS = 24 * 60 * 60 * 1000

let pruned = false

async function prune(root: string): Promise<void> {
  if (pruned) return
  pruned = true
  const now = Date.now()
  const names = await fs.readdir(root).catch(() => [] as string[])
  await Promise.all(
    names.map(async (name) => {
      const p = path.join(root, name)
      const st = await fs.stat(p).catch(() => null)
      if (!st || now - st.mtimeMs <= MAX_AGE_MS) return
      await fs.rm(p, { recursive: true, force: true }).catch(() => undefined)
    })
  )
}

/** A double-click can fire twice; one extraction per target at a time. */
const inflight = new Map<string, Promise<ExtractedMember>>()

const run = async (
  archive: string,
  inner: string,
  root: string,
  dir: string,
  target: string,
  password?: string
): Promise<ExtractedMember> => {
  await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)
  await fs.mkdir(dir, { recursive: true })
  await prune(root)
  const r = await extract({
    archive,
    dest: dir,
    names: [inner],
    conflict: 'overwrite',
    symlinks: false,
    password
  })
  if (r.errors.length) return { error: r.errors[0] }
  const got = await fs.stat(target).catch(() => null)
  if (!got?.isFile()) return { error: 'استخراج این فایل از آرشیو ناموفق بود' }
  return { path: target }
}

export async function extractMemberForView(
  archive: string,
  rawName: string,
  root: string,
  password?: string
): Promise<ExtractedMember> {
  const inner = safeArchiveName(rawName)
  if (!inner) return { error: 'نام عضو آرشیو نامعتبر است' }
  const st = await fs.stat(archive).catch(() => null)
  if (!st?.isFile()) return { error: 'آرشیو پیدا نشد' }
  const key = createHash('sha1')
    .update(`${archive}\0${st.mtimeMs}\0${st.size}\0${inner}`)
    .digest('hex')
    .slice(0, 24)
  const dir = path.join(root, key)
  const target = path.resolve(dir, inner)
  const inside = path.relative(dir, target)
  if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) {
    return { error: 'نام عضو آرشیو نامعتبر است' }
  }
  const cached = await fs.stat(target).catch(() => null)
  if (cached?.isFile()) return { path: target }

  // 7z / RAR / ISO: 7-Zip unpacks just this member into the same cache folder the zip path uses
  const kind = archiveKind(archive)
  if (isSevenKind(kind)) {
    try {
      await extractSeven(archive, dir, inner)
      const got = await fs.stat(target).catch(() => null)
      return got?.isFile()
        ? { path: target }
        : { error: 'عضو استخراج نشد — ممکن است رمزدار باشد یا 7-Zip نصب نباشد' }
    } catch (e: any) {
      return { error: String(e?.message ?? e) }
    }
  }

  const running = inflight.get(target)
  if (running) return running
  const job = run(archive, inner, root, dir, target, password)
  inflight.set(target, job)
  try {
    return await job
  } finally {
    inflight.delete(target)
  }
}
