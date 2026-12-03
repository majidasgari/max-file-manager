import '@xlsx-editor.dev/core/styles/editor.css'
import { loadSubstituteFonts } from '@xlsx-editor.dev/core/editor'
import { setHarfBuzzWasmUrl } from '@xlsx-editor.dev/core/layout'
import wasm from '@xlsx-editor.dev/core/harfbuzz.wasm?url'
import { XlsxEditor, type XlsxEditorRef } from '@xlsx-editor.dev/react'
import { forwardRef, useImperativeHandle, useRef } from 'react'
import { saveOffice, type OfficeDocHandle, type OfficeDocProps } from './office-shared'

// the engine's own `new URL('harfbuzz.wasm', import.meta.url)` is a file: URL after the build
setHarfBuzzWasmUrl(wasm)

/**
 * The packaged substitute faces in the shape this engine wants. A module-level function keeps the
 * reference stable (`XlsxEditorRoot` reloads the faces when the identity changes); the bytes come
 * through the same `file:` fetch shim as DOCX and PPTX.
 */
const loadFonts = () => loadSubstituteFonts().then((r) => r.sources)

/** The workbook editor. View mode keeps the grid, sheet tabs and zoom but no edit chrome. */
export default forwardRef<OfficeDocHandle, OfficeDocProps>(function OfficeXlsx(
  { path, bytes, readOnly, theme, onDirty, onSaveDone },
  ref
) {
  const editor = useRef<XlsxEditorRef>(null)
  /** the revision the file on disk holds: a later one means unsaved edits */
  const saved = useRef(0)

  const commit = async (out: Uint8Array | null, revision?: number): Promise<boolean> => {
    if (!out) {
      onSaveDone({ error: '' })
      return false
    }
    try {
      const res = await saveOffice(path, out)
      onSaveDone(res)
      if ('ok' in res) {
        if (typeof revision === 'number') saved.current = revision
        onDirty(false)
      }
      return 'ok' in res
    } catch (e) {
      onSaveDone({ error: e instanceof Error ? e.message : String(e) })
      return false
    }
  }

  const save = async (): Promise<boolean> => {
    const out = await editor.current?.saveInTasks().catch(() => null)
    return commit(out?.bytes ?? null, out?.revision)
  }
  useImperativeHandle(ref, () => ({ save }), [path])

  const watch = (revision: number): void => {
    if (!readOnly) onDirty(revision !== saved.current)
  }

  if (readOnly) {
    return (
      <XlsxEditor.Root ref={editor} document={bytes} mode="view" fonts={loadFonts} colorMode={theme}>
        <XlsxEditor.Viewport className="office-fill" style={{ height: '100%' }} label={false}>
          <XlsxEditor.StatusMessage />
          <XlsxEditor.Content />
          <div className="office-xlsx-foot">
            <XlsxEditor.SheetTabs />
            <XlsxEditor.ZoomControl />
          </div>
        </XlsxEditor.Viewport>
      </XlsxEditor.Root>
    )
  }

  return (
    <XlsxEditor
      ref={editor}
      document={bytes}
      mode="edit"
      fonts={loadFonts}
      colorMode={theme}
      className="office-fill"
      style={{ height: '100%' }}
      onChange={(snap) => watch(snap.revision)}
      onSave={(out, savedWorkbook) => void commit(out, savedWorkbook.revision)}
    />
  )
})
