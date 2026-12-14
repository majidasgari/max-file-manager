import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export type NativeCopyTask = {
  src: string
  dest: string
  size: number
}

export type NativeCopyCtl = {
  paused: boolean
  cancelled: boolean
}

function escapeField(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/\t/g, '\\t')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
}

/**
 * Locates the compiled native copy helper (`FastCopy.exe` on Windows, `fast-copy` on Linux).
 * Returns null if unavailable so `jobs.ts` can seamlessly fall back to the Node.js pool.
 */
export function findFastCopyBinary(): string | null {
  const name =
    process.platform === 'win32'
      ? 'FastCopy.exe'
      : process.platform === 'linux'
        ? 'fast-copy'
        : null
  if (!name) return null

  const here =
    typeof __dirname !== 'undefined' ? __dirname : path.dirname(fileURLToPath(import.meta.url))

  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, name) : '',
    path.join(here, name),
    path.resolve(here, '../../out/main', name),
    path.join(process.cwd(), 'out', 'main', name)
  ].filter(Boolean)

  for (const c of candidates) {
    if (existsSync(c)) return c
  }
  return null
}

/**
 * Runs the native fast-copy helper (`CopyFile2` on Windows, `copy_file_range` on Linux) over a
 * list of regular file tasks. Returns `false` if the helper binary is not present or failed to
 * launch so the caller can fall back to the JS/libuv worker pool.
 */
export async function runNativeCopy(
  tasks: NativeCopyTask[],
  ctl: NativeCopyCtl,
  opts: { threads: number; checkExists: boolean },
  onBytes: (n: number) => void,
  onFile: (file: { path: string; size: number; overwrote?: boolean }) => void
): Promise<boolean> {
  if (tasks.length === 0) return true
  const bin = findFastCopyBinary()
  if (!bin) return false

  const args = ['--threads', String(opts.threads)]
  if (opts.checkExists) args.push('--check-exists')

  return new Promise<boolean>((resolve, reject) => {
    let spawned = false
    const child = spawn(bin, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    })

    let settled = false
    let lastPaused = false
    let sentCancel = false
    let firstErr: Error | null = null
    let stdoutBuf = ''

    const cleanup = () => {
      clearInterval(ctlTimer)
    }

    const finish = (ok: boolean, err?: Error | null) => {
      if (settled) return
      settled = true
      cleanup()
      if (err) reject(err)
      else resolve(ok)
    }

    const ctlTimer = setInterval(() => {
      if (!child.stdin.writable) return
      if (ctl.cancelled && !sentCancel) {
        sentCancel = true
        child.stdin.write('C\n')
      } else if (ctl.paused !== lastPaused) {
        lastPaused = ctl.paused
        child.stdin.write(ctl.paused ? 'P\n' : 'R\n')
      }
    }, 50)

    child.on('spawn', () => {
      spawned = true
      const lines: string[] = []
      for (const t of tasks) {
        lines.push(`F\t${escapeField(t.src)}\t${escapeField(t.dest)}\n`)
      }
      lines.push('GO\n')
      child.stdin.write(lines.join(''))
      if (ctl.paused) {
        lastPaused = true
        child.stdin.write('P\n')
      }
      if (ctl.cancelled) {
        sentCancel = true
        child.stdin.write('C\n')
      }
    })

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      stdoutBuf += chunk
      let nl = stdoutBuf.indexOf('\n')
      while (nl >= 0) {
        const line = stdoutBuf.slice(0, nl).replace(/\r$/, '')
        stdoutBuf = stdoutBuf.slice(nl + 1)
        nl = stdoutBuf.indexOf('\n')

        if (!line) continue
        if (line.startsWith('B ')) {
          const n = Number(line.slice(2))
          if (Number.isFinite(n) && n > 0) onBytes(n)
        } else if (line.startsWith('F ')) {
          const parts = line.split(' ')
          const idx = Number(parts[1])
          const overwrote = parts[2] === '1'
          const size = Number(parts[3] ?? 0)
          const task = tasks[idx]
          if (task) onFile({ path: task.src, size, overwrote })
        } else if (line.startsWith('E ')) {
          const sp = line.indexOf(' ', 2)
          const idx = Number(sp > 0 ? line.slice(2, sp) : line.slice(2))
          const msg = sp > 0 ? line.slice(sp + 1) : 'copy failed'
          const task = tasks[idx]
          if (!firstErr) {
            firstErr = new Error(task ? `${path.basename(task.src)}: ${msg}` : msg)
          }
        }
      }
    })

    child.on('error', () => {
      if (!spawned) finish(false)
      else finish(false, new Error('native fast-copy helper crashed'))
    })

    child.on('close', (code) => {
      try {
        child.stdin.end()
      } catch {
        // ignore
      }
      if (!spawned) {
        finish(false)
        return
      }
      if (ctl.cancelled) {
        finish(true, new Error('cancelled'))
        return
      }
      if (firstErr) {
        finish(true, firstErr)
        return
      }
      if (code !== 0) {
        finish(false)
        return
      }
      finish(true)
    })
  })
}
