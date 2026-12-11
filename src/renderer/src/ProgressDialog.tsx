import { useState } from 'react'
import { t } from './i18n.ts'
import type { Job } from './api'
import { baseName, fa, fmtSize } from './format'
import { durationText } from './sync-view.ts'
import {
  ChevronDownIcon,
  CopyIcon,
  GaugeIcon,
  MoveIcon,
  PauseIcon,
  PlayIcon,
  TrashIcon,
  XIcon
} from './Icons'
import {
  isLiveJob,
  JobFiles,
  jobEta,
  jobPct,
  useJobLog,
  type FileTab
} from './JobCard'

type Props = {
  jobs: Job[]
  /** the bottom strip is currently visible under this dialog */
  stripOpen: boolean
  onToggleStrip(): void
  onPause(id: string): void
  onResume(id: string): void
  onCancel(id: string): void
  /** hold or release every waiting job in the queue */
  onHoldAll(on: boolean): void
  /** collapse to the bottom strip without stopping anything */
  onMinimize(): void
}

const KIND_TITLE: Record<Job['kind'], string> = {
  copy: 'در حال کپی',
  move: 'در حال انتقال',
  delete: 'در حال حذف'
}

function KindIcon({ kind }: { kind: Job['kind'] }) {
  if (kind === 'delete') return <TrashIcon size={16} />
  return kind === 'copy' ? <CopyIcon size={16} /> : <MoveIcon />
}

/**
 * Windows-style progress window: one headline bar for the operation that is running, its live
 * numbers, and the per-file log behind «جزئیات». The engine runs one job at a time, so the
 * running job *is* the overall progress; the queue is only a count.
 */
export function ProgressDialog({
  jobs,
  stripOpen,
  onToggleStrip,
  onPause,
  onResume,
  onCancel,
  onHoldAll,
  onMinimize
}: Props) {
  const live = jobs.filter(isLiveJob)
  /** the job the details panel follows: the running one, or the first waiting one */
  const main = live.find((j) => j.state === 'running') ?? live[0]
  const [openId, setOpenId] = useState<string | null>(null)
  const [tab, setTab] = useState<FileTab>('all')

  const openJob = live.find((j) => j.id === openId) ?? null
  const sig = openJob
    ? `${openJob.state}:${openJob.filesDone}:${openJob.skipped ?? 0}:${openJob.errors.length}`
    : ''
  const { log, loading } = useJobLog(openId, sig)

  if (!main) return null
  const pct = jobPct(main)
  const eta = jobEta(main)
  const measuring = main.state === 'running' && main.bytes === 0
  // nothing accounted for yet: a trash call or the first chunk is in flight, so the bar is honest
  // only as an indeterminate pulse instead of a frozen 0%
  const pending = (main.state === 'running' && main.done === 0) || main.state === 'queued'
  const queued = live.filter((j) => j.state === 'queued').length
  /** the queue will not advance until «شروع صف» */
  const heldQueue = live.some((j) => j.state === 'queued' && !!j.hold)
  const onDetails = openId === main.id

  return (
    <div className="jobdlg-wrap">
      <div className="dialog jobdlg" role="dialog" aria-label={t(KIND_TITLE[main.kind])}>
        <div className="jobdlg-head">
          <span className={'jobdlg-ic ' + main.kind}>
            <KindIcon kind={main.kind} />
          </span>
          <div className="jobdlg-titles">
            <div className="dialog-title">
              {t(main.state === 'queued' ? 'در صف' : KIND_TITLE[main.kind])}
              <span className="dialog-sub" dir="auto" title={main.label}>
                {main.label}
              </span>
            </div>
            <div className="jobdlg-sub" dir="auto" title={main.dest || undefined}>
              {main.dest ? (
                <>
                  <span className="job-arrow">→</span> <span dir="ltr">{baseName(main.dest)}</span>
                </>
              ) : (
                t(main.permanent === false ? 'سطل بازیافت' : 'حذف قطعی')
              )}
            </div>
          </div>
          <button
            className={'jobdlg-min' + (stripOpen ? ' on' : '')}
            title={stripOpen ? t('پنهان کردن نوار عملیات‌ها') : t('نمایش نوار عملیات‌ها')}
            aria-pressed={stripOpen}
            onClick={onToggleStrip}
          >
            <GaugeIcon size={13} />
            <span>{t('نوار عملیات')}</span>
          </button>
          <button className="jobdlg-min" title={t('ادامه در پس‌زمینه')} onClick={onMinimize}>
            <ChevronDownIcon size={13} />
            <span>{t('پس‌زمینه')}</span>
          </button>
        </div>

        <div className="jobdlg-line">
          <span className={'jobdlg-bar' + (pending ? ' scan' : '')}>
            <i style={{ width: (pending ? 35 : pct) + '%' }} />
          </span>
          <span className="jobdlg-pct">{pending ? '…' : t('{n}٪', { n: fa(pct) })}</span>
        </div>

        <div className="jobdlg-meta">
          {main.state === 'queued' ? (
            <span>{t('در انتظار شروع')}</span>
          ) : measuring ? (
            <span>{t('در حال شمارش…')}</span>
          ) : (
            <>
              <span>
                {t('{n} از {m}', {
                  n: fmtSize(main.done, false),
                  m: fmtSize(main.bytes, false)
                })}
              </span>
              {!!main.speed && <span>{fmtSize(main.speed, false)}/s</span>}
              {eta != null && <span>{t('{t} باقی', { t: fa(durationText(eta)) })}</span>}
              {!!main.files && (
                <span>
                  {main.kind === 'delete'
                    ? t('{n} از {m} مورد', { n: fa(main.filesDone), m: fa(main.files) })
                    : t('{n} از {m} فایل', { n: fa(main.filesDone), m: fa(main.files) })}
                </span>
              )}
            </>
          )}
          {queued > 0 && <span>{t('{n} در صف', { n: fa(queued) })}</span>}
        </div>

        {main.current && main.current !== main.label && (
          <div className="jobdlg-current" dir="auto" title={main.current}>
            {main.current}
          </div>
        )}

        {main.errors.length > 0 && (
          <div className="jobdlg-errors" title={main.errors.join('\n')}>
            {t('{n} خطا', { n: fa(main.errors.length) })}
          </div>
        )}

        {openId === main.id && (
          <div className="jobdlg-details">
            <JobFiles log={log} tab={tab} onTab={setTab} loading={loading} kind={main.kind} />
          </div>
        )}

        <div className="dialog-actions jobdlg-actions">
          <button className="btn ghost" onClick={() => (onDetails ? setOpenId(null) : setOpenId(main.id))}>
            {t('جزئیات فایل‌ها')}
          </button>
          {main.state !== 'queued' && (
            <button
              className="btn ghost"
              onClick={() => (main.state === 'paused' ? onResume(main.id) : onPause(main.id))}
            >
              {main.state === 'paused' ? <PlayIcon size={13} /> : <PauseIcon size={13} />}
              {main.state === 'paused' ? t('ادامه') : t('مکث')}
            </button>
          )}
          {queued > 0 && (
            <button
              className={heldQueue ? 'btn' : 'btn ghost'}
              title={heldQueue ? t('شروع کارهای در صف') : t('نگه داشتن کارهای در صف')}
              onClick={() => onHoldAll(!heldQueue)}
            >
              {heldQueue ? <PlayIcon size={13} /> : <PauseIcon size={13} />}
              {heldQueue ? t('شروع صف') : t('توقف صف')}
            </button>
          )}
          <span className="spacer" />
          <button className="btn danger" onClick={() => onCancel(main.id)}>
            <XIcon size={12} />
            {t('لغو')}
          </button>
        </div>
      </div>
    </div>
  )
}
