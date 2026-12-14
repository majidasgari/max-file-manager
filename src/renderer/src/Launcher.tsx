import { useEffect, useMemo, useRef, useState } from 'react'
import { api, type DesktopApp, type SearchHit } from './api'
import { COMMANDS, type CommandId } from './commands'
import { t } from './i18n.ts'
import { baseName, fa } from './format'

/**
 * Alt+Space: one box over four things a file manager knows — installed applications, the name
 * index of the drives, the bookmarks in the sidebar, and the app's own commands. It is a launcher,
 * not a second search: files come from the same index Ctrl+K reads, capped at eight rows.
 */
export type LauncherKind = 'app' | 'file' | 'place' | 'command'

type Row = {
  key: string
  kind: LauncherKind
  label: string
  sub: string
  run(): void
}

type Props = {
  /** the folder the active pane shows: the app list is read once per open, for this path */
  dir: string
  marks: string[]
  onOpenPath(path: string, dir: boolean): void
  onLaunchApp(id: string): void
  onRunCommand(id: CommandId): void
  onNote(msg: string): void
  onClose(): void
}

const KIND_LABEL: Record<LauncherKind, string> = {
  app: 'برنامه',
  file: 'فایل',
  place: 'مکان',
  command: 'فرمان'
}

export function Launcher({ dir, marks, onOpenPath, onLaunchApp, onRunCommand, onNote, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [apps, setApps] = useState<DesktopApp[]>([])
  const [hits, setHits] = useState<SearchHit[]>([])
  const [at, setAt] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    inputRef.current?.focus()
    if (!dir) return
    let live = true
    void api.apps
      .list(dir, true, false)
      .then((list) => live && setApps(list))
      .catch(() => live && setApps([]))
    return () => {
      live = false
    }
  }, [dir])

  // the name index answers as you type; a short debounce keeps a fast typist at one query per word
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) {
      setHits([])
      return
    }
    let live = true
    const timer = setTimeout(() => {
      void api.search
        .query(q, 8)
        .then((r) => live && setHits(r))
        .catch(() => live && setHits([]))
    }, 140)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [query])

  const rows = useMemo((): Row[] => {
    const q = query.trim().toLowerCase()
    const pick = <T,>(list: T[], text: (x: T) => string, n: number): T[] =>
      (q ? list.filter((x) => text(x).toLowerCase().includes(q)) : list).slice(0, n)
    const out: Row[] = []
    for (const a of pick(apps, (a) => a.name, q ? 8 : 6)) {
      out.push({
        key: 'app:' + a.id,
        kind: 'app',
        label: a.name,
        sub: a.id,
        run: () => onLaunchApp(a.id)
      })
    }
    for (const h of hits) {
      out.push({
        key: 'file:' + h.path,
        kind: 'file',
        label: h.name,
        sub: h.path,
        run: () => onOpenPath(h.path, h.dir)
      })
    }
    for (const p of pick(marks, (p) => baseName(p) || p, q ? 6 : 6)) {
      out.push({
        key: 'place:' + p,
        kind: 'place',
        label: baseName(p) || p,
        sub: p,
        run: () => onOpenPath(p, true)
      })
    }
    for (const c of pick(COMMANDS, (c) => t(c.label), q ? 6 : 4)) {
      out.push({
        key: 'command:' + c.id,
        kind: 'command',
        label: t(c.label),
        sub: c.key,
        run: () => onRunCommand(c.id)
      })
    }
    return out
  }, [apps, hits, marks, query, onLaunchApp, onOpenPath, onRunCommand])

  useEffect(() => {
    setAt((i) => (rows.length ? Math.min(i, rows.length - 1) : 0))
  }, [rows.length])

  const run = (row: Row | undefined) => {
    if (!row) {
      onNote(t('چیزی برای اجرا پیدا نشد'))
      return
    }
    onClose()
    row.run()
  }

  return (
    <div className="modal launcher-modal" onMouseDown={onClose}>
      <div className="launcher" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          className="launcher-input"
          dir="auto"
          placeholder={t('برنامه، فایل، مکان یا فرمان… (Alt+Space)')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setAt(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              onClose()
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              if (!rows.length) return
              const step = e.key === 'ArrowDown' ? 1 : -1
              setAt((i) => (i + step + rows.length) % rows.length)
            } else if (e.key === 'Enter') {
              e.preventDefault()
              run(rows[at])
            }
          }}
        />
        <div className="launcher-rows">
          {rows.map((r, i) => (
            <div
              key={r.key}
              className={'launcher-row' + (i === at ? ' on' : '')}
              onMouseEnter={() => setAt(i)}
              onMouseDown={(e) => {
                e.preventDefault()
                run(r)
              }}
            >
              <span className={'launcher-kind ' + r.kind}>{t(KIND_LABEL[r.kind])}</span>
              <span className="launcher-label" dir="auto">
                {r.label}
              </span>
              <span className="launcher-sub" dir="auto">
                {r.sub}
              </span>
            </div>
          ))}
          {!rows.length && (
            <div className="launcher-empty">{query ? t('چیزی با این نام نیست') : t('در حال خواندن…')}</div>
          )}
        </div>
        <div className="launcher-foot">
          <span>{fa(rows.length)} {t('نتیجه')}</span>
          <span className="dim">{t('↑↓ جابه‌جایی · Enter اجرا · Esc بستن')}</span>
        </div>
      </div>
    </div>
  )
}
