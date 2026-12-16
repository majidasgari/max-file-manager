import assert from 'node:assert/strict'
import test from 'node:test'
import { takeRevealLines } from './reveal-shell.ts'

test('takeRevealLines keeps CRLF/LF lines whole and carries a split path to the next chunk', () => {
  const first = takeRevealLines('C:\\Users\\me\\Downloads\\a.txt\r\nC:\\Users\\me\\Down')
  assert.deepEqual(first.lines, ['C:\\Users\\me\\Downloads\\a.txt'])
  assert.equal(first.rest, 'C:\\Users\\me\\Down')
  const second = takeRevealLines(`${first.rest}loads\\b c.txt\n`)
  assert.deepEqual(second.lines, ['C:\\Users\\me\\Downloads\\b c.txt'])
  assert.equal(second.rest, '')
})

test('takeRevealLines ignores empty lines and preserves trailing spaces in a name', () => {
  assert.deepEqual(takeRevealLines('\nA B \n').lines, ['A B '])
})
