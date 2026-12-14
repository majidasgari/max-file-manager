import assert from 'node:assert/strict'
import test from 'node:test'
import { freeMemberName, memberNameOk, memberRemoved, memberRenamed } from './archive-edit.ts'

test('a member name must be relative and free of dot-dot segments', () => {
  assert.equal(memberNameOk('a/b.txt'), true)
  assert.equal(memberNameOk('a.txt'), true)
  assert.equal(memberNameOk('/etc/passwd'), false)
  assert.equal(memberNameOk('a/../b.txt'), false)
  assert.equal(memberNameOk('..'), false)
  assert.equal(memberNameOk('a//b.txt'), false)
  assert.equal(memberNameOk('a\\b.txt'), false)
  assert.equal(memberNameOk(''), false)
})

test('removing a folder takes everything under it and nothing beside it', () => {
  const names = ['shots']
  assert.equal(memberRemoved('shots', names), true)
  assert.equal(memberRemoved('shots/', names), true)
  assert.equal(memberRemoved('shots/a.png', names), true)
  assert.equal(memberRemoved('shots2/a.png', names), false)
  assert.equal(memberRemoved('a.png', names), false)
  assert.equal(memberRemoved('a.png', []), false)
})

test('renaming a folder carries its children; other members are untouched', () => {
  assert.equal(memberRenamed('shots', 'shots', 'pics'), 'pics')
  assert.equal(memberRenamed('shots/a/b.png', 'shots', 'pics'), 'pics/a/b.png')
  assert.equal(memberRenamed('shots2/a.png', 'shots', 'pics'), 'shots2/a.png')
  assert.equal(memberRenamed('shots', 'shots/', 'pics/'), 'pics')
  assert.equal(memberRenamed('a.png', '', 'x'), 'a.png')
})

test('a colliding add becomes «name (2).ext» inside its own folder', () => {
  const taken = new Set(['a.txt', 'dir/b.txt', 'dir/b (2).txt', 'noext'])
  assert.equal(freeMemberName('c.txt', taken), 'c.txt')
  assert.equal(freeMemberName('a.txt', taken), 'a (2).txt')
  assert.equal(freeMemberName('dir/b.txt', taken), 'dir/b (3).txt')
  assert.equal(freeMemberName('noext', taken), 'noext (2)')
})
