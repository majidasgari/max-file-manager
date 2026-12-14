import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { extractSeven, listSeven, parseSevenList, sevenZip } from './seven.ts'
import { archiveKind, listArchive } from './archives.ts'

const run = promisify(execFile)
const tmp = (): Promise<string> => fs.mkdtemp(path.join(os.tmpdir(), 'mfm-7z-'))

/** Does a program exist? `execFile` errors only through its event when the binary is missing. */
const hasBin = (bin: string, args: string[]): Promise<boolean> =>
  new Promise((resolve) => {
    const child = execFile(bin, args, () => resolve(true))
    child.on('error', () => resolve(false))
  })

const SAMPLE = `7-Zip [64] 16.02 : Copyright (c) 1999-2016 Igor Pavlov
Listing archive: sample.7z

--
Path = sample.7z
Type = 7z
Physical Size = 2048

----------
Path = docs
Size = 0
Modified = 2026-01-02 03:04:05.4980560
Attributes = D drwxrwxr-x
Encrypted = -

Path = docs/a.txt
Size = 12
Modified = 2026-01-02 03:04:05.1234567
Attributes = A -rw-rw-r--
Encrypted = -
`

test('a 7z listing block becomes entries and drops the archive itself', () => {
  const entries = parseSevenList(SAMPLE, '/tmp/sample.7z')
  assert.deepEqual(
    entries.map((e) => [e.name, e.dir, e.size]),
    [
      ['docs', true, 0],
      ['docs/a.txt', false, 12]
    ]
  )
  // a folder is a D attribute (7z 16 has no `Folder` line), and seven-digit fractions keep ms
  assert.equal(entries[1].mtime, new Date('2026-01-02T03:04:05.123').getTime())
})

test('the extension decides the reader: 7z, rar and iso join the archive list', () => {
  assert.equal(archiveKind('/x/a.7z'), '7z')
  assert.equal(archiveKind('/x/a.CB7'), '7z')
  assert.equal(archiveKind('/x/a.rar'), 'rar')
  assert.equal(archiveKind('/x/a.cbr'), 'rar')
  assert.equal(archiveKind('/x/a.iso'), 'iso')
  assert.equal(archiveKind('/x/a.zip'), 'zip')
  assert.equal(archiveKind('/x/a.txt'), null)
})

test('a real 7z archive lists, browses as an archive and unpacks with 7-Zip', async (t) => {
  if (!(await sevenZip())) {
    t.skip('7z is not installed on this machine')
    return
  }
  const dir = await tmp()
  const src = path.join(dir, 'src')
  await fs.mkdir(src)
  await fs.writeFile(path.join(src, 'a.txt'), 'hello 7z')
  await fs.mkdir(path.join(src, 'sub'))
  await fs.writeFile(path.join(src, 'sub', 'b.txt'), 'nested')
  const archive = path.join(dir, 'sample.7z')
  await run('7z', ['a', archive, path.join(src, 'a.txt'), path.join(src, 'sub')], { cwd: src })

  const entries = await listSeven(archive)
  assert.deepEqual(entries.map((e) => e.name).sort(), ['a.txt', 'sub', 'sub/b.txt'])

  // the same archive through the app's own listing: the pane browses it like a zip
  const listing = await listArchive(archive)
  assert.equal(listing.error, undefined)
  assert.equal(listing.format, '7z')
  assert.deepEqual(
    listing.entries.map((e) => e.name).sort(),
    ['a.txt', 'sub', 'sub/b.txt']
  )
  assert.ok(listing.entries.every((e) => e.path.startsWith(archive + '!')))

  const out = path.join(dir, 'out')
  await extractSeven(archive, out)
  assert.equal(await fs.readFile(path.join(out, 'a.txt'), 'utf8'), 'hello 7z')
  assert.equal(await fs.readFile(path.join(out, 'sub', 'b.txt'), 'utf8'), 'nested')

  await fs.rm(dir, { recursive: true, force: true })
})

test('a real ISO lists too, through the same 7-Zip reader', async (t) => {
  if (!(await hasBin('xorriso', ['-version'])) || !(await sevenZip())) {
    t.skip('xorriso or 7z is not installed on this machine')
    return
  }
  const dir = await tmp()
  await fs.mkdir(path.join(dir, 'root'))
  await fs.writeFile(path.join(dir, 'root', 'readme.txt'), 'from the image')
  const iso = path.join(dir, 'image.iso')
  await run('xorriso', ['-as', 'mkisofs', '-o', iso, path.join(dir, 'root')])
  const entries = await listSeven(iso)
  assert.ok(
    entries.some((e) => e.name.toLowerCase().endsWith('readme.txt')),
    `no readme in ${JSON.stringify(entries.map((e) => e.name))}`
  )
  await fs.rm(dir, { recursive: true, force: true })
})
