import { t } from './i18n.ts'
import { api } from './api'
import { useStandalonePrefs } from './Standalone'
import { WindowButtons } from './WindowButtons'
import { baseName } from './format.ts'
import { XIcon } from './Icons'
import { HugeViewer } from './HugeViewer'

/** The large-file viewer window (or the pane's inline viewer): read-only and streaming. */
export function StandaloneHuge({
  path,
  docked = false,
  onClose
}: {
  path: string
  /** sit in the pane's inline viewer instead of owning a window */
  docked?: boolean
  onClose?: () => void
}) {
  const prefs = useStandalonePrefs()
  if (!prefs) return <div className="boot">{t('در حال باز کردن…')}</div>
  return (
    <div className={'codewin hugewin' + (docked ? ' docked' : '')}>
      <div className="gallery-head">
        <span className="gallery-name" dir="auto">
          {baseName(path)}
        </span>
        <span className="spacer" />
        {docked && onClose && (
          <button className="tb tb-close" title={t('بستن')} onClick={onClose}>
            <XIcon size={13} />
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
        <HugeViewer path={path} />
      </div>
    </div>
  )
}
