/** Editing a zip in place: add, remove and rename, always on a rewritten copy with a backup. */
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createArchive, editArchive, extract, listArchive } from './archives.ts'

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'mfm-edit-'))

/** A folder with two members in a sub-folder, packed into `box.zip`. */
async function box(root: string): Promise<string> {
  const dir = path.join(root, 'pack')
  await fs.mkdir(path.join(dir, 'shots'), { recursive: true })
  await fs.writeFile(path.join(dir, 'a.txt'), 'alpha')
  await fs.writeFile(path.join(dir, 'shots', 'one.png'), 'one')
  await fs.writeFile(path.join(dir, 'shots', 'two.png'), 'two')
  const made = await createArchive({ dir: root, name: 'box', sources: [dir] })
  assert.ok('path' in made, 'the fixture archive must be created')
  return (made as { path: string }).path
}

const names = async (zip: string): Promise<string[]> =>
  (await listArchive(zip)).entries.map((e) => e.name).sort()

/** Unpacks a fresh copy just to read a member back as a real file. */
async function unpack(root: string, archive: string): Promise<string> {
  const dest = await fs.mkdtemp(path.join(root, 'read-'))
  const r = await extract({ archive, dest, conflict: 'overwrite' })
  assert.deepEqual(r.errors, [])
  return dest
}

test('adding a file keeps every member and leaves a backup of the old archive', async () => {
  const root = await tmp()
  const archive = await box(root)
  const extra = path.join(root, 'notes.md')
  await fs.writeFile(extra, 'hello')

  const r = await editArchive({ op: 'add', archive, sources: [extra] })
  assert.ok('files' in r, JSON.stringify(r))
  assert.deepEqual(await names(archive), [
    'notes.md',
    'pack',
    'pack/a.txt',
    'pack/shots',
    'pack/shots/one.png',
    'pack/shots/two.png'
  ])
  const read = await unpack(root, archive)
  assert.equal(await fs.readFile(path.join(read, 'notes.md'), 'utf8'), 'hello')
  assert.equal(await fs.readFile(path.join(read, 'pack', 'a.txt'), 'utf8'), 'alpha')
  assert.ok(await fs.stat(`${archive}.mfm-backup`))
})

test('removing a folder takes its children and nothing beside it', async () => {
  const root = await tmp()
  const archive = await box(root)
  const r = await editArchive({ op: 'remove', archive, names: ['pack/shots'] })
  assert.ok('files' in r, JSON.stringify(r))
  assert.deepEqual(await names(archive), ['pack', 'pack/a.txt'])
})

test('renaming a folder carries its children', async () => {
  const root = await tmp()
  const archive = await box(root)
  const r = await editArchive({ op: 'rename', archive, from: 'pack/shots', to: 'pack/pics' })
  assert.ok('files' in r, JSON.stringify(r))
  assert.deepEqual(await names(archive), [
    'pack',
    'pack/a.txt',
    'pack/pics',
    'pack/pics/one.png',
    'pack/pics/two.png'
  ])
})

test('a name that is already inside the archive becomes «name (2)», never an overwrite', async () => {
  const root = await tmp()
  const archive = await box(root)
  const other = path.join(root, 'other')
  await fs.mkdir(other)
  await fs.writeFile(path.join(other, 'a.txt'), 'second alpha')

  const r = await editArchive({ op: 'add', archive, sources: [path.join(other, 'a.txt')], dir: 'pack' })
  assert.ok('files' in r, JSON.stringify(r))
  assert.deepEqual(await names(archive), [
    'pack',
    'pack/a (2).txt',
    'pack/a.txt',
    'pack/shots',
    'pack/shots/one.png',
    'pack/shots/two.png'
  ])
  const read = await unpack(root, archive)
  assert.equal(await fs.readFile(path.join(read, 'pack', 'a.txt'), 'utf8'), 'alpha')
  assert.equal(await fs.readFile(path.join(read, 'pack', 'a (2).txt'), 'utf8'), 'second alpha')
})

test('a missing member, a taken name and a non-zip are refused before anything is written', async () => {
  const root = await tmp()
  const archive = await box(root)
  const before = await fs.readFile(archive)

  assert.ok('error' in (await editArchive({ op: 'remove', archive, names: ['pack/nope.txt'] })))
  assert.ok('error' in (await editArchive({ op: 'rename', archive, from: 'pack', to: 'pack/a.txt' })))
  assert.ok('error' in (await editArchive({ op: 'rename', archive, from: 'pack', to: '../out' })))
  assert.deepEqual(await fs.readFile(archive), before)

  const tar = path.join(root, 'x.tar')
  await fs.writeFile(tar, '')
  assert.ok('error' in (await editArchive({ op: 'remove', archive: tar, names: ['a'] })))
})
