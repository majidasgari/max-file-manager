import assert from 'node:assert/strict'
import test from 'node:test'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { HugeFile, HUGE_LINE_CAP, HUGE_STRIDE } from './huge-file.ts'

const tmp = async (name: string, content: string | Buffer): Promise<string> => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mfm-huge-'))
  const p = path.join(dir, name)
  await fs.writeFile(p, content)
  return p
}

test('lines are addressable across checkpoints and the line count drops a trailing empty line', async () => {
  const lines = Array.from({ length: HUGE_STRIDE * 2 + 37 }, (_, i) => `line ${i} — ${'x'.repeat(i % 40)}`)
  const p = await tmp('a.log', lines.join('\n') + '\n')
  const f = await HugeFile.open(p)
  assert.ok(!('error' in f))
  await f.startIndex()
  assert.equal(f.lineCount(), lines.length)
  assert.deepEqual(await f.lines(0, 2), lines.slice(0, 2))
  assert.deepEqual(await f.lines(HUGE_STRIDE - 1, 3), lines.slice(HUGE_STRIDE - 1, HUGE_STRIDE + 2))
  assert.deepEqual(await f.lines(HUGE_STRIDE * 2 + 30, 20), lines.slice(HUGE_STRIDE * 2 + 30))
  assert.deepEqual(await f.lines(lines.length, 5), [])
  assert.deepEqual(await f.lines(999999, 5), [])
  await f.close()
})

test('a file without a trailing newline, an empty file and CRLF all read right', async () => {
  const noTrail = await tmp('b.txt', 'one\r\ntwo\r\nlast')
  const f = await HugeFile.open(noTrail)
  assert.ok(!('error' in f))
  await f.startIndex()
  assert.equal(f.lineCount(), 3)
  assert.deepEqual(await f.lines(0, 10), ['one', 'two', 'last'])
  await f.close()

  const empty = await tmp('c.txt', '')
  const e = await HugeFile.open(empty)
  assert.ok(!('error' in e))
  await e.startIndex()
  assert.equal(e.lineCount(), 0)
  assert.deepEqual(await e.lines(0, 5), [])
  await e.close()
})

test('reading waits for the scan and an over-long line is truncated, not buffered whole', async () => {
  const big = 'y'.repeat(HUGE_LINE_CAP + 500)
  const p = await tmp('d.log', `head\n${big}\ntail\n`)
  const f = await HugeFile.open(p)
  assert.ok(!('error' in f))
  const scan = f.startIndex()
  // the request arrives while the scan may still be running: it waits instead of returning []
  const got = await f.lines(1, 2)
  await scan
  assert.equal(got[0], `${big.slice(0, HUGE_LINE_CAP)}…`)
  assert.equal(got[1], 'tail')
  await f.close()
})

test('search reports the right line numbers, matches across chunk boundaries and honours case', async () => {
  const rows: string[] = []
  for (let i = 0; i < 300; i++) rows.push(i === 137 ? 'ERROR boom — پیام' : `tick ${i} error miss`)
  const p = await tmp('e.log', rows.join('\n') + '\n')
  const f = await HugeFile.open(p)
  assert.ok(!('error' in f))
  // tiny chunks force the needle to straddle a chunk boundary
  const r = await f.search('ERROR boom', { chunkSize: 17 })
  assert.deepEqual(r.matches.map((m) => m.line), [137])

  const full = await f.search('ERROR boom')
  assert.equal(full.matches[0].text, 'ERROR boom — پیام')

  const ci = await f.search('ERROR BOOM', { ignoreCase: true, chunkSize: 13 })
  assert.deepEqual(ci.matches.map((m) => m.line), [137])

  const cs = await f.search('ERROR BOOM', { chunkSize: 13 })
  assert.deepEqual(cs.matches, [])

  const limited = await f.search('tick', { maxMatches: 5, chunkSize: 4096 })
  assert.equal(limited.matches.length, 5)
  assert.equal(limited.truncated, true)
  assert.deepEqual(limited.matches.map((m) => m.line), [0, 1, 2, 3, 4])

  const persian = await f.search('پیام', { chunkSize: 21 })
  assert.deepEqual(persian.matches.map((m) => m.line), [137])
  await f.close()
})

test('search can be cancelled', async () => {
  const p = await tmp('f.log', 'a\n'.repeat(5000))
  const f = await HugeFile.open(p)
  assert.ok(!('error' in f))
  const ac = new AbortController()
  ac.abort()
  const r = await f.search('a', { signal: ac.signal })
  assert.equal(r.cancelled, true)
  await f.close()
})

test('a missing path or a folder is an error, not a session', async () => {
  assert.ok('error' in (await HugeFile.open('/nonexistent/mfm-huge-file')))
  assert.ok('error' in (await HugeFile.open(os.tmpdir())))
})
