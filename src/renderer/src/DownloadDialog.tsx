import { useEffect, useMemo, useState } from 'react'
import type { Download } from '../../shared/download'
import { api } from './api'
import { t } from './i18n.ts'
import { fa, fmtSize } from './format'
import { SheetHead } from './Sheet'
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CloudIcon,
  CopyIcon,
  DownloadIcon,
  FileIcon,
  FolderIcon,
  LayersIcon,
  PauseIcon,
  PlayIcon,
  RefreshIcon,
  TrashIcon,
  XIcon
} from './Icons'

type FilterTab = 'all' | 'active' | 'done'

const STATE_LABEL: Record<Download['state'], string> = {
  queued: 'در صف',
  running: 'در جریان',
  paused: 'متوقف',
  done: 'تمام',
  error: 'خطا',
  cancelled: 'لغو‌شده'
}

const percentOf = (d: Download): number | null =>
  d.total && d.total > 0 ? Math.min(100, Math.round((d.done / d.total) * 100)) : null

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

const fmtEta = (remainingBytes: number, speed: number): string | null => {
  if (remainingBytes <= 0 || speed <= 0) return null
  const secs = Math.ceil(remainingBytes / speed)
  if (!Number.isFinite(secs) || secs <= 0) return null
  if (secs < 60) return t('{n} ثانیه مانده', { n: fa(secs) })
  const mins = Math.floor(secs / 60)
  const remS = secs % 60
  if (mins < 60) return remS > 0 ? t('{m} د {s} ث', { m: fa(mins), s: fa(remS) }) : t('{n} دقیقه مانده', { n: fa(mins) })
  const hrs = Math.floor(mins / 60)
  const remM = mins % 60
  return t('{h} س {m} د', { h: fa(hrs), m: fa(remM) })
}

/**
 * Modern download manager: multi-range HTTP(S) downloads, automatic queue with configurable
 * concurrency, persistent resume across pause/error/restart, and batch URL support.
 */
export function DownloadDialog({
  dir,
  onClose,
  onNote,
  onReveal
}: {
  dir: string
  onClose(): void
  onNote(msg: string): void
  onReveal?(folder: string): void
}) {
  const [url, setUrl] = useState('')
  const [batchMode, setBatchMode] = useState(false)
  const [name, setName] = useState('')
  const [lanes, setLanes] = useState(4)
  const [saveDir, setSaveDir] = useState(dir)
  const [maxConcurrent, setMaxConcurrent] = useState(2)
  const [filter, setFilter] = useState<FilterTab>('all')
  const [busy, setBusy] = useState(false)
  const [list, setList] = useState<Download[]>([])

  useEffect(() => {
    setSaveDir(dir)
  }, [dir])

  // a link copied anywhere else is how a download usually starts: show it in the field instead of
  // making the user paste it, unless the field already has something of its own
  useEffect(() => {
    let live = true
    void api.clipboard
      .readText()
      .then((text) => {
        const link = String(text ?? '').trim()
        if (!live || !/^https?:\/\/\S+$/i.test(link)) return
        setUrl((cur) => cur || link)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    let live = true
    void api.download
      .list()
      .then((l) => live && setList(l))
      .catch(() => {})
    void api.download
      .getConfig()
      .then((c) => live && setMaxConcurrent(c.maxConcurrent))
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

  const start = async (queueOnly = false): Promise<void> => {
    const rawLines = batchMode
      ? url
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [url.trim()].filter(Boolean)

    if (!rawLines.length) {
      onNote(t('نشانی دانلود را بگذار'))
      return
    }
    setBusy(true)
    const errors: string[] = []
    try {
      for (const link of rawLines) {
        try {
          const d = await api.download.start({
            url: link,
            dir: saveDir,
            name: !batchMode && name.trim() ? name.trim() : undefined,
            lanes,
            queueOnly: queueOnly || (batchMode && rawLines.length > 1 && queueOnly)
          })
          setList((cur) => [...cur.filter((x) => x.id !== d.id), d])
        } catch (e) {
          errors.push(String((e as Error)?.message ?? e))
        }
      }
      if (!errors.length) {
        setUrl('')
        setName('')
      } else {
        onNote(t('دانلود شروع نشد — {error}', { error: errors[0] }))
      }
    } finally {
      setBusy(false)
    }
  }

  const pickSaveDir = async (): Promise<void> => {
    const picked = await api.download.pickDir(saveDir)
    if (picked) setSaveDir(picked)
  }

  const changeConcurrent = async (val: number): Promise<void> => {
    setMaxConcurrent(val)
    const cfg = await api.download.setConfig({ maxConcurrent: val })
    setMaxConcurrent(cfg.maxConcurrent)
  }

  const counts = useMemo(() => {
    let running = 0
    let queued = 0
    let pausedOrErr = 0
    let done = 0
    let speed = 0
    for (const d of list) {
      if (d.state === 'running') {
        running++
        speed += d.speed
      } else if (d.state === 'queued') {
        queued++
      } else if (d.state === 'paused' || d.state === 'error') {
        pausedOrErr++
      } else if (d.state === 'done') {
        done++
      }
    }
    return {
      all: list.length,
      active: running + queued + pausedOrErr,
      running,
      queued,
      pausedOrErr,
      done,
      speed
    }
  }, [list])

  const visible = useMemo(() => {
    if (filter === 'active') return list.filter((d) => d.state !== 'done')
    if (filter === 'done') return list.filter((d) => d.state === 'done')
    return list
  }, [list, filter])

  const copyLink = (link: string): void => {
    void navigator.clipboard?.writeText(link)
    onNote(t('نشانی کپی شد'))
  }

  return (
    <div className="modal" onMouseDown={onClose}>
      <div className="dialog download-dialog" onMouseDown={(e) => e.stopPropagation()}>
        <div className="dl-head-wrap">
          <SheetHead
            icon={<DownloadIcon />}
            title={t('دانلود از اینترنت')}
            sub={t('چند اتصال هم‌زمان، صف خودکار و ادامه از جای قطع — فقط HTTP و HTTPS')}
          />
          {list.length > 0 && (
            <div className="dl-summary">
              {counts.running > 0 && (
                <span className="dl-pill active">
                  {fa(counts.running)} {t('فعال')}
                  {counts.speed > 0 ? ` · ${fmtSize(Math.round(counts.speed), false)}/s` : ''}
                </span>
              )}
              {counts.queued > 0 && (
                <span className="dl-pill queued">
                  {fa(counts.queued)} {t('در صف')}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="dl-composer">
          <div className="dl-url-row">
            {batchMode ? (
              <textarea
                dir="ltr"
                rows={3}
                className="pref-input dl-url-area"
                placeholder={t('هر نشانی را در یک خط بگذارید…')}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            ) : (
              <input
                dir="ltr"
                className="pref-input dl-url-input"
                placeholder="https://example.com/file.zip"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void start(false)
                }}
              />
            )}
            <div className="dl-cta-group">
              <button
                className="btn"
                disabled={busy}
                onClick={() => void start(false)}
                title={t('شروع دانلود (یا افزودن به صف اگر ظرفیت پر باشد)')}
              >
                <DownloadIcon size={14} />
                <span>{batchMode ? t('دانلود همه') : t('شروع دانلود')}</span>
              </button>
              <button
                className="btn ghost"
                disabled={busy}
                onClick={() => void start(true)}
                title={t('افزودن به صف بدون شروع فوری')}
              >
                <span>{t('صف')}</span>
              </button>
            </div>
          </div>

          <div className="dl-options-row">
            {!batchMode && (
              <label className="dl-opt-field dl-opt-name">
                <span>{t('نام فایل')}</span>
                <input
                  dir="auto"
                  className="pref-input"
                  placeholder={t('خودکار از نشانی')}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            <label className="dl-opt-field dl-opt-lanes">
              <span>{t('اتصال‌ها')}</span>
              <select
                className="pref-input"
                value={lanes}
                onChange={(e) => setLanes(Number(e.target.value) || 4)}
              >
                {[1, 2, 4, 6, 8].map((n) => (
                  <option key={n} value={n}>
                    {fa(n)}×
                  </option>
                ))}
              </select>
            </label>
            <div className="dl-opt-field dl-opt-dest">
              <span>{t('مقصد')}</span>
              <div className="dl-dest-box">
                <FolderIcon size={13} />
                <span className="dl-dest-path" dir="ltr" title={saveDir}>
                  {saveDir}
                </span>
                <button type="button" className="btn ghost mini" onClick={() => void pickSaveDir()}>
                  {t('تغییر')}
                </button>
              </div>
            </div>
            <button
              type="button"
              className={`btn ghost mini dl-batch-toggle ${batchMode ? 'is-on' : ''}`}
              onClick={() => setBatchMode((b) => !b)}
              title={t('وارد کردن چند نشانی هم‌زمان')}
            >
              <LayersIcon />
              <span>{t('چندتایی')}</span>
            </button>
          </div>
        </div>

        <div className="dl-toolbar">
          <div className="dl-tabs" role="tablist">
            <button
              type="button"
              className={`dl-tab ${filter === 'all' ? 'active' : ''}`}
              onClick={() => setFilter('all')}
            >
              {t('همه')} <span className="dl-tab-n">{fa(counts.all)}</span>
            </button>
            <button
              type="button"
              className={`dl-tab ${filter === 'active' ? 'active' : ''}`}
              onClick={() => setFilter('active')}
            >
              {t('فعال و صف')} <span className="dl-tab-n">{fa(counts.active)}</span>
            </button>
            <button
              type="button"
              className={`dl-tab ${filter === 'done' ? 'active' : ''}`}
              onClick={() => setFilter('done')}
            >
              {t('تمام‌شده')} <span className="dl-tab-n">{fa(counts.done)}</span>
            </button>
          </div>

          <div className="dl-queue-controls">
            <label className="dl-concurrent" title={t('تعداد دانلود هم‌زمان در صف')}>
              <span>{t('هم‌زمان:')}</span>
              <select
                className="pref-input dl-conc-select"
                value={maxConcurrent}
                onChange={(e) => void changeConcurrent(Number(e.target.value))}
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {fa(n)}
                  </option>
                ))}
              </select>
            </label>
            {counts.running + counts.queued > 0 && (
              <button
                type="button"
                className="btn ghost mini"
                onClick={() => void api.download.pauseAll().then(setList)}
                title={t('توقف همه')}
              >
                <PauseIcon size={13} />
                <span>{t('توقف همه')}</span>
              </button>
            )}
            {counts.pausedOrErr > 0 && (
              <button
                type="button"
                className="btn ghost mini"
                onClick={() => void api.download.resumeAll().then(setList)}
                title={t('ادامهٔ همه')}
              >
                <PlayIcon size={13} />
                <span>{t('ادامهٔ همه')}</span>
              </button>
            )}
            {counts.done > 0 && (
              <button
                type="button"
                className="btn ghost mini"
                onClick={() => void api.download.clearDone().then(setList)}
                title={t('پاک کردن تمام‌شده‌ها از فهرست')}
              >
                <TrashIcon size={13} />
                <span>{t('پاک‌سازی')}</span>
              </button>
            )}
          </div>
        </div>

        <div className="dl-list">
          {visible.map((d, idx) => {
            const pct = percentOf(d)
            const host = hostOf(d.url)
            const eta =
              d.state === 'running' && d.total && d.speed > 0
                ? fmtEta(d.total - d.done, d.speed)
                : null
            const fileName = d.target ? d.target.split(/[\\/]/).pop() : d.name

            return (
              <div className={'dl-item ' + d.state} key={d.id}>
                <div className="dl-item-icon">
                  <FileIcon size={16} />
                </div>

                <div className="dl-item-main">
                  <div className="dl-item-top">
                    <span className="dl-name" dir="auto" title={d.target ?? d.name}>
                      {fileName}
                    </span>
                    {host && (
                      <span className="dl-host" dir="ltr" title={d.url}>
                        {host}
                      </span>
                    )}
                    <span className={`dl-badge ${d.state}`}>{t(STATE_LABEL[d.state])}</span>
                    {!d.resumable && d.state !== 'done' && (
                      <span className="dl-badge single" title={t('سرور از ادامهٔ دانلود پشتیبانی نمی‌کند')}>
                        {t('بدون ادامه')}
                      </span>
                    )}
                  </div>

                  <div className="dl-bar">
                    <i
                      style={{
                        width: d.state === 'done' ? '100%' : `${pct ?? (d.state === 'running' ? 18 : 4)}%`
                      }}
                    />
                  </div>

                  <div className="dl-item-sub">
                    <span className="dl-meta">
                      {d.total ? (
                        <>
                          {fmtSize(d.done, false)} / {fmtSize(d.total, false)}
                          {pct !== null ? ` (${fa(pct)}٪)` : ''}
                        </>
                      ) : (
                        fmtSize(d.done, false)
                      )}
                      {d.state === 'running' && d.speed > 0 && ` · ${fmtSize(Math.round(d.speed), false)}/s`}
                      {eta && ` · ${eta}`}
                      {` · ${fa(d.lanes)}×`}
                    </span>
                    {d.error && (
                      <span className="dl-err" title={d.error}>
                        {d.error}
                      </span>
                    )}
                  </div>
                </div>

                <div className="dl-actions">
                  {d.state === 'running' && (
                    <button
                      type="button"
                      className="btn ghost mini"
                      title={t('توقف')}
                      onClick={() => void api.download.pause(d.id)}
                    >
                      <PauseIcon size={14} />
                    </button>
                  )}
                  {(d.state === 'paused' || d.state === 'error') && (
                    <button
                      type="button"
                      className="btn ghost mini"
                      title={d.state === 'error' ? t('تلاش دوباره / ادامه') : t('ادامه')}
                      onClick={() => void api.download.resume(d.id)}
                    >
                      {d.state === 'error' ? <RefreshIcon /> : <PlayIcon size={14} />}
                    </button>
                  )}
                  {d.state === 'queued' && (
                    <>
                      <button
                        type="button"
                        className="btn ghost mini"
                        title={t('شروع فوری')}
                        onClick={() => void api.download.startNow(d.id)}
                      >
                        <PlayIcon size={14} />
                      </button>
                      {filter === 'all' && idx > 0 && (
                        <button
                          type="button"
                          className="btn ghost mini"
                          title={t('بالا بردن در صف')}
                          onClick={() => void api.download.move(d.id, 'up').then(setList)}
                        >
                          <ArrowUpIcon size={14} />
                        </button>
                      )}
                      {filter === 'all' && idx < visible.length - 1 && (
                        <button
                          type="button"
                          className="btn ghost mini"
                          title={t('پایین بردن در صف')}
                          onClick={() => void api.download.move(d.id, 'down').then(setList)}
                        >
                          <ArrowDownIcon size={14} />
                        </button>
                      )}
                    </>
                  )}
                  {d.state === 'done' && d.target && (
                    <>
                      <button
                        type="button"
                        className="btn ghost mini"
                        title={t('باز کردن فایل')}
                        onClick={() => void api.open(d.target!)}
                      >
                        <PlayIcon size={14} />
                      </button>
                      {onReveal && (
                        <button
                          type="button"
                          className="btn ghost mini"
                          title={t('نمایش در پوشه')}
                          onClick={() => {
                            onReveal(d.dir)
                            onClose()
                          }}
                        >
                          <FolderIcon size={14} />
                        </button>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    className="btn ghost mini"
                    title={t('کپی نشانی')}
                    onClick={() => copyLink(d.url)}
                  >
                    <CopyIcon size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn ghost mini"
                    title={d.state === 'done' ? t('حذف از فهرست') : t('لغو و پاک‌کردن بخش‌ها')}
                    onClick={() => void api.download.cancel(d.id)}
                  >
                    <XIcon size={12} />
                  </button>
                </div>
              </div>
            )
          })}

          {!visible.length && (
            <div className="dl-empty">
              <CloudIcon size={24} />
              <div className="dl-empty-text">
                <strong>{list.length ? t('موردی در این بخش نیست') : t('هنوز دانلودی نیست')}</strong>
                <span>{t('نشانی فایل را بالا بگذارید یا از حالت چندتایی برای افزودن صف استفاده کنید')}</span>
              </div>
            </div>
          )}
        </div>

        <div className="dl-foot">
          <span className="dim">
            {t('فایل‌های ناتمام در .part کنار مقصد نگه داشته می‌شوند و با «ادامه» یا پس از راه‌اندازی دوباره کامل می‌شوند')}
          </span>
          <button className="btn" onClick={onClose}>
            {t('بستن')}
          </button>
        </div>
      </div>
    </div>
  )
}
