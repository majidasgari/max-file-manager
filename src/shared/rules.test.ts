import assert from 'node:assert/strict'
import test from 'node:test'
import { fillTemplate, globMatch, planRule, ruleAccepts, ruleProblem, type Rule, type RuleEntry } from './rules.ts'

const DAY = 24 * 60 * 60 * 1000
const NOW = new Date('2026-12-14T12:00:00Z').getTime()

const entry = (name: string, size: number, ageDays: number, dir = false): RuleEntry => ({
  name,
  path: '/in/' + name,
  dir,
  size,
  mtime: NOW - ageDays * DAY
})

const rule = (patch: Partial<Rule> = {}): Rule => ({
  id: 'r1',
  name: 'test',
  glob: '',
  ext: '',
  kind: 'any',
  minSize: 0,
  olderThanDays: 0,
  action: 'move',
  target: '/out',
  ...patch
})

test('a glob matches the whole name, with * and ? only', () => {
  assert.equal(globMatch('*.pdf', 'report.pdf'), true)
  assert.equal(globMatch('*.pdf', 'report.pdf.bak'), false)
  assert.equal(globMatch('img-?-*', 'img-1-final'), true)
  assert.equal(globMatch('', 'anything'), true)
  // a dot in the pattern is literal, not a regex wildcard
  assert.equal(globMatch('a.txt', 'axtxt'), false)
})

test('conditions are ANDed: kind, size, age, extension, glob', () => {
  const r = rule({ glob: '*.pdf', ext: 'pdf', kind: 'file', minSize: 1000, olderThanDays: 30 })
  assert.equal(ruleAccepts(r, entry('big.pdf', 5000, 40), NOW), true)
  assert.equal(ruleAccepts(r, entry('big.pdf', 500, 40), NOW), false, 'too small')
  assert.equal(ruleAccepts(r, entry('big.pdf', 5000, 5), NOW), false, 'too new')
  assert.equal(ruleAccepts(r, entry('big.txt', 5000, 40), NOW), false, 'wrong extension')
  assert.equal(ruleAccepts(r, { ...entry('dir.pdf', 5000, 40), dir: true }, NOW), false, 'a folder is not a file')
})

test('a template fills the name, extension and date parts', () => {
  const e = entry('report.final.pdf', 12, 0)
  assert.equal(fillTemplate('{name}.{ext}', e, 1), 'report.final.pdf')
  assert.equal(fillTemplate('{year}-{month}/{name}', e, 1), '2026-12/report.final')
  assert.equal(fillTemplate('{n}-{size}', e, 7), '7-12')
})

test('moving plans one step per accepted entry, into the named folder', () => {
  const steps = planRule(rule({ glob: '*.jpg' }), '/in', [
    entry('a.jpg', 10, 1),
    entry('b.png', 10, 1),
    entry('c.jpg', 10, 2)
  ])
  assert.deepEqual(steps.map((s) => s.to), ['/out/a.jpg', '/out/c.jpg'])
  assert.equal(steps[0].action, 'move')
})

test('moveInto builds a template folder inside the folder being read', () => {
  const steps = planRule(rule({ action: 'moveInto', target: '{ext}', glob: '*.jpg' }), '/in', [
    entry('a.jpg', 1, 1)
  ])
  assert.deepEqual(steps.map((s) => s.to), ['/in/jpg/a.jpg'])
})

test('rename stays in the same folder and can number the results', () => {
  const steps = planRule(rule({ action: 'rename', target: 'photo-{n}.{ext}', glob: '*.jpg' }), '/in', [
    entry('x.jpg', 1, 1),
    entry('y.jpg', 1, 1)
  ])
  assert.deepEqual(steps.map((s) => s.to), ['/in/photo-1.jpg', '/in/photo-2.jpg'])
})

test('trash plans no destination and keeps the order of the listing', () => {
  const steps = planRule(rule({ action: 'trash', glob: '*.tmp' }), '/in', [
    entry('b.tmp', 1, 1),
    entry('a.tmp', 1, 1)
  ])
  assert.deepEqual(steps.map((s) => s.from), ['/in/b.tmp', '/in/a.tmp'])
  assert.deepEqual(steps.map((s) => s.to), ['', ''])
})

test('a rule that can act on everything or has no target is called out', () => {
  assert.equal(ruleProblem(rule()), 'no condition')
  assert.equal(ruleProblem(rule({ glob: '*.pdf', target: '' })), 'no target')
  assert.equal(ruleProblem(rule({ glob: '*.pdf' })), '')
  assert.equal(ruleProblem(rule({ action: 'trash' })), 'no condition')
})
