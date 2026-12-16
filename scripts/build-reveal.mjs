/**
 * Compiles src/main/win-reveal/Reveal.cs → out/main/MfmReveal.exe with the csc.exe that ships
 * inside the .NET Framework (present on every Windows 10/11, no SDK required).
 *
 * The helper is the hidden IShellWindows stand-in that lets Chrome's «Show in folder»
 * (SHOpenFolderAndSelectItems) hand the selected file to Max. File Manager. A non-Windows build
 * skips it — the feature is Windows-only.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const source = path.join(root, 'src', 'main', 'win-reveal', 'Reveal.cs')
const outDir = path.join(root, 'out', 'main')
const outFile = path.join(outDir, 'MfmReveal.exe')

if (process.platform !== 'win32') {
  console.log('[reveal] skipped: Windows only')
  process.exit(0)
}

const candidates = [
  process.env['MFM_CSC'],
  path.join(process.env['WINDIR'] ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
  path.join(process.env['WINDIR'] ?? 'C:\\Windows', 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe')
].filter(Boolean)

const csc = candidates.find((c) => existsSync(c))
if (!csc) {
  console.log('[reveal] skipped: csc.exe not found (Show in folder stays folder-only)')
  process.exit(0)
}

mkdirSync(outDir, { recursive: true })
try {
  execFileSync(csc, ['/nologo', '/target:exe', '/platform:anycpu', '/optimize+', `/out:${outFile}`, source], {
    stdio: 'inherit'
  })
  console.log(`[reveal] built ${path.relative(root, outFile)}`)
} catch (e) {
  console.log('[reveal] compile failed, continuing without it:', e instanceof Error ? e.message : e)
}
