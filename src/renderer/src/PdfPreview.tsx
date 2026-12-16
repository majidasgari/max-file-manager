import { getLang, t } from './i18n.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { PDFViewer, type ViewerConfig } from '@embedpdf/viewer-react'
import { api } from './api'

/** The two stage calls we need to keep the reader's place across a rebuild. */
type StageApi = {
  getCurrentPageIndex(): number
  getViewpoint(): unknown
  goToPage(page: number, options?: { viewpoint?: unknown }): void
}
type ViewerApi = {
  get(name: string): unknown
  documents: { onOpened(cb: () => void): unknown }
}

type Props = {
  /** file to read when `bytes` is not given */
  path?: string
  /** already-loaded PDF bytes (the markdown editor's freshly built file) */
  bytes?: Uint8Array | null
  /** read-only: the preview panel and the editor's side pane are for looking, not editing */
  readOnly?: boolean
  className?: string
  style?: React.CSSProperties
  /** the app's effective theme: the viewer's chrome and pages follow it */
  theme?: 'dark' | 'light'
  /** changes when the file on disk changes: re-read it and keep the reader's place */
  stamp?: string | number
}

/**
 * The PDF module in its small, read-only form: the same EmbedPDF/PDFium viewer the editor window
 * uses, for the side preview and the markdown editor's split pane.
 */
export function PdfPreview({ path, bytes: given, readOnly = true, className, style, theme = 'light', stamp }: Props) {
  const [bytes, setBytes] = useState<Uint8Array | null>(given ?? null)
  const [err, setErr] = useState('')
  const viewer = useRef<ViewerApi | null>(null)
  /** where the reader was before a rebuild, restored once the new document is open */
  const place = useRef<{ page: number; viewpoint: unknown } | null>(null)
  /** the file the mounted document belongs to: a different one starts at the top */
  const file = useRef<string | undefined>(undefined)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = !!bytes
  }, [bytes])

  const stage = (): StageApi | null => {
    const v = viewer.current
    if (!v) return null
    try {
      return v.get('stage') as StageApi
    } catch {
      return null
    }
  }

  useEffect(() => {
    const sameFile = file.current === path
    file.current = path
    if (!sameFile) place.current = null
    // remember the page/spot of the document being replaced; the viewer stays mounted
    if (sameFile && mounted.current) {
      const st = stage()
      try {
        if (st) place.current = { page: st.getCurrentPageIndex(), viewpoint: st.getViewpoint() }
      } catch {
        place.current = null
      }
    }
    if (given) {
      setBytes(given)
      setErr('')
      return
    }
    if (!path) return
    let live = true
    // a different file must not show the previous document while it loads
    if (!sameFile) {
      setBytes(null)
      setErr('')
    }
    void api.pdf.read(path).then((r) => {
      if (!live) return
      if ('bytes' in r) {
        setBytes(r.bytes)
        setErr('')
      } else setErr(r.error)
    })
    return () => {
      live = false
    }
    // `stamp` (mtime/size) re-reads a file that changed on disk without remounting the viewer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, given, stamp])

  const onReady = (v: ViewerApi) => {
    viewer.current = v
    // a rebuilt document opens at page 1 unless we put the reader back where they were
    v.documents.onOpened(() => {
      const saved = place.current
      if (!saved) return
      place.current = null
      const restore = () => {
        try {
          stage()?.goToPage(saved.page, { viewpoint: saved.viewpoint })
        } catch {
          /* the new document has no such page: stay at the top */
        }
      }
      // pages exist a tick after `opened`; restoring before that lands on page 1 again
      setTimeout(restore, 80)
    })
  }

  const config = useMemo<ViewerConfig | null>(() => {
    if (!bytes) return null
    return { src: bytes, locale: getLang() === 'fa' ? 'fa' : 'en', readOnly, theme }
  }, [bytes, readOnly, theme])

  return (
    <div className={'pdf-preview' + (className ? ' ' + className : '')} style={style}>
      {err ? (
        <div className="preview-empty">{err}</div>
      ) : !config ? (
        <div className="preview-empty">{t('در حال خواندن…')}</div>
      ) : (
        <PDFViewer {...config} onReady={onReady} style={{ width: '100%', height: '100%' }} />
      )}
    </div>
  )
}
