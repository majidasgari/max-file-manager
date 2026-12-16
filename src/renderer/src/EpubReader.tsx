import './vendor/foliate/view.js'
import { t } from './i18n.ts'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from './api'
import { baseName, fa } from './format'
import { WindowButtons } from './WindowButtons'
import { ChevronLeftIcon, ChevronRightIcon, ListIcon, SettingsIcon } from './Icons'
import { useStandalonePrefs } from './Standalone'

type TocItem = { label: string; href: string; subitems?: TocItem[] }

type Relocate = {
  fraction?: number
  tocItem?: { label?: string }
}

type FoliateView = HTMLElement & {
  open(file: File): Promise<void>
  init(opts?: { lastLocation?: unknown; showTextStart?: boolean }): Promise<void>
  close(): void
  goTo(target: string | number | unknown): Promise<unknown>
  goLeft(): Promise<void>
  goRight(): Promise<void>
  goToFraction(fraction: number): Promise<void>
  getSectionFractions(): number[]
  book: {
    dir?: string
    metadata?: { title?: unknown; author?: unknown }
    toc?: TocItem[]
  }
  renderer?: { setStyles?: (styles: string) => void }
}

type Props = {
  path: string
  /** the app's effective theme: the book page follows it */
  theme: 'dark' | 'light'
  titlebar: 'app' | 'system'
  titlebarButtons: 'default' | 'mcmojave' | 'windows' | 'minimal'
  titlebarSide: 'left' | 'right'
  /** sit in the main window's side panel instead of owning a window */
  docked?: boolean
  onClose?: () => void
}

/** A metadata value may be a string or a language map; show the first sensible line. */
const textOf = (v: unknown): string => {
  if (typeof v === 'string') return v
  if (Array.isArray(v)) return v.map(textOf).filter(Boolean).join('، ')
  if (v && typeof v === 'object') {
    const first = Object.values(v as Record<string, unknown>).find((x) => typeof x === 'string')
    return typeof first === 'string' ? first : ''
  }
  return ''
}

/** Font choices a book iframe can actually use: local faces first, then the generic families. */
const FONTS: { css: string; label: string }[] = [
  { css: "'Amiri', 'Noto Naskh Arabic', serif", label: 'امیری' },
  { css: "'Noto Naskh Arabic', serif", label: 'نسخ' },
  { css: "'DejaVu Sans', sans-serif", label: 'سنس' },
  { css: "'Liberation Serif', serif", label: 'سریف' },
  { css: "'Vazir Code', monospace", label: 'تک‌عرض' }
]

type Look = { font: string; size: number; line: number; margin: number; justify: boolean }
const NO_LOOK: Look = { font: '', size: 0, line: 0, margin: 0, justify: false }

const pageCss = (dark: boolean, look: Look): string => `
  @namespace epub "http://www.idpf.org/2007/ops";
  /* the page follows the app's theme; the chrome around it already does */
  html { color-scheme: ${dark ? 'dark' : 'light'}; background: ${dark ? '#141519' : '#fff'}; }
  body { background: ${dark ? '#141519' : '#fff'}; color: ${dark ? '#cfd3da' : '#1b1d21'};
    ${look.font ? `font-family: ${look.font} !important;` : ''}
    ${look.size ? `font-size: ${look.size}px !important;` : ''}
    ${look.line ? `line-height: ${look.line} !important;` : ''}
    ${look.margin ? `padding-inline: ${look.margin}px !important;` : ''}
    ${look.justify ? 'text-align: justify !important; hyphens: auto;' : ''}
  }
  p, li, blockquote, dd { line-height: inherit; }
  img, svg, video { max-width: 100% !important; height: auto !important; }
  a { color: ${dark ? '#7aa8f0' : '#1a5fb4'}; }
  pre { white-space: pre-wrap !important; }
`

/**
 * The optional EPUB reader (foliate-js). The book is read as bytes through main and handed over as
 * a File; the library loads each section from a blob: iframe, and the CSP plus a script-less
 * sandbox keep scripted EPUB content inert.
 */
export function EpubReader({ path, theme, titlebar, titlebarButtons, titlebarSide, docked, onClose }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<FoliateView | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [err, setErr] = useState('')
  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [toc, setToc] = useState<TocItem[]>([])
  const [tocOpen, setTocOpen] = useState(false)
  const [fraction, setFraction] = useState(0)
  const [chapter, setChapter] = useState('')
  const [dir, setDir] = useState<'ltr' | 'rtl'>('ltr')
  const [optsOpen, setOptsOpen] = useState(false)
  const prefs = useStandalonePrefs()
  const look: Look = prefs
    ? {
        font: prefs.epubFont,
        size: prefs.epubSize,
        line: prefs.epubLine,
        margin: prefs.epubMargin,
        justify: prefs.epubJustify
      }
    : NO_LOOK
  const setLook = (patch: {
    epubFont?: string
    epubSize?: number
    epubLine?: number
    epubMargin?: number
    epubJustify?: boolean
  }) => void api.state.patchPrefs(patch)

  useEffect(() => {
    let live = true
    let el: FoliateView | null = null
    setStatus('loading')
    setErr('')
    setTitle('')
    setAuthor('')
    setToc([])
    setFraction(0)
    setDir('ltr')

    const onKey = (e: KeyboardEvent): void => {
      const v = view.current
      if (!v) return
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        void v.goLeft()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        void v.goRight()
      } else if (e.key === 'PageUp') {
        e.preventDefault()
        void (v.book?.dir === 'rtl' ? v.goRight() : v.goLeft())
      } else if (e.key === 'PageDown') {
        e.preventDefault()
        void (v.book?.dir === 'rtl' ? v.goLeft() : v.goRight())
      } else if (e.key === 'Escape') {
        setTocOpen(false)
      }
    }

    void (async () => {
      const r = await api.epub.read(path)
      if (!live) return
      if ('error' in r) {
        setErr(r.error)
        setStatus('error')
        return
      }
      const node = document.createElement('foliate-view') as FoliateView
      el = node
      view.current = node
      node.style.width = '100%'
      node.style.height = '100%'
      node.addEventListener('relocate', (ev) => {
        const d = (ev as CustomEvent<Relocate>).detail
        if (typeof d?.fraction === 'number' && Number.isFinite(d.fraction)) {
          setFraction(Math.max(0, Math.min(1, d.fraction)))
        }
        const label = d?.tocItem?.label
        if (typeof label === 'string') setChapter(label)
      })
      node.addEventListener('load', (ev) => {
        const doc = (ev as CustomEvent<{ doc: Document }>).detail?.doc
        doc?.addEventListener('keydown', onKey)
      })
      // external links never open a browser window from inside the renderer
      node.addEventListener('external-link', (ev) => ev.preventDefault())
      host.current?.append(node)

      const file = new File([r.bytes.buffer as ArrayBuffer], baseName(path), {
        type: 'application/epub+zip'
      })
      try {
        await node.open(file)
        node.renderer?.setStyles?.(pageCss(theme === 'dark', look))
        await node.init({})
        if (!live) return
        const meta = node.book.metadata
        setTitle(textOf(meta?.title))
        setAuthor(textOf(meta?.author))
        setToc(node.book.toc ?? [])
        setDir(node.book.dir === 'rtl' ? 'rtl' : 'ltr')
        setStatus('ready')
      } catch (e) {
        if (!live) return
        setErr(e instanceof Error ? e.message : String(e))
        setStatus('error')
      }
    })()

    window.addEventListener('keydown', onKey)
    return () => {
      live = false
      window.removeEventListener('keydown', onKey)
      try {
        el?.close()
      } catch {
        // closing a half-opened book must not break the window teardown
      }
      el?.remove()
      view.current = null
    }
  }, [path])

  // switching the app theme or a reading setting repaints the open book without reopening it
  useEffect(() => {
    if (status !== 'ready') return
    try {
      view.current?.renderer?.setStyles?.(pageCss(theme === 'dark', look))
    } catch {
      // a renderer mid-relayout may refuse; the next open applies it anyway
    }
  }, [theme, status, look.font, look.size, look.line, look.margin, look.justify])

  const jump = (href: string): void => {
    void view.current?.goTo(href)
    setTocOpen(false)
  }

  const renderToc = (items: TocItem[], depth = 0): ReactNode =>
    items.map((item, i) => (
      <div key={`${depth}-${i}-${item.href}`} className="epub-toc-row">
        <button
          className="epub-toc-item"
          style={{ paddingInlineStart: 12 + depth * 14 }}
          title={item.href}
          onClick={() => jump(item.href)}
        >
          {item.label || item.href}
        </button>
        {item.subitems?.length ? renderToc(item.subitems, depth + 1) : null}
      </div>
    ))

  return (
    <div className={'epubwin' + (docked ? ' docked' : '')}>
      <div className="gallery-head">
        <button
          className={'tb' + (tocOpen ? ' on' : '')}
          title={t('فهرست کتاب')}
          onClick={() => setTocOpen((o) => !o)}
        >
          <ListIcon />
        </button>
        <button
          className={'tb' + (optsOpen ? ' on' : '')}
          title={t('تنظیمات خواندن')}
          onClick={() => setOptsOpen((o) => !o)}
        >
          <SettingsIcon />
        </button>
        <span className="gallery-name" dir="auto">
          {title || baseName(path)}
        </span>
        {author && (
          <span className="pill epub-author" dir="auto">
            {author}
          </span>
        )}
        <span className="spacer" />
        <button
          className="tb"
          title={t('صفحهٔ قبل')}
          onClick={() => void (dir === 'rtl' ? view.current?.goRight() : view.current?.goLeft())}
        >
          {dir === 'rtl' ? <ChevronRightIcon /> : <ChevronLeftIcon />}
        </button>
        <button
          className="tb"
          title={t('صفحهٔ بعد')}
          onClick={() => void (dir === 'rtl' ? view.current?.goLeft() : view.current?.goRight())}
        >
          {dir === 'rtl' ? <ChevronLeftIcon /> : <ChevronRightIcon />}
        </button>
        <input
          className="epub-slider"
          type="range"
          min={0}
          max={1}
          step={0.001}
          value={fraction}
          title={t('پیشرفت مطالعه')}
          onChange={(e) => void view.current?.goToFraction(Number(e.target.value))}
        />
        <span className="pill epub-percent">{fa(Math.round(fraction * 100))}٪</span>
        {!docked && titlebar === 'app' && (
          <WindowButtons
            theme={titlebarButtons}
            side={titlebarSide}
            style={{
              order: (titlebarSide === 'left') !== (document.documentElement.dir === 'rtl') ? -1 : 99
            }}
          />
        )}
      </div>
      {optsOpen && (
        <div className="epub-opts" dir="auto">
          <label className="epub-opt">
            <span>{t('فونت')}</span>
            <select value={look.font} onChange={(e) => setLook({ epubFont: e.currentTarget.value })}>
              <option value="">{t('پیش‌فرض کتاب')}</option>
              {FONTS.map((f) => (
                <option key={f.css} value={f.css}>
                  {t(f.label)}
                </option>
              ))}
            </select>
          </label>
          <div className="epub-opt">
            <span>{t('اندازهٔ متن')}</span>
            <span className="epub-step">
              <button
                className="tb"
                onClick={() => setLook({ epubSize: Math.max(12, (look.size || 16) - 1) })}
              >
                ا−
              </button>
              <span>{fa(look.size || 16)}</span>
              <button
                className="tb"
                onClick={() => setLook({ epubSize: Math.min(36, (look.size || 16) + 1) })}
              >
                ا+
              </button>
            </span>
          </div>
          <div className="epub-opt">
            <span>{t('فاصلهٔ خطوط')}</span>
            <span className="epub-step">
              <button
                className="tb"
                onClick={() =>
                  setLook({ epubLine: Math.max(1.2, Math.round(((look.line || 1.6) - 0.1) * 10) / 10) })
                }
              >
                −
              </button>
              <span>{(look.line || 1.6).toFixed(1)}</span>
              <button
                className="tb"
                onClick={() =>
                  setLook({ epubLine: Math.min(2.4, Math.round(((look.line || 1.6) + 0.1) * 10) / 10) })
                }
              >
                +
              </button>
            </span>
          </div>
          <div className="epub-opt">
            <span>{t('حاشیه')}</span>
            <span className="epub-step">
              <button
                className="tb"
                onClick={() => setLook({ epubMargin: Math.max(0, look.margin - 4) })}
              >
                −
              </button>
              <span>{fa(look.margin)}</span>
              <button
                className="tb"
                onClick={() => setLook({ epubMargin: Math.min(80, look.margin + 4) })}
              >
                +
              </button>
            </span>
          </div>
          <label className="check epub-justify">
            <input
              type="checkbox"
              checked={look.justify}
              onChange={(e) => setLook({ epubJustify: e.currentTarget.checked })}
            />
            {t('هم‌ترازی دو طرفه')}
          </label>
        </div>
      )}
      <div className="epubwin-body">
        {status === 'error' ? (
          <div className="preview-empty" dir="auto">
            {err || t('این کتاب باز نشد')}
          </div>
        ) : status === 'loading' ? (
          <div className="preview-empty">{t('در حال خواندن…')}</div>
        ) : null}
        {chapter && status === 'ready' && (
          <div className="epub-chapter" dir="auto">
            {chapter}
          </div>
        )}
        <div ref={host} className="epub-host" />
        {tocOpen && (
          <div className="epub-toc">
            <div className="epub-toc-head">
              <span>{t('فهرست کتاب')}</span>
              <span className="spacer" />
              <button className="tb" title={t('بستن')} onClick={() => setTocOpen(false)}>
                ×
              </button>
            </div>
            <div className="epub-toc-list">
              {toc.length ? renderToc(toc) : <div className="epub-toc-empty">{t('این کتاب فهرست ندارد')}</div>}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
