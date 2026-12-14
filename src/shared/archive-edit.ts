/**
 * Editing a ZIP in place is a rewrite: the members are extracted to a temp folder, changed there,
 * and written into a new archive. These are the pure rules that decide which member a rename or a
 * remove touches and what a name may look like, so the rewrite is testable without a disk.
 */

/** A member name that is safe to write: relative, no `..`, no backslash, no empty segment. */
export const memberNameOk = (name: string): boolean => {
  const n = String(name ?? '')
  if (!n || n.startsWith('/') || n.includes('\\') || n.includes('\0')) return false
  return n.split('/').every((part) => part && part !== '.' && part !== '..')
}

/** True when `name` is one of `names` or sits inside one of them (a folder takes its children). */
export const memberRemoved = (name: string, names: string[]): boolean =>
  names.some((raw) => {
    const n = String(raw ?? '').replace(/\/+$/, '')
    return !!n && (name === n || name.startsWith(n + '/'))
  })

/** The name after `from` → `to`; a renamed folder carries everything under it. */
export const memberRenamed = (name: string, from: string, to: string): string => {
  const f = String(from ?? '').replace(/\/+$/, '')
  const t = String(to ?? '').replace(/\/+$/, '')
  if (!f || name === undefined) return name
  if (name === f) return t
  if (name.startsWith(f + '/')) return t + name.slice(f.length)
  return name
}

/** `dir/a.txt` → `dir/a (2).txt` until the name is free, so an add never overwrites a member. */
export const freeMemberName = (name: string, taken: Set<string>): string => {
  if (!taken.has(name)) return name
  const slash = name.lastIndexOf('/')
  const dir = slash >= 0 ? name.slice(0, slash + 1) : ''
  const base = name.slice(slash + 1)
  const dot = base.lastIndexOf('.')
  const stem = dot > 0 ? base.slice(0, dot) : base
  const ext = dot > 0 ? base.slice(dot) : ''
  for (let n = 2; n < 10000; n++) {
    const candidate = `${dir}${stem} (${n})${ext}`
    if (!taken.has(candidate)) return candidate
  }
  return name
}
