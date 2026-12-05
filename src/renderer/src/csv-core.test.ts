import assert from 'node:assert/strict'
import test from 'node:test'
import { detectDelimiter, parseCsv, serializeCsv } from './csv-core.ts'

test('detectDelimiter: detects comma, semicolon, and tab', () => {
  assert.equal(detectDelimiter('a,b,c\n1,2,3\n'), ',')
  assert.equal(detectDelimiter('a;b;c\n1;2;3\n'), ';')
  assert.equal(detectDelimiter('a\tb\tc\n1\t2\t3\n'), '\t')
  assert.equal(detectDelimiter('a,b,c\n', 'tsv'), '\t')
})

test('parseCsv: handles BOM, quotes, escaped quotes, newlines inside quotes, and uneven rows', () => {
  const input = '\uFEFF"Name","Note"\r\n"Ali","Line 1\nLine ""2"""\r\n"Sara"\r\n'
  const parsed = parseCsv(input)
  assert.equal(parsed.bom, true)
  assert.equal(parsed.delimiter, ',')
  assert.deepEqual(parsed.headers, ['Name', 'Note'])
  assert.deepEqual(parsed.rows, [
    ['Ali', 'Line 1\nLine "2"'],
    ['Sara', '']
  ])
})

test('serializeCsv: round-trips quotes, delimiters, newlines, and BOM', () => {
  const out = serializeCsv(['Name', 'Note'], [['Ali', 'a, "b"\nc']], ',', true)
  assert.equal(out.startsWith('\uFEFF'), true)
  const back = parseCsv(out)
  assert.deepEqual(back.headers, ['Name', 'Note'])
  assert.deepEqual(back.rows, [['Ali', 'a, "b"\nc']])
})
