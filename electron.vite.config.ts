import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'

const SPAN_TEXT = 'function spanText(ctx, span, baseline, last, clip) {'
const GLYPH_LOOP = `  const [from, to] = glyphsInClip(span, clip);
  for (let i = from; i < to; ) {
    const cp = text.codePointAt(i);
    const n = cp > 65535 ? 2 : 1;
    if (cp !== 32) g.fillText(text.slice(i, i + n), span.positions[i] ?? span.x, baseline);
    i += n;
  }
`
const WHOLE_RUN = `  const rtl = rtlText(text);
  g.save();
  g.direction = rtl ? "rtl" : "ltr";
  g.textAlign = "left";
  g.fillText(text, span.x, baseline);
  g.restore();
`
const RTL_HELPER = `var RTL_TEXT = /[\\u0590-\\u08FF\\uFB1D-\\uFDFF\\uFE70-\\uFEFF]/;
function rtlText(text) {
  for (const ch of text) {
    if (!/\\p{L}/u.test(ch)) continue;
    return RTL_TEXT.test(ch);
  }
  return false;
}
`

/**
 * XLSX Editor 0.1.0-beta.2 has no paint hook, and its canvas paint draws one code point at a
 * time at HarfBuzz's positions. That is why a Persian workbook opens with unjoined, left-to-right
 * letters even though the system face loads. Rewriting the one `spanText` loop keeps the bytes
 * and the measured grid but lets Chromium apply joining and bidi. A package update that moves
 * this code fails the build by name instead of silently bringing the broken paint back.
 */
function xlsxRtlPaint(): Plugin {
  let file: string | null = null
  const locate = (): string => {
    if (file) return file
    const require = createRequire(import.meta.url)
    const dist = path.join(path.dirname(require.resolve('@xlsx-editor.dev/core/package.json')), 'dist')
    for (const name of readdirSync(dist)) {
      const candidate = path.join(dist, name)
      if (name.endsWith('.js') && readFileSync(candidate, 'utf8').includes(SPAN_TEXT)) {
        file = candidate
        return candidate
      }
    }
    throw new Error(
      'xlsx-rtl-paint: spanText is gone from @xlsx-editor.dev/core; re-check the paint patch'
    )
  }
  return {
    name: 'xlsx-rtl-paint',
    enforce: 'pre',
    buildStart() {
      locate()
    },
    transform(code, id) {
      const clean = id.split('?')[0]
      if (path.normalize(clean) !== path.normalize(locate())) return
      if (!code.includes(GLYPH_LOOP)) {
        throw new Error('xlsx-rtl-paint: the glyph loop changed; re-check the paint patch')
      }
      return {
        code: code.replace(SPAN_TEXT, RTL_HELPER + SPAN_TEXT).replace(GLYPH_LOOP, WHOLE_RUN),
        map: null
      }
    }
  }
}

export default defineConfig({
  // Keep runtime packages in node_modules; bundling dbus-next also hoists optional transports
  // (such as x11) into eager requires even when the session bus uses Unix-socket auth.
  main: { plugins: [externalizeDepsPlugin()] },
  preload: { plugins: [externalizeDepsPlugin()] },
  renderer: {
    plugins: [xlsxRtlPaint(), react()],
    // The office engines and the font package load their .wasm/.ttf files with
    // `new URL(..., import.meta.url)`; the Vite 7 dev server answers those from the prebundled
    // deps directory with HTML, so keep them out of dependency optimization.
    optimizeDeps: {
      exclude: [
        '@docx-editor.dev/core',
        '@docx-editor.dev/fonts',
        '@pptx-editor.dev/core',
        '@xlsx-editor.dev/core'
      ]
    }
  }
})
