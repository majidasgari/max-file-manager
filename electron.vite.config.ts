import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  // Keep runtime packages in node_modules; bundling dbus-next also hoists optional transports
  // (such as x11) into eager requires even when the session bus uses Unix-socket auth.
  main: { plugins: [externalizeDepsPlugin()] },
  preload: { plugins: [externalizeDepsPlugin()] },
  renderer: {
    plugins: [react()],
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
