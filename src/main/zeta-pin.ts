/**
 * The pinned ZetaOffice runtime.
 *
 * The vendor CDN only publishes `zetaoffice_latest`, so the bytes are pinned by SHA-256 here
 * instead of by URL: a changed (or compromised) CDN response is rejected before it is written
 * into userData, and a local file that no longer matches is treated as not installed. Bump the
 * version, sizes and hashes together when the runtime is upgraded; never accept a file without
 * a hash.
 *
 * The download runs in `zetaoffice.ts`; this module stays free of `electron` so the pin itself
 * can be tested with `node --test`.
 */
export const ZETA_VERSION = '2025-05-13'
export const ZETA_CDN = 'https://cdn.zetaoffice.net/zetaoffice_latest/'

export type ZetaFile = { name: string; size: number; sha256: string }

export const ZETA_FILES: readonly ZetaFile[] = [
  {
    name: 'soffice.js',
    size: 858124,
    sha256: '5143e5354f470b87f86ba272bcfef857bd13e6f07b59666e48a7ccb89643cd77'
  },
  {
    name: 'soffice.wasm',
    size: 161667499,
    sha256: '9ebd9a487e849a24b9c69f843ebdb451709c27b7722c010e36846433474a5bd4'
  },
  {
    name: 'soffice.data',
    size: 99520604,
    sha256: '3dab0a5448e599dccc1b1e69f4f86ea9eb30777c3f1ed7b9c386a5f4163e361c'
  },
  {
    name: 'soffice.data.js.metadata',
    size: 215180,
    sha256: '5d9d909d0b9b38443c0f19704032d0fc12d654f6c9c24c2c3b237739c4848ae3'
  }
]

/** The exact pin the on-disk marker must repeat before a runtime is considered installed. */
export const ZETA_MANIFEST = JSON.stringify({
  version: ZETA_VERSION,
  files: ZETA_FILES.map((f) => ({ name: f.name, size: f.size, sha256: f.sha256 }))
})
