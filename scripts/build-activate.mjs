/**
 * Compiles src/main/win-activate/Activate.cs → out/main/MfmActivate.exe with the csc.exe that ships
 * inside the .NET Framework (present on every Windows 10/11, no SDK required).
 *
 * Best effort: a Linux/macOS build skips it, and a Windows box without the Framework still builds —
 * `raiseWindow` falls back to the PowerShell script in that case.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const source = path.join(root, 'src', 'main', 'win-activate', 'Activate.cs')
const outDir = path.join(root, 'out', 'main')
const outFile = path.join(outDir, 'MfmActivate.exe')

if (process.platform !== 'win32') {
  console.log('[activate] skipped: Windows only')
  process.exit(0)
}

const candidates = [
  process.env['MFM_CSC'],
  path.join(process.env['WINDIR'] ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
  path.join(process.env['WINDIR'] ?? 'C:\\Windows', 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe')
].filter(Boolean)

const csc = candidates.find((c) => existsSync(c))
if (!csc) {
  console.log('[activate] skipped: csc.exe not found (the raise falls back to PowerShell)')
  process.exit(0)
}

mkdirSync(outDir, { recursive: true })
try {
  execFileSync(csc, ['/nologo', '/target:winexe', '/platform:anycpu', '/optimize+', `/out:${outFile}`, source], {
    stdio: 'inherit'
  })
  console.log(`[activate] built ${path.relative(root, outFile)}`)
} catch (e) {
  console.log('[activate] compile failed, continuing without it:', e instanceof Error ? e.message : e)
}
