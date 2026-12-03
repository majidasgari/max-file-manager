import '@pptx-editor.dev/core/styles/editor.css'
import { setHarfBuzzWasmUrl } from '@pptx-editor.dev/core/layout'
import { onEditorEvent } from '@pptx-editor.dev/core/editor'
import wasm from '@pptx-editor.dev/core/harfbuzz.wasm?url'
import { PptxEditor, useFonts, type PptxEditorRef } from '@pptx-editor.dev/react'
import { packagedFonts } from '@docx-editor.dev/fonts'
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { systemFonts, systemFontFamilies } from './office-fonts'
import { saveOffice, type OfficeDocHandle, type OfficeDocProps } from './office-shared'

// the engine's own `new URL('harfbuzz.wasm', import.meta.url)` is a file: URL after the build
setHarfBuzzWasmUrl(wasm)

/** The presentation editor. View mode drops the rail, notes and toolbar, leaving the slide. */
export default forwardRef<OfficeDocHandle, OfficeDocProps>(function OfficePptx(
  { path, bytes, readOnly, theme, onDirty, onSaveDone },
  ref
) {
  const editor = useRef<PptxEditorRef>(null)
  /** installed faces first, packaged substitutes for what the machine does not have */
  const fonts = useFonts(systemFonts, packagedFonts())
  const [families, setFamilies] = useState<readonly string[] | undefined>(undefined)
  const unwatch = useRef<(() => void) | null>(null)
  /** the revision the file on disk holds; the first open is 0, so it never counts as an edit */
  const saved = useRef(0)

  useEffect(() => {
    let live = true
    void systemFontFamilies().then((list) => {
      if (live) setFamilies(list)
    })
    return () => {
      live = false
    }
  }, [])

  useEffect(
    () => () => {
      unwatch.current?.()
      unwatch.current = null
    },
    []
  )

  const save = async (): Promise<boolean> => {
    try {
      const out = editor.current?.save()
      if (!out) {
        onSaveDone({ error: '' })
        return false
      }
      const revision = editor.current?.snapshot().revision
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
  useImperativeHandle(ref, () => ({ save }), [path])

  return (
    <PptxEditor
      ref={editor}
      document={bytes}
      mode={readOnly ? 'view' : 'edit'}
      toolbar={!readOnly}
      menu={false}
      slideRail={!readOnly}
      notesPane={!readOnly}
      colorMode={theme}
      fonts={fonts}
      fontFamilies={families}
      className="office-fill"
      // selection and zoom also fire onChange; the `change` event is content only
      onReady={(instance) => {
        unwatch.current?.()
        unwatch.current = onEditorEvent(instance, 'change', () => {
          onDirty(instance.snapshot().revision !== saved.current)
        })
      }}
    />
  )
})
