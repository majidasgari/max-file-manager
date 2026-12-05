import { t } from './i18n.ts'
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { api } from './api'
import { baseName, fa } from './format'
import { saveOffice, type OfficeDocHandle, type OfficeDocProps } from './office-shared'

/**
 * The engine never shares the app's origin: `mfm-zeta://app` is a different, standard origin
 * from `mfm-app://app`, so the downloaded runtime cannot reach the renderer's DOM or `window.api`
 * even though it is allowed to run scripts and use SharedArrayBuffer.
 */
const ZETA_BASE = 'mfm-zeta://app'
const ZETA_ORIGIN = new URL(ZETA_BASE).origin
const ZETA_PARENT_ORIGIN = typeof window !== 'undefined' ? window.location.origin : ''
const ZETA_HOST_URL = `${ZETA_BASE}/odf-host.html?parent=${encodeURIComponent(ZETA_PARENT_ORIGIN)}`

type ZetaState = {
  installed: boolean
  downloading: boolean
  progress: number
  total: number
  error: string
}

/**
 * The ODF viewer/editor (.odt, .ods, .odp) powered by ZetaOffice (LibreOffice WASM + zetajs).
 * Runs inside an isolated iframe so Emscripten pthreads (SharedArrayBuffer) work completely
 * offline once the runtime has been downloaded into userData.
 */
export default forwardRef<OfficeDocHandle, OfficeDocProps>(function OfficeOdf(
  { path, bytes, readOnly, onDirty, onSaveDone },
  ref
) {
  const frameRef = useRef<HTMLIFrameElement>(null)
  const [zeta, setZeta] = useState<ZetaState | null>(null)
  const [ready, setReady] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [err, setErr] = useState('')
  const pendingSave = useRef<{ resolve: (ok: boolean) => void } | null>(null)

  useEffect(() => {
    let live = true
    void api.office.zetaStatus().then((s) => live && setZeta(s))
    const off = api.office.onZetaStatus((s) => live && setZeta(s))
    return () => {
      live = false
      off()
    }
  }, [])

  useEffect(() => {
    const onMessage = (ev: MessageEvent): void => {
      if (ev.source !== frameRef.current?.contentWindow) return
      if (ev.origin !== ZETA_ORIGIN) return
      const msg = ev.data as { type?: string; dirty?: boolean; bytes?: Uint8Array; message?: string } | null
      if (!msg || typeof msg !== 'object') return

      switch (msg.type) {
        case 'zeta:ready':
          setReady(true)
          break
        case 'zeta:loaded':
          setLoaded(true)
          break
        case 'zeta:dirty':
          if (!readOnly) onDirty(!!msg.dirty)
          break
        case 'zeta:saved': {
          const out = msg.bytes instanceof Uint8Array ? msg.bytes : null
          const pending = pendingSave.current
          pendingSave.current = null
          if (!out) {
            onSaveDone({ error: '' })
            pending?.resolve(false)
            return
          }
          void saveOffice(path, out)
            .then((res) => {
              onSaveDone(res)
              if ('ok' in res) onDirty(false)
              pending?.resolve('ok' in res)
            })
            .catch((e) => {
              onSaveDone({ error: e instanceof Error ? e.message : String(e) })
              pending?.resolve(false)
            })
          break
        }
        case 'zeta:error': {
          const text = msg.message || 'ZetaOffice error'
          setErr(text)
          const pending = pendingSave.current
          if (pending) {
            pendingSave.current = null
            onSaveDone({ error: text })
            pending.resolve(false)
          }
          break
        }
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [path, readOnly, onDirty, onSaveDone])

  useEffect(() => {
    if (!ready) return
    const win = frameRef.current?.contentWindow
    if (!win) return
    setLoaded(false)
    setErr('')
    win.postMessage(
      {
        type: 'zeta:load',
        filename: baseName(path),
        bytes,
        readOnly
      },
      ZETA_ORIGIN
    )
  }, [ready, path, bytes, readOnly])

  useImperativeHandle(
    ref,
    () => ({
      save: () =>
        new Promise<boolean>((resolve) => {
          const win = frameRef.current?.contentWindow
          if (!win || !loaded || readOnly) {
            onSaveDone({ error: '' })
            resolve(false)
            return
          }
          pendingSave.current = { resolve }
          win.postMessage({ type: 'zeta:save' }, ZETA_ORIGIN)
        })
    }),
    [loaded, readOnly, onSaveDone]
  )

  if (!zeta) {
    return <div className="preview-empty">{t('در حال خواندن…')}</div>
  }

  if (!zeta.installed) {
    const pct = zeta.total > 0 ? Math.min(100, Math.round((zeta.progress / zeta.total) * 100)) : 0
    return (
      <div className="preview-empty" style={{ flexDirection: 'column', gap: 10 }}>
        <div>{t('موتور آفلاین ODF (ZetaOffice) هنوز دریافت نشده است')}</div>
        {zeta.downloading ? (
          <div>{t('در حال دریافت… {n}٪', { n: fa(pct) })}</div>
        ) : (
          <button type="button" className="btn primary" onClick={() => void api.office.zetaInstall()}>
            {t('دریافت و نصب موتور ODF (~۵۲ مگابایت)')}
          </button>
        )}
        {zeta.error && <div className="err">{zeta.error}</div>}
      </div>
    )
  }

  return (
    <div className="office-fill" style={{ position: 'relative', width: '100%', height: '100%' }}>
      {!loaded && !err && (
        <div
          className="preview-empty"
          style={{ position: 'absolute', inset: 0, zIndex: 1, background: 'var(--panel)' }}
        >
          {t('در حال خواندن…')}
        </div>
      )}
      {err && (
        <div
          className="preview-empty"
          style={{ position: 'absolute', inset: 0, zIndex: 2, background: 'var(--panel)' }}
        >
          {err}
        </div>
      )}
      <iframe
        ref={frameRef}
        src={ZETA_HOST_URL}
        allow="cross-origin-isolated"
        sandbox="allow-scripts allow-same-origin"
        title={baseName(path)}
        style={{
          width: '100%',
          height: '100%',
          border: 0,
          display: 'block',
          visibility: loaded && !err ? 'visible' : 'hidden'
        }}
      />
    </div>
  )
})
