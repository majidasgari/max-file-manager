/**
 * Compiles the native fast-copy helper:
 * - Linux: src/main/fast-copy/fast-copy.c -> out/main/fast-copy (gcc + pthreads, copy_file_range)
 * - Windows: src/main/fast-copy/FastCopy.cs -> out/main/FastCopy.exe (csc.exe, Win32 CopyFile2)
 *
 * Best effort by design: if the compiler is missing, the build still succeeds and jobs.ts falls
 * back to the parallel Node.js fs.copyFile / stream pool at runtime.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const outDir = path.join(root, 'out', 'main')
mkdirSync(outDir, { recursive: true })

if (process.platform === 'linux') {
  const src = path.join(root, 'src', 'main', 'fast-copy', 'fast-copy.c')
  const out = path.join(outDir, 'fast-copy')
  if (!existsSync(src)) {
    console.log('[fast-copy] skipped: source missing')
    process.exit(0)
  }
  try {
    execFileSync('gcc', ['-O2', '-Wall', '-pthread', src, '-o', out], { stdio: 'inherit' })
    try {
      execFileSync('strip', [out], { stdio: 'inherit' })
    } catch {
      // strip is optional
    }
    console.log(`[fast-copy] built ${path.relative(root, out)}`)
  } catch (e) {
    console.log('[fast-copy] build failed, continuing without it:', e instanceof Error ? e.message : e)
  }
} else if (process.platform === 'win32') {
  const src = path.join(root, 'src', 'main', 'fast-copy', 'FastCopy.cs')
  const out = path.join(outDir, 'FastCopy.exe')
  const candidates = [
    process.env['MFM_CSC'],
    path.join(process.env['WINDIR'] ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    path.join(process.env['WINDIR'] ?? 'C:\\Windows', 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe')
  ].filter(Boolean)
  const csc = candidates.find((c) => existsSync(c))
  if (!csc) {
    console.log('[fast-copy] skipped: csc.exe not found')
    process.exit(0)
  }
  try {
    execFileSync(
      csc,
      ['/nologo', '/target:exe', '/platform:anycpu', '/optimize+', `/out:${out}`, src],
      { stdio: 'inherit' }
    )
    console.log(`[fast-copy] built ${path.relative(root, out)}`)
  } catch (e) {
    console.log('[fast-copy] compile failed, continuing without it:', e instanceof Error ? e.message : e)
  }
} else {
  console.log('[fast-copy] skipped: unsupported platform', process.platform)
}
