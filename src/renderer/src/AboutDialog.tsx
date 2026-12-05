import { t } from './i18n.ts'
import { XIcon } from './Icons.tsx'
import { PURE_URL_BY_NAME } from './pure-set'
import { SheetHead } from './Sheet'

type Props = {
  version: string
  onClose(): void
}

/** The people behind the app, and every library or asset the bundle actually ships. */
const CONTRIBUTORS = ['Majid Asgari-Bidhendi', 'Mohammad Amin Ghaseminia']

const LIBRARIES: { name: string; license: string }[] = [
  { name: 'Electron', license: 'MIT' },
  { name: 'React', license: 'MIT' },
  { name: 'TypeScript', license: 'Apache-2.0' },
  { name: 'Vite · electron-vite', license: 'MIT' },
  { name: 'fflate', license: 'MIT' },
  { name: 'ssh2', license: 'MIT' },
  { name: 'dbus-next', license: 'MIT' },
  { name: 'basic-ftp', license: 'MIT' },
  { name: 'age-encryption', license: 'BSD-3-Clause' },
  { name: 'marked', license: 'MIT' },
  { name: 'highlight.js', license: 'BSD-3-Clause' },
  { name: 'DOMPurify', license: 'Apache-2.0 / MPL-2.0' },
  { name: 'Milkdown · Crepe', license: 'MIT' },
  { name: 'EmbedPDF · PDFium', license: 'Apache-2.0' },
  { name: 'DOCX Editor · PPTX Editor · XLSX Editor (EigenPal)', license: 'Apache-2.0' },
  { name: 'Office substitute fonts (Carlito, Caladea, Liberation, TeX Gyre)', license: 'OFL-1.1 / GUST' },
  { name: 'Pure icon theme', license: 'GPL-3.0' },
  { name: 'Vazirmatn · Noto · Inter · IBM Plex · JetBrains Mono · Source Sans', license: 'OFL-1.1' }
]

export function AboutDialog({ version, onClose }: Props) {
  return (
    <div className="modal" onMouseDown={onClose}>
      <div className="dialog about" onMouseDown={(e) => e.stopPropagation()}>
        <SheetHead
          icon={
            PURE_URL_BY_NAME['org.kde.dolphin'] ? (
              <img src={PURE_URL_BY_NAME['org.kde.dolphin']} alt="" width={26} height={26} draggable={false} />
            ) : undefined
          }
          title={t('دربارهٔ مکس')}
          sub={`${t('مدیر فایل مکس')} · ${t('نسخه')} ${version || '—'}`}
        />
        <p className="about-lead">{t('مدیر فایل دوپنجره برای KDE و ویندوز')}</p>

        <section className="about-block">
          <h3>{t('سازندگان')}</h3>
          <ul>
            {CONTRIBUTORS.map((name) => (
              <li key={name} dir="ltr">
                {name}
              </li>
            ))}
          </ul>
        </section>

        <section className="about-block">
          <h3>{t('کتابخانه‌ها و دارایی‌ها')}</h3>
          <ul className="about-libs">
            {LIBRARIES.map((lib) => (
              <li key={lib.name}>
                <span dir="ltr">{lib.name}</span>
                <span className="about-license">{lib.license}</span>
              </li>
            ))}
          </ul>
        </section>

        <div className="dlg-actions">
          <button onClick={onClose}>
            <XIcon size={11} /> {t('بستن')}
          </button>
        </div>
      </div>
    </div>
  )
}
