import { t } from './i18n.ts'
import { useEffect, useRef, useState } from 'react'
import { baseName } from './format.ts'
import { StarIcon } from './Icons.tsx'
import { SheetHead } from './Sheet'

type Props = {
  /** the bookmarked folder the title belongs to */
  path: string
  /** the current custom title; empty means «use the folder name» */
  title: string
  /** `null` drops the custom title and falls back to the folder's own name */
  onSave(title: string | null): void
  onClose(): void
}

/** Renaming a bookmark is its own small sheet, not an inline editor inside the sidebar row. */
export function BookmarkNameDialog({ path, title, onSave, onClose }: Props) {
  const [value, setValue] = useState(title)
  const input = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    input.current?.select()
  }, [])

  const save = () => onSave(value.trim() || null)

  return (
    <div className="modal" onMouseDown={onClose}>
      <div className="dialog bookmark-name" onMouseDown={(e) => e.stopPropagation()}>
        <SheetHead icon={<StarIcon filled size={16} />} title={t('تغییر نام نشان')} sub={path} subTitle={path} />
        <label className="field">
          <span>{t('نام نشان')}</span>
          <input
            ref={input}
            autoFocus
            dir="auto"
            value={value}
            placeholder={baseName(path)}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                save()
              }
              if (e.key === 'Escape') {
                e.preventDefault()
                onClose()
              }
            }}
          />
        </label>
        <p className="hint">{t('خالی = نام خود پوشه')}</p>
        <div className="dlg-actions">
          <button onClick={save}>{t('ذخیره')}</button>
          <button onClick={onClose}>{t('انصراف')}</button>
        </div>
      </div>
    </div>
  )
}
