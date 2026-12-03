import { t } from './i18n.ts'
import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import { useStandalonePrefs } from './Standalone'
import { WindowButtons } from './WindowButtons'
import { ChevronLeftIcon, ChevronRightIcon } from './Icons'
import { baseName, codeLanguageOf } from './format.ts'
import { CodeEditor, type CodeEditorHandle } from './CodeEditor'

/**
 * The optional code window (Monaco). It owns the save button, the unsaved badge and the
 * close-confirmation, exactly like the PDF window: the editor inside only owns the buffer.
 */
export function StandaloneCode({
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
  const [dirty, setDirty] = useState(false)
  const [note, setNote] = useState('')
  const [askClose, setAskClose] = useState(false)
  const [saving, setSaving] = useState(false)
  const editor = useRef<CodeEditorHandle>(null)
  /** the close request can arrive before React re-renders, so the guard reads this ref */
  const dirtyRef = useRef(false)

  useEffect(() => {
    if (!note) return
    const timer = setTimeout(() => setNote(''), 3600)
    return () => clearTimeout(timer)
  }, [note])

  useEffect(() => {
    if (!docked) void api.window.setCloseGuard(dirty)
  }, [dirty, docked])

  useEffect(() => {
    if (docked) return
    return api.window.onCloseRequest(() => {
      if (dirtyRef.current) setAskClose(true)
      else void api.window.forceClose()
    })
  }, [docked])

  /** closing means «hide the panel» when docked, «close this window» otherwise */
  const close = (): void => {
    if (docked) onClose?.()
    else void api.window.forceClose()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void editor.current?.save()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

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

  if (!prefs) return <div className="boot">{t('در حال باز کردن…')}</div>

  const theme =
    prefs.theme === 'system'
      ? window.matchMedia?.('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : prefs.theme

  const saveAndClose = async (): Promise<void> => {
    setSaving(true)
    const ok = await editor.current?.save()
    setSaving(false)
    if (ok) close()
  }

  return (
    <div className={'codewin' + (docked ? ' docked' : '')}>
      <div className="gallery-head">
        <span className="gallery-name" dir="auto">
          {baseName(path)}
        </span>
        <span className="pill">{codeLanguageOf(path) ?? 'plaintext'}</span>
        {dirty && <span className="pill edit">{t('تغییرات ذخیره‌نشده')}</span>}
        {note && <span className="pill">{note}</span>}
        <span className="spacer" />
        <button className="btn" disabled={!dirty} onClick={() => void editor.current?.save()}>
          {t('ذخیره')}
        </button>
        {docked && (
          <button className="tb" title={t('بازگشت به فهرست')} onClick={close}>
            {document.documentElement.dir === 'rtl' ? <ChevronRightIcon /> : <ChevronLeftIcon />}
          </button>
        )}
        {!docked && prefs.titlebar === 'app' && (
          <WindowButtons
            theme={prefs.titlebarButtons}
            side={prefs.titlebarSide}
            style={{
              order: (prefs.titlebarSide === 'left') !== (document.documentElement.dir === 'rtl') ? -1 : 99
            }}
          />
        )}
      </div>
      <div className="codewin-body">
        <CodeEditor
          ref={editor}
          path={path}
          theme={theme}
          onDirty={(d) => {
            dirtyRef.current = d
            setDirty(d)
          }}
          onNote={setNote}
          onSaved={() => setDirty(false)}
        />
      </div>
      {askClose && (
        <div className="modal" onMouseDown={() => !saving && setAskClose(false)}>
          <div className="dialog" onMouseDown={(e) => e.stopPropagation()}>
            <div className="dlg-title">{t('تغییرات ذخیره‌نشده')}</div>
            <div className="hint" dir="auto">
              {t('تغییرات این فایل ذخیره نشده است. پیش از بستن ذخیره شود؟')}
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
