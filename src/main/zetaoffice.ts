/**
 * Local offline host for ZetaOffice (LibreOffice WASM + zetajs) and COOP/COEP app serving.
 *
 * ZetaOffice uses Emscripten pthreads (SharedArrayBuffer), which Chromium only exposes when
 * the top-level document and the worker/WASM origin are cross-origin isolated (COOP + COEP).
 */
import { app, BrowserWindow } from 'electron'
import { createWriteStream, existsSync, promises as fs } from 'node:fs'
import https from 'node:https'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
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

const ZETA_CDN = 'https://cdn.zetaoffice.net/zetaoffice_latest/'
const ZETA_FILES = ['soffice.js', 'soffice.wasm', 'soffice.data', 'soffice.data.js.metadata'] as const

export type ZetaStatus = {
  installed: boolean
  downloading: boolean
  progress: number
  total: number
  error: string
}

let downloading = false
let progressBytes = 0
let totalBytes = 0
let lastError = ''
let activeDownload: Promise<ZetaStatus> | null = null

export function zetaOfficeDir(): string {
  const userDir = path.join(app.getPath('userData'), 'zetaoffice')
  if (ZETA_FILES.every((f) => existsSync(path.join(userDir, f)))) return userDir
  if (!app.isPackaged) {
    const devDir = path.join(app.getAppPath(), 'resources', 'zetaoffice')
    if (ZETA_FILES.every((f) => existsSync(path.join(devDir, f)))) return devDir
  }
  return userDir
}

export function zetaStatus(): ZetaStatus {
  const dir = zetaOfficeDir()
  const installed = ZETA_FILES.every((f) => existsSync(path.join(dir, f)))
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

function downloadFile(url: string, dest: string, onBytes: (n: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    https
      .get(url, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume()
          void downloadFile(res.headers.location, dest, onBytes).then(resolve, reject)
          return
        }
        if (res.statusCode !== 200) {
          res.resume()
          reject(new Error(`HTTP ${res.statusCode ?? 0} for ${path.basename(dest)}`))
          return
        }
        const len = Number(res.headers['content-length'] ?? 0)
        if (Number.isFinite(len) && len > 0) {
          totalBytes += len
          broadcastStatus()
        }
        res.on('data', (chunk: Buffer) => {
          onBytes(chunk.length)
        })
        const enc = (res.headers['content-encoding'] ?? '').toLowerCase()
        const out = createWriteStream(dest)
        const stream =
          enc === 'br'
            ? pipeline(res, createBrotliDecompress(), out)
            : enc === 'gzip'
              ? pipeline(res, createGunzip(), out)
              : pipeline(res, out)
        void stream.then(resolve, reject)
      })
      .on('error', reject)
  })
}

export function installZetaOffice(): Promise<ZetaStatus> {
  if (activeDownload) return activeDownload
  const current = zetaStatus()
  if (current.installed) return Promise.resolve(current)

  downloading = true
  progressBytes = 0
  totalBytes = 0
  lastError = ''
  broadcastStatus()

  activeDownload = (async () => {
    const dir = path.join(app.getPath('userData'), 'zetaoffice')
    await fs.mkdir(dir, { recursive: true })
    try {
      for (const name of ZETA_FILES) {
        const finalPath = path.join(dir, name)
        if (existsSync(finalPath)) continue
        const partPath = `${finalPath}.part`
        await downloadFile(`${ZETA_CDN}${name}`, partPath, (n) => {
          progressBytes += n
          broadcastStatus()
        })
        await fs.rename(partPath, finalPath)
      }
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

  return activeDownload
}

const ODF_HOST_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'self' mfm-zeta: mfm-app:; script-src 'self' mfm-zeta: mfm-app: blob: 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; worker-src 'self' mfm-zeta: mfm-app: blob:; connect-src 'self' mfm-zeta: mfm-app: blob: data:; style-src 'self' 'unsafe-inline';" />
    <style>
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
  <body onselectstart="event.preventDefault()">
    <canvas id="qtcanvas" contenteditable="true" oncontextmenu="event.preventDefault()"></canvas>
    <script>
      'use strict';
      const canvas = document.getElementById('qtcanvas');
      canvas.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });

      const base = new URL('./', location.href).href;
      let thrPort = null;
      let currentFile = '';

      const reportErr = (msg) => {
        window.parent.postMessage({ type: 'zeta:error', message: String(msg) }, '*');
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
            window.parent.postMessage({ type: 'zeta:error', message: String(e && e.message ? e.message : e) }, '*');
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
              window.parent.postMessage({ type: 'zeta:ready' }, '*');
            } else if (d.cmd === 'ui_ready') {
              window.dispatchEvent(new Event('resize'));
              setTimeout(() => {
                window.dispatchEvent(new Event('resize'));
                window.parent.postMessage({ type: 'zeta:loaded' }, '*');
              }, 350);
            } else if (d.cmd === 'dirty') {
              window.parent.postMessage({ type: 'zeta:dirty', dirty: true }, '*');
            } else if (d.cmd === 'saved') {
              try {
                const bytes = FS.readFile('/tmp/office/' + currentFile);
                window.parent.postMessage({ type: 'zeta:saved', bytes: new Uint8Array(bytes) }, '*');
              } catch (err) {
                window.parent.postMessage({ type: 'zeta:error', message: String(err && err.message ? err.message : err) }, '*');
              }
            } else if (d.cmd === 'error') {
              window.parent.postMessage({ type: 'zeta:error', message: String(d.message || 'ZetaOffice error') }, '*');
            }
          };
        });
      };
      s.onerror = () => {
        window.parent.postMessage({ type: 'zeta:error', message: 'Failed to load ZetaOffice runtime (soffice.js)' }, '*');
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
    return new Response(ODF_HOST_HTML, {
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
  if (url.pathname.startsWith('/__zetaoffice__/')) {
    return handleZetaProtocol(req)
  }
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
