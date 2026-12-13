/**
 * The only place in the app that runs the `git` binary.
 *
 * Rules this file keeps: a fixed subcommand per function, an argv array (never a shell), local
 * absolute paths only, a hard timeout so a slow repository can never freeze a listing, and a missing
 * git binary just turns the whole feature off. Nothing here fetches, pulls, pushes or reads
 * credentials — the app makes no network requests.
 */
import { spawn } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { parseGitStatus, type GitRepo } from '../shared/git.ts'
import { diffLines, type DiffResult } from './sync.ts'

const TIMEOUT_MS = 8000
/** a repeated `git status` for the same folder (two panes, a watch burst) reuses this answer */
const STATUS_TTL_MS = 1500
const ROOT_TTL_MS = 20_000

let gitPresent: boolean | null = null

function runGit(cwd: string, args: string[]): Promise<{ code: number; out: Buffer }> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>
    try {
      child = spawn('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    } catch {
      resolve({ code: -1, out: Buffer.alloc(0) })
      return
    }
    const chunks: Buffer[] = []
    let timer: ReturnType<typeof setTimeout> | null = null
    const done = (code: number): void => {
      if (timer) clearTimeout(timer)
      resolve({ code, out: Buffer.concat(chunks) })
    }
    timer = setTimeout(() => child.kill(), TIMEOUT_MS)
    child.stdout?.on('data', (b: Buffer) => chunks.push(b))
    child.on('error', () => done(-1))
    child.on('close', (code) => done(code ?? -1))
  })
}

export async function gitAvailable(): Promise<boolean> {
  if (gitPresent !== null) return gitPresent
  const r = await runGit(path.sep === '/' ? '/' : process.env.SystemRoot ?? 'C:\\', ['--version'])
  gitPresent = r.code === 0
  return gitPresent
}

const roots = new Map<string, { at: number; root: string | null }>()

/** The repository a folder belongs to; walking up to it is git's job, not ours. */
export async function repoRoot(dir: string): Promise<string | null> {
  const hit = roots.get(dir)
  if (hit && Date.now() - hit.at < ROOT_TTL_MS) return hit.root
  if (!(await gitAvailable())) return null
  const r = await runGit(dir, ['rev-parse', '--show-toplevel'])
  const root = r.code === 0 ? r.out.toString('utf8').trim() || null : null
  roots.set(dir, { at: Date.now(), root })
  return root
}

/** Repo-relative path with `/` separators, which is what git speaks. */
export const relTo = (root: string, target: string): string =>
  path.relative(root, target).split(path.sep).join('/')

const statuses = new Map<string, { at: number; repo: GitRepo | null }>()
const inFlight = new Map<string, Promise<GitRepo | null>>()

/** Full working-tree state of the repository holding `dir` (null outside a repository). */
export function gitStatus(dir: string): Promise<GitRepo | null> {
  const hit = statuses.get(dir)
  if (hit && Date.now() - hit.at < STATUS_TTL_MS) return Promise.resolve(hit.repo)
  const running = inFlight.get(dir)
  if (running) return running
  const job = readStatus(dir).finally(() => inFlight.delete(dir))
  inFlight.set(dir, job)
  return job
}

async function readStatus(dir: string): Promise<GitRepo | null> {
  const root = await repoRoot(dir)
  if (!root) return null
  // --ignored collapses a whole ignored folder into one `dir/` line: a cheap answer that is still
  // enough to mark everything inside it, and nothing here needs the file list of node_modules
  const r = await runGit(root, ['--no-optional-locks', 'status', '--porcelain=v1', '-z', '-b', '--ignored'])
  if (r.code !== 0) return null
  const repo: GitRepo = { root, ...parseGitStatus(r.out.toString('utf8')) }
  statuses.set(dir, { at: Date.now(), repo })
  return repo
}

const isBinary = (buf: Buffer): boolean => buf.subarray(0, 8000).includes(0)
const linesOf = (buf: Buffer): string[] => buf.toString('utf8').split(/\r?\n/)

/** One file against its committed version: what the diff dialog shows for «compare with HEAD». */
export async function gitDiffHead(file: string): Promise<{ base: string; result: DiffResult } | null> {
  const root = await repoRoot(path.dirname(file))
  if (!root) return null
  const rel = relTo(root, file)
  if (rel.startsWith('..')) return null
  const [head, now] = await Promise.all([
    runGit(root, ['show', `HEAD:${rel}`]),
    fs.readFile(file).catch(() => null)
  ])
  if (head.code !== 0 && !now) return null
  const base = head.code === 0 ? head.out : Buffer.alloc(0)
  // a file that is gone from disk is a deletion, so its live side is empty rather than missing
  const live = now ?? Buffer.alloc(0)
  if (isBinary(base) || isBinary(live)) {
    return {
      base: `HEAD:${rel}`,
      result: {
        lines: [{ kind: 'change', text: 'این فایل باینری است و مقایسهٔ خطی ندارد' }],
        added: 0,
        removed: 0,
        binary: true,
        coarse: false
      }
    }
  }
  return { base: `HEAD:${rel}`, result: diffLines(linesOf(base), linesOf(live)) }
}

export type GitCommit = { hash: string; date: string; author: string; subject: string }

/** Commits that touched one file, newest first. */
export async function gitLog(file: string, limit = 20): Promise<GitCommit[] | null> {
  const root = await repoRoot(path.dirname(file))
  if (!root) return null
  const rel = relTo(root, file)
  if (rel.startsWith('..')) return null
  const n = Math.max(1, Math.min(200, Math.round(limit)))
  const r = await runGit(root, [
    'log',
    `-n${n}`,
    '--date=short',
    '--format=%h%x1f%ad%x1f%an%x1f%s',
    '--',
    rel
  ])
  if (r.code !== 0) return []
  return r.out
    .toString('utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [hash = '', date = '', author = '', subject = ''] = line.split('\x1f')
      return { hash, date, author, subject }
    })
}
