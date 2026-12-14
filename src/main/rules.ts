/**
 * Executing a folder rule: read the folder, plan with the pure planner, then move what the preview
 * showed. Nothing is deleted for good — «trash» goes to the desktop recycle bin — and a name that is
 * already taken gets a free one instead of an overwrite.
 */
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { freeName } from './ops.ts'
import { planRule, type Rule, type RuleEntry, type RuleStep } from '../shared/rules.ts'

/** The folder as a rule sees it: names, kinds, sizes and times, nothing else. */
export async function ruleEntries(dir: string): Promise<RuleEntry[]> {
  const dirents = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
  const out: RuleEntry[] = []
  for (const d of dirents) {
    const full = path.join(dir, d.name)
    const st = await fs.lstat(full).catch(() => null)
    if (!st) continue
    out.push({ name: d.name, path: full, dir: d.isDirectory(), size: st.size, mtime: st.mtimeMs })
  }
  return out
}

export const plan = (rule: Rule, dir: string, entries: RuleEntry[]): RuleStep[] =>
  planRule(rule, dir, entries)

export type ApplyResult = { done: number; errors: string[]; steps: RuleStep[] }

/**
 * Runs the plan.
 * `trash` is injected so this module never imports Electron; the caller passes the recycle bin.
 */
export async function applySteps(
  steps: RuleStep[],
  trash: (p: string) => Promise<void>
): Promise<ApplyResult> {
  let done = 0
  const errors: string[] = []
  const applied: RuleStep[] = []
  for (const step of steps) {
    try {
      if (step.action === 'trash') {
        await trash(step.from)
      } else {
        await fs.mkdir(path.dirname(step.to), { recursive: true })
        // never overwrite: the planner's target is a wish, the disk decides the final name
        const target = await freeName(step.to)
        try {
          await fs.rename(step.from, target)
        } catch (e: any) {
          if (e?.code !== 'EXDEV') throw e
          // across filesystems a rename cannot work: copy whole, then drop the source
          await fs.cp(step.from, target, { recursive: true, errorOnExist: true, force: false })
          await fs.rm(step.from, { recursive: true, force: true })
        }
        step.to = target
      }
      applied.push(step)
      done++
    } catch (e: any) {
      errors.push(`${path.basename(step.from)}: ${e?.message ?? String(e)}`)
    }
  }
  return { done, errors, steps: applied }
}
