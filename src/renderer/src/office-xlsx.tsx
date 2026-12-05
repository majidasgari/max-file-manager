import '@xlsx-editor.dev/core/styles/editor.css'
import { FONT_FAMILY_CHOICES } from '@xlsx-editor.dev/core/editor'
import type { FontSource } from '@xlsx-editor.dev/core'
import { setHarfBuzzWasmUrl } from '@xlsx-editor.dev/core/layout'
import wasm from '@xlsx-editor.dev/core/harfbuzz.wasm?url'
import {
  XlsxEditor,
  useChromeDir,
  useEditorCommand,
  useXlsxEditor,
  type XlsxEditorRef
} from '@xlsx-editor.dev/react'
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState
} from 'react'
import { systemFontFamilies } from './office-fonts'
import { saveOffice, type OfficeDocHandle, type OfficeDocProps } from './office-shared'
import { mergeFontChoices } from './xlsx-font-core'
import { ensureXlsxFamilyLoaded, loadWorkbookFonts } from './xlsx-fonts'

// the engine's own `new URL('harfbuzz.wasm', import.meta.url)` is a file: URL after the build
setHarfBuzzWasmUrl(wasm)

function XlsxSystemFontPicker({
  families,
  onPickFont
}: {
  families: readonly string[]
  onPickFont: (family: string) => Promise<void>
}) {
  const cmd = useEditorCommand('font.family')
  const editor = useXlsxEditor()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const listId = useId()
  const current = cmd.value ?? ''

  useEffect(() => {
    if (current) void onPickFont(current)
  }, [current, onPickFont])

  useEffect(() => {
    if (!open) return
    setQuery('')
    requestAnimationFrame(() => searchRef.current?.focus())
    const onDown = (e: PointerEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setOpen(false)
        editor?.focus()
      }
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, editor])

  const allChoices = useMemo(
    () => mergeFontChoices(FONT_FAMILY_CHOICES, families, current),
    [families, current]
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return allChoices
    return allChoices.filter((name) => name.toLowerCase().includes(q))
  }, [allChoices, query])

  const pick = (family: string): void => {
    setOpen(false)
    void onPickFont(family).finally(() => {
      cmd.execute(family)
      editor?.focus()
    })
  }

  return (
    <div ref={rootRef} className="xlsx-toolbar-dropdown">
      <button
        type="button"
        className="xlsx-toolbar-trigger xlsx-toolbar-select xlsx-toolbar-select-wide"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={`Font family: ${current}`}
        title={cmd.disabledReason ?? 'Font family'}
        aria-disabled={!cmd.isEnabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (cmd.isEnabled) setOpen((v) => !v)
        }}
      >
        <span className="xlsx-toolbar-select-text">{current}</span>
        <svg className="xlsx-toolbar-caret" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
          <path d="M3 4.5L6 7.5L9 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
      {open ? (
        <div className="xlsx-toolbar-popup xlsx-toolbar-list-popup">
          <input
            ref={searchRef}
            type="text"
            className="xlsx-toolbar-entry"
            placeholder="Search fonts..."
            aria-label="Search fonts"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && filtered.length > 0) {
                e.preventDefault()
                pick(filtered[0])
              }
            }}
          />
          <ul id={listId} role="listbox" aria-label="Font family" className="xlsx-toolbar-list">
            {filtered.map((name) => (
              <li
                key={name}
                role="option"
                tabIndex={-1}
                aria-selected={name === current}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(name)}
              >
                {name}
                {name === current ? (
                  <svg className="xlsx-toolbar-check" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                    <path
                      d="M3.5 8.5L6.5 11.5L12.5 4.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

function XlsxFooter() {
  const dir = useChromeDir()
  return (
    <div className="xlsx-footer" dir={dir}>
      <XlsxEditor.SheetTabs />
      <XlsxEditor.ZoomControl />
    </div>
  )
}

/** The workbook editor. View mode keeps the grid, sheet tabs and zoom but no edit chrome. */
export default forwardRef<OfficeDocHandle, OfficeDocProps>(function OfficeXlsx(
  { path, bytes, readOnly, theme, onDirty, onSaveDone },
  ref
) {
  const editor = useRef<XlsxEditorRef>(null)
  const loadedFonts = useRef<readonly FontSource[]>([])
  const [extraFonts, setExtraFonts] = useState<readonly FontSource[] | null>(null)
  const [families, setFamilies] = useState<readonly string[]>([])

  useEffect(() => {
    setExtraFonts(null)
  }, [bytes])

  /** the workbook's own families from the machine, then the packaged substitutes */
  const fonts = useMemo(
    () =>
      extraFonts ??
      (async () => {
        const list = await loadWorkbookFonts(bytes)
        loadedFonts.current = list
        return list
      }),
    [bytes, extraFonts]
  )
  /** the revision the file on disk holds: a later one means unsaved edits */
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

  const ensureFont = useCallback(async (family: string): Promise<void> => {
    const next = await ensureXlsxFamilyLoaded(loadedFonts.current, family)
    if (!next) return
    loadedFonts.current = next
    setExtraFonts(next)
  }, [])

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
      <XlsxEditor.Root ref={editor} document={bytes} mode="view" fonts={fonts} colorMode={theme}>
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

  const handleSave = (out: Uint8Array<ArrayBuffer>, savedWorkbook: { revision: number }): void => {
    void commit(out, savedWorkbook.revision)
  }

  return (
    <XlsxEditor.Root
      ref={editor}
      document={bytes}
      mode="edit"
      fonts={fonts}
      colorMode={theme}
      onChange={(snap) => watch(snap.revision)}
    >
      <XlsxEditor.Viewport className="office-fill" style={{ height: '100%' }}>
        <XlsxEditor.Menu onSave={handleSave} />
        <XlsxEditor.Toolbar onSave={handleSave}>
          <XlsxEditor.Toolbar.Slot slotId="font.family">
            <XlsxSystemFontPicker families={families} onPickFont={ensureFont} />
          </XlsxEditor.Toolbar.Slot>
        </XlsxEditor.Toolbar>
        <XlsxEditor.FormulaBar />
        <XlsxEditor.StatusMessage />
        <XlsxEditor.Content />
        <XlsxFooter />
        <XlsxEditor.ContextMenu />
      </XlsxEditor.Viewport>
    </XlsxEditor.Root>
  )
})
