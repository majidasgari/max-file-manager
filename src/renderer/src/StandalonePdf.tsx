import { t } from './i18n.ts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PDFViewer, type ViewerConfig } from '@embedpdf/viewer-react'
import { api } from './api'
import { useStandalonePrefs } from './Standalone'
import { WindowButtons } from './WindowButtons'
import { ChevronLeftIcon, ChevronRightIcon } from './Icons'
import { baseName } from './format.ts'

type ViewerApi = {
  documents: {
    download(id?: string): Promise<Uint8Array>
    onUnsavedChangesChanged(cb: (v: { hasUnsavedChanges: boolean }) => void): void
  }
}

/**
 * The optional PDF editor window (EmbedPDF, PDFium in a worker). It reads the file as bytes and
 * writes the annotated PDF back over the same file; the viewer's download command is replaced by
 * our save so Ctrl+S never lands in the Downloads folder.
 */
export function StandalonePdf({
  path,
  docked = false,
  onClose
}: {
  path: string
  /** sit in the main window's side panel instead of owning a window */
  docked?: boolean
  onClose?: () => void
}) {
  const prefs = useStandalonePrefs()
  const [bytes, setBytes] = useState<Uint8Array | null>(null)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [unsaved, setUnsaved] = useState(false)
  const [askClose, setAskClose] = useState(false)
  const [saving, setSaving] = useState(false)
  const viewer = useRef<ViewerApi | null>(null)
  const documentId = useRef<string | null>(null)
  /** read synchronously by the close request, which can arrive before React re-renders */
  const dirty = useRef(false)

  useEffect(() => {
    let live = true
    setBytes(null)
    setError('')
    void api.pdf.read(path).then((r) => {
      if (!live) return
      if ('bytes' in r) setBytes(r.bytes)
      else setError(r.error)
    })
    return () => {
      live = false
    }
  }, [path])

  useEffect(() => {
    if (!note) return
    const timer = setTimeout(() => setNote(''), 3200)
    return () => clearTimeout(timer)
  }, [note])

  // The viewer's own `beforeunload` warning is off (`warnBeforeLeaving`); Electron would honour it
  // by cancelling the close with no prompt at all. Instead the main process asks this window when
  // it holds unsaved work, and the dialog below decides between saving, discarding and staying.
  useEffect(() => {
    if (!docked) void api.window.setCloseGuard(unsaved)
  }, [unsaved, docked])

  useEffect(() => {
    if (docked) return
    return api.window.onCloseRequest(() => {
      if (dirty.current) setAskClose(true)
      else void api.window.forceClose()
    })
  }, [docked])

  /** closing means «hide the panel» when docked, «close this window» otherwise */
  const close = (): void => {
    if (docked) onClose?.()
    else void api.window.forceClose()
  }

  useEffect(() => {
    if (!askClose) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !saving) {
        e.preventDefault()
        setAskClose(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [askClose, saving])

  /** Write the document's current bytes over the file; the viewer counts a download as saved. */
  const write = useCallback(
    async (id: string): Promise<boolean> => {
      const v = viewer.current
      if (!v) return false
      setSaving(true)
      try {
        const out = await v.documents.download(id)
        const res = await api.pdf.save(path, out)
        if ('error' in res) {
          setNote(`${t('ذخیره نشد')} — ${res.error}`)
          return false
        }
        setNote(t('PDF ذخیره شد'))
        return true
      } catch (e) {
        setNote(`${t('ذخیره نشد')} — ${e instanceof Error ? e.message : String(e)}`)
        return false
      } finally {
        setSaving(false)
      }
    },
    [path]
  )

  const saveAndClose = async (): Promise<void> => {
    const id = documentId.current
    if (!id || !(await write(id))) return
    close()
  }

  const onReady = useMemo(
    () => (v: ViewerApi) => {
      viewer.current = v
      v.documents.onUnsavedChangesChanged(({ hasUnsavedChanges }) => {
        dirty.current = hasUnsavedChanges
        setUnsaved(hasUnsavedChanges)
      })
    },
    []
  )

  const config = useMemo<ViewerConfig | null>(() => {
    if (!bytes) return null
    return {
      src: bytes,
      locale: prefs?.lang === 'fa' ? 'fa' : 'en',
      warnBeforeLeaving: false,
      onDocumentChange: (id) => {
        documentId.current = id
      },
      commands: [
        {
          id: 'mfm:pdf-save',
          label: t('ذخیره'),
          icon: 'save',
          shortcut: 'Mod+S',
          run: async ({ documentId: id }) => {
            if (id) await write(id)
          }
        }
      ],
      layout: (layout) => layout.replace('document:download', 'mfm:pdf-save')
    }
  }, [bytes, prefs?.lang, write])

  return (
    <div className={'pdfwin' + (docked ? ' docked' : '')}>
      <div className="gallery-head">
        <span className="gallery-name" dir="auto">
          {baseName(path)}
        </span>
        {unsaved && <span className="pill edit">{t('تغییرات ذخیره‌نشده')}</span>}
        {note && <span className="pill">{note}</span>}
        <span className="spacer" />
        {docked && (
          <button className="tb" title={t('بازگشت به فهرست')} onClick={close}>
            {document.documentElement.dir === 'rtl' ? <ChevronRightIcon /> : <ChevronLeftIcon />}
          </button>
        )}
        {!docked && prefs?.titlebar === 'app' && (
          <WindowButtons
            theme={prefs.titlebarButtons}
            side={prefs.titlebarSide}
            style={{
              order: (prefs.titlebarSide === 'left') !== (document.documentElement.dir === 'rtl') ? -1 : 99
            }}
          />
        )}
      </div>
      <div className="pdfwin-body">
        {error ? (
          <div className="boot">{error}</div>
        ) : !config ? (
          <div className="boot">{t('در حال خواندن…')}</div>
        ) : (
          <PDFViewer {...config} onReady={onReady} style={{ width: '100%', height: '100%' }} />
        )}
      </div>
      {askClose && (
        <div className="modal" onMouseDown={() => !saving && setAskClose(false)}>
          <div className="dialog" onMouseDown={(e) => e.stopPropagation()}>
            <div className="dlg-title">{t('تغییرات ذخیره‌نشده')}</div>
            <div className="hint" dir="auto">
              {t('تغییرات این PDF ذخیره نشده است. پیش از بستن ذخیره شود؟')}
            </div>
            {note && (
              <div className="hint" dir="auto">
                {note}
              </div>
            )}
            <div className="dlg-actions">
              <button autoFocus disabled={saving} onClick={() => void saveAndClose()}>
                {saving ? t('در حال ذخیره…') : t('ذخیره و بستن')}
              </button>
              <button disabled={saving} onClick={close}>
                {t('دور انداختن')}
              </button>
              <button disabled={saving} onClick={() => setAskClose(false)}>
                {t('انصراف')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
