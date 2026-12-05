import { api } from './api'

/**
 * Shared plumbing for the three optional office engines (DOCX, PPTX, XLSX).
 *
 * The engines live in their own lazy chunks; this module and its fetch shim are the only thing the
 * preview panel and the office window load before the right editor arrives.
 */

export type OfficeSaveResult = { ok: true } | { error: string }

/** What each engine component accepts. The window and the preview panel both render it. */
export type OfficeDocProps = {
  path: string
  bytes: Uint8Array
  readOnly: boolean
  theme: 'dark' | 'light'
  /** every edit sets it; a successful save clears it */
  onDirty(dirty: boolean): void
  /** result of an explicit save (toolbar / Ctrl+S / our header button) */
  onSaveDone(result: OfficeSaveResult): void
}

/** What the window header drives: the child editor owns the real serialization. */
export type OfficeDocHandle = {
  save(): Promise<boolean>
}

const MIME: Record<string, string> = {
  wasm: 'application/wasm',
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff: 'font/woff',
  woff2: 'font/woff2'
}

/** `file:///C:/x` → `C:/x`; a POSIX path keeps its leading slash. Mirrors mediaPathFromUrl in main. */
function assetPath(url: string): string {
  try {
    const p = decodeURIComponent(new URL(url).pathname)
    return /^\/[A-Za-z]:([\\/]|$)/.test(p) ? p.slice(1) : p
  } catch {
    return ''
  }
}

let installed = false

/**
 * Chromium refuses `fetch('file://…')`, and the packaged renderer is loaded from disk. The office
 * engines read their bundled substitute fonts and HarfBuzz bytecode with `fetch()`, so those
 * requests go to the main process instead. Only the built renderer's own font/wasm assets are
 * served (see `asset:read`); nothing else in the app uses `file:` fetches.
 */
export function installOfficeAssets(): void {
  if (installed) return
  installed = true
  const original = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!url.startsWith('file:')) return original(input, init)
    const r = await api.asset.read(assetPath(url))
    if ('error' in r) return new Response(null, { status: 404 })
    const ext = (url.split(/[?#]/)[0].split('.').pop() || '').toLowerCase()
    // `slice()` gives a fresh ArrayBuffer-backed view, which is what Response accepts
    return new Response(r.bytes.slice(), {
      status: 200,
      headers: { 'content-type': MIME[ext] ?? 'application/octet-stream' }
    })
  }
}

/** Write an edited package back over its file through main (atomic, one backup). */
export function saveOffice(path: string, bytes: Uint8Array): Promise<OfficeSaveResult> {
  if (!bytes || bytes.byteLength < 4) return Promise.resolve({ error: '' })
  return api.office.save(path, bytes)
}

// install as soon as this module is evaluated: every office chunk imports a value from here
installOfficeAssets()
