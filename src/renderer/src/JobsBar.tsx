import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { t } from './i18n.ts'
import { api } from './api'
import type { Job, SyncProgress } from './api'
import { fa, fmtSize } from './format'
import { durationText } from './sync-view.ts'
import { ChevronDownIcon, GaugeIcon, PauseIcon, PlayIcon, SwapIcon, XIcon } from './Icons'
import {
  isLiveJob,
  JobCard,
  JobFiles,
  jobEta,
  jobKindText,
  jobPct,
  JobIcon,
  STATE_LABEL,
  useJobLog,
  type FileTab
} from './JobCard'

type Props = {
  jobs: Job[]
  /** pixels the strip leaves free at the side the docked sidebar occupies */
  inset?: number
  /** which inline edge that is: `sidebarSide` is inline-relative, so RTL mirrors it */
  insetSide?: 'start' | 'end'
  collapsed: boolean
  onToggleCollapsed(): void
  onPause(id: string): void
  onResume(id: string): void
  onCancel(id: string): void
  /** hold or release everything still waiting in the queue */
  onHoldAll(on: boolean): void
  onClear(): void
  /** the sync run currently in progress, if any */
  sync?: SyncProgress | null
  syncPaused?: boolean
  onSyncPause?(): void
  onSyncResume?(): void
  onSyncCancel?(): void
}

type Chip = { text: string; tone: string; title?: string }

export function JobsBar({
  jobs,
  inset = 0,
  insetSide = 'start',
  collapsed,
  onToggleCollapsed,
  onPause,
  onResume,
  onCancel,
  onHoldAll,
  onClear,
  sync,
  syncPaused,
  onSyncPause,
  onSyncResume,
  onSyncCancel
}: Props) {
  /** the job whose per-file panel is open (one at a time) */
  const [openId, setOpenId] = useState<string | null>(null)
  const [tab, setTab] = useState<FileTab>('all')
  const openCard = useRef<HTMLDivElement | null>(null)

  const openJob = jobs.find((j) => j.id === openId) ?? null
  // refetch while the open job moves
  const sig = openJob
    ? `${openJob.state}:${openJob.filesDone}:${openJob.skipped ?? 0}:${openJob.errors.length}`
    : ''
  const { log: openLog, loading } = useJobLog(openId, sig)
  useEffect(() => {
    if (openId) openCard.current?.scrollIntoView({ block: 'nearest' })
  }, [openId])

  const toggleFiles = (id: string) => {
    setOpenId((cur) => (cur === id ? null : id))
    setTab('all')
  }

  const syncLive = !!sync && sync.state === 'running'
  // nothing to show: no rows and no running sync means no strip at all
  if (!jobs.length && !syncLive) return null
  const syncPct = sync
    ? sync.bytesTotal
      ? Math.min(100, Math.round((sync.bytesDone / sync.bytesTotal) * 100))
      : sync.files
        ? Math.min(100, Math.round((sync.filesDone / sync.files) * 100))
        : 0
    : 0
  const count = (state: Job['state']) => jobs.filter((j) => j.state === state).length
  const running = count('running') + (syncLive ? 1 : 0)
  const queued = count('queued')
  /** at least one waiting job refuses to start until «شروع صف» */
  const heldQueue = jobs.some((j) => j.state === 'queued' && !!j.hold)
  const finished = count('done') + count('cancelled') + count('error')
  const failed = count('error')
  // collapsed, the header still carries the whole run: bytes over bytes, not a job count
  const bytes = jobs.reduce((s, j) => s + (j.bytes || 0), 0)
  const doneBytes = jobs.reduce((s, j) => s + (j.state === 'done' ? j.bytes || 0 : j.done || 0), 0)
  const overall = bytes
    ? Math.min(100, Math.round((doneBytes / bytes) * 100))
    : running || queued
      ? null
      : 100
  const shown = syncLive ? syncPct : overall
  // running first, finished last; the sort is stable so the queue keeps its order
  const ORDER: Record<Job['state'], number> = {
    running: 0,
    paused: 1,
    queued: 2,
    error: 3,
    cancelled: 4,
    done: 5
  }
  const rows = [...jobs].sort((a, b) => ORDER[a.state] - ORDER[b.state])

  return (
    <div
      className={'jobs' + (collapsed ? ' collapsed' : '')}
      data-inset-side={inset > 0 ? insetSide : 'none'}
      style={inset > 0 ? ({ '--jobs-inset': inset + 'px' } as CSSProperties) : undefined}
    >
      <div className="jobs-head">
        <button
          className="jobs-toggle"
          title={collapsed ? t('باز کردن نوار عملیات‌ها') : t('جمع کردن نوار عملیات‌ها')}
          aria-expanded={!collapsed}
          onClick={onToggleCollapsed}
        >
          <span className="jobs-mark">
            <GaugeIcon />
          </span>
          <span className="jobs-title">{t('عملیات‌ها')}</span>
          <ChevronDownIcon size={13} />
        </button>
        {running > 0 && (
          <span className="jobs-chip run">{t('{n} در حال اجرا', { n: fa(running) })}</span>
        )}
        {queued > 0 && <span className="jobs-chip">{t('{n} در صف', { n: fa(queued) })}</span>}
        {queued > 0 && (
          <button
            className={'jobs-chip act' + (heldQueue ? ' run' : '')}
            title={heldQueue ? t('شروع کارهای در صف') : t('نگه داشتن کارهای در صف')}
            onClick={() => onHoldAll(!heldQueue)}
          >
            {heldQueue ? <PlayIcon size={10} /> : <PauseIcon size={10} />}
            {heldQueue ? t('شروع صف') : t('توقف صف')}
          </button>
        )}
        {finished > 0 && (
          <span className="jobs-chip ok">{t('{n} انجام شد', { n: fa(finished) })}</span>
        )}
        {failed > 0 && <span className="jobs-chip bad">{t('{n} خطا', { n: fa(failed) })}</span>}
        <span className="spacer" />
        {collapsed && (
          <span className="jobs-agg" title={t('{n} از {m}', { n: fmtSize(doneBytes, false), m: fmtSize(bytes, false) })}>
            <span className={'jobs-aggbar' + (shown == null ? ' scan' : '')}>
              <i style={{ width: (shown ?? 35) + '%' }} />
            </span>
            <span dir="ltr">{shown == null ? '…' : `${fa(shown)}٪`}</span>
          </span>
        )}
        {finished > 0 && (
          <button className="tb" title={t('پاک کردن تمام‌شده‌ها')} onClick={onClear}>
            <XIcon size={12} />
          </button>
        )}
      </div>

      {!collapsed && (
        <div className="jobs-list">
          {sync && syncLive && (
            <JobCard
              tone={syncPaused ? 'paused' : 'running'}
              stateText={syncPaused ? t('مکث') : t('در حال اجرا')}
              icon={<SwapIcon size={15} />}
              label={`${t('همگام‌سازی')} · ${sync.current || '…'}`}
              title={sync.current}
              kind={t('همگام‌سازی')}
              pct={syncPct}
              paused={syncPaused}
              onPause={() => (syncPaused ? onSyncResume?.() : onSyncPause?.())}
              onCancel={() => onSyncCancel?.()}
              meta={
                <>
                  <span>
                    {t('{n} از {m}', {
                      n: fmtSize(sync.bytesDone, false),
                      m: fmtSize(sync.bytesTotal ?? 0, false)
                    })}
                  </span>
                  {!!sync.speed && <span>{fmtSize(sync.speed, false)}/s</span>}
                  {sync.etaMs != null && (
                    <span>{t('{t} باقی', { t: fa(durationText(sync.etaMs)) })}</span>
                  )}
                  <span>{t('{n} از {m} فایل', { n: fa(sync.filesDone), m: fa(sync.files) })}</span>
                </>
              }
            />
          )}
          {rows.map((j) => {
            const pct = jobPct(j)
            const eta = jobEta(j)
            const live = isLiveJob(j)
            // a waiting job can be held: same button as pause, but it only leaves its place in the queue
            const held = j.state === 'queued' && !!j.hold
            const chips: Chip[] = []
            if (j.skipped) chips.push({ text: t('{n} رد‌شده', { n: fa(j.skipped) }), tone: 'warn', title: t('با فیلتر انتقال رد شد') })
            if (j.overwrites)
              chips.push({
                text: t('{n} رونویسی', { n: fa(j.overwrites) }),
                tone: 'warn',
                title: t('جای فایل موجود در مقصد نوشته شد')
              })
            if (j.errors.length)
              chips.push({ text: t('{n} خطا', { n: fa(j.errors.length) }), tone: 'bad', title: j.errors.join('\n') })
            return (
              <JobCard
                key={j.id}
                tone={j.state}
                stateText={held ? t('در صف · نگه داشته') : t(STATE_LABEL[j.state])}
                icon={<JobIcon job={j} />}
                label={j.label}
                title={j.current || j.label}
                kind={jobKindText(j)}
                dest={j.dest || undefined}
                pct={pct}
                chips={chips}
                paused={j.state === 'paused' || held}
                onPause={
                  live ? () => (j.state === 'paused' || held ? onResume(j.id) : onPause(j.id)) : undefined
                }
                onCancel={live ? () => onCancel(j.id) : undefined}
                meta={
                  <>
                    {j.state === 'running' && (
                      <>
                        <span>
                          {t('{n} از {m}', {
                            n: fmtSize(j.done, false),
                            m: fmtSize(j.bytes, false)
                          })}
                        </span>
                        {!!j.speed && <span>{fmtSize(j.speed, false)}/s</span>}
                        {eta != null && (
                          <span>{t('{t} باقی', { t: fa(durationText(eta)) })}</span>
                        )}
                        {j.current && j.current !== j.label && (
                          <span className="job-cur" dir="auto" title={j.current}>
                            {j.current}
                          </span>
                        )}
                      </>
                    )}
                    {j.state === 'paused' && (
                      <span>{t('{n} از {m}', { n: fmtSize(j.done, false), m: fmtSize(j.bytes, false) })}</span>
                    )}
                    {j.state === 'queued' && <span>{t('در انتظار شروع')}</span>}
                    {(j.state === 'done' || j.state === 'cancelled' || j.state === 'error') &&
                      (j.bytes || j.done) > 0 && (
                        <span>{fmtSize(j.bytes || j.done, false)}</span>
                      )}
                    {!!j.files && (
                      <span>
                        {j.kind === 'delete'
                          ? t('{n} از {m} مورد', { n: fa(j.filesDone), m: fa(j.files) })
                          : t('{n} از {m} فایل', { n: fa(j.filesDone), m: fa(j.files) })}
                      </span>
                    )}
                  </>
                }
                filesOpen={openId === j.id}
                onToggleFiles={() => toggleFiles(j.id)}
                cardRef={(el) => {
                  if (j.id === openId) openCard.current = el
                }}
              >
                {openId === j.id && (
                  <JobFiles
                    log={openLog}
                    tab={tab}
                    onTab={setTab}
                    loading={loading}
                    kind={j.kind}
                  />
                )}
              </JobCard>
            )
          })}
        </div>
      )}
    </div>
  )
}
