import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { t } from './i18n.ts'
import { baseName } from './format.ts'
import { dragOutPaths, lastDragPaths, pathsOf, releaseDragOut } from './drag.ts'
import { EntryIcon, StarIcon } from './Icons.tsx'
import { ContextMenu, type MenuItem } from './ContextMenu'

/**
 * The bookmark bar: the same bookmarks the sidebar lists, as one strip of buttons under the command
 * bar, for people who work with the sidebar closed. It never owns state — `marks`/`markNames` come
 * from the app (and are shared with the XDG file dialog), so a change made here applies everywhere.
 */
type Props = {
  marks: string[]
  /** custom bookmark titles (path → title); empty means «use the folder name» */
  markNames: Record<string, string>
  /** the active pane's folder, highlighted like a current tab */
  activePath: string
  /** folder look (colour/icon) per bookmark, resolved by the app */
  icons: Record<string, { color?: string; icon?: string }>
  /** the active icon set (Pure pack or the desktop theme), as `EntryIcon` wants it */
  iconSet: Record<string, string>
  onNav(path: string): void
  /** right-click: the app's bookmark menu (open, rename, remove) */
  onMenu(path: string, x: number, y: number): void
  /** the star: bookmark the active folder, or take it back off */
  onToggleHere(): void
  hereBookmarked: boolean
  /** folders dropped on the bar become bookmarks */
  onDropFolders(paths: string[]): void
}

/** the `…` button's own width, reserved only when a bookmark really has to be hidden */
const MORE = 30

export function BookmarkBar({
  marks,
  markNames,
  activePath,
  icons,
  iconSet,
  onNav,
  onMenu,
  onToggleHere,
  hereBookmarked,
  onDropFolders
}: Props) {
  const [over, setOver] = useState(false)
  const bar = useRef<HTMLDivElement>(null)
  const probe = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(marks.length)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)

  /** Same rule as the sidebar: our own rows, a native file list, or an external file manager. */
  const accepts = (dt: DataTransfer): boolean => {
    const types = dt.types
    if (types.includes('application/x-mfm-bookmark')) return false
    return (
      types.includes('application/x-mfm') ||
      types.includes('application/x-mfm-mark') ||
      types.includes('Files') ||
      types.includes('text/uri-list') ||
      types.includes('text/plain') ||
      lastDragPaths().length > 0 ||
      dragOutPaths().length > 0
    )
  }

  /** One bookmark's button. Both the bar and its off-screen measuring copy draw it. */
  const markButton = (m: string, measuring = false) => {
    const active = activePath === m || activePath.startsWith(m.endsWith('/') ? m : m + '/')
    return (
      <button
        key={(measuring ? 'p:' : '') + m}
        type="button"
        className={'bmb' + (active ? ' on' : '')}
        dir="auto"
        tabIndex={measuring ? -1 : undefined}
        title={markNames[m] ? `${markNames[m]} — ${m}` : m}
        onClick={measuring ? undefined : () => onNav(m)}
        onContextMenu={
          measuring
            ? undefined
            : (ev) => {
                ev.preventDefault()
                ev.stopPropagation()
                onMenu(m, ev.clientX, ev.clientY)
              }
        }
      >
        <EntryIcon
          size={13}
          iconSet={iconSet}
          entry={{
            name: baseName(m),
            path: m,
            dir: true,
            size: 0,
            mtime: 0,
            ext: '',
            color: icons[m]?.color,
            icon: icons[m]?.icon
          }}
        />
        <span className="bmb-label">{markNames[m] || baseName(m)}</span>
      </button>
    )
  }

  /** Fill the strip bookmark by bookmark; the `…` is only paid for once one has to be hidden. */
  const fit = () => {
    const el = bar.current
    const m = probe.current
    if (!el || !m) return
    const cs = getComputedStyle(el)
    const avail = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0)
    const gap = parseFloat(cs.columnGap) || 4
    const widths = [...m.children].map((c) => (c as HTMLElement).offsetWidth)
    if (!widths.length) {
      setShown(0)
      return
    }
    const total = widths.reduce((a, b) => a + b, 0) + gap * Math.max(0, widths.length - 1)
    if (total <= avail) {
      setShown(marks.length)
      return
    }
    // the star always stays; it is the first child of the probe
    let used = widths[0]
    let n = 0
    for (let i = 1; i < widths.length; i++) {
      if (used + gap + widths[i] > avail - MORE) break
      used += gap + widths[i]
      n++
    }
    setShown(n)
  }

  useLayoutEffect(fit)
  useEffect(() => {
    const el = bar.current
    if (!el) return
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  })

  const hiddenMenu: MenuItem[] = marks.slice(shown).map((m) => ({
    id: m,
    label: markNames[m] || baseName(m),
    icon: (
      <EntryIcon
        size={13}
        iconSet={iconSet}
        entry={{
          name: baseName(m),
          path: m,
          dir: true,
          size: 0,
          mtime: 0,
          ext: '',
          color: icons[m]?.color,
          icon: icons[m]?.icon
        }}
      />
    )
  }))

  return (
    <div
      className={'bmbar' + (over ? ' drop' : '')}
      ref={bar}
      onDragEnter={(ev) => {
        if (!accepts(ev.dataTransfer)) return
        ev.preventDefault()
        setOver(true)
      }}
      onDragOver={(ev) => {
        if (!accepts(ev.dataTransfer)) return
        ev.preventDefault()
        ev.dataTransfer.dropEffect = 'copy'
        setOver(true)
      }}
      onDragLeave={(ev) => {
        // measured against the real box: relatedTarget is null when crossing our own children
        const box = ev.currentTarget.getBoundingClientRect()
        if (ev.clientX < box.left || ev.clientX > box.right || ev.clientY < box.top || ev.clientY > box.bottom) {
          setOver(false)
        }
      }}
      onDrop={(ev) => {
        setOver(false)
        if (!accepts(ev.dataTransfer)) return
        ev.preventDefault()
        ev.stopPropagation()
        const paths = pathsOf(ev.dataTransfer)
        releaseDragOut()
        if (paths.length) onDropFolders(paths)
      }}
    >
      <button
        type="button"
        className={'bmb star' + (hereBookmarked ? ' on' : '')}
        title={hereBookmarked ? t('برداشتن نشان پوشهٔ جاری') : t('نشان‌کردن پوشهٔ جاری')}
        aria-label={hereBookmarked ? t('برداشتن نشان پوشهٔ جاری') : t('نشان‌کردن پوشهٔ جاری')}
        onClick={onToggleHere}
      >
        <StarIcon filled={hereBookmarked} size={13} />
      </button>

      {marks.length === 0 ? (
        <span className="bm-empty">{t('پوشه‌ای را نشان کن یا روی این نوار رها کن')}</span>
      ) : (
        <>
          {marks.slice(0, shown).map((m) => markButton(m))}
          {shown < marks.length && (
            <button
              type="button"
              className="bmb more"
              title={t('بیشتر')}
              aria-label={t('بیشتر')}
              onClick={(ev) => {
                const r = ev.currentTarget.getBoundingClientRect()
                setMenu({ x: r.left, y: r.bottom + 2 })
              }}
            >
              ⋯
            </button>
          )}
        </>
      )}

      {/* off-screen copy at the real button width for this language/icon set */}
      <div className="bmbar-probe" ref={probe} aria-hidden>
        <button type="button" className="bmb star" tabIndex={-1}>
          <StarIcon filled={hereBookmarked} size={13} />
        </button>
        {marks.map((m) => markButton(m, true))}
      </div>

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={hiddenMenu}
          onPick={(id) => onNav(id)}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  )
}
