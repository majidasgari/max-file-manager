/**
 * Persian/Arabic word spacing and line order in the DOCX surface.
 *
 * The engine lays an RTL paragraph out correctly and marks every one of its lines with
 * `data-docx-bidi="rtl"`. The 2.43 renderer then gives each span an explicit width that leaves
 * out the trailing space and keeps the line's inline direction LTR, so the words touch and the
 * first word sits at the left edge. The upstream site shows the same output for a real Persian
 * file, so this is a renderer bug, not a font or our CSS.
 *
 * Only lines the engine marks RTL are touched. A line inside an LTR paragraph can contain an
 * RTL run too, but that line's spans are positioned for the LTR flow; reversing the line there
 * would move every run (and break the layout), so it stays as the engine drew it.
 *
 * The fix adds each span's missing trailing-space width as a left margin (the next word's side
 * in an RTL line) and shifts the whole line left by the added width, so its right edge stays at
 * the page margin. Presentation-only: the model, text offsets and saved file are untouched. A
 * MutationObserver re-applies it after an edit or a re-layout.
 */

const TEXT_SPAN = 'span.layout-run-text'

type SpanState = {
  /** the engine's own left margin, before our space */
  base: string
}

function trailingSpaceWidth(span: HTMLElement): number {
  const node = span.firstChild
  if (!node || node.nodeType !== Node.TEXT_NODE) return 0
  const text = node as Text
  const m = text.data.match(/\s+$/)
  if (!m) return 0
  const range = span.ownerDocument.createRange()
  range.setStart(text, text.data.length - m[0].length)
  range.setEnd(text, text.data.length)
  return range.getBoundingClientRect().width
}

function fixLine(line: HTMLElement, spans: WeakMap<HTMLElement, SpanState>): void {
  line.style.direction = 'rtl'
  let extra = 0
  for (const span of line.querySelectorAll<HTMLElement>(TEXT_SPAN)) {
    const width = trailingSpaceWidth(span)
    if (width <= 0) continue
    let state = spans.get(span)
    if (!state) {
      state = { base: span.style.marginLeft }
      spans.set(span, state)
    }
    const base = Number.parseFloat(state.base) || 0
    span.style.marginLeft = `${base + width}px`
    extra += width
  }

  const stored = line.dataset.mfmLeft
  const previous = line.dataset.mfmExtra
  if (stored === undefined) {
    line.dataset.mfmLeft = line.style.left
  } else if (previous !== undefined) {
    // the engine re-set the left after a re-layout: take its value as the new baseline
    const applied = Number.parseFloat(stored) - Number.parseFloat(previous)
    const current = Number.parseFloat(line.style.left)
    if (Number.isFinite(current) && Math.abs(current - applied) > 0.5) {
      line.dataset.mfmLeft = line.style.left
    }
  }
  const base = Number.parseFloat(line.dataset.mfmLeft || '')
  if (Number.isFinite(base)) line.style.left = `${base - extra}px`
  line.dataset.mfmExtra = String(extra)
  line.dataset.mfmRtl = '1'
}

function restoreLine(line: HTMLElement, spans: WeakMap<HTMLElement, SpanState>): void {
  if (line.dataset.mfmRtl !== '1') return
  line.style.direction = ''
  if (line.dataset.mfmLeft !== undefined) line.style.left = line.dataset.mfmLeft
  for (const span of line.querySelectorAll<HTMLElement>(TEXT_SPAN)) {
    const state = spans.get(span)
    if (state) span.style.marginLeft = state.base
  }
  delete line.dataset.mfmRtl
  delete line.dataset.mfmLeft
  delete line.dataset.mfmExtra
}

export function installDocxRtlFix(root: HTMLElement): () => void {
  const spans = new WeakMap<HTMLElement, SpanState>()
  let frame = 0
  let applying = false

  const apply = (): void => {
    if (applying) return
    applying = true
    observer.disconnect()
    try {
      for (const line of root.querySelectorAll<HTMLElement>('.docx-line')) {
        if (line.dataset.docxBidi === 'rtl') fixLine(line, spans)
        else restoreLine(line, spans)
      }
    } finally {
      observer.observe(root, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['style', 'class', 'data-docx-bidi']
      })
      applying = false
    }
  }

  const schedule = (): void => {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      apply()
    })
  }

  const observer = new MutationObserver(schedule)
  observer.observe(root, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['style', 'class', 'data-docx-bidi']
  })
  // the first paint may already be in the DOM when the effect runs
  schedule()

  return () => {
    observer.disconnect()
    if (frame) cancelAnimationFrame(frame)
  }
}
