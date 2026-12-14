import { useState } from 'react'
import type { Rule, RuleAction, RuleKind, RuleStep } from '../../shared/rules'
import { api } from './api'
import { t } from './i18n.ts'
import { fa } from './format'
import { SheetHead } from './Sheet'
import { XIcon, FilterIcon } from './Icons'

const EMPTY: Rule = {
  id: 'rule',
  name: '',
  glob: '',
  ext: '',
  kind: 'any',
  minSize: 0,
  olderThanDays: 0,
  action: 'move',
  target: ''
}

const ACTION_LABEL: Record<RuleAction, string> = {
  move: 'انتقال به پوشه',
  moveInto: 'انتقال به زیرپوشه (قالب)',
  rename: 'تغییر نام با قالب',
  trash: 'سبد بازیافت'
}

const KIND_LABEL: Record<RuleKind, string> = { any: 'همه', file: 'فایل‌ها', dir: 'پوشه‌ها' }

/**
 * A folder rule: conditions on name, extension, kind, size and age, one action, and a preview that
 * is the exact list «apply» runs. Nothing moves until the button is pressed, and a name already in
 * the destination gets a free one instead of being overwritten.
 */
export function RulesDialog({
  dir,
  onClose,
  onNote,
  onApplied
}: {
  dir: string
  onClose(): void
  onNote(msg: string): void
  onApplied(): void
}) {
  const [rule, setRule] = useState<Rule>({ ...EMPTY })
  const [steps, setSteps] = useState<RuleStep[] | null>(null)
  const [total, setTotal] = useState(0)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')

  const set = (patch: Partial<Rule>): void => {
    setRule((r) => ({ ...r, ...patch }))
    // a changed rule makes the old preview a lie
    setSteps(null)
  }

  const preview = async (): Promise<void> => {
    setBusy(true)
    try {
      const r = await api.rules.plan(rule, dir)
      setSteps(r.steps)
      setTotal(r.total)
      setProblem(r.problem)
      if (!r.steps.length) onNote(t('این قاعده به چیزی نمی‌خورد'))
    } finally {
      setBusy(false)
    }
  }

  const apply = async (): Promise<void> => {
    if (!steps?.length) return
    setBusy(true)
    try {
      const r = await api.rules.apply(steps)
      onNote(
        r.errors.length
          ? t('{n} مورد انجام شد، {e} خطا — {first}', { n: fa(r.done), e: fa(r.errors.length), first: r.errors[0] })
          : t('{n} مورد جابه‌جا شد', { n: fa(r.done) })
      )
      setSteps(null)
      onApplied()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal" onMouseDown={onClose}>
      <div className="dialog rules-dialog" onMouseDown={(e) => e.stopPropagation()}>
        <SheetHead
          icon={<FilterIcon />}
          title={t('قاعدهٔ پوشه')}
          sub={t('شرط‌ها را بگذار، پیش‌نمایش را ببین، بعد اجرا کن — تا «اجرا» چیزی جابه‌جا نمی‌شود')}
        />
        <div className="rule-form">
          <label className="dl-field">
            <span>{t('نام (الگو)')}</span>
            <input
              dir="auto"
              className="pref-input"
              placeholder="*.jpg"
              value={rule.glob}
              onChange={(e) => set({ glob: e.target.value })}
            />
          </label>
          <label className="dl-field">
            <span>{t('پسوند')}</span>
            <input
              dir="ltr"
              className="pref-input tiny"
              placeholder="pdf"
              value={rule.ext}
              onChange={(e) => set({ ext: e.target.value })}
            />
          </label>
          <label className="dl-field">
            <span>{t('نوع')}</span>
            <select
              className="pref-input"
              value={rule.kind}
              onChange={(e) => set({ kind: e.target.value as RuleKind })}
            >
              {(['any', 'file', 'dir'] as RuleKind[]).map((k) => (
                <option key={k} value={k}>
                  {t(KIND_LABEL[k])}
                </option>
              ))}
            </select>
          </label>
          <label className="dl-field">
            <span>{t('حداقل اندازه (بایت)')}</span>
            <input
              type="number"
              min={0}
              dir="ltr"
              className="pref-input tiny"
              value={rule.minSize}
              onChange={(e) => set({ minSize: Math.max(0, Number(e.target.value) || 0) })}
            />
          </label>
          <label className="dl-field">
            <span>{t('قدیمی‌تر از (روز)')}</span>
            <input
              type="number"
              min={0}
              dir="ltr"
              className="pref-input tiny"
              value={rule.olderThanDays}
              onChange={(e) => set({ olderThanDays: Math.max(0, Number(e.target.value) || 0) })}
            />
          </label>
          <label className="dl-field">
            <span>{t('کار')}</span>
            <select
              className="pref-input"
              value={rule.action}
              onChange={(e) => set({ action: e.target.value as RuleAction })}
            >
              {(['move', 'moveInto', 'rename', 'trash'] as RuleAction[]).map((a) => (
                <option key={a} value={a}>
                  {t(ACTION_LABEL[a])}
                </option>
              ))}
            </select>
          </label>
          {rule.action !== 'trash' && (
            <label className="dl-field wide-field">
              <span>
                {rule.action === 'move'
                  ? t('پوشهٔ مقصد (مسیر مطلق یا قالب)')
                  : t('قالب: {ext} {year} {month} {name} {n}')}
              </span>
              <input
                dir="ltr"
                className="pref-input wide"
                placeholder={rule.action === 'move' ? '/home/me/Pictures' : '{year}-{month}'}
                value={rule.target}
                onChange={(e) => set({ target: e.target.value })}
              />
            </label>
          )}
        </div>
        <div className="dl-dest" title={dir}>
          {t('پوشه:')} <span dir="auto">{dir}</span>
        </div>
        <div className="rule-preview">
          {steps === null ? (
            <div className="dl-empty">{t('«پیش‌نمایش» را بزن تا فهرست کارها اینجا بیاید')}</div>
          ) : (
            <>
              <div className="rule-count">
                {t('{n} از {total} مورد', { n: fa(steps.length), total: fa(total) })}
                {problem && <span className="bad"> · {t('قاعده ناقص است')}</span>}
              </div>
              <div className="rule-rows">
                {steps.slice(0, 300).map((s, i) => (
                  <div className="rule-row" key={i}>
                    <span className="rule-act" dir="ltr">
                      {s.action === 'move' ? '→' : s.action === 'rename' ? '✎' : s.action === 'trash' ? '⌫' : '↳'}
                    </span>
                    <span className="trunc" dir="auto">{s.from.split(/[\\/]/).pop()}</span>
                    <span className="dim trunc" dir="auto">{s.to || t('سبد بازیافت')}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="dlg-actions">
          <button className="btn" disabled={busy} onClick={() => void preview()}>
            {t('پیش‌نمایش')}
          </button>
          <button className="btn" disabled={busy || !steps?.length} onClick={() => void apply()}>
            {t('اجرا')}
          </button>
          <button className="btn ghost" onClick={onClose}>
            <XIcon size={11} /> {t('بستن')}
          </button>
        </div>
      </div>
    </div>
  )
}
