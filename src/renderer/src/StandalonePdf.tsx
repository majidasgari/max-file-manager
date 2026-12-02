import { t } from './i18n.ts'
import { useEffect, useMemo, useState } from 'react'
import { PDFViewer, type ViewerConfig } from '@embedpdf/viewer-react'
import { api } from './api'
import { useStandalonePrefs } from './Standalone'
import { WindowButtons } from './WindowButtons'
import { baseName } from './format.ts'

/**
 * The optional PDF editor window (EmbedPDF, PDFium in a worker). It reads the file as bytes and
 * writes the annotated PDF back over the same file; the viewer's download command is replaced by
 * our save so Ctrl+S never lands in the Downloads folder.
 */
export function StandalonePdf({ path }: { path: string }) {
  const prefs = useStandalonePrefs()
  const [bytes, setBytes] = useState<Uint8Array | null>(null)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [unsaved, setUnsaved] = useState(false)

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

  const onReady = useMemo(
    () => (viewer: {
      documents: { onUnsavedChangesChanged(cb: (v: { hasUnsavedChanges: boolean }) => void): void }
    }) => {
      viewer.documents.onUnsavedChangesChanged(({ hasUnsavedChanges }) => setUnsaved(hasUnsavedChanges))
    },
    []
  )

  const config = useMemo<ViewerConfig | null>(() => {
    if (!bytes) return null
    return {
      src: bytes,
      locale: prefs?.lang === 'fa' ? 'fa' : 'en',
      commands: [
        {
          id: 'mfm:pdf-save',
          label: t('ذخیره'),
          icon: 'save',
          shortcut: 'Mod+S',
          run: async ({ viewer, documentId }) => {
            if (!documentId) return
            const out = await viewer.documents.download(documentId)
            const res = await api.pdf.save(path, out)
            setNote('error' in res ? `${t('ذخیره نشد')} — ${res.error}` : t('PDF ذخیره شد'))
          }
        }
      ],
      layout: (layout) => layout.replace('document:download', 'mfm:pdf-save')
    }
  }, [bytes, prefs?.lang, path])

  return (
    <div className="pdfwin">
      <div className="gallery-head">
        <span className="gallery-name" dir="auto">
          {baseName(path)}
        </span>
        {unsaved && <span className="pill edit">{t('تغییرات ذخیره‌نشده')}</span>}
        {note && <span className="pill">{note}</span>}
        <span className="spacer" />
        {prefs?.titlebar === 'app' && (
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
    </div>
  )
}
