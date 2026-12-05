import assert from 'node:assert/strict'
import test from 'node:test'
import { pickFace, type FontFace } from './font-catalog.ts'

const face = (over: Partial<FontFace>): FontFace => ({
  file: '/f/font.ttf',
  families: ['Test Family'],
  weight: 400,
  italic: false,
  ...over
})

test('pickFace: exact family, style first, nearest weight', () => {
  const faces: FontFace[] = [
    face({ file: 'r.ttf' }),
    face({ file: 'b.ttf', weight: 700 }),
    face({ file: 'i.ttf', italic: true }),
    face({ file: 'bi.ttf', weight: 700, italic: true }),
    face({ file: 'other.ttf', families: ['Other'] })
  ]
  assert.equal(pickFace(faces, 'test family', 400, false)?.file, 'r.ttf')
  assert.equal(pickFace(faces, 'TEST FAMILY', 700, false)?.file, 'b.ttf')
  assert.equal(pickFace(faces, 'Test Family', 400, true)?.file, 'i.ttf')
  assert.equal(pickFace(faces, 'Test Family', 700, true)?.file, 'bi.ttf')
  // no italic face: the upright one is better than nothing
  assert.equal(pickFace(faces.filter((f) => !f.italic), 'Test Family', 400, true)?.file, 'r.ttf')
  assert.equal(pickFace(faces, 'Missing', 400, false), null)
})

test('pickFace: aliases match, and a weight between two faces picks the nearer one', () => {
  const faces: FontFace[] = [
    face({ file: 'reg.ttf', families: ['B Titr', 'B Titr Regular'], weight: 400 }),
    face({ file: 'bold.ttf', families: ['B Titr', 'B Titr Bold'], weight: 700 })
  ]
  assert.equal(pickFace(faces, 'b titr bold', 400, false)?.file, 'bold.ttf')
  assert.equal(pickFace(faces, 'B Titr', 600, false)?.file, 'bold.ttf')
  assert.equal(pickFace(faces, 'B Titr', 300, false)?.file, 'reg.ttf')
})
