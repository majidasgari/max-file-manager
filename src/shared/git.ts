/**
 * Git awareness, local and cheap. `git status` is spawned in `src/main/git.ts`; the understanding of
 * its answer lives here because both main (badges, MCP) and the renderer (filters, status bar) need
 * it, and it is pure enough to test without a repository.
 *
 * Only the working tree is read: this app makes no network requests, so nothing here fetches,
 * pulls, pushes or touches credentials.
 */

export type GitFileState =
  | 'modified'
  | 'added'
  | 'deleted'
  | 'renamed'
  | 'untracked'
  | 'ignored'
  | 'conflict'

/** One repository. `files` is keyed by path relative to its root, with `/` separators. */
export type GitRepo = {
  root: string
  branch: string
  ahead: number
  behind: number
  files: Record<string, GitFileState>
}

/** What a pane receives for the folder it is showing: the repository plus its own children. */
export type GitPane = {
  root: string
  branch: string
  ahead: number
  behind: number
  /** entry name in that folder → state */
  states: Record<string, GitFileState>
}

/** The pane's own copy of it: the folder's state plus the two display switches. */
export type GitView = GitPane & { hideIgnored: boolean; onlyChanged: boolean }

/** The letter every git UI uses for a state, so the badge reads the same everywhere. */
export const GIT_LETTER: Record<GitFileState, string> = {
  modified: 'M',
  added: 'A',
  deleted: 'D',
  renamed: 'R',
  untracked: '?',
  ignored: '!',
  conflict: 'U'
}

/** Two porcelain columns → one state. The worktree column wins where it means something new. */
function stateOf(x: string, y: string): GitFileState {
  if (x === '?') return 'untracked'
  if (x === '!') return 'ignored'
  // unmerged pairs (UU, AA, DD, AU, UA, …) are conflicts, not an add or a delete
  if (x === 'U' || y === 'U' || ((x === 'A' || x === 'D') && x === y)) return 'conflict'
  if (x === 'R' || y === 'R' || x === 'C' || y === 'C') return 'renamed'
  if (x === 'A' || y === 'A') return 'added'
  if (x === 'D' || y === 'D') return 'deleted'
  return 'modified'
}

/**
 * `git status --porcelain=v1 -z -b --ignored` → repo state.
 *
 * `-z` separates entries with NUL (no quoting, so Persian and spaced names arrive as they are) and
 * a rename/copy is followed by a second NUL field with the original path — skipping it is what keeps
 * that path from being read as a status line of its own.
 */
export function parseGitStatus(out: string): Omit<GitRepo, 'root'> {
  const files: Record<string, GitFileState> = {}
  let branch = ''
  let ahead = 0
  let behind = 0
  const parts = out.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i]
    if (!entry) continue
    if (entry.startsWith('## ')) {
      const rest = entry.slice(3).trim()
      const meta = /\[(.+)\]$/.exec(rest)
      if (meta) {
        ahead = Number(/ahead (\d+)/.exec(meta[1])?.[1] ?? 0)
        behind = Number(/behind (\d+)/.exec(meta[1])?.[1] ?? 0)
      }
      const head = rest.replace(/\s*\[[^\]]*\]$/, '')
      branch = head.startsWith('No commits yet on ')
        ? head.slice('No commits yet on '.length)
        : head.startsWith('HEAD (no branch)')
          ? 'HEAD'
          : head.split('...')[0].trim()
      continue
    }
    const x = entry[0] ?? ' '
    const y = entry[1] ?? ' '
    const rel = entry.slice(3)
    if (!rel) continue
    files[rel] = stateOf(x, y)
    // a rename/copy carries its original path in the next field
    if (x === 'R' || x === 'C' || y === 'R' || y === 'C') i++
  }
  return { branch, ahead, behind, files }
}

/**
 * State of one path inside the repo. Git collapses an ignored or untracked *folder* into a single
 * `dir/` entry, so a missing exact match walks its ancestors before giving up.
 */
export function gitStateFor(
  files: Record<string, GitFileState>,
  rel: string
): GitFileState | undefined {
  const clean = rel.replace(/^\/+/, '')
  const exact = files[clean]
  if (exact) return exact
  const parts = clean.split('/')
  for (let i = parts.length; i >= 1; i--) {
    const dir = parts.slice(0, i).join('/')
    const collapsed = files[dir] ?? files[dir + '/']
    if (collapsed) return collapsed
  }
  return undefined
}

/** Strongest state first: a folder shows the worst thing found inside it. */
const SEVERITY: Record<GitFileState, number> = {
  conflict: 6,
  modified: 5,
  added: 4,
  deleted: 3,
  renamed: 2,
  untracked: 1,
  ignored: 0
}

/**
 * The states of one folder's own children, which is all a pane needs to paint its rows.
 *
 * A sub-folder is reported with the strongest state found *inside* it: without that the marks are
 * invisible in practice, because at a repository root every change sits below a folder rather than
 * in a file of its own.
 */
export function gitChildren(
  files: Record<string, GitFileState>,
  dirRel: string
): Record<string, GitFileState> {
  const prefix = dirRel.replace(/\/+$/, '') ? dirRel.replace(/\/+$/, '') + '/' : ''
  const out: Record<string, GitFileState> = {}
  for (const [p, state] of Object.entries(files)) {
    if (!p.startsWith(prefix)) continue
    const rest = p.slice(prefix.length).replace(/\/$/, '')
    if (!rest) continue
    const cut = rest.indexOf('/')
    const name = cut < 0 ? rest : rest.slice(0, cut)
    const prev = out[name]
    if (!prev || SEVERITY[state] > SEVERITY[prev]) out[name] = state
  }
  return out
}
