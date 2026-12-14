/**
 * Archives we can look inside but do not create ourselves: 7z, RAR and ISO.
 *
 * The in-house engines (zip-archive, tar-archive) stay the default and never spawn anything; these
 * three formats need a real decoder, and `7z` is the one binary that reads all of them. It is used
 * only when it exists — a missing binary is a plain message, not a broken menu — and it is always
 * called with a fixed argv and `-p-`, so it can never wait for a password on stdin and no secret
 * ever appears in the process list. Encrypted members are therefore listed but not extracted.
 */
import { spawn } from 'node:child_process'

export type SevenEntry = { name: string; size: number; dir: boolean; mtime: number; encrypted: boolean }

let bin: string | null | undefined

const TIMEOUT_MS = 60_000

function run(args: string[]): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(bin ?? '7z', args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    const chunks: Buffer[] = []
    let timer: ReturnType<typeof setTimeout> | null = null
    const done = (code: number): void => {
      if (timer) clearTimeout(timer)
      resolve({ code, out: Buffer.concat(chunks).toString('utf8') })
    }
    timer = setTimeout(() => child.kill(), TIMEOUT_MS)
    child.stdout?.on('data', (b: Buffer) => chunks.push(b))
    child.on('error', () => done(-1))
    child.on('close', (code) => done(code ?? -1))
  })
}

/** `7z` (or `7za`) once; `null` means this machine has neither. */
export async function sevenZip(): Promise<string | null> {
  if (bin !== undefined) return bin
  for (const candidate of ['7z', '7za']) {
    const r = await new Promise<boolean>((resolve) => {
      const child = spawn(candidate, ['i'], { stdio: 'ignore' })
      child.on('error', () => resolve(false))
      child.on('close', (code) => resolve(code === 0 || code === 2))
    })
    if (r) {
      bin = candidate
      return bin
    }
  }
  bin = null
  return bin
}

export const SEVEN_MISSING =
  'برای 7z، RAR و ISO به بستهٔ 7-Zip نیاز است (7z یا 7za)؛ نصب نیست، پس این آرشیو فقط با ابزار سیستم باز می‌شود'

/**
 * `7z l -slt` blocks: `Path = …`, `Size = …`, `Folder = +`, `Modified = …` per entry, preceded by a
 * header block that has no `Path`. Parsing stays here so a change in the output is one function.
 */
export function parseSevenList(out: string, archive: string): SevenEntry[] {
  const entries: SevenEntry[] = []
  let cur: Partial<SevenEntry> | null = null
  const flush = (): void => {
    if (cur && typeof cur.name === 'string' && cur.name) entries.push(cur as SevenEntry)
    cur = null
  }
  for (const line of out.split('\n')) {
    const m = /^([A-Za-z ]+?) = (.*)$/.exec(line.trimEnd())
    if (!m) continue
    const key = m[1]
    const value = m[2]
    if (key === 'Path') {
      flush()
      cur = { name: value, size: 0, dir: false, mtime: 0, encrypted: false }
    } else if (!cur) continue
    else if (key === 'Size') cur.size = Number(value) || 0
    // folders are marked by a D flag in Attributes (7z 16 and 21 differ: some build `Folder = +`)
    else if (key === 'Folder') cur.dir = value.trim() === '+'
    else if (key === 'Attributes') cur.dir = cur.dir || /^D/i.test(value.trim())
    else if (key === 'Encrypted') cur.encrypted = value.trim() === '+'
    else if (key === 'Modified') {
      // 7z prints fractions of a second with up to seven digits: keep milliseconds
      const iso = value.replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1')
      const d = new Date(iso)
      cur.mtime = Number.isFinite(d.getTime()) ? d.getTime() : 0
    }
  }
  flush()
  // the archive's own path is listed as the first entry; it is the container, not a member
  const base = archive.split(/[\\/]/).pop() ?? ''
  return entries.filter((e) => e.name !== base && e.name !== archive)
}

export async function listSeven(archive: string): Promise<SevenEntry[]> {
  if (!(await sevenZip())) throw new Error(SEVEN_MISSING)
  const r = await run(['l', '-slt', '-p-', '--', archive])
  if (r.code !== 0) throw new Error(`7z: ${r.out.split('\n').filter(Boolean).slice(-1)[0] ?? 'read failed'}`)
  return parseSevenList(r.out, archive)
}

/** Extract into `dest`, one member or the whole archive. Never prompts for a password. */
export async function extractSeven(
  archive: string,
  dest: string,
  member?: string,
  opts: { overwrite?: boolean } = {}
): Promise<void> {
  if (!(await sevenZip())) throw new Error(SEVEN_MISSING)
  // `-aos` skips a file that already exists (the app's «keep» policy); `-aoa` overwrites
  const args = ['x', '-y', opts.overwrite === false ? '-aos' : '-aoa', '-p-', `-o${dest}`, '--', archive]
  if (member) args.push(member)
  const r = await run(args)
  // 7z exits 1 when a file was skipped (an encrypted member): the caller reads the message
  if (r.code !== 0 && r.code !== 1) {
    throw new Error(`7z: ${r.out.split('\n').filter(Boolean).slice(-1)[0] ?? 'extract failed'}`)
  }
  if (r.code === 1) throw new Error('این عضو رمزدار است؛ برای 7z/RAR رمز از برنامه پاس داده نمی‌شود')
}

/** `7z t`: reads the payload of every member and checks its CRC, writing nothing. */
export async function testSeven(archive: string): Promise<{ ok: boolean; checked: number; error: string }> {
  if (!(await sevenZip())) return { ok: false, checked: 0, error: SEVEN_MISSING }
  const r = await run(['t', '-p-', '--', archive])
  const m = /Everything is Ok/i.test(r.out)
  const checked = Number(/Files:\s*(\d+)/.exec(r.out)?.[1] ?? 0)
  return m
    ? { ok: true, checked, error: '' }
    : { ok: false, checked: 0, error: r.out.split('\n').filter(Boolean).slice(-2).join(' ') || 'test failed' }
}
