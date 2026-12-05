import assert from 'node:assert/strict'
import test from 'node:test'
import { strToU8, zipSync } from 'fflate'
import { mergeFontChoices, pickFallbackFamily, workbookFontNames } from './xlsx-font-core.ts'

test('workbookFontNames: cell fonts and theme typefaces, deduped', () => {
  const files = {
    'xl/styles.xml': strToU8(
      '<styleSheet><fonts><font><name val="B Nazanin"/></font><font><name val="Calibri"/></font>' +
        '<font><name val="B Nazanin"/></font></fonts></styleSheet>'
    ),
    'xl/theme/theme1.xml': strToU8(
      '<a:theme><a:fontScheme><a:majorFont><a:latin typeface="Calibri Light"/>' +
        '<a:cs typeface="IRTitr"/></a:majorFont></a:fontScheme></a:theme>'
    )
  }
  assert.deepEqual(workbookFontNames(zipSync(files)), ['B Nazanin', 'Calibri', 'Calibri Light', 'IRTitr'])
})

test('workbookFontNames: a non-zip file is empty, not an exception', () => {
  assert.deepEqual(workbookFontNames(new Uint8Array([1, 2, 3])), [])
})

test('workbookFontNames: theme placeholders are ignored and the list is capped', () => {
  const fonts = Array.from({ length: 40 }, (_, i) => `<font><name val="F${i}"/></font>`).join('')
  const files = {
    'xl/styles.xml': strToU8(`<styleSheet><fonts>${fonts}</fonts></styleSheet>`),
    'xl/theme/theme1.xml': strToU8('<a:latin typeface="+mn-lt"/>')
  }
  const names = workbookFontNames(zipSync(files))
  assert.equal(names.length, 24)
  assert.equal(names[0], 'F0')
  assert.ok(!names.includes('+mn-lt'))
})

test('mergeFontChoices: puts current first, then packaged, then system, deduped case-insensitively', () => {
  const merged = mergeFontChoices(
    ['Arial', 'Calibri'],
    ['arial', 'B Nazanin', 'Vazirmatn'],
    'Tahoma'
  )
  assert.deepEqual(merged, ['Tahoma', 'Arial', 'Calibri', 'B Nazanin', 'Vazirmatn'])
})

test('pickFallbackFamily: chooses the first installed candidate case-insensitively', () => {
  assert.equal(
    pickFallbackFamily(['Amiri', 'vazirmatn', 'DejaVu Sans'], ['IRANSans', 'Vazirmatn', 'DejaVu Sans']),
    'vazirmatn'
  )
  assert.equal(pickFallbackFamily(['Arial'], ['Vazirmatn', 'DejaVu Sans']), null)
})
