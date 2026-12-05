import { t } from './i18n.ts'
import {
  forwardRef,
  lazy,
  Suspense,
  useEffect,
  useImperativeHandle,
  useRef,
  useState
} from 'react'
import { api } from './api'
import type { OfficeKind } from './format'
import {
  installOfficeAssets,
  type OfficeDocHandle,
  type OfficeSaveResult
} from './office-shared'

// file:// fetches (fonts, HarfBuzz) go through main before any engine mounts
installOfficeAssets()

// one chunk per engine: opening a .docx never downloads the spreadsheet or slide editor
const ENGINES = {
  docx: lazy(() => import('./office-docx')),
  pptx: lazy(() => import('./office-pptx')),
  xlsx: lazy(() => import('./office-xlsx')),
  odf: lazy(() => import('./office-odf')),
  csv: lazy(() => import('./office-csv'))
}

/** The window header drives this; the side preview ignores it. */
export type OfficeEditorHandle = {
  save(): Promise<boolean>
}

type Props = {
  path: string
  kind: OfficeKind
  readOnly?: boolean
  theme?: 'dark' | 'light'
  /** changes when the file on disk changes: re-read it (the preview uses mtime:size) */
  stamp?: string
  onDirty?(dirty: boolean): void
  onNote?(msg: string): void
  onSaved?(): void
}

/**
 * The single office viewer/editor used by both the side preview (read-only) and its own window.
 * It reads the package as bytes through main and hands it to the engine for the format; the
 * engines never receive a URL, so nothing here reaches the network.
 */
export const OfficeEditor = forwardRef<OfficeEditorHandle, Props>(function OfficeEditor(
  { path, kind, readOnly, theme = 'dark', stamp, onDirty, onNote, onSaved },
  ref
) {
  const [bytes, setBytes] = useState<Uint8Array | null>(null)
  const [err, setErr] = useState('')
  const child = useRef<OfficeDocHandle>(null)

  useEffect(() => {
    let live = true
    setBytes(null)
    setErr('')
    void api.office
      .read(path)
      .then((r) => {
        if (!live) return
        if ('bytes' in r) setBytes(r.bytes)
        else setErr(r.error)
      })
      .catch((e) => live && setErr(String(e?.message ?? e)))
    return () => {
      live = false
    }
  }, [path, stamp])

  useImperativeHandle(
    ref,
    () => ({ save: () => child.current?.save() ?? Promise.resolve(false) }),
    []
  )

  const finish = (res: OfficeSaveResult): void => {
    if ('ok' in res) {
      onDirty?.(false)
      onSaved?.()
      onNote?.(t('ذخیره شد'))
    } else {
      onNote?.(res.error ? `${t('ذخیره نشد')} — ${res.error}` : t('ذخیره نشد'))
    }
  }

  const Engine = ENGINES[kind]

  return (
    <div className="office-editor">
      {err ? (
        <div className="preview-empty">{err}</div>
      ) : !bytes ? (
        <div className="preview-empty">{t('در حال خواندن…')}</div>
      ) : (
        <Suspense fallback={<div className="preview-empty">{t('در حال بارگذاری ویرایشگر…')}</div>}>
          <Engine
            ref={child}
            path={path}
            bytes={bytes}
            readOnly={!!readOnly}
            theme={theme}
            onDirty={(d) => onDirty?.(d)}
            onSaveDone={finish}
          />
        </Suspense>
      )}
    </div>
  )
})
