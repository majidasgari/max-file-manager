import { useEffect, useState } from 'react'
import type { Download } from '../../shared/download'
import { api } from './api'
import { t } from './i18n.ts'
import { fa, fmtSize } from './format'
import { SheetHead } from './Sheet'
import { CloudIcon, DownloadIcon, PauseIcon, PlayIcon, XIcon } from './Icons'

const STATE_LABEL: Record<Download['state'], string> = {
  running: 'در جریان',
  paused: 'متوقف',
  done: 'تمام',
  error: 'خطا',
  cancelled: 'لغو‌شده'
}

const percentOf = (d: Download): number | null =>
  d.total && d.total > 0 ? Math.min(100, Math.round((d.done / d.total) * 100)) : null

/**
 * The download manager: one URL, several ranges at once, resumed where it stopped. Every finished
 * file only takes its name when all its ranges are whole; a name already in the folder becomes
 * «name (2).ext» instead of overwriting it.
 */
export function DownloadDialog({
  dir,
  onClose,
  onNote
}: {
  dir: string
  onClose(): void
  onNote(msg: string): void
}) {
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [lanes, setLanes] = useState(4)
  const [busy, setBusy] = useState(false)
  const [list, setList] = useState<Download[]>([])

  useEffect(() => {
    let live = true
    void api.download
      .list()
      .then((l) => live && setList(l))
      .catch(() => {})
    const off = api.download.onUpdate((d) =>
      setList((cur) => {
        const at = cur.findIndex((x) => x.id === d.id)
        if (d.state === 'cancelled') return cur.filter((x) => x.id !== d.id)
        if (at < 0) return [...cur, d]
        const next = [...cur]
        next[at] = d
        return next
      })
    )
    return () => {
      live = false
      off()
    }
  }, [])

  const start = async (): Promise<void> => {
    const link = url.trim()
    if (!link) {
      onNote(t('نشانی دانلود را بگذار'))
      return
    }
    setBusy(true)
    try {
      const d = await api.download.start({
        url: link,
        dir,
        name: name.trim() || undefined,
        lanes
      })
      setList((cur) => [...cur.filter((x) => x.id !== d.id), d])
      setUrl('')
      setName('')
    } catch (e) {
      onNote(t('دانلود شروع نشد — {error}', { error: String((e as Error)?.message ?? e) }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal" onMouseDown={onClose}>
      <div className="dialog download-dialog" onMouseDown={(e) => e.stopPropagation()}>
        <SheetHead
          icon={<DownloadIcon />}
          title={t('دانلود از اینترنت')}
          sub={t('چند اتصال هم‌زمان، ادامه از جای قطع — فقط HTTP و HTTPS')}
        />
        <div className="dl-form">
          <label className="dl-field">
            <span>{t('نشانی')}</span>
            <input
              dir="ltr"
              className="pref-input wide"
              placeholder="https://example.com/file.zip"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void start()
              }}
            />
          </label>
          <label className="dl-field">
            <span>{t('نام فایل')}</span>
            <input
              dir="auto"
              className="pref-input"
              placeholder={t('خودکار از نشانی')}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="dl-field">
            <span>{t('اتصال‌ها')}</span>
            <input
              type="number"
              min={1}
              max={8}
              className="pref-input tiny"
              value={lanes}
              onChange={(e) => setLanes(Math.max(1, Math.min(8, Number(e.target.value) || 1)))}
            />
          </label>
          <button className="btn" disabled={busy} onClick={() => void start()}>
            {t('شروع دانلود')}
          </button>
        </div>
        <div className="dl-dest" title={dir}>
          {t('مقصد:')} <span dir="auto">{dir}</span>
        </div>
        <div className="dl-list">
          {list.map((d) => {
            const pct = percentOf(d)
            return (
              <div className={'dl-row ' + d.state} key={d.id}>
                <span className="dl-name" dir="auto">
                  {d.target ? d.target.split(/[\\/]/).pop() : d.name}
                </span>
                <span className="dl-bar">
                  <i style={{ width: (pct ?? 6) + '%' }} />
                </span>
                <span className="dl-meta">
                  {pct === null ? fmtSize(d.done, false) : `${fa(pct)}٪`}
                  {' · '}
                  {fmtSize(d.done, false)}
                  {d.state === 'running' && d.speed > 0 ? ` · ${fmtSize(Math.round(d.speed), false)}/s` : ''}
                  {` · ${fa(d.lanes)}×`}
                  {` · ${t(STATE_LABEL[d.state])}`}
                </span>
                <span className="dl-actions">
                  {d.state === 'running' && (
                    <button className="btn ghost mini" title={t('توقف')} onClick={() => void api.download.pause(d.id)}>
                      <PauseIcon />
                    </button>
                  )}
                  {d.state === 'paused' && (
                    <button className="btn ghost mini" title={t('ادامه')} onClick={() => void api.download.resume(d.id)}>
                      <PlayIcon />
                    </button>
                  )}
                  {(d.state === 'running' || d.state === 'paused' || d.state === 'error') && (
                    <button
                      className="btn ghost mini"
                      title={t('لغو و پاک‌کردن بخش‌ها')}
                      onClick={() => void api.download.cancel(d.id)}
                    >
                      <XIcon size={12} />
                    </button>
                  )}
                  {d.error && <span className="dl-err" title={d.error}>{d.error}</span>}
                </span>
              </div>
            )
          })}
          {!list.length && (
            <div className="dl-empty">
              <CloudIcon size={18} />
              <span>{t('هنوز دانلودی نیست')}</span>
            </div>
          )}
        </div>
        <div className="dl-foot">
          <span className="dim">{t('فایل ناتمام در فایل‌های .part کنار مقصد می‌ماند و با «ادامه» کامل می‌شود')}</span>
          <button className="btn" onClick={onClose}>
            {t('بستن')}
          </button>
        </div>
      </div>
    </div>
  )
}
