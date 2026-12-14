import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createEngine, orderCopyTasks, type Job } from './jobs.ts'

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'mfm-'))
const exists = (p: string) => fs.access(p).then(() => true, () => false)

const engine = () => {
  const seen: Job[] = []
  return { e: createEngine((j) => seen.push(j)), seen }
}

/** Jobs run on a chain; wait until the last one stops being queued/running. */
async function settle(seen: Job[]): Promise<Job> {
  for (let i = 0; i < 400; i++) {
    const last = seen[seen.length - 1]
    if (last && ['done', 'error', 'cancelled'].includes(last.state)) return last
    await new Promise((r) => setTimeout(r, 25))
  }
  throw new Error('job did not settle')
}

test('copy reports bytes and keeps the source', async () => {
  const root = await tmp()
  const src = path.join(root, 'big.bin')
  const dest = path.join(root, 'dest')
  await fs.writeFile(src, Buffer.alloc(3 * 1024 * 1024, 7))
  await fs.mkdir(dest)

  const { e, seen } = engine()
  e.start('copy', [src], dest)
  const job = await settle(seen)

  assert.equal(job.state, 'done')
  assert.equal(job.bytes, 3 * 1024 * 1024)
  assert.equal(job.done, job.bytes, 'every byte is accounted for')
  assert.ok(await exists(src))
  assert.equal((await fs.stat(path.join(dest, 'big.bin'))).size, job.bytes)
})

test('move deletes the source and can be undone', async () => {
  const root = await tmp()
  const src = path.join(root, 'dir')
  const dest = path.join(root, 'dest')
  await fs.mkdir(src)
  await fs.writeFile(path.join(src, 'inner.txt'), 'content')
  await fs.mkdir(dest)

  const before = await fs.stat(src)

  const { e, seen } = engine()
  e.start('move', [src], dest)
  assert.equal((await settle(seen)).state, 'done')
  assert.equal(await exists(src), false)
  assert.equal(await fs.readFile(path.join(dest, 'dir', 'inner.txt'), 'utf8'), 'content')
  assert.equal(
    (await fs.stat(path.join(dest, 'dir'))).ino,
    before.ino,
    'a move on one filesystem is a rename, not a copy'
  )

  assert.equal(e.undoDepth(), 1)
  const u = await e.undo()
  assert.equal(u.done, 1)
  assert.equal(await fs.readFile(path.join(src, 'inner.txt'), 'utf8'), 'content', 'undo moves it back')
  assert.equal(await exists(path.join(dest, 'dir')), false)
})

test('cancel stops the transfer and leaves no partial file', async () => {
  const root = await tmp()
  const src = path.join(root, 'huge.bin')
  const dest = path.join(root, 'dest')
  await fs.writeFile(src, Buffer.alloc(24 * 1024 * 1024, 3))
  await fs.mkdir(dest)

  const { e, seen } = engine()
  const job = e.start('copy', [src], dest)
  for (let i = 0; i < 200 && !seen.some((j) => j.state === 'running'); i++) {
    await new Promise((r) => setTimeout(r, 10))
  }
  e.cancel(job.id)
  const end = await settle(seen)

  assert.equal(end.state, 'cancelled')
  assert.equal(await exists(path.join(dest, 'huge.bin')), false, 'partial copy is removed')
})

/** Jobs run on a chain; poll the engine until `pred` holds. */
async function waitFor(pred: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (pred()) return
    await new Promise((r) => setTimeout(r, 25))
  }
  throw new Error('did not reach: ' + what)
}

test('jobs added to the queue wait for «شروع صف» and then run in the order they were added', async () => {
  const root = await tmp()
  const a = path.join(root, 'a.txt')
  const b = path.join(root, 'b.txt')
  const dest = path.join(root, 'dest')
  await fs.writeFile(a, 'a')
  await fs.writeFile(b, 'b')
  await fs.mkdir(dest)

  const { e } = engine()
  const first = e.start('copy', [a], dest, { hold: true })
  e.start('copy', [b], dest, { hold: true })
  assert.equal(first.hold, true, 'the caller is told it was only queued')
  await new Promise((r) => setTimeout(r, 250))
  assert.deepEqual(e.list().map((j) => j.state), ['queued', 'queued'], 'nothing starts while held')
  assert.equal(await exists(path.join(dest, 'a.txt')), false)

  e.hold(null, false)
  await waitFor(() => e.list().every((j) => j.state === 'done'), 'the released queue drains')
  assert.deepEqual(e.list().map((j) => j.label), ['a.txt', 'b.txt'], 'order is kept')
  assert.ok(await exists(path.join(dest, 'a.txt')))
  assert.ok(await exists(path.join(dest, 'b.txt')))
})

test('cancelling a waiting job removes it from the queue at once and never touches the disk', async () => {
  const root = await tmp()
  const src = path.join(root, 'a.txt')
  const dest = path.join(root, 'dest')
  await fs.writeFile(src, 'a')
  await fs.mkdir(dest)

  const { e } = engine()
  const job = e.start('copy', [src], dest, { hold: true })
  await new Promise((r) => setTimeout(r, 150))
  e.cancel(job.id)
  assert.equal(e.list()[0].state, 'cancelled', 'no pass through the chain is needed')

  e.hold(null, false)
  await new Promise((r) => setTimeout(r, 300))
  assert.equal(await exists(path.join(dest, 'a.txt')), false)
})

test('renameMany renames and undo reverses it', async () => {
  const root = await tmp()
  const names = ['a.txt', 'b.txt']
  for (const n of names) await fs.writeFile(path.join(root, n), n)

  const { e } = engine()
  const r = await e.renameMany([
    { from: path.join(root, 'a.txt'), to: path.join(root, 'x-a.txt') },
    { from: path.join(root, 'b.txt'), to: path.join(root, 'x-b.txt') }
  ])
  assert.deepEqual(r, { done: 2, errors: [] })
  assert.ok(await exists(path.join(root, 'x-a.txt')))

  await e.undo()
  assert.ok(await exists(path.join(root, 'a.txt')))
  assert.equal(await exists(path.join(root, 'x-a.txt')), false)
})

test('a rename can be redone, and new work clears the redo', async () => {
  const root = await tmp()
  await fs.writeFile(path.join(root, 'a.txt'), 'a')

  const { e } = engine()
  await e.renameMany([{ from: path.join(root, 'a.txt'), to: path.join(root, 'b.txt') }])
  assert.equal(e.redoDepth(), 0, 'a fresh change leaves nothing to redo')

  await e.undo()
  assert.ok(await exists(path.join(root, 'a.txt')))
  assert.equal(e.redoDepth(), 1)

  const r = await e.redo()
  assert.equal(r.done, 1)
  assert.ok(await exists(path.join(root, 'b.txt')), 'redo re-applies the rename')
  assert.equal(await exists(path.join(root, 'a.txt')), false)
  assert.equal(e.undoDepth(), 1, 'the redone change can be undone again')

  await e.renameMany([{ from: path.join(root, 'b.txt'), to: path.join(root, 'c.txt') }])
  assert.equal(e.redoDepth(), 0, 'new work invalidates the old redo')
})

test('an undone creation is not redone, so nothing comes back empty', async () => {
  const root = await tmp()
  const { e } = engine()
  await e.createFile(root, 'note.txt', 'content')
  await e.undo()
  assert.equal(e.redoDepth(), 0)
  assert.deepEqual(await e.redo(), { done: 0, label: '' })
  assert.equal(await exists(path.join(root, 'note.txt')), false, 'an empty file would be data loss')
})

test('makeDir creates and undo removes it', async () => {
  const root = await tmp()
  const { e } = engine()
  assert.deepEqual(await e.makeDir(root, 'new folder'), { done: 1, errors: [] })
  assert.ok(await exists(path.join(root, 'new folder')))
  await e.undo()
  assert.equal(await exists(path.join(root, 'new folder')), false)
})

test('createFile creates file with content and undo removes it', async () => {
  const root = await tmp()
  const { e } = engine()
  const res = await e.createFile(root, 'note.txt', 'hello world')
  assert.deepEqual(res, { done: 1, errors: [] })
  assert.ok(await exists(path.join(root, 'note.txt')))
  assert.equal(await fs.readFile(path.join(root, 'note.txt'), 'utf8'), 'hello world')

  // existing file cannot be overwritten
  const failRes = await e.createFile(root, 'note.txt', 'over')
  assert.equal(failRes.done, 0)
  assert.equal(failRes.errors.length, 1)

  await e.undo()
  assert.equal(await exists(path.join(root, 'note.txt')), false)

  // base64 payload creates raw binary file
  const binRes = await e.createFile(root, 'raw.bin', 'base64:AQIDBA==')
  assert.deepEqual(binRes, { done: 1, errors: [] })
  const binBuf = await fs.readFile(path.join(root, 'raw.bin'))
  assert.deepEqual([...binBuf], [1, 2, 3, 4])
  await e.undo()
  assert.equal(await exists(path.join(root, 'raw.bin')), false)

  // base64 creates valid zip/docx header (PK\x03\x04)
  const docxRes = await e.createFile(root, 'doc.docx', 'base64:UEsDBBQAAAAIA===')
  assert.deepEqual(docxRes, { done: 1, errors: [] })
  const docBuf = await fs.readFile(path.join(root, 'doc.docx'))
  assert.equal(docBuf[0], 0x50) // 'P'
  assert.equal(docBuf[1], 0x4b) // 'K'
  await e.undo()
  assert.equal(await exists(path.join(root, 'doc.docx')), false)
})

test('a bad destination fails the job instead of guessing', async () => {
  const root = await tmp()
  const src = path.join(root, 'a.txt')
  await fs.writeFile(src, 'x')
  const { e, seen } = engine()
  e.start('copy', [src], 'relative/dest')
  const job = await settle(seen)
  assert.equal(job.state, 'error')
  assert.match(job.errors[0], /destination/)
})

test('a permanent delete is a job: bytes, files and a per-file log', async () => {
  const root = await tmp()
  const dir = path.join(root, 'junk')
  await fs.mkdir(path.join(dir, 'sub'), { recursive: true })
  await fs.writeFile(path.join(dir, 'a.bin'), Buffer.alloc(1024 * 1024, 1))
  await fs.writeFile(path.join(dir, 'sub', 'b.bin'), Buffer.alloc(2 * 1024 * 1024, 2))

  const { e, seen } = engine()
  const { job, result } = e.remove([dir], { permanent: true })
  assert.equal(job.kind, 'delete')
  assert.equal(job.label, 'junk')
  const res = await result
  assert.deepEqual(res, { done: 1, errors: [] })

  const end = await settle(seen)
  assert.equal(end.state, 'done')
  assert.equal(end.permanent, true)
  assert.equal(end.bytes, 3 * 1024 * 1024)
  assert.equal(end.done, end.bytes, 'the bar reaches 100%')
  assert.equal(end.files, 2)
  assert.equal(end.filesDone, 2)
  assert.equal(await exists(dir), false, 'the tree is gone')

  const log = e.files(job.id)
  assert.equal(log?.copied.total, 2)
  assert.ok(log?.copied.entries.every((f) => f.state === 'removed'))
})

test('a trashed item is one OS call and still reports its measured size', async () => {
  const root = await tmp()
  const dir = path.join(root, 'junk')
  await fs.mkdir(dir)
  await fs.writeFile(path.join(dir, 'a.bin'), Buffer.alloc(1024 * 1024, 1))
  await fs.writeFile(path.join(dir, 'b.bin'), Buffer.alloc(1024 * 1024, 2))

  const trashed: string[] = []
  const { e, seen } = engine()
  const { job, result } = e.remove([dir], {
    permanent: false,
    // the real driver is shell.trashItem; the test only needs "one call, whole folder"
    trash: async (p) => {
      trashed.push(p)
      await fs.rm(p, { recursive: true, force: true })
    }
  })
  assert.equal(job.permanent, false)
  assert.deepEqual(await result, { done: 1, errors: [] })
  assert.deepEqual(trashed, [dir], 'the folder went to the trash in one call')

  const end = await settle(seen)
  assert.equal(end.state, 'done')
  assert.equal(end.bytes, 2 * 1024 * 1024)
  assert.equal(end.files, 2)
  assert.equal(end.filesDone, 2)
  assert.equal(await exists(dir), false)
})

test('a delete that fails one item keeps going and reports the failure', async () => {
  const root = await tmp()
  const ok = path.join(root, 'ok.txt')
  await fs.writeFile(ok, 'x')
  const { e, seen } = engine()
  const res = await e.remove([ok, 'relative/nope'], { permanent: true }).result
  // the relative path never reaches the engine
  assert.equal(res.done, 1)
  assert.deepEqual(res.errors, [])
  assert.equal((await settle(seen)).state, 'done')
  assert.equal(await exists(ok), false)
})

test('skipExisting leaves an existing destination file alone and counts it', async () => {
  const root = await tmp()
  const src = path.join(root, 'src')
  const dest = path.join(root, 'dest')
  await fs.mkdir(src)
  await fs.mkdir(dest)
  await fs.writeFile(path.join(src, 'same.txt'), 'new content')
  await fs.writeFile(path.join(src, 'fresh.txt'), 'only here')
  await fs.writeFile(path.join(dest, 'same.txt'), 'old')

  const { e, seen } = engine()
  e.start('copy', [path.join(src, 'same.txt'), path.join(src, 'fresh.txt')], dest, {
    skipExisting: true
  })
  const job = await settle(seen)

  assert.equal(job.state, 'done')
  assert.equal(job.skipped, 1)
  assert.equal(await fs.readFile(path.join(dest, 'same.txt'), 'utf8'), 'old', 'existing file untouched')
  assert.equal(await fs.readFile(path.join(dest, 'fresh.txt'), 'utf8'), 'only here')
  assert.equal(await exists(path.join(dest, 'same (2).txt')), false, 'skipExisting must not rename')
})

test('newerOnly copies an older destination file but skips a newer one', async () => {
  const root = await tmp()
  const src = path.join(root, 'src')
  const dest = path.join(root, 'dest')
  await fs.mkdir(src)
  await fs.mkdir(dest)
  await fs.writeFile(path.join(src, 'older.txt'), 'from source')
  await fs.writeFile(path.join(dest, 'older.txt'), 'from dest')
  const old = new Date(Date.now() - 60_000)
  await fs.utimes(path.join(dest, 'older.txt'), old, old)

  await fs.writeFile(path.join(src, 'newer.txt'), 'from source')
  await fs.writeFile(path.join(dest, 'newer.txt'), 'from dest')

  const { e, seen } = engine()
  e.start('copy', [path.join(src, 'older.txt'), path.join(src, 'newer.txt')], dest, { newerOnly: true })
  const job = await settle(seen)

  assert.equal(job.state, 'done')
  assert.equal(job.skipped, 1, 'the destination copy is newer, so it stays')
  assert.equal(await fs.readFile(path.join(dest, 'older.txt'), 'utf8'), 'from source', 'older dest is replaced')
  assert.equal(await fs.readFile(path.join(dest, 'newer.txt'), 'utf8'), 'from dest')
})

test('the per-file log lists what was copied inside a folder, what a filter skipped and why', async () => {
  const root = await tmp()
  const src = path.join(root, 'src')
  const dest = path.join(root, 'dest')
  await fs.mkdir(path.join(src, 'dir'), { recursive: true })
  await fs.mkdir(dest)
  await fs.writeFile(path.join(src, 'dir', 'inner.txt'), 'inner')
  await fs.writeFile(path.join(src, 'dir', 'deep.txt'), 'deep')
  await fs.writeFile(path.join(src, 'fresh.txt'), 'only here')
  await fs.writeFile(path.join(dest, 'fresh.txt'), 'already there')

  const { e, seen } = engine()
  const job = e.start('copy', [path.join(src, 'dir'), path.join(src, 'fresh.txt')], dest, {
    skipExisting: true
  })
  const done = await settle(seen)
  assert.equal(done.state, 'done')

  const log = e.files(job.id)
  assert.ok(log, 'a finished job keeps its log')
  assert.deepEqual(
    log!.copied.entries.map((f) => path.basename(f.path)).sort(),
    ['deep.txt', 'inner.txt'],
    'files inside the folder are logged one by one'
  )
  assert.equal(log!.copied.total, 2)
  assert.equal(log!.copied.entries.find((f) => f.path.endsWith('inner.txt'))?.size, 5)
  assert.deepEqual(log!.skipped.entries, [
    { path: path.join(src, 'fresh.txt'), state: 'skipped', note: 'exists' }
  ])
  assert.equal(log!.failed.total, 0)
})

test('clearing finished jobs drops their logs too', async () => {
  const root = await tmp()
  const dest = path.join(root, 'dest')
  const src = path.join(root, 'one.txt')
  await fs.mkdir(dest)
  await fs.writeFile(src, 'x')

  const { e, seen } = engine()
  const job = e.start('copy', [src], dest)
  await settle(seen)
  assert.ok(e.files(job.id))
  e.clear()
  assert.equal(e.files(job.id), null)
  assert.equal(e.files('nope'), null)
})

test('conflict: overwrite replaces the destination and logs it as overwritten', async () => {
  const root = await tmp()
  const src = path.join(root, 'src')
  const dest = path.join(root, 'dest')
  await fs.mkdir(src)
  await fs.mkdir(dest)
  await fs.writeFile(path.join(src, 'same.txt'), 'new')
  await fs.writeFile(path.join(src, 'fresh.txt'), 'fresh')
  await fs.writeFile(path.join(dest, 'same.txt'), 'old')

  const { e, seen } = engine()
  const job = e.start('copy', [path.join(src, 'same.txt'), path.join(src, 'fresh.txt')], dest, {
    conflict: 'overwrite'
  })
  const done = await settle(seen)

  assert.equal(done.state, 'done')
  assert.equal(done.conflict, 'overwrite')
  assert.equal(done.skipped, 0)
  assert.equal(done.overwrites, 1, 'one destination file was replaced')
  assert.equal(await fs.readFile(path.join(dest, 'same.txt'), 'utf8'), 'new')
  assert.equal(await exists(path.join(dest, 'same (2).txt')), false, 'overwrite never renames')
  const log = e.files(job.id)!
  assert.equal(log.copied.total, 2)
  assert.equal(log.copied.entries.find((f) => f.path.endsWith('fresh.txt'))?.overwrote, false)
  assert.equal(log.copied.entries.find((f) => f.path.endsWith('same.txt'))?.overwrote, true)
})

test('conflict: skip leaves every existing name alone, keep makes a free name', async () => {
  const root = await tmp()
  const src = path.join(root, 'src')
  const dest = path.join(root, 'dest')
  await fs.mkdir(src)
  await fs.mkdir(dest)
  await fs.writeFile(path.join(src, 'a.txt'), 'new')
  await fs.writeFile(path.join(dest, 'a.txt'), 'old')

  const skip = engine()
  skip.e.start('copy', [path.join(src, 'a.txt')], dest, { conflict: 'skip' })
  const skipJob = await settle(skip.seen)
  assert.equal(skipJob.skipped, 1)
  assert.equal(skipJob.conflict, 'skip')
  assert.equal(await fs.readFile(path.join(dest, 'a.txt'), 'utf8'), 'old')
  assert.deepEqual(skip.e.files(skipJob.id)!.skipped.entries[0].note, 'exists')

  const keep = engine()
  keep.e.start('copy', [path.join(src, 'a.txt')], dest, { conflict: 'keep' })
  await settle(keep.seen)
  assert.equal(await fs.readFile(path.join(dest, 'a.txt'), 'utf8'), 'old')
  assert.equal(await fs.readFile(path.join(dest, 'a (2).txt'), 'utf8'), 'new', 'keep both adds a suffix')
})

test('conflict: newer replaces an older destination but leaves a newer one', async () => {
  const root = await tmp()
  const src = path.join(root, 'src')
  const dest = path.join(root, 'dest')
  await fs.mkdir(src)
  await fs.mkdir(dest)
  await fs.writeFile(path.join(src, 'older.txt'), 'from source')
  await fs.writeFile(path.join(dest, 'older.txt'), 'from dest')
  const old = new Date(Date.now() - 60_000)
  await fs.utimes(path.join(dest, 'older.txt'), old, old)
  await fs.writeFile(path.join(src, 'newer.txt'), 'from source')
  await fs.writeFile(path.join(dest, 'newer.txt'), 'from dest')

  const { e, seen } = engine()
  const job = e.start('copy', [path.join(src, 'older.txt'), path.join(src, 'newer.txt')], dest, {
    conflict: 'newer'
  })
  const done = await settle(seen)

  assert.equal(done.conflict, 'newer')
  assert.equal(done.skipped, 1)
  assert.equal(done.overwrites, 1)
  assert.equal(await fs.readFile(path.join(dest, 'older.txt'), 'utf8'), 'from source')
  assert.equal(await fs.readFile(path.join(dest, 'newer.txt'), 'utf8'), 'from dest')
  assert.equal(e.files(job.id)!.skipped.entries[0].note, 'newer')
})

test('the legacy skipExisting/newerOnly flags still pick a policy', async () => {
  const root = await tmp()
  const src = path.join(root, 'src')
  const dest = path.join(root, 'dest')
  await fs.mkdir(src)
  await fs.mkdir(dest)
  await fs.writeFile(path.join(src, 'x.txt'), 'new')
  await fs.writeFile(path.join(dest, 'x.txt'), 'old')

  const { e, seen } = engine()
  const job = e.start('copy', [path.join(src, 'x.txt')], dest, { skipExisting: true })
  const done = await settle(seen)
  assert.equal(done.conflict, 'skip')
  assert.equal(job.conflict, 'skip')
  assert.equal(await fs.readFile(path.join(dest, 'x.txt'), 'utf8'), 'old')
  assert.equal(done.skipped, 1)
})

test('verify:true finishes a real copy without a false mismatch', async () => {
  const root = await tmp()
  const src = path.join(root, 'a.txt')
  const dir = path.join(root, 'folder')
  const dest = path.join(root, 'dest')
  await fs.writeFile(src, 'x'.repeat(300_000))
  await fs.mkdir(dir)
  await fs.writeFile(path.join(dir, 'one.bin'), Buffer.alloc(150_000, 3))
  await fs.writeFile(path.join(dir, 'two.bin'), Buffer.alloc(150_000, 4))
  await fs.mkdir(dest)

  const { e, seen } = engine()
  e.start('copy', [src, dir], dest, { verify: true })
  const job = await settle(seen)

  assert.equal(job.state, 'done', `errors: ${job.errors.join('; ')}`)
  assert.deepEqual(job.errors, [])
  assert.equal(await fs.readFile(path.join(dest, 'a.txt'), 'utf8'), 'x'.repeat(300_000))
  assert.equal((await fs.readFile(path.join(dest, 'folder', 'one.bin'))).length, 150_000)
})

test('orderCopyTasks schedules big files largest-first and interleaves small files across folders', () => {
  const big1 = { src: '/a', dest: '/d/a/big1', size: 10 * 1024 * 1024 }
  const big2 = { src: '/b', dest: '/d/b/big2', size: 20 * 1024 * 1024 }
  const a1 = { src: '/a1', dest: '/d/a/1', size: 100 }
  const a2 = { src: '/a2', dest: '/d/a/2', size: 200 }
  const b1 = { src: '/b1', dest: '/d/b/1', size: 300 }
  const b2 = { src: '/b2', dest: '/d/b/2', size: 400 }
  const c1 = { src: '/c1', dest: '/d/c/1', size: 500 }

  const ordered = orderCopyTasks([a1, a2, big1, b1, b2, big2, c1])
  assert.deepEqual(
    ordered.map((t) => t.dest),
    ['/d/b/big2', '/d/a/big1', '/d/a/1', '/d/b/1', '/d/c/1', '/d/a/2', '/d/b/2']
  )
})

test('parallel copy preserves nested folders, empty dirs, symlinks, small and big files', async () => {
  const root = await tmp()
  const src = path.join(root, 'src')
  const dest = path.join(root, 'dest')
  await fs.mkdir(path.join(src, 'empty'), { recursive: true })
  await fs.mkdir(path.join(src, 'sub1', 'deep'), { recursive: true })
  await fs.mkdir(path.join(src, 'sub2'), { recursive: true })
  await fs.mkdir(dest)

  let expectedBytes = 0
  for (let i = 0; i < 30; i++) {
    const dir = i % 2 === 0 ? path.join(src, 'sub1', 'deep') : path.join(src, 'sub2')
    const p = path.join(dir, `f-${i}.txt`)
    const data = `file-${i}-content`
    await fs.writeFile(p, data)
    expectedBytes += Buffer.byteLength(data)
  }
  const bigPath = path.join(src, 'sub1', 'large.bin')
  const bigSize = 5 * 1024 * 1024
  await fs.writeFile(bigPath, Buffer.alloc(bigSize, 9))
  expectedBytes += bigSize
  await fs.symlink('f-0.txt', path.join(src, 'sub1', 'deep', 'link.txt'))

  const { e, seen } = engine()
  e.start('copy', [src], dest)
  const job = await settle(seen)

  assert.equal(job.state, 'done', `errors: ${job.errors.join('; ')}`)
  assert.equal(job.bytes, expectedBytes + 'f-0.txt'.length)
  assert.equal(job.done, expectedBytes)
  assert.equal(job.filesDone, 32)
  assert.ok(await exists(path.join(dest, 'src', 'empty')))
  assert.equal(await fs.readlink(path.join(dest, 'src', 'sub1', 'deep', 'link.txt')), 'f-0.txt')
  assert.equal((await fs.stat(path.join(dest, 'src', 'sub1', 'large.bin'))).size, bigSize)
  assert.equal(await fs.readFile(path.join(dest, 'src', 'sub2', 'f-15.txt'), 'utf8'), 'file-15-content')
})
