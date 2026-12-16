import { spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'

/**
 * Split a chunked stdout stream into complete lines, keeping the unfinished tail for the next
 * chunk. Paths are returned untouched: only the line ending is removed.
 */
export function takeRevealLines(buffer: string): { lines: string[]; rest: string } {
  const parts = String(buffer ?? '').split(/\r?\n/)
  const rest = parts.pop() ?? ''
  return { lines: parts.filter((line) => line.length > 0), rest }
}

export type RevealWatcher = {
  folder: string
  stop(): void
}

/**
 * Start `MfmReveal.exe` for one folder. The helper registers a hidden shell-window stand-in for
 * Chrome's SHOpenFolderAndSelectItems, prints each selected file path on stdout and exits by
 * itself after a few seconds. Returns null when the helper is missing or could not be started.
 */
export function spawnRevealWatcher(opts: {
  helper: string
  folder: string
  timeoutMs?: number
  onPath(p: string): void
  onExit?(): void
}): RevealWatcher | null {
  if (!opts.helper || !path.isAbsolute(opts.folder)) return null
  let child: ChildProcess
  try {
    child = spawn(opts.helper, [opts.folder], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore']
    })
  } catch {
    return null
  }
  let carry = ''
  let stopped = false
  const fallback = setTimeout(
    () => {
      if (stopped) return
      try {
        child.kill()
      } catch {
        // the helper is already gone
      }
    },
    opts.timeoutMs ?? 15000
  )
  fallback.unref?.()
  const finish = (): void => {
    if (stopped) return
    stopped = true
    clearTimeout(fallback)
    opts.onExit?.()
  }
  child.stdout?.setEncoding('utf8')
  child.stdout?.on('data', (chunk: unknown) => {
    const { lines, rest } = takeRevealLines(carry + String(chunk ?? ''))
    carry = rest
    for (const line of lines) {
      if (path.isAbsolute(line)) opts.onPath(line)
    }
  })
  child.on('error', finish)
  child.on('exit', finish)
  return {
    folder: opts.folder,
    stop(): void {
      if (stopped) return
      try {
        child.kill()
      } catch {
        // already gone
      }
    }
  }
}
