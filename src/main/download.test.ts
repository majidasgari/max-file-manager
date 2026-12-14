import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createDownloads, nameFromDisposition, nameFromUrl, parseContentRange, type Download } from './download.ts'

const MB = 1024 * 1024

/** A Range-aware static server: the downloader's own behaviour is what is under test, not Node's. */
function serve(body: Buffer): Promise<{ server: Server; url: string }> {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const m = /^bytes=(\d+)-(\d+)$/.exec(String(req.headers.range ?? ''))
      if (m) {
        const start = Number(m[1])
        const end = Math.min(Number(m[2]), body.length - 1)
        res.writeHead(206, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(end - start + 1),
          'Content-Range': `bytes ${start}-${end}/${body.length}`,
          'Accept-Ranges': 'bytes'
        })
        res.end(body.subarray(start, end + 1))
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(body.length) })
      res.end(body)
    })
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      resolve({ server, url: `http://127.0.0.1:${port}/big.bin` })
    })
  })
}

const tmp = (): Promise<string> => fs.mkdtemp(path.join(os.tmpdir(), 'mfm-dl-'))

const waitFor = async (list: () => Download[], want: Download['state'], ms = 15_000): Promise<Download> => {
  const until = Date.now() + ms
  for (;;) {
    const hit = list().find((d) => d.state === want)
    if (hit) return hit
    if (Date.now() > until) throw new Error(`never reached ${want}: ${JSON.stringify(list())}`)
    await new Promise((r) => setTimeout(r, 25))
  }
}

test('a URL becomes a file name without its query or path tricks', () => {
  assert.equal(nameFromUrl('https://example.com/a/report.pdf?token=1'), 'report.pdf')
  assert.equal(nameFromUrl('https://example.com/dir/'), 'dir')
  assert.equal(nameFromUrl('https://example.com/na%20me%3A.txt'), 'na me_.txt')
  assert.equal(nameFromUrl('not a url'), 'download')
})

test('a content-range header yields the range the server granted', () => {
  assert.deepEqual(parseContentRange('bytes 0-0/6291456'), { start: 0, end: 0, total: 6291456 })
  assert.equal(parseContentRange('bytes */10'), null)
  assert.equal(parseContentRange(null), null)
})

test('four ranges of one file are joined byte for byte, once', async () => {
  const body = Buffer.alloc(20 * MB)
  for (let i = 0; i < body.length; i++) body[i] = (i * 31) % 251
  const { server, url } = await serve(body)
  const dir = await tmp()
  try {
    const engine = createDownloads(() => {})
    const started = await engine.start({ url, dir, lanes: 4 })
    assert.equal(started.lanes, 4, 'a 20 MB file with Range support runs four lanes')
    assert.equal(started.total, body.length)
    assert.ok(started.target?.startsWith(path.join(dir, 'big.bin')), 'the name comes from the URL')

    const done = await waitFor(engine.list, 'done')
    assert.equal(done.done, body.length)
    const got = await fs.readFile(done.target!)
    assert.equal(got.length, body.length)
    assert.ok(got.equals(body), 'every byte matches the source')
    // no part files survive a finished download
    const left = (await fs.readdir(dir)).filter((n) => n.includes('.part'))
    assert.deepEqual(left, [])
  } finally {
    server.close()
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('a pause keeps the parts and a resume finishes from where it stopped', async () => {
  const body = Buffer.alloc(8 * MB, 7)
  const { server, url } = await serve(body)
  const dir = await tmp()
  try {
    const engine = createDownloads(() => {})
    const started = await engine.start({ url, dir, lanes: 4 })
    const until = Date.now() + 5000
    while (Date.now() < until) {
      const d = engine.list()[0]
      if (d && d.done > 0) break
      await new Promise((r) => setTimeout(r, 5))
    }
    assert.equal(engine.pause(started.id), true)
    await new Promise((r) => setTimeout(r, 150))
    const paused = engine.list()[0]
    assert.equal(paused.state, 'paused')
    assert.ok(paused.done > 0, 'some bytes were already on disk')

    const resumed = await engine.resume(started.id)
    assert.equal(resumed?.state, 'running')
    const done = await waitFor(engine.list, 'done')
    assert.ok((await fs.readFile(done.target!)).equals(body), 'the resumed file is whole')
  } finally {
    server.close()
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('cancel throws the partial files away', async () => {
  const body = Buffer.alloc(8 * MB, 9)
  const { server, url } = await serve(body)
  const dir = await tmp()
  try {
    const engine = createDownloads(() => {})
    const started = await engine.start({ url, dir, lanes: 2 })
    assert.equal(await engine.cancel(started.id), true)
    await new Promise((r) => setTimeout(r, 200))
    assert.deepEqual(
      (await fs.readdir(dir)).filter((n) => n.includes('.part')),
      []
    )
    assert.equal(engine.list().length, 0)
  } finally {
    server.close()
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('a file that already exists is never overwritten', async () => {
  const { server, url } = await serve(Buffer.alloc(MB, 1))
  const dir = await tmp()
  await fs.writeFile(path.join(dir, 'big.bin'), 'mine')
  try {
    const engine = createDownloads(() => {})
    const started = await engine.start({ url, dir })
    const done = await waitFor(engine.list, 'done')
    assert.equal(path.basename(done.target!), 'big (2).bin')
    assert.equal(await fs.readFile(path.join(dir, 'big.bin'), 'utf8'), 'mine')
    assert.ok(done.target && started.id)
  } finally {
    server.close()
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('Content-Disposition filename is extracted cleanly', () => {
  assert.equal(nameFromDisposition('attachment; filename="my-report.pdf"'), 'my-report.pdf')
  assert.equal(nameFromDisposition("attachment; filename*=UTF-8''hello%20world.zip"), 'hello world.zip')
  assert.equal(nameFromDisposition('inline'), null)
  assert.equal(nameFromDisposition(null), null)
})

test('queue limits concurrency and automatically starts queued items', async () => {
  const body = Buffer.alloc(6 * MB, 3)
  const { server, url } = await serve(body)
  const dir = await tmp()
  try {
    const engine = createDownloads(() => {}, fetch, { maxConcurrent: 1 })
    const d1 = await engine.start({ url: url + '?1', dir, name: 'one.bin' })
    const d2 = await engine.start({ url: url + '?2', dir, name: 'two.bin' })
    assert.equal(d1.state, 'running')
    assert.equal(d2.state, 'queued')

    const until = Date.now() + 15_000
    while (Date.now() < until) {
      const list = engine.list()
      if (list.every((x) => x.state === 'done')) break
      await new Promise((r) => setTimeout(r, 30))
    }
    const final = engine.list()
    assert.equal(final.length, 2)
    assert.ok(final.every((x) => x.state === 'done'))
    assert.equal(engine.clearDone().length, 0)
  } finally {
    server.close()
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('non-Range server (200 OK) downloads cleanly with resumable=false', async () => {
  const body = Buffer.alloc(512 * 1024, 5)
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(body.length) })
    res.end(body)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port
  const dir = await tmp()
  try {
    const engine = createDownloads(() => {})
    const d = await engine.start({ url: `http://127.0.0.1:${port}/stream.bin`, dir })
    assert.equal(d.resumable, false)
    assert.equal(d.lanes, 1)
    const done = await waitFor(engine.list, 'done')
    assert.ok((await fs.readFile(done.target!)).equals(body))
  } finally {
    server.close()
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('error state can be resumed and persisted downloads survive restart', async () => {
  const body = Buffer.alloc(4 * MB, 11)
  let failOnce = false
  const server = createServer((req, res) => {
    const m = /^bytes=(\d+)-(\d+)$/.exec(String(req.headers.range ?? ''))
    if (m) {
      const start = Number(m[1])
      const end = Math.min(Number(m[2]), body.length - 1)
      if (failOnce && start === 0 && end > 0) {
        failOnce = false
        res.writeHead(500)
        res.end('boom')
        return
      }
      res.writeHead(206, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(end - start + 1),
        'Content-Range': `bytes ${start}-${end}/${body.length}`,
        'Accept-Ranges': 'bytes'
      })
      res.end(body.subarray(start, end + 1))
      return
    }
    res.writeHead(200, { 'Content-Length': String(body.length) })
    res.end(body)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port
  const dir = await tmp()
  const storePath = path.join(dir, 'downloads.json')
  try {
    failOnce = true
    const engine1 = createDownloads(() => {}, fetch, { storePath })
    const d = await engine1.start({ url: `http://127.0.0.1:${port}/resumable.bin`, dir, lanes: 1 })
    const errored = await waitFor(engine1.list, 'error')
    assert.equal(errored.id, d.id)

    // Recreate engine from storePath (simulates app restart)
    const engine2 = createDownloads(() => {}, fetch, { storePath })
    const restored = engine2.list().find((x) => x.id === d.id)
    assert.ok(restored)
    assert.equal(restored.state, 'error')

    const resumed = await engine2.resume(d.id)
    assert.ok(resumed)
    const done = await waitFor(engine2.list, 'done')
    assert.ok((await fs.readFile(done.target!)).equals(body))
  } finally {
    server.close()
    await fs.rm(dir, { recursive: true, force: true })
  }
})
