import assert from 'node:assert/strict'
import test from 'node:test'
import { gitChildren, gitStateFor, parseGitStatus } from './git.ts'

/** `git status --porcelain=v1 -z` output: every field NUL-terminated, including the last. */
const z = (...fields: string[]): string => fields.map((f) => f + '\0').join('')

test('the branch line carries the upstream distance and is not an entry', () => {
  const r = parseGitStatus(z('## main...origin/main [ahead 1, behind 2]', ' M src/a.ts'))
  assert.equal(r.branch, 'main')
  assert.equal(r.ahead, 1)
  assert.equal(r.behind, 2)
  assert.deepEqual(r.files, { 'src/a.ts': 'modified' })
})

test('a branch with no upstream, a detached head and an empty repository all parse', () => {
  assert.equal(parseGitStatus(z('## feature/x', '?? a.txt')).branch, 'feature/x')
  assert.equal(parseGitStatus(z('## HEAD (no branch)')).branch, 'HEAD')
  const fresh = parseGitStatus(z('## No commits yet on main'))
  assert.equal(fresh.branch, 'main')
  assert.equal(fresh.ahead, 0)
})

test('a rename consumes its original path instead of reading it as a status line', () => {
  const r = parseGitStatus(z('R  src/new.ts', 'src/old.ts', ' M keep.ts'))
  assert.deepEqual(r.files, { 'src/new.ts': 'renamed', 'keep.ts': 'modified' })
})

test('each porcelain pair maps to one state, and unmerged pairs are conflicts', () => {
  const r = parseGitStatus(
    z(' M edit.ts', 'A  staged.ts', ' D gone.ts', '?? fresh.txt', '!! build/', 'UU both.ts', 'AA added.ts')
  )
  assert.deepEqual(r.files, {
    'edit.ts': 'modified',
    'staged.ts': 'added',
    'gone.ts': 'deleted',
    'fresh.txt': 'untracked',
    'build/': 'ignored',
    'both.ts': 'conflict',
    'added.ts': 'conflict'
  })
})

test('a collapsed ignored folder covers everything under it', () => {
  const { files } = parseGitStatus(z('!! node_modules/', '!! .env', ' M src/a.ts'))
  assert.equal(gitStateFor(files, 'node_modules'), 'ignored')
  assert.equal(gitStateFor(files, 'node_modules/react/index.js'), 'ignored')
  assert.equal(gitStateFor(files, '.env'), 'ignored')
  assert.equal(gitStateFor(files, 'src/a.ts'), 'modified')
  assert.equal(gitStateFor(files, 'src/other.ts'), undefined)
})

test('the pane gets its own children, and a folder reports what changed inside it', () => {
  const { files } = parseGitStatus(
    z(' M src/a.ts', ' M src/deep/b.ts', '?? src/new/', ' M README.md')
  )
  assert.deepEqual(gitChildren(files, 'src'), {
    'a.ts': 'modified',
    deep: 'modified',
    new: 'untracked'
  })
  assert.deepEqual(gitChildren(files, 'src/deep'), { 'b.ts': 'modified' })
  // at a repository root the change is one level down, so the folder itself carries the mark
  assert.deepEqual(gitChildren(files, ''), { src: 'modified', 'README.md': 'modified' })
  assert.deepEqual(gitChildren(files, 'nowhere'), {})
})

test('a folder takes the strongest state found inside it', () => {
  const { files } = parseGitStatus(z('?? x/a.txt', ' M x/b.txt', 'UU x/c.txt', ' M x/d.txt'))
  assert.equal(gitChildren(files, '')['x'], 'conflict')
  const mild = parseGitStatus(z('?? y/a.txt', ' M y/b.txt'))
  assert.equal(gitChildren(mild.files, '')['y'], 'modified')
})
