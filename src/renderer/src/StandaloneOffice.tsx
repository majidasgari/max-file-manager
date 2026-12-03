import { t } from './i18n.ts'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useStandalonePrefs } from './Standalone'
import { WindowButtons } from './WindowButtons'
import { ChevronLeftIcon, ChevronRightIcon } from './Icons'
import { baseName, extOfPath, officeKindOf } from './format.ts'
import type { OfficeEditorHandle } from './OfficeEditor'

const OfficeEditor = lazy(() =>
  import('./OfficeEditor').then((m) => ({ default: m.OfficeEditor }))
)

/**
 * The optional office window. It owns the save button and the unsaved badge; the editor inside
 * writes the edited package back over the same file (main keeps one `.mfm-backup`).
 */
export function StandaloneOffice({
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
  const editor = useRef<OfficeEditorHandle>(null)
  const kind = officeKindOf(extOfPath(path))

  useEffect(() => {
    if (!note) return
    const timer = setTimeout(() => setNote(''), 3600)
    return () => clearTimeout(timer)
  }, [note])

  // the packaged editors handle Ctrl+S themselves, but the PPTX one has no save row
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

  if (!prefs) return <div className="boot">{t('در حال باز کردن…')}</div>
  if (!kind) return <div className="boot">{t('این قالب پشتیبانی نمی‌شود')}</div>

  const theme =
    prefs.theme === 'system'
      ? window.matchMedia?.('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : prefs.theme

  return (
    <div className={'officewin' + (docked ? ' docked' : '')}>
      <div className="gallery-head">
        <span className="gallery-name" dir="auto">
          {baseName(path)}
        </span>
        {dirty && <span className="pill edit">{t('تغییرات ذخیره‌نشده')}</span>}
        {note && <span className="pill">{note}</span>}
        <span className="spacer" />
        <button className="btn" onClick={() => void editor.current?.save()}>
          {t('ذخیره')}
        </button>
        {docked && (
          <button className="tb" title={t('بازگشت به فهرست')} onClick={() => onClose?.()}>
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
      <div className="officewin-body">
        <Suspense fallback={<div className="boot">{t('در حال خواندن…')}</div>}>
          <OfficeEditor
            ref={editor}
            path={path}
            kind={kind}
            theme={theme}
            onDirty={setDirty}
            onNote={setNote}
            onSaved={() => setDirty(false)}
          />
        </Suspense>
      </div>
    </div>
  )
}
