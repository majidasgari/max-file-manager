import { t } from './i18n.ts'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { COMMAND_BY_ID, GROUP_ORDER, groupLabelOf, labelOf, type CommandGroup, type CommandId } from './commands'
import { CMD_ICON } from './commandIcons'
import { CMD_COLOR } from './commandColors'
import { ContextMenu, type MenuItem } from './ContextMenu'
import { formatAccel } from './keys'

export type ToolbarMode = 'icon' | 'icon-text' | 'text'

type Props = {
  items: CommandId[]
  mode: ToolbarMode
  /** `office` draws the grouped ribbon; `compact` keeps the single measured row */
  variant?: 'compact' | 'office'
  shortcuts: Record<string, string>
  /** commands that exist but do not apply to what the active pane shows (e.g. a remote folder) */
  disabled?: CommandId[]
  /** why one of them is off, for its tooltip; the default message is «remote folder» */
  disabledReason?(id: CommandId): string | undefined
  /** no horizontal row: render only the header's ⋮ button and its all-commands menu */
  collapsed?: boolean
  onRun(id: CommandId, anchor?: { x: number; y: number }): void
}

const MORE = 34

/**
 * The command bar. Every item is measured in an off-screen copy first, so a narrow window shows
 * a `…` button instead of silently cutting (or scrolling) the tail of the toolbar.
 */
export function CommandBar({
  items,
  mode,
  variant = 'compact',
  shortcuts,
  disabled = [],
  disabledReason,
  collapsed,
  onRun
}: Props) {
  const ribbon = variant === 'office'
  const bar = useRef<HTMLDivElement>(null)
  const probe = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(items.length)
  const [shownRibbon, setShownRibbon] = useState(items.length)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)

  /** The ribbon keeps whole groups together, in the same order the settings page lists them. */
  const groups = useMemo(() => {
    const by = new Map<CommandGroup, CommandId[]>()
    for (const id of items) {
      const def = COMMAND_BY_ID[id]
      if (!def) continue
      const list = by.get(def.group)
      if (list) list.push(id)
      else by.set(def.group, [id])
    }
    return GROUP_ORDER.filter((g) => by.has(g)).map((g) => ({ id: g, items: by.get(g)! }))
  }, [items])

  const fit = () => {
    const el = bar.current
    const m = probe.current
    if (!el || !m) return
    const cs = getComputedStyle(el)
    const avail = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0)
    const gap = parseFloat(cs.columnGap) || 4
    const widths = [...m.children].map((c) => (c as HTMLElement).offsetWidth)
    const total = widths.reduce((a, b) => a + b, 0) + gap * Math.max(0, widths.length - 1)
    // the `…` only costs width when something is actually left over
    if (total <= avail) {
      setShown(widths.length)
      return
    }
    let used = 0
    let n = 0
    for (const w of widths) {
      const add = w + (n > 0 ? gap : 0)
      if (used + add > avail - MORE) break
      used += add
      n++
    }
    setShown(n)
  }

  const fitRibbon = () => {
    const el = bar.current
    const m = probe.current
    if (!el || !m) return
    const cs = getComputedStyle(el)
    const avail = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0)
    // group sections wrap their buttons plus padding and a separator; measure both apart so a
    // group can also be shown partially instead of dropping its whole width at once
    const sections = ([...m.children] as HTMLElement[]).map((sec) => {
      const row = sec.querySelector('.rb-row') as HTMLElement | null
      const items = row ? ([...row.children] as HTMLElement[]) : []
      return {
        chrome: sec.offsetWidth - (row?.offsetWidth ?? 0),
        gap: row ? parseFloat(getComputedStyle(row).columnGap) || 0 : 0,
        widths: items.map((b) => b.offsetWidth)
      }
    })
    const total = sections.reduce(
      (n, s) => n + s.chrome + s.widths.reduce((a, b) => a + b, 0) + s.gap * Math.max(0, s.widths.length - 1),
      0
    )
    const all = sections.reduce((n, s) => n + s.widths.length, 0)
    if (total <= avail) {
      setShownRibbon(all)
      return
    }
    const budget = avail - MORE
    let used = 0
    let count = 0
    for (const s of sections) {
      let inGroup = 0
      for (const w of s.widths) {
        const add = w + (inGroup > 0 ? s.gap : 0) + (inGroup === 0 ? s.chrome : 0)
        if (used + add > budget) break
        used += add
        inGroup++
        count++
      }
      if (inGroup < s.widths.length) break
    }
    setShownRibbon(count)
  }

  useLayoutEffect(() => {
    if (ribbon) fitRibbon()
    else fit()
  })
  useEffect(() => {
    const el = bar.current
    if (!el) return
    const ro = new ResizeObserver(() => (ribbon ? fitRibbon() : fit()))
    ro.observe(el)
    return () => ro.disconnect()
  })

  const press = (id: CommandId, anchor?: { x: number; y: number }) => {
    setMenu(null)
    onRun(id, anchor)
  }

  /** The toolbar's glyph in its own colour; both the bar and its `…` menu use the same icon. */
  const commandIcon = (id: CommandId) => (
    <span className="cmd-ic" style={{ color: CMD_COLOR[id] }}>
      {CMD_ICON[id]}
    </span>
  )

  const menuItems = (list: CommandId[]): MenuItem[] =>
    list
      .map((id) => COMMAND_BY_ID[id])
      .filter(Boolean)
      .map((c) => ({
        id: c.id,
        label: labelOf(c),
        key: formatAccel(shortcuts[c.id] ?? c.key),
        icon: commandIcon(c.id),
        disabled: disabled.includes(c.id)
      }))

  if (collapsed) {
    return (
      <>
        <button
          className="tb tb-more"
          title={t('همهٔ فرمان‌ها')}
          aria-label={t('همهٔ فرمان‌ها')}
          onClick={(ev) => {
            const r = ev.currentTarget.getBoundingClientRect()
            setMenu({ x: r.left, y: r.bottom + 2 })
          }}
        >
          ⋮
        </button>
        {menu && (
          <ContextMenu
            x={menu.x}
            y={menu.y}
            items={menuItems(items)}
            onPick={(id) => press(id as CommandId, menu ?? undefined)}
            onClose={() => setMenu(null)}
          />
        )}
      </>
    )
  }

  const button = (id: CommandId, hidden: boolean) => {
    const c = COMMAND_BY_ID[id]
    if (!c) return null
    const off = disabled.includes(id)
    return (
      <button
        key={(hidden ? 'm:' : '') + id}
        className="cmdb"
        disabled={off}
        title={`${labelOf(c)} (${formatAccel(shortcuts[id] ?? c.key)})${off ? ' — ' + (disabledReason?.(id) ?? t('برای پوشهٔ دور در دسترس نیست')) : ''}`}
        tabIndex={hidden ? -1 : undefined}
        onClick={(ev) => {
          const r = ev.currentTarget.getBoundingClientRect()
          press(id, { x: r.left, y: r.bottom + 2 })
        }}
      >
        {commandIcon(id)}
        <span>{labelOf(c)}</span>
      </button>
    )
  }

  const ribbonButton = (id: CommandId) => {
    const c = COMMAND_BY_ID[id]
    if (!c) return null
    const off = disabled.includes(id)
    return (
      <button
        key={id}
        className="rb"
        disabled={off}
        title={`${labelOf(c)} (${formatAccel(shortcuts[id] ?? c.key)})${off ? ' — ' + (disabledReason?.(id) ?? t('برای پوشهٔ دور در دسترس نیست')) : ''}`}
        onClick={(ev) => {
          const r = ev.currentTarget.getBoundingClientRect()
          press(id, { x: r.left, y: r.bottom + 2 })
        }}
      >
        {commandIcon(id)}
        <span className="rb-label">{t(c.short ?? c.label)}</span>
      </button>
    )
  }

  const group = (g: { id: CommandGroup; items: CommandId[] }, probeCopy = false) => (
    <section className="rb-group" key={(probeCopy ? 'p:' : '') + g.id}>
      <div className="rb-row">{g.items.map(ribbonButton)}</div>
      <div className="rb-group-label">{groupLabelOf(g.id)}</div>
    </section>
  )

  if (ribbon) {
    let left = shownRibbon
    const visible = groups
      .map((g) => {
        const take = Math.max(0, Math.min(left, g.items.length))
        left -= take
        return { id: g.id, items: g.items.slice(0, take) }
      })
      .filter((g) => g.items.length > 0)
    const hidden = groups.flatMap((g) => g.items).slice(shownRibbon)
    return (
      <>
        <div className="cmdbar ribbon" ref={bar}>
          {visible.map((g) => group(g))}
          {hidden.length > 0 && (
            <button
              className="rb rb-more"
              title={t('بیشتر')}
              onClick={(ev) => {
                const r = ev.currentTarget.getBoundingClientRect()
                setMenu({ x: r.left, y: r.bottom + 2 })
              }}
            >
              ⋯
            </button>
          )}
          <div className="cmdbar-probe ribbon" ref={probe} aria-hidden>
            {groups.map((g) => group(g, true))}
          </div>
        </div>
        {menu && (
          <ContextMenu
            x={menu.x}
            y={menu.y}
            items={menuItems(hidden)}
            onPick={(id) => press(id as CommandId, menu ?? undefined)}
            onClose={() => setMenu(null)}
          />
        )}
      </>
    )
  }

  const rest = items.slice(shown)
  const overflow: MenuItem[] = menuItems(rest)

  return (
    <>
      <div className={'cmdbar mode-' + mode} ref={bar}>
        {items.slice(0, shown).map((id) => button(id, false))}
        {rest.length > 0 && (
          <button
            className="cmdb more"
            title={t('بیشتر')}
            onClick={(ev) => {
              const r = ev.currentTarget.getBoundingClientRect()
              setMenu({ x: r.left, y: r.bottom + 2 })
            }}
          >
            <span>⋯</span>
          </button>
        )}
        <div className={'cmdbar-probe mode-' + mode} ref={probe} aria-hidden>
          {items.map((id) => button(id, true))}
        </div>
      </div>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={overflow}
          onPick={(id) => press(id as CommandId, menu ?? undefined)}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  )
}
