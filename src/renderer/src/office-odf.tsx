import { t } from './i18n.ts'
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { baseName } from './format'
import { saveOffice, type OfficeDocHandle, type OfficeDocProps } from './office-shared'

const ZETA_BASE =
  typeof window !== 'undefined' && window.location.protocol === 'mfm-app:'
    ? 'mfm-app://app/__zetaoffice__'
    : 'mfm-zeta://app'
const ZETA_ORIGIN = new URL(ZETA_BASE).origin
const ZETA_HOST_URL = `${ZETA_BASE}/odf-host.html`

/**
 * The ODF viewer/editor (.odt, .ods, .odp) powered by ZetaOffice (LibreOffice WASM + zetajs).
 * Runs inside an isolated mfm-zeta:// iframe so Emscripten pthreads (SharedArrayBuffer) work
 * completely offline without touching the network.
 */
export default forwardRef<OfficeDocHandle, OfficeDocProps>(function OfficeOdf(
  { path, bytes, readOnly, onDirty, onSaveDone },
  ref
) {
  const frameRef = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [err, setErr] = useState('')
  const pendingSave = useRef<{ resolve: (ok: boolean) => void } | null>(null)

  useEffect(() => {
    const onMessage = (ev: MessageEvent): void => {
      if (ev.source !== frameRef.current?.contentWindow) return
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
