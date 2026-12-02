import { useEffect, useRef, useState, type ReactNode } from 'react'
import { t } from './i18n.ts'
import { api } from './api'
import type { Job, JobFile, JobLog } from './api'
import type { ConflictPolicy } from '../../shared/conflict.ts'
import { baseName, fa, fmtSize } from './format'
import {
  CheckIcon,
  ChevronDownIcon,
  ConfirmIcon,
  CopyIcon,
  MinusIcon,
  MoveIcon,
  PauseIcon,
  PlayIcon,
  TrashIcon,
  XIcon
} from './Icons'

export const POLICY_LABEL: Record<ConflictPolicy, string> = {
  keep: 'نگه‌داشتن هر دو',
  overwrite: 'رونویسی',
  skip: 'رد کردن',
  newer: 'فقط جدیدتر'
}

export const STATE_LABEL: Record<Job['state'], string> = {
  queued: 'در صف',
  running: 'در حال اجرا',
  paused: 'مکث',
  done: 'انجام شد',
  cancelled: 'لغو شد',
  error: 'خطا'
}

/** A job that still occupies the queue: it has a bar worth showing and can be paused or cancelled. */
export const isLiveJob = (j: Job): boolean =>
  j.state === 'running' || j.state === 'paused' || j.state === 'queued'

/** 0..100; a finished job is always full even when its measured bytes were zero. */
export function jobPct(j: Job): number {
  if (j.state === 'done') return 100
  if (!j.bytes) return 0
  return Math.min(99, Math.round((j.done / j.bytes) * 100))
}

/** Milliseconds left at the current rate, or null when there is nothing to divide. */
export function jobEta(j: Job): number | null {
  return j.speed > 0 && j.bytes > j.done ? ((j.bytes - j.done) / j.speed) * 1000 : null
}

/** The operation's name, including the conflict policy a copy/move uses. */
export function jobKindText(job: Job): string {
  if (job.kind === 'delete') return t(job.permanent === false ? 'سطل بازیافت' : 'حذف قطعی')
  const base = job.kind === 'copy' ? t('کپی') : t('انتقال')
  return job.conflict && job.conflict !== 'keep'
    ? `${base} · ${t(POLICY_LABEL[job.conflict])}`
    : base
}

export function JobIcon({ job, size = 15 }: { job: Job; size?: number }) {
  if (job.kind === 'delete') return <TrashIcon size={size} />
  return job.kind === 'copy' ? <CopyIcon size={size} /> : <MoveIcon />
}

type Chip = { text: string; tone: string; title?: string }

/**
 * One row of the strip: an icon tile, the label with its state chip, a progress line and a
 * detail line. Everything that is action lives at the inline end, so RTL reads right to left.
 */
export function JobCard({
  tone,
  stateText,
  icon,
  label,
  title,
  kind,
  dest,
  pct,
  chips = [],
  meta,
  paused = false,
  onPause,
  onCancel,
  filesOpen = false,
  onToggleFiles,
  cardRef,
  children
}: {
  tone: string
  stateText: string
  icon: ReactNode
  label: string
  title?: string
  kind: string
  dest?: string
  pct: number
  chips?: Chip[]
  meta: ReactNode
  paused?: boolean
  onPause?: () => void
  onCancel?: () => void
  /** the job's per-file panel is open, so the chevron points down */
  filesOpen?: boolean
  onToggleFiles?: () => void
  cardRef?: (el: HTMLDivElement | null) => void
  children?: ReactNode
}) {
  return (
    <div className={'job ' + tone + (filesOpen ? ' files-open' : '')} ref={cardRef}>
      <div className="job-row">
        <span className="job-ic">{icon}</span>
        <div className="job-main">
          <div className="job-top">
            <span className="job-label" dir="auto" title={title ?? label}>
              {label || '…'}
            </span>
            <span className={'job-chip ' + tone}>{stateText}</span>
            {chips.map((c, i) => (
              <span key={i} className={'job-chip ' + c.tone} title={c.title}>
                {c.text}
              </span>
            ))}
          </div>
          <div className="job-line">
            <span className="job-bar">
              <i style={{ width: pct + '%' }} />
            </span>
            <span className="job-pct">{t('{n}٪', { n: fa(pct) })}</span>
          </div>
          <div className="job-meta">
            <span className="job-kind">{kind}</span>
            {dest && (
              <span className="job-dest" title={dest} dir="ltr">
                <span className="job-arrow">→</span> {baseName(dest)}
              </span>
            )}
            {meta}
          </div>
        </div>
        <span className="job-acts">
          {onToggleFiles && (
            <button
              className={'job-act files' + (filesOpen ? ' on' : '')}
              title={t('جزئیات فایل‌ها')}
              aria-expanded={filesOpen}
              onClick={onToggleFiles}
            >
              <ChevronDownIcon size={13} />
            </button>
          )}
          {onPause && (
            <button className="job-act" title={paused ? t('ادامه') : t('مکث')} onClick={onPause}>
              {paused ? <PlayIcon size={13} /> : <PauseIcon size={13} />}
            </button>
          )}
          {onCancel && (
            <button className="job-act danger" title={t('لغو')} onClick={onCancel}>
              <XIcon size={12} />
            </button>
          )}
        </span>
      </div>
      {children}
    </div>
  )
}

export type FileTab = 'all' | 'copied' | 'skipped' | 'failed'

/** Rows the panel renders at once; a 20k-file copy would otherwise stall the strip. */
const ROWS_SHOWN = 300

/** Parent folder of a path, for the muted prefix of a log line. */
function dirOfFile(p: string): string {
  const name = baseName(p)
  return p.slice(0, Math.max(0, p.length - name.length))
}

/**
 * The per-file log of one job: what reached the destination, what a filter skipped and why, and
 * what failed. Skips and failures come first because they are the reason to open this at all.
 */
export function JobFiles({
  log,
  tab,
  onTab,
  loading,
  kind = 'copy'
}: {
  log: JobLog | null
  tab: FileTab
  onTab(next: FileTab): void
  loading: boolean
  /** a delete did not copy anything, so the success label follows the job */
  kind?: Job['kind']
}) {
  if (!log) {
    return (
      <div className="job-files">
        <div className="jf-empty">{loading ? t('در حال خواندن…') : t('چیزی برای نمایش نیست')}</div>
      </div>
    )
  }
  const groups: Record<FileTab, JobFile[]> = {
    all: [],
    copied: [...log.copied.entries].reverse(),
    skipped: [...log.skipped.entries].reverse(),
    failed: [...log.failed.entries].reverse()
  }
  groups.all = [...groups.failed, ...groups.skipped, ...groups.copied]
  const rows = groups[tab].slice(0, ROWS_SHOWN)
  const counts: Array<{ id: FileTab; label: string; n: number }> = [
    { id: 'all', label: t('همه'), n: log.copied.total + log.skipped.total + log.failed.total },
    {
      id: 'copied',
      label: kind === 'delete' ? t('حذف‌شده') : t('کپی‌شده'),
      n: log.copied.total
    },
    { id: 'skipped', label: t('رد‌شده'), n: log.skipped.total },
    { id: 'failed', label: t('ناموفق'), n: log.failed.total }
  ]
  const hidden = groups[tab].length - rows.length
  const note = (f: JobFile): string => {
    if (f.state === 'skipped') return f.note === 'newer' ? t('مقصد جدیدتر بود') : t('در مقصد از قبل بود')
    if (f.state === 'failed') return f.note ?? ''
    return f.overwrote ? t('رونویسی شد') : ''
  }
  return (
    <div className="job-files">
      <div className="jf-tabs">
        {counts.map(
          (c) =>
            (c.id === 'all' || c.n > 0 || c.id === 'copied') && (
              <button
                key={c.id}
                className={'jf-tab' + (tab === c.id ? ' on' : '') + (c.id !== 'all' && c.n === 0 ? ' zero' : '')}
                onClick={() => onTab(c.id)}
              >
                {c.label}
                <span className="jf-count">{fa(c.n)}</span>
              </button>
            )
        )}
        <span className="spacer" />
        {tab === 'copied' && log.copied.dropped > 0 && (
          <span className="jf-note" title={t('{n} مورد قدیمی‌تر نگاه داشته نشد', { n: fa(log.copied.dropped) })}>
            {t('{n} مورد قدیمی‌تر نگاه داشته نشد', { n: fa(log.copied.dropped) })}
          </span>
        )}
      </div>
      <div className="jf-list">
        {rows.map((f, i) => (
          <div key={i} className={'jf-row ' + f.state} title={f.note}>
            <span className="jf-ic">
              {f.state === 'copied' || f.state === 'removed' ? (
                <CheckIcon size={12} />
              ) : f.state === 'skipped' ? (
                <MinusIcon />
              ) : (
                <ConfirmIcon />
              )}
            </span>
            <span className="jf-path" dir="ltr">
              <span className="jf-dir">{dirOfFile(f.path)}</span>
              <span className="jf-name">{baseName(f.path)}</span>
            </span>
            <span className="jf-size">{f.size ? fmtSize(f.size, false) : ''}</span>
            <span className="jf-why">{note(f)}</span>
          </div>
        ))}
        {rows.length === 0 && <div className="jf-empty">{t('چیزی برای نمایش نیست')}</div>}
        {hidden > 0 && <div className="jf-empty">{t('{n} مورد دیگر…', { n: fa(hidden) })}</div>}
      </div>
    </div>
  )
}

/**
 * The per-file log of the open job. A live job changes constantly, so refetching is throttled:
 * the strip is not hammered at the 120ms update rate, and skipping the work when nothing shown
 * keeps a closed panel free.
 */
export function useJobLog(openId: string | null, sig: string): { log: JobLog | null; loading: boolean } {
  const [state, setState] = useState<{ id: string; data: JobLog | null } | null>(null)
  const [loading, setLoading] = useState(false)
  const lastFetch = useRef(0)

  useEffect(() => {
    if (!openId) {
      setState(null)
      return
    }
    let alive = true
    const wait = Math.max(0, 600 - (Date.now() - lastFetch.current))
    setLoading(true)
    const timer = setTimeout(() => {
      lastFetch.current = Date.now()
      void api.jobs.files(openId).then(
        (data) => {
          if (!alive) return
          setState({ id: openId, data })
          setLoading(false)
        },
        () => {
          if (alive) setLoading(false)
        }
      )
    }, wait)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [openId, sig])

  return { log: state && state.id === openId ? state.data : null, loading }
}
