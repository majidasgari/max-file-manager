import test from 'node:test'
import assert from 'node:assert/strict'
import { ZETA_FILES, ZETA_MANIFEST, ZETA_VERSION } from './zeta-pin.ts'

test('the ZetaOffice runtime pin has a real size and SHA-256 for every file', () => {
  assert.equal(ZETA_FILES.length, 4)
  const names = new Set<string>()
  for (const f of ZETA_FILES) {
    assert.match(f.name, /^soffice\.[a-z.]+$/)
    assert.ok(f.size > 0, `${f.name} needs its decoded size`)
    assert.match(f.sha256, /^[0-9a-f]{64}$/, `${f.name} needs a pinned SHA-256`)
    assert.ok(!names.has(f.name), `${f.name} is listed twice`)
    names.add(f.name)
  }
  const manifest = JSON.parse(ZETA_MANIFEST) as { version: string; files: unknown[] }
  assert.equal(manifest.version, ZETA_VERSION)
  assert.equal(manifest.files.length, ZETA_FILES.length)
})
