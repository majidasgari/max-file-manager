import '@glideapps/glide-data-grid/dist/index.css'
import DataEditor, {
  GridCellKind,
  type EditableGridCell,
  type GridCell,
  type GridColumn,
  type Item,
  type Theme
} from '@glideapps/glide-data-grid'
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { parseCsv, serializeCsv } from './csv-core'
import { extOfPath, fa } from './format'
import { t } from './i18n.ts'
import { saveOffice, type OfficeDocHandle, type OfficeDocProps } from './office-shared'

const DARK_THEME: Partial<Theme> = {
  accentColor: '#4c8dff',
  accentLight: 'rgba(76, 141, 255, 0.2)',
  textDark: '#e6e9ef',
  textMedium: '#a6adbb',
  textLight: '#7b8291',
  textHeader: '#e6e9ef',
  textHeaderSelected: '#ffffff',
  bgCell: '#1b1e26',
  bgCellMedium: '#212530',
  bgHeader: '#242936',
  bgHeaderHasFocus: '#2d3343',
  bgHeaderHovered: '#2a303f',
  bgBubble: '#2d3343',
  bgBubbleSelected: '#3b4358',
  bgSearchResult: 'rgba(255, 200, 60, 0.22)',
  borderColor: 'rgba(255, 255, 255, 0.08)',
  horizontalBorderColor: 'rgba(255, 255, 255, 0.08)',
  headerFontStyle: '600 13px Vazirmatn, sans-serif',
  baseFontStyle: '13px Vazirmatn, sans-serif'
}

const LIGHT_THEME: Partial<Theme> = {
  accentColor: '#2563eb',
  accentLight: 'rgba(37, 99, 235, 0.14)',
  textDark: '#1e293b',
  textMedium: '#475569',
  textLight: '#64748b',
  textHeader: '#0f172a',
  textHeaderSelected: '#0f172a',
  bgCell: '#ffffff',
  bgCellMedium: '#f8fafc',
  bgHeader: '#f1f5f9',
  bgHeaderHasFocus: '#e2e8f0',
  bgHeaderHovered: '#e2e8f0',
  borderColor: 'rgba(15, 23, 42, 0.1)',
  horizontalBorderColor: 'rgba(15, 23, 42, 0.1)',
  headerFontStyle: '600 13px Vazirmatn, sans-serif',
  baseFontStyle: '13px Vazirmatn, sans-serif'
}

function initialColumnWidth(header: string, rows: readonly (readonly string[])[], colIdx: number): number {
  let maxLen = header.length
  const sample = Math.min(rows.length, 40)
  for (let r = 0; r < sample; r++) {
    const len = rows[r]?.[colIdx]?.length ?? 0
    if (len > maxLen) maxLen = len
  }
  return Math.max(90, Math.min(320, maxLen * 9 + 28))
}

/** The CSV/TSV viewer and editor powered by Glide Data Grid. */
export default forwardRef<OfficeDocHandle, OfficeDocProps>(function OfficeCsv(
  { path, bytes, readOnly, theme, onDirty, onSaveDone },
  ref
) {
  const parsed = useMemo(() => {
    const text = new TextDecoder('utf-8').decode(bytes)
    return parseCsv(text, undefined, extOfPath(path))
  }, [bytes, path])

  const [headers, setHeaders] = useState<string[]>(parsed.headers)
  const [rows, setRows] = useState<string[][]>(parsed.rows)
  const [widths, setWidths] = useState<number[]>(() =>
    parsed.headers.map((h, i) => initialColumnWidth(h, parsed.rows, i))
  )
  const [showSearch, setShowSearch] = useState(false)
  const rowsRef = useRef(rows)
  const headersRef = useRef(headers)
  rowsRef.current = rows
  headersRef.current = headers

  useEffect(() => {
    setHeaders(parsed.headers)
    setRows(parsed.rows)
    setWidths(parsed.headers.map((h, i) => initialColumnWidth(h, parsed.rows, i)))
  }, [parsed])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        setShowSearch((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const columns = useMemo<GridColumn[]>(
    () =>
      headers.map((title, i) => ({
        id: String(i),
        title,
        width: widths[i] ?? 140
      })),
    [headers, widths]
  )

  const getCellContent = useCallback(
    ([col, row]: Item): GridCell => {
      const value = rowsRef.current[row]?.[col] ?? ''
      return {
        kind: GridCellKind.Text,
        data: value,
        displayData: value,
        allowOverlay: !readOnly
      }
    },
    [readOnly]
  )

  const onCellEdited = useCallback(
    ([col, row]: Item, newValue: EditableGridCell): void => {
      if (readOnly || newValue.kind !== GridCellKind.Text) return
      const next = rowsRef.current.slice()
      const currentRow = (next[row] ?? Array(headersRef.current.length).fill('')).slice()
      currentRow[col] = newValue.data
      next[row] = currentRow
      setRows(next)
      onDirty(true)
    },
    [readOnly, onDirty]
  )

  const onColumnResize = useCallback((_col: GridColumn, newSize: number, colIndex: number) => {
    setWidths((prev) => {
      const next = prev.slice()
      next[colIndex] = Math.max(50, Math.round(newSize))
      return next
    })
  }, [])

  const addRow = (): void => {
    if (readOnly) return
    setRows((prev) => [...prev, Array(headers.length).fill('')])
    onDirty(true)
  }

  const addColumn = (): void => {
    if (readOnly) return
    const idx = headers.length + 1
    setHeaders((prev) => [...prev, `Column ${idx}`])
    setWidths((prev) => [...prev, 140])
    setRows((prev) => prev.map((r) => [...r, '']))
    onDirty(true)
  }

  const save = useCallback(async (): Promise<boolean> => {
    try {
      const text = serializeCsv(headersRef.current, rowsRef.current, parsed.delimiter, parsed.bom)
      const out = new TextEncoder().encode(text)
      const res = await saveOffice(path, out)
      onSaveDone(res)
      if ('ok' in res) onDirty(false)
      return 'ok' in res
    } catch (e) {
      onSaveDone({ error: e instanceof Error ? e.message : String(e) })
      return false
    }
  }, [path, parsed.delimiter, parsed.bom, onDirty, onSaveDone])

  useImperativeHandle(ref, () => ({ save }), [save])

  const sepLabel = parsed.delimiter === '\t' ? 'Tab' : parsed.delimiter

  return (
    <div
      className="office-fill"
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        minHeight: 0
      }}
    >
      {!readOnly && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '6px 10px',
            borderBottom: '1px solid var(--line)',
            background: 'var(--panel-2)',
            flex: 'none'
          }}
        >
          <button type="button" className="btn" onClick={addRow}>
            {t('ردیف جدید')}
          </button>
          <button type="button" className="btn" onClick={addColumn}>
            {t('ستون جدید')}
          </button>
          <button type="button" className="btn" onClick={() => setShowSearch((v) => !v)}>
            {t('جست‌وجو')} (Ctrl+F)
          </button>
          <span className="spacer" />
          <span className="pill">
            {fa(rows.length)} × {fa(headers.length)} · {sepLabel}
          </span>
        </div>
      )}
      <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
        <DataEditor
          width="100%"
          height="100%"
          columns={columns}
          rows={rows.length}
          getCellContent={getCellContent}
          onCellEdited={readOnly ? undefined : onCellEdited}
          onColumnResize={onColumnResize}
          getCellsForSelection={true}
          onPaste={!readOnly}
          showSearch={showSearch}
          onSearchClose={() => setShowSearch(false)}
          rowMarkers="number"
          smoothScrollX={true}
          smoothScrollY={true}
          theme={theme === 'dark' ? DARK_THEME : LIGHT_THEME}
        />
      </div>
    </div>
  )
})
