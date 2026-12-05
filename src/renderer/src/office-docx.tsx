import '@docx-editor.dev/core/styles/editor.css'
import { setHarfBuzzWasmUrl } from '@docx-editor.dev/core/layout'
import wasm from '@docx-editor.dev/core/harfbuzz.wasm?url'
import { DocxEditor, useFonts, type DocxEditorRef } from '@docx-editor.dev/react'
import { packagedFonts } from '@docx-editor.dev/fonts'
import { forwardRef, useImperativeHandle, useRef } from 'react'
import { baseName } from './format.ts'
import { systemFonts } from './office-fonts'
import { saveOffice, type OfficeDocHandle, type OfficeDocProps } from './office-shared'

// the engine's own `new URL('harfbuzz.wasm', import.meta.url)` is a file: URL after the build
setHarfBuzzWasmUrl(wasm)

/** The Word editor. `chrome` off is the side-preview form: pages only, no ribbon. */
export default forwardRef<OfficeDocHandle, OfficeDocProps>(function OfficeDocx(
  { path, bytes, readOnly, theme, onDirty, onSaveDone },
  ref
) {
  const editor = useRef<DocxEditorRef>(null)
  /** installed faces first, packaged substitutes for what the machine does not have */
  const fonts = useFonts(systemFonts, packagedFonts())
  /** the package revision the file on disk holds; a later one means unsaved edits */
  const saved = useRef<number | null>(null)

  const save = async (): Promise<boolean> => {
    try {
      const out = await editor.current?.save()
      if (!out) {
        onSaveDone({ error: '' })
        return false
      }
      const revision = editor.current?.getDocumentHandle()?.revision
      const res = await saveOffice(path, new Uint8Array(out))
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
  useImperativeHandle(ref, () => ({ save }), [path])

  return (
    <DocxEditor
      ref={editor}
      document={bytes}
      mode={readOnly ? 'view' : 'edit'}
      chrome={!readOnly}
      colorMode={theme}
      className="office-fill"
      title={baseName(path)}
      fonts={fonts}
      onReady={(instance) => {
        saved.current = instance.getDocumentHandle()?.revision ?? 0
      }}
      // a load/refresh resets the baseline; a real edit increments the package revision
      onChange={(change) => {
        if (change.source) {
          saved.current = change.revision
          onDirty(false)
          return
        }
        onDirty(change.revision !== saved.current)
      }}
      onSave={() => void save()}
    />
  )
})
