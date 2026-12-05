import { t } from './i18n.ts'
import { useStandalonePrefs } from './Standalone'
import { EpubReader } from './EpubReader'

/**
 * The optional EPUB window. It has no save path: a book is read, never written, so the reader
 * only needs the file bytes and the window chrome.
 */
export function StandaloneEpub({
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
  if (!prefs) return <div className="boot">{t('در حال باز کردن…')}</div>
  return (
    <EpubReader
      path={path}
      titlebar={prefs.titlebar}
      titlebarButtons={prefs.titlebarButtons}
      titlebarSide={prefs.titlebarSide}
      docked={docked}
      onClose={onClose}
    />
  )
}
