/**
 * Local offline host for ZetaOffice (LibreOffice WASM + zetajs) and COOP/COEP app serving.
 *
 * ZetaOffice uses Emscripten pthreads (SharedArrayBuffer), which Chromium only exposes when
 * the top-level document and the worker/WASM origin are cross-origin isolated (COOP + COEP).
 */
import { app, BrowserWindow } from 'electron'
import { ZETA_CDN, ZETA_FILES, ZETA_MANIFEST } from './zeta-pin.ts'
import { createHash, randomBytes } from 'node:crypto'
import {
  createReadStream,
  createWriteStream,
  existsSync,
  readFileSync,
  statSync,
  promises as fs
} from 'node:fs'
import https from 'node:https'
import path from 'node:path'
import { Transform } from 'node:stream'
import { finished, pipeline } from 'node:stream/promises'
import { createBrotliDecompress, createGunzip } from 'node:zlib'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.data': 'application/octet-stream',
  '.metadata': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf'
}

const ISOLATION_HEADERS: Record<string, string> = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'cross-origin'
}

const VERIFIED_MARKER = '.verified.json'

export type ZetaStatus = {
  installed: boolean
  downloading: boolean
  progress: number
  total: number
  error: string
}

type VerifiedManifest = {
  manifest: string
  files: Record<string, { size: number; mtimeMs: number }>
}

let downloading = false
let progressBytes = 0
let totalBytes = 0
let lastError = ''
let activeDownload: Promise<ZetaStatus> | null = null
const verifying = new Map<string, Promise<boolean>>()

function markerPath(dir: string): string {
  return path.join(dir, VERIFIED_MARKER)
}

function readMarker(dir: string): VerifiedManifest | null {
  try {
    const raw = JSON.parse(readFileSync(markerPath(dir), 'utf8')) as VerifiedManifest
    return raw && raw.manifest === ZETA_MANIFEST ? raw : null
  } catch {
    return null
  }
}

/** Cheap check: the pinned manifest and every file's size/mtime still match the marker. */
function verifiedSync(dir: string): boolean {
  const marker = readMarker(dir)
  if (!marker) return false
  for (const f of ZETA_FILES) {
    try {
      const st = statSync(path.join(dir, f.name))
      const seen = marker.files[f.name]
      if (!st.isFile() || st.size !== f.size || !seen) return false
      if (seen.size !== st.size || seen.mtimeMs !== st.mtimeMs) return false
    } catch {
      return false
    }
  }
  return true
}

function hasRuntime(dir: string): boolean {
  return ZETA_FILES.every((f) => {
    try {
      const st = statSync(path.join(dir, f.name))
      return st.isFile() && st.size === f.size
    } catch {
      return false
    }
  })
}

async function sha256File(file: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

/**
 * Re-hashes an existing runtime once (a fresh install, an upgrade from the old unchecked
 * downloader, or a file that changed on disk) and writes the marker only when every byte
 * matches the pin. Called at startup and before the protocol serves a runtime asset.
 */
export function verifyZetaOffice(dir = zetaOfficeDir()): Promise<boolean> {
  if (verifiedSync(dir)) return Promise.resolve(true)
  const current = verifying.get(dir)
  if (current) return current
  const run = (async () => {
    if (!hasRuntime(dir)) return false
    const files: Record<string, { size: number; mtimeMs: number }> = {}
    for (const f of ZETA_FILES) {
      const file = path.join(dir, f.name)
      const st = await fs.stat(file).catch(() => null)
      if (!st?.isFile() || st.size !== f.size) return false
      if ((await sha256File(file)) !== f.sha256) return false
      files[f.name] = { size: st.size, mtimeMs: st.mtimeMs }
    }
    await fs
      .writeFile(markerPath(dir), JSON.stringify({ manifest: ZETA_MANIFEST, files }), 'utf8')
      .catch(() => undefined)
    return true
  })().finally(() => {
    verifying.delete(dir)
  })
  verifying.set(dir, run)
  return run
}

export function zetaOfficeDir(): string {
  const userDir = path.join(app.getPath('userData'), 'zetaoffice')
  if (verifiedSync(userDir)) return userDir
  if (!app.isPackaged) {
    const devDir = path.join(app.getAppPath(), 'resources', 'zetaoffice')
    if (verifiedSync(devDir)) return devDir
  }
  return userDir
}

export function zetaStatus(): ZetaStatus {
  const installed = verifiedSync(zetaOfficeDir())
  return {
    installed,
    downloading,
    progress: progressBytes,
    total: totalBytes,
    error: lastError
  }
}

function broadcastStatus(): void {
  const status = zetaStatus()
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send('zeta:status', status)
  }
}

function get(url: string): Promise<import('node:http').IncomingMessage> {
  return new Promise((resolve, reject) => {
    https
      .get(url, (res) => {
        const location = res.headers.location
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && location) {
          res.resume()
          void get(new URL(location, url).toString()).then(resolve, reject)
          return
        }
        resolve(res)
      })
      .on('error', reject)
  })
}

async function downloadFile(
  url: string,
  dest: string,
  onBytes: (n: number) => void
): Promise<void> {
  const res = await get(url)
  if (res.statusCode !== 200) {
    res.resume()
    throw new Error(`HTTP ${res.statusCode ?? 0} for ${path.basename(dest)}`)
  }
  const enc = String(res.headers['content-encoding'] ?? '').toLowerCase()
  const out = createWriteStream(dest)
  const tap = (stream: NodeJS.ReadableStream): void => {
    stream.on('data', (chunk: Buffer) => onBytes(chunk.length))
  }
  let body: NodeJS.ReadableStream = res
  if (enc === 'br') body = res.pipe(createBrotliDecompress())
  else if (enc === 'gzip') body = res.pipe(createGunzip())
  res.on('error', (e) => out.destroy(e))
  body.on('error', (e) => out.destroy(e))
  tap(body)
  body.pipe(out)
  await finished(out)
}

export function installZetaOffice(): Promise<ZetaStatus> {
  if (activeDownload) return activeDownload
  if (verifiedSync(zetaOfficeDir())) return Promise.resolve(zetaStatus())

  downloading = true
  progressBytes = 0
  totalBytes = ZETA_FILES.reduce((n, f) => n + f.size, 0)
  lastError = ''
  broadcastStatus()

  const job = (async (): Promise<ZetaStatus> => {
    const dir = path.join(app.getPath('userData'), 'zetaoffice')
    await fs.mkdir(dir, { recursive: true })
    try {
      if (verifiedSync(dir)) return zetaStatus()
      for (const f of ZETA_FILES) {
        const finalPath = path.join(dir, f.name)
        const partPath = `${finalPath}.part`
        await fs.rm(partPath, { force: true }).catch(() => undefined)
        if (verifiedSync(dir) || (existsSync(finalPath) && (await sha256File(finalPath)) === f.sha256)) {
          progressBytes += f.size
          broadcastStatus()
          continue
        }
        await downloadFile(`${ZETA_CDN}${f.name}`, partPath, (n) => {
          progressBytes += n
          broadcastStatus()
        })
        if ((await sha256File(partPath)) !== f.sha256) {
          await fs.rm(partPath, { force: true }).catch(() => undefined)
          throw new Error(`integrity check failed: ${f.name}`)
        }
        await fs.rename(partPath, finalPath)
      }
      const files: Record<string, { size: number; mtimeMs: number }> = {}
      for (const f of ZETA_FILES) {
        const st = await fs.stat(path.join(dir, f.name))
        if (!st.isFile() || st.size !== f.size) throw new Error(`unexpected size: ${f.name}`)
        files[f.name] = { size: st.size, mtimeMs: st.mtimeMs }
      }
      await fs.writeFile(markerPath(dir), JSON.stringify({ manifest: ZETA_MANIFEST, files }), 'utf8')
      lastError = ''
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e)
    } finally {
      downloading = false
      activeDownload = null
      broadcastStatus()
    }
    return zetaStatus()
  })()
  activeDownload = job
  return job
}

const ODF_HOST_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <!-- The Emscripten/Qt runtime evaluates one generated string at startup. It is allowed only
         in this hash-pinned, sandboxed origin (mfm-zeta://app), never in the app origin. -->
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' blob: 'nonce-__ZETA_NONCE__' 'unsafe-eval' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' blob: data:; style-src 'self' 'nonce-__ZETA_NONCE__'; img-src 'self' data:;" />
    <style nonce="__ZETA_NONCE__">
      html, body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        overflow: hidden;
        background: transparent;
      }
      #qtcanvas {
        border: 0 none;
        padding: 0;
        margin: 0;
        width: 100%;
        height: 100%;
        display: block;
        outline: none;
      }
    </style>
  </head>
  <body>
    <canvas id="qtcanvas" contenteditable="true"></canvas>
    <script nonce="__ZETA_NONCE__">
      'use strict';
      const canvas = document.getElementById('qtcanvas');
      canvas.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
      canvas.addEventListener('contextmenu', (e) => e.preventDefault());
      document.addEventListener('selectstart', (e) => e.preventDefault());

      const base = new URL('./', location.href).href;
      // The parent is the app window; only that origin may receive document bytes.
      const parentOrigin = (() => {
        const raw = new URLSearchParams(location.search).get('parent') || '';
        // only the app origin (or the Vite dev server) may receive document bytes
        if (raw === 'mfm-app://app') return raw;
        if (/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(raw)) return raw;
        return 'mfm-app://app';
      })();
      let thrPort = null;
      let currentFile = '';

      const reportErr = (msg) => {
        window.parent.postMessage({ type: 'zeta:error', message: String(msg) }, parentOrigin);
      };
      window.addEventListener('error', (e) => reportErr(e.message || e.error || 'Script error'));
      window.addEventListener('unhandledrejection', (e) => reportErr(e.reason || 'Unhandled rejection'));

      window.Module = {
        canvas,
        uno_scripts: [base + 'zeta.js', base + 'office_thread.js'],
        locateFile: (p, prefix) => (prefix || base) + p,
        mainScriptUrlOrBlob: new Blob(["importScripts('" + base + "soffice.js');"], { type: 'text/javascript' }),
        printErr: (txt) => console.error('[ZetaOffice]', txt),
        onAbort: (what) => reportErr('ZetaOffice aborted: ' + what)
      };

      let lastDpr = window.devicePixelRatio;
      window.addEventListener('resize', () => {
        setTimeout(() => {
          if (lastDpr !== -1) {
            if (lastDpr !== window.devicePixelRatio) {
              lastDpr = -1;
              window.dispatchEvent(new Event('resize'));
            }
          } else {
            lastDpr = window.devicePixelRatio;
            window.dispatchEvent(new Event('resize'));
          }
        }, 100);
      });

      window.addEventListener('message', async (ev) => {
        const msg = ev.data;
        if (!msg || typeof msg !== 'object' || !thrPort) return;
        if (msg.type === 'zeta:load') {
          try {
            currentFile = String(msg.filename || 'document.odt');
            try { FS.mkdir('/tmp/office'); } catch {}
            FS.writeFile('/tmp/office/' + currentFile, new Uint8Array(msg.bytes));
            thrPort.postMessage({ cmd: 'load', filename: currentFile, readOnly: !!msg.readOnly });
          } catch (e) {
            window.parent.postMessage({ type: 'zeta:error', message: String(e && e.message ? e.message : e) }, parentOrigin);
          }
        } else if (msg.type === 'zeta:save') {
          thrPort.postMessage({ cmd: 'save' });
        }
      });

      const s = document.createElement('script');
      s.src = base + 'soffice.js';
      s.onload = () => {
        window.Module.uno_main.then((port) => {
          thrPort = port;
          thrPort.onmessage = (e) => {
            const d = e.data || {};
            if (d.cmd === 'thr_running') {
              window.parent.postMessage({ type: 'zeta:ready' }, parentOrigin);
            } else if (d.cmd === 'ui_ready') {
              window.dispatchEvent(new Event('resize'));
              setTimeout(() => {
                window.dispatchEvent(new Event('resize'));
                window.parent.postMessage({ type: 'zeta:loaded' }, parentOrigin);
              }, 350);
            } else if (d.cmd === 'dirty') {
              window.parent.postMessage({ type: 'zeta:dirty', dirty: true }, parentOrigin);
            } else if (d.cmd === 'saved') {
              try {
                const bytes = FS.readFile('/tmp/office/' + currentFile);
                window.parent.postMessage({ type: 'zeta:saved', bytes: new Uint8Array(bytes) }, parentOrigin);
              } catch (err) {
                window.parent.postMessage({ type: 'zeta:error', message: String(err && err.message ? err.message : err) }, parentOrigin);
              }
            } else if (d.cmd === 'error') {
              window.parent.postMessage({ type: 'zeta:error', message: String(d.message || 'ZetaOffice error') }, parentOrigin);
            }
          };
        });
      };
      s.onerror = () => {
        window.parent.postMessage({ type: 'zeta:error', message: 'Failed to load ZetaOffice runtime (soffice.js)' }, parentOrigin);
      };
      document.body.appendChild(s);
    </script>
  </body>
</html>
`

const OFFICE_THREAD_JS = `'use strict';
let zetajs, css, context, desktop, xModel;

function handleLoad(filename, readOnly) {
  try {
    if (xModel) {
      try { xModel.close(true); } catch {}
      xModel = null;
    }
    const args = [];
    if (readOnly) {
      args.push(new css.beans.PropertyValue({ Name: 'ReadOnly', Value: true }));
    }
    xModel = desktop.loadComponentFromURL('file:///tmp/office/' + filename, '_default', 0, args);
    const ctrl = xModel.getCurrentController();
    const frame = ctrl.getFrame();
    frame.getContainerWindow().FullScreen = true;
    if (readOnly && frame.LayoutManager) {
      try { frame.LayoutManager.setVisible(false); } catch {}
    }
    if (!readOnly && xModel.addModifyListener) {
      try {
        const listener = zetajs.unoObject([css.util.XModifyListener], {
          modified() {
            zetajs.mainPort.postMessage({ cmd: 'dirty' });
          },
          disposing() {}
        });
        xModel.addModifyListener(listener);
      } catch {}
    }
    zetajs.mainPort.postMessage({ cmd: 'ui_ready' });
  } catch (e) {
    zetajs.mainPort.postMessage({ cmd: 'error', message: String(e && e.message ? e.message : e) });
  }
}

Module.zetajs.then((pZetajs) => {
  zetajs = pZetajs;
  css = zetajs.uno.com.sun.star;
  context = zetajs.getUnoComponentContext();
  desktop = css.frame.Desktop.create(context);

  zetajs.mainPort.onmessage = (e) => {
    const d = e.data || {};
    if (d.cmd === 'load') {
      handleLoad(d.filename, !!d.readOnly);
    } else if (d.cmd === 'save') {
      try {
        if (xModel) xModel.store();
        zetajs.mainPort.postMessage({ cmd: 'saved' });
      } catch (err) {
        zetajs.mainPort.postMessage({ cmd: 'error', message: String(err && err.message ? err.message : err) });
      }
    }
  };

  zetajs.mainPort.postMessage({ cmd: 'thr_running' });
});
`

export async function handleZetaProtocol(req: Request): Promise<Response> {
  const url = new URL(req.url)
  const name = path.posix.basename(url.pathname)

  if (name === 'odf-host.html') {
    const nonce = randomBytes(16).toString('base64')
    return new Response(ODF_HOST_HTML.replaceAll('__ZETA_NONCE__', nonce), {
      status: 200,
      headers: { 'content-type': MIME['.html'], ...ISOLATION_HEADERS }
    })
  }
  if (name === 'office_thread.js') {
    return new Response(OFFICE_THREAD_JS, {
      status: 200,
      headers: { 'content-type': MIME['.js'], ...ISOLATION_HEADERS }
    })
  }
  if (name === 'zeta.js') {
    const zetaPath = path.join(app.getAppPath(), 'node_modules', 'zetajs', 'source', 'zeta.js')
    const bytes = await fs.readFile(zetaPath).catch(() => null)
    if (!bytes) return new Response('zeta.js not found', { status: 404 })
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: { 'content-type': MIME['.js'], ...ISOLATION_HEADERS }
    })
  }

  const allowed = new Set(['soffice.js', 'soffice.wasm', 'soffice.data', 'soffice.data.js.metadata'])
  if (!allowed.has(name)) {
    return new Response('not found', { status: 404 })
  }
  // never hand a runtime to the renderer before its bytes match the pinned manifest
  if (!(await verifyZetaOffice())) {
    return new Response('ZetaOffice runtime failed its integrity check', { status: 403 })
  }

  const filePath = path.join(zetaOfficeDir(), name)
  const bytes = await fs.readFile(filePath).catch(() => null)
  if (!bytes) {
    return new Response(`ZetaOffice asset missing: ${name}`, { status: 404 })
  }
  const ext = path.extname(name).toLowerCase()
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      'content-type': MIME[ext] ?? 'application/octet-stream',
      ...ISOLATION_HEADERS
    }
  })
}

export async function handleAppProtocol(req: Request, rendererDir: string): Promise<Response> {
  const url = new URL(req.url)
  let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '')
  if (!rel || rel.endsWith('/')) rel = 'index.html'
  const resolved = path.resolve(rendererDir, rel)
  const root = path.resolve(rendererDir)
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    return new Response('forbidden', { status: 403 })
  }
  const bytes = await fs.readFile(resolved).catch(() => null)
  if (!bytes) return new Response('not found', { status: 404 })
  const ext = path.extname(resolved).toLowerCase()
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      'content-type': MIME[ext] ?? 'application/octet-stream',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp'
    }
  })
}
