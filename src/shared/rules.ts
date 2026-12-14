/**
 * Folder rules: one condition set and one action, planned before anything moves.
 *
 * Pure on purpose — the planner is what a preview shows and what «apply» executes, so the two can
 * never disagree. Everything here works on entry metadata the listing already carries; nothing
 * touches the disk.
 */

export type RuleKind = 'any' | 'file' | 'dir'
export type RuleAction = 'move' | 'moveInto' | 'rename' | 'trash'

export type Rule = {
  id: string
  name: string
  /** glob over the name (`*` and `?`), empty accepts every name */
  glob: string
  /** extension without the dot, empty accepts every extension */
  ext: string
  kind: RuleKind
  /** bytes: smallest file the rule accepts; 0 accepts everything */
  minSize: number
  /** days: only entries older than this; 0 accepts everything */
  olderThanDays: number
  action: RuleAction
  /** move/moveInto: a folder (template allowed); rename: name template */
  target: string
}

export type RuleEntry = {
  name: string
  path: string
  dir: boolean
  size: number
  mtime: number
}

export type RuleStep = {
  action: RuleAction
  from: string
  /** absolute destination (move/moveInto/rename) or '' for trash */
  to: string
  label: string
}

/** A rule that came over IPC or MCP: only the known fields survive, numbers stay sane. */
export function cleanRule(raw: unknown): Rule | null {
  const r = raw as Partial<Rule> | null
  if (!r || typeof r !== 'object') return null
  const str = (v: unknown, max = 500): string => (typeof v === 'string' ? v.slice(0, max) : '')
  const num = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(v, 1e12) : 0
  const action: RuleAction =
    r.action === 'moveInto' || r.action === 'rename' || r.action === 'trash' ? r.action : 'move'
  const kind: RuleKind = r.kind === 'file' || r.kind === 'dir' ? r.kind : 'any'
  return {
    id: str(r.id, 64) || 'rule',
    name: str(r.name, 120),
    glob: str(r.glob, 200).trim(),
    ext: str(r.ext, 30).replace(/^\./, '').trim(),
    kind,
    minSize: num(r.minSize),
    olderThanDays: num(r.olderThanDays),
    action,
    target: str(r.target, 1000).trim()
  }
}

const DAY = 24 * 60 * 60 * 1000

/** `*`/`?` only, the same shape the filter box accepts; matched against the whole name. */
export function globMatch(pattern: string, name: string): boolean {
  const p = pattern.trim()
  if (!p) return true
  const re = new RegExp(
    '^' +
      p
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*')
        .replace(/\?/g, '.') +
      '$',
    'i'
  )
  return re.test(name)
}

const pad = (n: number): string => String(n).padStart(2, '0')

/** Template fields: {name} {ext} {year} {month} {day} {size} {n}. */
export function fillTemplate(template: string, entry: RuleEntry, n: number): string {
  const d = new Date(entry.mtime)
  const ext = entry.name.includes('.') ? entry.name.split('.').pop() ?? '' : ''
  const stem = ext ? entry.name.slice(0, -(ext.length + 1)) : entry.name
  return template
    .replace(/\{name\}/g, stem)
    .replace(/\{ext\}/g, ext)
    .replace(/\{year\}/g, String(d.getFullYear()))
    .replace(/\{month\}/g, pad(d.getMonth() + 1))
    .replace(/\{day\}/g, pad(d.getDate()))
    .replace(/\{size\}/g, String(entry.size))
    .replace(/\{n\}/g, String(n))
}

/** Does one entry satisfy the rule's conditions? */
export function ruleAccepts(rule: Rule, entry: RuleEntry, now = Date.now()): boolean {
  if (rule.kind === 'file' && entry.dir) return false
  if (rule.kind === 'dir' && !entry.dir) return false
  if (rule.minSize > 0 && entry.size < rule.minSize) return false
  if (rule.olderThanDays > 0 && now - entry.mtime < rule.olderThanDays * DAY) return false
  if (rule.ext) {
    const ext = entry.name.includes('.') ? entry.name.split('.').pop() : ''
    if ((ext ?? '').toLowerCase() !== rule.ext.replace(/^\./, '').toLowerCase()) return false
  }
  return globMatch(rule.glob, entry.name)
}

/**
 * What the rule would do, in listing order. `dir` is the folder being read; a `move` target is a
 * folder the rule names, `moveInto` builds a sub-folder from its template inside `dir`, `rename`
 * changes the name in place, `trash` only lists what would go to the bin.
 */
export function planRule(rule: Rule, dir: string, entries: RuleEntry[], now = Date.now()): RuleStep[] {
  const sep = dir.includes('\\') ? '\\' : '/'
  const join = (a: string, b: string): string => (a.endsWith(sep) ? a + b : a + sep + b)
  const steps: RuleStep[] = []
  let n = 0
  for (const e of entries) {
    if (!ruleAccepts(rule, e, now)) continue
    n++
    if (rule.action === 'trash') {
      steps.push({ action: 'trash', from: e.path, to: '', label: e.name })
      continue
    }
    if (rule.action === 'rename') {
      const name = fillTemplate(rule.target || '{name}.{ext}', e, n)
      steps.push({ action: 'rename', from: e.path, to: join(dir, name), label: name })
      continue
    }
    const folder =
      rule.action === 'moveInto'
        ? join(dir, fillTemplate(rule.target || '{ext}', e, n))
        : fillTemplate(rule.target, e, n)
    steps.push({
      action: rule.action,
      from: e.path,
      to: join(folder, e.name),
      label: (rule.action === 'moveInto' ? folder.split(sep).pop() + sep : '') + e.name
    })
  }
  return steps
}

/** A rule is only worth saving when it can act; a nameless move has nowhere to go. */
export function ruleProblem(rule: Rule): string {
  if (!rule.glob.trim() && !rule.ext.trim() && rule.kind === 'any' && !(rule.minSize > 0) && !(rule.olderThanDays > 0)) {
    return 'no condition'
  }
  if ((rule.action === 'move' || rule.action === 'rename' || rule.action === 'moveInto') && !rule.target.trim()) {
    return 'no target'
  }
  return ''
}
