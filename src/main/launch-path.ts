import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The folder/file the app was asked to open.
 *
 * The desktop launcher runs `electron <appDir> %U`, so argv[1] is the app itself — the old code
 * treated it as the target and every double-clicked folder landed on the app directory. The first
 * argument is ignored only when it *is* the app path, so explicitly opening the app's own folder
 * still works through the second (real) argument.
 */
export function targetPath(argv: string[], appPath: string): string | null {
  const target = openTarget(argv, appPath)
  return target?.kind === 'path' ? target.value : null
}

/**
 * What the app was asked to open: a real path, or a Windows *shell namespace* target — the Control
 * Panel (`::{26EE0668-A00A-44D7-9371-BEB064C98683}`), This PC, the Recycle Bin, a packaged app's
 * folder (`shell:AppsFolder\…`) — which has no file-system path behind it at all.
 *
 * The second kind only ever arrives on Windows, and it arrives exactly when this app owns the
 * folder verb in `HKCU\Software\Classes\Folder\shell`: ShellExecute on a double-clicked folder is
 * what Windows uses for a double-clicked *special* folder too, so opening the Control Panel while
 * this app is the system file manager launched the app with the CLSID as its only argument. Such a
 * target is handed back to Explorer instead of being accepted (see `openShellNamespace`).
 */
export type OpenTarget = { kind: 'path'; value: string } | { kind: 'shell'; value: string }

/** `::{CLSID}`, `::{CLSID}\child`, `shell:…` — never a file-system path. */
export function shellNamespaceTarget(arg: string): string | null {
  let value = String(arg ?? '').trim()
  // a shell handler may quote the argument for us; `%1` normally arrives bare
  if (value.length > 1 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1).trim()
  if (!/^(?:::|shell:)/i.test(value)) return null
  return value
}

/** `--open <target>` / `--open=<target>`: the target named outright, with no other arguments to read. */
function explicitTarget(argv: string[]): string | null {
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i] ?? ''
    if (arg === '--open') {
      const value = (argv[i + 1] ?? '').trim()
      return value && !value.startsWith('-') ? value : null
    }
    if (arg.startsWith('--open=')) {
      const value = arg.slice('--open='.length).trim()
      return value || null
    }
  }
  return null
}

/** A path or `file://` URI as a file-system path; anything else is not a target. */
function asPath(arg: string): string | null {
  if (arg.startsWith('file://')) {
    try {
      return fileURLToPath(arg)
    } catch {
      return null
    }
  }
  return path.isAbsolute(arg) ? arg : null
}

/**
 * What the app was asked to open.
 *
 * `--open` is checked first and settles the question: a launcher (`electron <appDir>`) puts its own
 * app directory in argv[1], and when the single-instance lock hands that argv to a *different*
 * build — an installed copy receiving a request from a checkout's bridge, say — argv[1] is no longer
 * this process's app path and would be opened as the target. Naming the target removes the guessing.
 */
export function openTarget(argv: string[], appPath: string): OpenTarget | null {
  const explicit = explicitTarget(argv)
  if (explicit) {
    const shellTarget = shellNamespaceTarget(explicit)
    if (shellTarget) return { kind: 'shell', value: shellTarget }
    const named = asPath(explicit)
    return named ? { kind: 'path', value: named } : null
  }
  const app = path.resolve(appPath)
  let skippedApp = false
  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith('-')) continue
    const shellTarget = shellNamespaceTarget(arg)
    if (shellTarget) return { kind: 'shell', value: shellTarget }
    const p = asPath(arg)
    if (!p) continue
    if (!skippedApp && path.resolve(p) === app) {
      skippedApp = true
      continue
    }
    return { kind: 'path', value: p }
  }
  return null
}
