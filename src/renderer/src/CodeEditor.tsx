import { t } from './i18n.ts'
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import * as monaco from 'monaco-editor'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'
import JsonWorker from 'monaco-editor/language/json/json.worker?worker'
import CssWorker from 'monaco-editor/language/css/css.worker?worker'
import HtmlWorker from 'monaco-editor/language/html/html.worker?worker'
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker'
import { api } from './api'
import { codeLanguageOf } from './format'

// Monaco builds its language services in workers. Vite bundles each one as its own chunk, so a
// window only pays for what it opens; the CSP already allows same-origin workers.
type MonacoEnv = { getWorker(id: string, label: string): Worker }
const scope = globalThis as typeof globalThis & { MonacoEnvironment?: MonacoEnv }
scope.MonacoEnvironment = {
  getWorker(_id, label) {
    if (label === 'json') return new JsonWorker()
    if (label === 'css' || label === 'scss' || label === 'less') return new CssWorker()
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new HtmlWorker()
    if (label === 'typescript' || label === 'javascript') return new TsWorker()
    return new EditorWorker()
  }
}

/** The window header drives this, like the office editor's handle. */
export type CodeEditorHandle = {
  save(): Promise<boolean>
}

type Props = {
  path: string
  theme?: 'dark' | 'light'
  onDirty?(dirty: boolean): void
  onNote?(msg: string): void
  onSaved?(): void
}

type Loaded = { path: string; text: string }

/**
 * The optional Monaco editor. It reads the file through the same IPC the text editor uses (local
 * or remote), writes it back atomically, and keeps a draft while the buffer differs from disk.
 * Monaco itself never receives a URL, so nothing here reaches the network.
 */
export const CodeEditor = forwardRef<CodeEditorHandle, Props>(function CodeEditor(
  { path, theme = 'dark', onDirty, onNote, onSaved },
  ref
) {
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const model = useRef<monaco.editor.ITextModel | null>(null)
  const saved = useRef('')
  const dirty = useRef(false)
  const saveRef = useRef<() => Promise<boolean>>(async () => false)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [err, setErr] = useState('')
  const [draft, setDraft] = useState<{ text: string; at: number } | null>(null)
  /** bumps on every edit, so the draft is written debounced instead of on each keystroke */
  const [revision, setRevision] = useState(0)

  const language = codeLanguageOf(path) ?? 'plaintext'

  useEffect(() => {
    let live = true
    setLoaded(null)
    setErr('')
    setDraft(null)
    void (async () => {
      const r = await api.readText(path)
      if (!live) return
      if ('error' in r) {
        setErr(r.error)
        return
      }
      saved.current = r.text
      dirty.current = false
      setLoaded({ path, text: r.text })
      // a draft is offered, never applied silently: the file on disk is the truth
      const prev = await api.drafts.get(path).catch(() => null)
      if (!live) return
      if (prev && typeof prev.text === 'string' && prev.text !== r.text) {
        setDraft({ text: prev.text, at: prev.at })
      }
    })()
    return () => {
      live = false
    }
  }, [path])

  const write = async (text: string): Promise<boolean> => {
    const r = await api.writeText(path, text)
    if ('error' in r) {
      onNote?.(`${t('ذخیره نشد')} — ${r.error}`)
      return false
    }
    saved.current = text
    dirty.current = false
    onDirty?.(false)
    onNote?.(t('ذخیره شد'))
    void api.drafts.clear(path)
    setDraft(null)
    onSaved?.()
    return true
  }

  saveRef.current = async (): Promise<boolean> => {
    const m = model.current
    return m ? write(m.getValue()) : false
  }

  // one editor per loaded file: React 19 StrictMode remounts the effect, so every path disposes
  useEffect(() => {
    if (!loaded || !host.current) return
    const uri = /^[a-z][\w+.-]*:\/\//i.test(loaded.path)
      ? monaco.Uri.parse(loaded.path)
      : monaco.Uri.file(loaded.path)
    const m = monaco.editor.createModel(loaded.text, language, uri)
    const ed = monaco.editor.create(host.current, {
      model: m,
      theme: theme === 'dark' ? 'vs-dark' : 'vs',
      automaticLayout: true,
      fontSize: 13,
      fontFamily: "ui-monospace, 'JetBrains Mono', 'DejaVu Sans Mono', monospace",
      lineHeight: 20,
      padding: { top: 8, bottom: 8 },
      minimap: { enabled: true, showSlider: 'mouseover', maxColumn: 90 },
      scrollBeyondLastLine: false,
      smoothScrolling: true,
      cursorBlinking: 'smooth',
      renderWhitespace: 'selection',
      tabSize: 2,
      insertSpaces: true,
      detectIndentation: true,
      bracketPairColorization: { enabled: true },
      guides: { bracketPairs: true, indentation: true },
      stickyScroll: { enabled: false },
      // Persian comments are common here; without this the editor paints them as suspicious
      unicodeHighlight: { ambiguousCharacters: false, invisibleCharacters: false },
      fixedOverflowWidgets: true,
      wordWrap: 'off',
      scrollbar: { verticalScrollbarSize: 12, horizontalScrollbarSize: 12 }
    })
    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => void saveRef.current())
    ed.onDidChangeModelContent(() => {
      const next = m.getValue()
      const isDirty = next !== saved.current
      if (isDirty !== dirty.current) {
        dirty.current = isDirty
        onDirty?.(isDirty)
      }
      setRevision((n) => n + 1)
    })
    ed.focus()
    editor.current = ed
    model.current = m
    return () => {
      // the window may be closing with unsaved work: the draft is the only copy left
      if (dirty.current) void api.drafts.set(path, m.getValue())
      ed.dispose()
      m.dispose()
      editor.current = null
      model.current = null
    }
    // the editor is rebuilt only when a different buffer is loaded, not on every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded])

  // the buffer is kept as a draft while it differs from the file (debounced, then on unmount)
  useEffect(() => {
    if (!loaded || !dirty.current || !model.current) return
    const timer = setTimeout(() => {
      const m = model.current
      if (m && dirty.current) void api.drafts.set(path, m.getValue())
    }, 700)
    return () => clearTimeout(timer)
  }, [revision, loaded, path])

  useEffect(() => {
    monaco.editor.setTheme(theme === 'dark' ? 'vs-dark' : 'vs')
  }, [theme])

  useImperativeHandle(ref, () => ({ save: () => saveRef.current() }), [])

  const restore = (): void => {
    if (!draft || !model.current) return
    model.current.setValue(draft.text)
    setDraft(null)
    editor.current?.focus()
  }

  return (
    <div className="code-editor">
      {draft && (
        <div className="ed-draft">
          <span>
            {t('پیش‌نویس ذخیره‌نشده از {at} پیدا شد', { at: new Date(draft.at).toLocaleString() })}
          </span>
          <button className="btn ghost mini" onClick={restore}>
            {t('بازیابی پیش‌نویس')}
          </button>
          <button
            className="btn ghost mini"
            onClick={() => {
              void api.drafts.clear(path)
              setDraft(null)
            }}
          >
            {t('دور انداختن')}
          </button>
        </div>
      )}
      {err ? (
        <div className="preview-empty">{err}</div>
      ) : !loaded ? (
        <div className="preview-empty">{t('در حال خواندن…')}</div>
      ) : null}
      <div ref={host} className={'code-host' + (err || !loaded ? ' hidden' : '')} />
    </div>
  )
})
