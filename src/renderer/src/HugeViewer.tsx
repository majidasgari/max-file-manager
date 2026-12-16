import { t } from './i18n.ts'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type UIEvent as ReactUIEvent,
  type KeyboardEvent as ReactKeyboardEvent
} from 'react'
import { api, type HugeEvent, type HugeMatch } from './api'
import { fa, fmtSize } from './format.ts'

const ROW = 20
/**
 * Chromium stops scrolling past ~33M px. The scrollbar height is capped and the scroll position
 * maps linearly onto lines beyond that, so a 40-million-line log still has a usable bar.
 */
const MAX_PX = 12_000_000
const BATCH = 400
const CACHE_MAX = 30_000
const RES_ROW = 22
const RES_VIS = 12

type Info = { id: string; name: string; size: number; lines: number; scanned: number; done: boolean }
type SearchState = { running: boolean; scanned: number; matches: HugeMatch[]; truncated: boolean }

const pct = (a: number, b: number): number => (b > 0 ? Math.min(100, Math.floor((a / b) * 100)) : 0)

/**
 * Read-only viewer for very large text files. The main process never reads the whole file: lines
 * come in batches by byte offset and search streams chunks there, so the UI only ever holds the
 * visible lines and stays responsive on a multi-gigabyte log.
 */
export function HugeViewer({ path }: { path: string }) {
  const [info, setInfo] = useState<Info | null>(null)
  const infoRef = useRef<Info | null>(null)
  const [err, setErr] = useState('')
  const [top, setTop] = useState(0)
  /** the exact first line a jump asked for; scrollTop alone quantises to a few lines when scaled */
  const [anchor, setAnchor] = useState<{ line: number; top: number } | null>(null)
  const [viewH, setViewH] = useState(400)
  const [ver, setVer] = useState(0)
  const [hit, setHit] = useState(-1)
  const [query, setQuery] = useState('')
  const [caseOn, setCaseOn] = useState(false)
  const [gotoText, setGotoText] = useState('')
  const [search, setSearch] = useState<SearchState | null>(null)
  const [resTop, setResTop] = useState(0)
  const scroller = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const cache = useRef(new Map<number, string>())
  const inflight = useRef(new Set<number>())
  const pendingEv = useRef(new Map<string, HugeEvent>())
  const searchSeq = useRef(0)

  // open the session; progress events can outrace the invoke reply, so unknown ids are buffered
  useEffect(() => {
    let live = true
    cache.current.clear()
    inflight.current.clear()
    pendingEv.current.clear()
    searchSeq.current++
    infoRef.current = null
    setInfo(null)
    setErr('')
    setSearch(null)
    setTop(0)
    setAnchor(null)
    setHit(-1)
    const apply = (ev: HugeEvent): void => {
      const cur = infoRef.current
      if (!cur || ev.id !== cur.id) {
        pendingEv.current.set(ev.id, ev)
        return
      }
      if (ev.kind === 'index') {
        const next: Info = {
          ...cur,
          lines: ev.lines ?? cur.lines,
          scanned: ev.scanned,
          done: ev.done === true || cur.done
        }
        infoRef.current = next
        setInfo(next)
      } else if (ev.kind === 'search') {
        setSearch((s) => (s && s.running ? { ...s, scanned: ev.scanned } : s))
      }
    }
    const off = api.huge.onEvent(apply)
    void api.huge.open(path).then((r) => {
      if (!live) return
      if ('error' in r) {
        setErr(r.error)
        return
      }
      const seed = pendingEv.current.get(r.id)
      pendingEv.current.delete(r.id)
      const next: Info = {
        id: r.id,
        name: r.name,
        size: r.size,
        lines: seed?.lines ?? 0,
        scanned: seed?.scanned ?? 0,
        done: seed?.done === true
      }
      infoRef.current = next
      setInfo(next)
    })
    return () => {
      live = false
      off()
      const id = infoRef.current?.id
      infoRef.current = null
      if (id) void api.huge.close(id)
    }
  }, [path])

  const total = info?.lines ?? 0
  const totalPx = total * ROW
  const scale = totalPx > MAX_PX ? totalPx / MAX_PX : 1
  const scrollH = Math.max(ROW, Math.min(totalPx, MAX_PX))
  const rows = Math.max(1, Math.ceil(viewH / ROW) + 1)
  const maxFirst = Math.max(0, total - rows)
  const maxTop = Math.max(0, scrollH - viewH)
  // at the bottom the scaled viewport covers `scale`-many lines, so the linear mapping would stop
  // short of the tail; pin the last page there so the final line is reachable
  const atBottom = scale > 1 && maxTop > 0 && top >= maxTop - 1
  const derivedFirst = atBottom
    ? maxFirst
    : Math.min(Math.max(0, Math.floor((top * scale) / ROW)), maxFirst)
  const first = anchor && Math.abs(anchor.top - top) < 0.5 ? Math.min(anchor.line, maxFirst) : derivedFirst
  const last = Math.min(total, first + rows)

  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const measure = (): void => setViewH(el.clientHeight || 400)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    el.focus({ preventScroll: true })
    return () => ro.disconnect()
  }, [info?.id])

  // fetch only the batches the viewport needs; each block is requested once at a time
  useEffect(() => {
    const cur = info
    if (!cur || total <= 0) return
    const lo = Math.max(0, first - 40)
    const hi = Math.min(total, first + rows + 120)
    for (let s = Math.floor(lo / BATCH) * BATCH; s < hi; s += BATCH) {
      const e = Math.min(total, s + BATCH)
      let missing = false
      for (let i = Math.max(lo, s); i < e; i++) {
        if (!cache.current.has(i)) {
          missing = true
          break
        }
      }
      if (!missing || inflight.current.has(s)) continue
      inflight.current.add(s)
      void api.huge
        .lines(cur.id, s, e - s)
        .then((r) => {
          inflight.current.delete(s)
          if (infoRef.current?.id !== cur.id || 'error' in r || !Array.isArray(r.lines)) return
          r.lines.forEach((ln, k) => cache.current.set(s + k, ln))
          if (cache.current.size > CACHE_MAX) cache.current.clear()
          setVer((v) => v + 1)
        })
        .catch(() => {
          inflight.current.delete(s)
        })
    }
  }, [info, total, first, rows])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        searchInput.current?.focus()
        searchInput.current?.select()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const items = useMemo(() => {
    const out: ReactNode[] = []
    for (let i = first; i < last; i++) {
      out.push(
        <div key={i} className={'huge-row' + (i === hit ? ' hit' : '')}>
          <span className="huge-no">{fa(i + 1)}</span>
          <span className="huge-text" dir="auto">
            {cache.current.get(i) ?? ''}
          </span>
        </div>
      )
    }
    return out
  }, [ver, first, last, hit])

  const goLine = (line0: number): void => {
    const el = scroller.current
    if (!el || total <= 0) return
    const l = Math.max(0, Math.min(total - 1, Math.floor(line0)))
    const limit = Math.max(0, el.scrollHeight - el.clientHeight)
    el.scrollTop = Math.min(limit, (Math.min(l, maxFirst) * ROW) / scale)
    const actual = el.scrollTop
    if (layer.current) layer.current.style.transform = `translateY(${actual}px)`
    setTop(actual)
    setAnchor({ line: Math.min(l, maxFirst), top: actual })
    setHit(l)
  }

  const jump = (text: string): void => {
    const n = Math.floor(Number(text))
    if (!Number.isFinite(n) || n < 1 || total <= 0) return
    goLine(Math.min(total, n) - 1)
  }

  const onScroll = (e: ReactUIEvent<HTMLDivElement>): void => {
    const st = e.currentTarget.scrollTop
    if (layer.current) layer.current.style.transform = `translateY(${st}px)`
    setTop(st)
  }

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const page = Math.max(1, Math.floor(viewH / ROW) - 1)
    let target = -1
    if (e.key === 'ArrowDown') target = first + 1
    else if (e.key === 'ArrowUp') target = first - 1
    else if (e.key === 'PageDown') target = first + page
    else if (e.key === 'PageUp') target = first - page
    else if (e.key === 'Home') target = 0
    else if (e.key === 'End') target = Math.max(0, total - page)
    else return
    e.preventDefault()
    goLine(target)
    setHit(-1)
  }

  const runSearch = (): void => {
    const cur = info
    const q = query.trim()
    if (!cur || !q) return
    const seq = ++searchSeq.current
    setResTop(0)
    setSearch({ running: true, scanned: 0, matches: [], truncated: false })
    void api.huge.search({ id: cur.id, query: q, ignoreCase: !caseOn }).then((r) => {
      if (seq !== searchSeq.current || infoRef.current?.id !== cur.id) return
      if ('error' in r) {
        setSearch({ running: false, scanned: 0, matches: [], truncated: false })
        return
      }
      setSearch({ running: false, scanned: cur.size, matches: r.matches, truncated: r.truncated })
    })
  }

  const resFirst = search ? Math.min(Math.floor(resTop / RES_ROW), Math.max(0, search.matches.length - 1)) : 0

  return (
    <div className="huge">
      <div className="huge-bar">
        <input
          ref={searchInput}
          className="huge-q"
          value={query}
          dir="auto"
          placeholder={t('جست‌وجو در فایل…')}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') runSearch()
            else if (e.key === 'Escape') {
              setQuery('')
              setSearch(null)
            }
          }}
        />
        <button className="btn mini" disabled={!info || !query.trim()} onClick={runSearch}>
          {t('جست‌وجو')}
        </button>
        <label className="huge-case">
          <input type="checkbox" checked={caseOn} onChange={(e) => setCaseOn(e.target.checked)} />
          {t('حساس به حروف بزرگ و کوچک')}
        </label>
        <span className="huge-sep" />
        <span className="huge-goto-wrap">
          <input
            className="huge-goto"
            type="number"
            min={1}
            value={gotoText}
            placeholder={t('برو به خط')}
            onChange={(e) => setGotoText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                jump(gotoText)
                setGotoText('')
              }
            }}
          />
          <button
            className="btn mini"
            disabled={!total}
            onClick={() => {
              jump(gotoText)
              setGotoText('')
            }}
          >
            {t('برو')}
          </button>
        </span>
        <span className="spacer" />
        {info && <span className="pill">{t('{n} خط', { n: fa(total) })}</span>}
        {info && <span className="pill">{fmtSize(info.size, false)}</span>}
        {info && !info.done && (
          <span className="pill edit">{t('ایندکس {p}٪', { p: fa(pct(info.scanned, info.size)) })}</span>
        )}
        {search?.running && (
          <span className="pill edit">
            {t('جست‌وجو {p}٪', { p: fa(pct(search.scanned, info?.size ?? 0)) })}
            <button className="huge-x" onClick={() => info && void api.huge.cancel(info.id)}>
              {t('لغو')}
            </button>
          </span>
        )}
      </div>
      {err ? (
        <div className="preview-empty">
          {t('باز کردن این فایل ممکن نشد')}
          {err ? ` — ${err}` : ''}
        </div>
      ) : !info ? (
        <div className="preview-empty">{t('در حال باز کردن…')}</div>
      ) : (
        <>
          <div ref={scroller} className="huge-scroll" tabIndex={0} onScroll={onScroll} onKeyDown={onKeyDown}>
            <div style={{ height: scrollH }} />
            <div ref={layer} className="huge-layer" style={{ transform: `translateY(${top}px)` }}>
              {items}
            </div>
          </div>
          {search && !search.running && (
            <div className="huge-results">
              <div className="huge-res-head">
                <span>
                  {search.matches.length
                    ? t('{n} تطابق', { n: fa(search.matches.length) })
                    : t('چیزی پیدا نشد')}
                  {search.truncated
                    ? ` — ${t('فقط {n} مورد اول نشان داده می‌شود', { n: fa(search.matches.length) })}`
                    : ''}
                </span>
                <span className="spacer" />
                <button className="btn ghost mini" onClick={() => setSearch(null)}>
                  {t('بستن')}
                </button>
              </div>
              <div className="huge-res-list" onScroll={(e) => setResTop(e.currentTarget.scrollTop)}>
                <div style={{ height: search.matches.length * RES_ROW }} />
                <div className="huge-res-layer" style={{ transform: `translateY(${resFirst * RES_ROW}px)` }}>
                  {search.matches.slice(resFirst, resFirst + RES_VIS).map((m) => (
                    <button
                      key={`${m.line}:${m.text.slice(0, 32)}`}
                      className="huge-res-row"
                      style={{ height: RES_ROW }}
                      onClick={() => goLine(m.line)}
                    >
                      <span className="huge-res-no">{fa(m.line + 1)}</span>
                      <span className="huge-res-text" dir="auto">
                        {m.text}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
