import { t } from './i18n.ts'
import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react'
import {
  api,
  type Entry,
  type PlayerCapabilities,
  type Preview
} from './api'
import { dirOf, enabledOfficeKind, fa, fmtDate, fmtSize, isRemotePath, mediaUrl, thumbUrl } from './format'
import { ChevronLeftIcon, ChevronRightIcon, FileIcon, FolderIcon, GridIcon, VideoIcon, XIcon } from './Icons'
import { renderMarkdown } from './md'
import { cleanHtml, isHtmlPath } from './html'
import { highlightCode, langFor } from './highlight'
import { VideoPlayer } from './VideoPlayer'
import { usePlayerOpen } from './use-player-open'
import { musicState, subscribeMusic } from './music'
import { PdfPreview } from './PdfPreview'

/** The player's own chunk, fetched the first time it opens: a disabled module has no UI code loaded. */
const MusicPanel = lazy(() => import('./MusicPlayer').then((m) => ({ default: m.MusicPlayer })))
/** The office module (docx/pptx/xlsx) is a separate chunk: it loads on the first office preview. */
const OfficeEditor = lazy(() => import('./OfficeEditor').then((m) => ({ default: m.OfficeEditor })))

type Props = {
  entry: Entry | null
  /** fill a whole pane instead of the narrow side strip */
  fill?: boolean
  /** position inside the folder's image list, when the entry is an image */
  imageIndex?: { at: number; total: number } | null
  onNavImage?(delta: number): void
  onGallery?(): void
  onOpen(path: string): void
  onClose(): void
  /** short feedback in the status bar (player errors, save-frame result, …) */
  onNote?(msg: string): void
  /** text previews stop at this size */
  maxKB?: number
  /** when the optional PDF editor is on, the preview uses the same EmbedPDF module */
  pdfEditor?: boolean
  /** when the optional office module is on, docx/pptx/xlsx previews use it */
  officeEditor?: boolean
  /** when the optional ODF module is on, odt/ods/odp previews use it */
  odfEditor?: boolean
  /** when the optional CSV module is on, csv/tsv previews use Glide Data Grid */
  csvEditor?: boolean
  /** effective theme for the embedded editors */
  theme?: 'dark' | 'light'
  /** the archive engine is on, so a ZIP gets a «Browse archive» row next to «Open» */
  archiveEnabled?: boolean
  /** open the archive in the pane instead of handing it to the desktop app */
  onBrowseArchive?(path: string): void
  /** the pane itself: the header needs a way back to the file list instead of the side-panel X */
  docked?: boolean
}

const MAX_INLINE_IMAGE = 8_000_000

export function PreviewPanel({
  maxKB = 200,
  entry,
  fill,
  imageIndex,
  onNavImage,
  onGallery,
  onOpen,
  onClose,
  onNote,
  pdfEditor,
  officeEditor,
  odfEditor,
  csvEditor,
  archiveEnabled,
  onBrowseArchive,
  docked = false,
  theme = 'dark'
}: Props) {
  const [rawData, setData] = useState<Preview | null>(null)
  /** which file the payload belongs to: a render between selection and fetch must not reuse it */
  const [dataPath, setDataPath] = useState('')
  const data = dataPath && dataPath === entry?.path ? rawData : null
  const [err, setErr] = useState('')
  const [htmlCode, setHtmlCode] = useState(false)
  const [tags, setTags] = useState<Record<string, string> | null>(null)
  /** embedded/folder cover of an mp3, shown above the audio element when the tags carry one */
  const [cover, setCover] = useState<string | null>(null)
  /** Chromium's PDF viewer sizes itself once, on load; a remount after layout fixes the zoom */
  const [pdfBoot, setPdfBoot] = useState(0)
  const [caps, setCaps] = useState<PlayerCapabilities | null>(null)
  // an open player owns this slot: no other preview is fetched while it is up
  const musicOpen = useSyncExternalStore(subscribeMusic, musicState).open
  useEffect(() => {
    if (data?.kind !== 'video') return
    let live = true
    void api.player
      .capabilities()
      .then((c) => live && setCaps(c))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [data?.kind])

  const videoPath = data?.kind === 'video' && entry ? entry.path : ''
  const videoStamp = entry ? `${entry.mtime}:${entry.size}` : ''
  const { player, cancelPrepare } = usePlayerOpen(videoPath, videoStamp, onNote)
  const pv = player && player.path === entry?.path ? player : null

  useEffect(() => {
    setData(null)
    setDataPath('')
    setErr('')
    if (!entry || entry.dir || musicOpen) return
    let live = true
    void api
      .preview(entry.path, maxKB)
      .then((p) => {
        if (!live) return
        if (p) {
          setData(p)
          setDataPath(entry.path)
        } else {
          setErr(t('پیش‌نمایش ممکن نشد'))
        }
      })
      .catch((e) => live && setErr(String(e?.message ?? e)))
    return () => {
      live = false
    }
  }, [entry?.path, entry?.mtime, entry?.size, entry?.dir, maxKB, musicOpen])

  const lines = (data?.text ?? '').split(/\r?\n/)
  const lang = entry ? langFor(entry.path) : null
  const officeKind =
    entry && !entry.dir && !isRemotePath(entry.path)
      ? enabledOfficeKind(entry.ext || '', {
          office: officeEditor,
          odf: odfEditor,
          csv: csvEditor
        })
      : null

  useEffect(() => {
    if (!entry || !/\.pdf$/i.test(entry.path)) return
    const boot = setTimeout(() => setPdfBoot((n) => n + 1), 450)
    return () => clearTimeout(boot)
  }, [entry])

  useEffect(() => {
    if (!entry || entry.dir) {
      setTags(null)
      return
    }
    let live = true
    void api.tags([entry.path]).then((r) => {
      if (!live) return
      const tagRow = r?.[entry.path]
      setTags(tagRow && tagRow.kind && tagRow.kind !== 'none' ? tagRow : null)
    })
    return () => {
      live = false
    }
  }, [entry])

  // The cover of an mp3 preview: same router the music player uses, read only for the shown file.
  useEffect(() => {
    setCover(null)
    if (!entry || entry.dir || !/\.mp3$/i.test(entry.path)) return
    let live = true
    void api
      .audioRead([entry.path])
      .then((r) => live && setCover(r.sharedCover ?? r.folderCover))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [entry])

  return (
    <aside className={'preview' + (fill ? ' fill' : '') + (docked ? ' docked' : '')}>
      <div className="preview-head">
        {docked && (
          <button className="tb" title={t('بازگشت به فهرست')} onClick={onClose}>
            <ChevronRightIcon />
          </button>
        )}
        {onNavImage && (
          <button className="tb" title={t(t('تصویر قبلی (←)'))} onClick={() => onNavImage(-1)}>
            <ChevronRightIcon />
          </button>
        )}
        {entry && isHtmlPath(entry.path) && (
          <div className="seg preview-html-toggle">
            <button className={htmlCode ? '' : 'on'} onClick={() => setHtmlCode(false)}>
              {t('نمایش')}
            </button>
            <button className={htmlCode ? 'on' : ''} onClick={() => setHtmlCode(true)}>
              {t('کد')}
            </button>
          </div>
        )}
        <span className="preview-title" dir="auto">
          {entry ? entry.name : t('پیش‌نمایش')}
        </span>
        {imageIndex && (
          <span className="pill">
            {t('{a} از {b}', { a: fa(imageIndex.at), b: fa(imageIndex.total) })}
          </span>
        )}
        <span className="spacer" />
        {data?.kind === 'video' && entry && (
          <button
            className="tb"
            title={t('پنجرهٔ ویدیو')}
            onClick={() => void api.app.openViewer('video', entry.path)}
          >
            <VideoIcon />
          </button>
        )}
        {onGallery && imageIndex && (
          <button className="tb" title={t(t('گالری (Space)'))} onClick={onGallery}>
            <GridIcon />
          </button>
        )}
        {onNavImage && (
          <button className="tb" title={t(t('تصویر بعدی (→)'))} onClick={() => onNavImage(1)}>
            <ChevronLeftIcon />
          </button>
        )}
        {!docked && (
          <button className="tb" title={t(t('بستن پیش‌نمایش (F3)'))} onClick={onClose}>
            <XIcon size={12} />
          </button>
        )}
      </div>

      {musicOpen ? (
        <div className="preview-body music-body">
          <Suspense fallback={null}>
            <MusicPanel onNote={onNote} />
          </Suspense>
        </div>
      ) : !entry ? (
        <div className="preview-empty">{t(t('یک فایل انتخاب کن'))}</div>
      ) : entry.dir ? (
        <div className="preview-empty">{t(t('پوشه — برای دیدن محتوا بازش کن'))}</div>
      ) : (
        <>
          <div
            className={
              'preview-body' +
              (data?.kind === 'text' ? ' text' : '') +
              (data?.kind === 'video' ? ' video' : '') +
              (data?.kind === 'pdf' && pdfEditor ? ' pdf-body' : '') +
              (officeKind ? ' office-body' : '')
            }
            onDoubleClick={() => imageIndex && onGallery?.()}
          >
            {data?.kind === 'image' && entry.size < MAX_INLINE_IMAGE && (
              <img
                className="preview-img"
                src={mediaUrl(entry.path, `${Math.round(entry.mtime)}-${entry.size}`)}
                alt=""
              />
            )}
            {data?.kind === 'image' && entry.size >= MAX_INLINE_IMAGE && (
              <div className="preview-empty">{t(t('تصویر بزرگ است؛ برای دیدن بازش کن'))}</div>
            )}
            {data?.kind === 'pdf' &&
              (pdfEditor ? (
                <PdfPreview
                  key={entry.path}
                  path={entry.path}
                  stamp={`${entry.mtime}:${entry.size}`}
                  readOnly
                />
              ) : (
                <iframe
                  className="preview-pdf"
                  // the viewer honours these fragment hints; without zoom the page renders tiny
                  key={pdfBoot}
                  src={`${mediaUrl(entry.path, `${Math.round(entry.mtime)}-${entry.size}`)}#zoom=page-width&view=FitH&t=${pdfBoot}`}
                  title={entry.name}
                />
              ))}
            {data?.kind === 'audio' && (
              <div className="preview-audio">
                {cover && <img className="preview-cover" src={cover} alt="" />}
                <audio
                  className="preview-media"
                  controls
                  src={mediaUrl(entry.path, `${Math.round(entry.mtime)}-${entry.size}`)}
                />
              </div>
            )}
            {data?.kind === 'video' &&
              (pv?.kind === 'ready' ? (
                <VideoPlayer
                  key={`${pv.source.path}:${videoStamp}`}
                  src={mediaUrl(pv.source.path)}
                  sourcePath={entry.path}
                  title={entry.name}
                  duration={pv.source.duration}
                  chapters={pv.source.chapters}
                  subtitles={pv.source.subtitles}
                  poster={thumbUrl(entry.path, 512, `${Math.round(entry.mtime)}-${entry.size}`)}
                  onNote={onNote}
                  onExternal={onOpen}
                />
              ) : pv?.kind === 'preparing' ? (
                <div className="preview-prep">
                  <div className="preview-prep-title">{t('آماده‌سازی ویدئو…')}</div>
                  <progress max={100} value={Math.round(pv.job.progress)} />
                  <span className="dim">
                    {t('{n}٪', { n: fa(Math.round(pv.job.progress)) })}
                    {' · '}
                    {pv.job.mode === 'remux'
                      ? t('سازگارسازی ظرف ویدئو')
                      : t('تبدیل برای پخش')}
                  </span>
                  <button className="btn" onClick={cancelPrepare}>
                    {t('لغو')}
                  </button>
                </div>
              ) : pv?.kind === 'error' ? (
                <div className="preview-empty">
                  <VideoIcon />
                  <span>{pv.message}</span>
                  {caps && !caps.ffmpeg && (
                    <span className="dim">{t('FFmpeg نصب نیست؛ فقط فرمت‌های مرورگر پخش می‌شوند')}</span>
                  )}
                  <button className="btn" onClick={() => onOpen(entry.path)}>
                    {t('باز کردن بیرونی')}
                  </button>
                </div>
              ) : (
                <div className="preview-empty">
                  <span className="vp-spin" />
                  {t('در حال آماده‌سازی…')}
                </div>
              ))}
            {data?.kind === 'text' && isHtmlPath(entry.path) && !htmlCode && (
              <iframe
                className="preview-html"
                sandbox=""
                referrerPolicy="no-referrer"
                title={entry.name}
                srcDoc={cleanHtml(data.text ?? '')}
              />
            )}
            {data?.kind === 'text' && isHtmlPath(entry.path) && htmlCode && (
              <div className="preview-text" dir="ltr">
                {(data.text ?? '').split('\n').slice(0, 4000).map((ln, n) => (
                  <div className="pline" key={n}>
                    <span className="pln">{n + 1}</span>
                    <span
                      className="ptext"
                      dangerouslySetInnerHTML={{ __html: ln ? highlightCode(ln, 'xml') : ' ' }}
                    />
                  </div>
                ))}
              </div>
            )}
            {data?.kind === 'text' && /\.(md|markdown|mdx)$/i.test(entry.path) && (
              <div
                className="preview-body md-body"
                dir="auto"
                dangerouslySetInnerHTML={{ __html: renderMarkdown(data.text ?? '', dirOf(entry.path)) }}
              />
            )}
            {data?.kind === 'text' && !officeKind && !/\.(md|markdown|mdx)$/i.test(entry.path) && !isHtmlPath(entry.path) && (
              <div className="preview-text" dir="auto">
                {lines.slice(0, 4000).map((ln, n) => (
                  <div className="pline" key={n}>
                    <span className="pln">{n + 1}</span>
                    <span
                      className="ptext"
                      // each line picks its own direction, so Persian previews are not left-aligned
                      dir="auto"
                      // highlight.js escapes first, so the markup is safe to inject
                      dangerouslySetInnerHTML={{ __html: ln ? highlightCode(ln, lang) : ' ' }}
                    />
                  </div>
                ))}
                {lines.length > 4000 && (
                  <div className="pln-more">{t('… {n} خط دیگر نمایش داده نشد', { n: fa(lines.length - 4000) })}</div>
                )}
              </div>
            )}
            {data?.kind === 'archive' && (
              <div className="preview-archive" dir="auto">
                <div className="pa-head">
                  <span>{t('{n} مورد در آرشیو', { n: fa(data.archive?.count ?? 0) })}</span>
                  {data.archive?.format && <span className="dim">{data.archive.format}</span>}
                  {data.archive?.encrypted && <span className="pill">{t('رمزدار')}</span>}
                </div>
                {data.archive?.error ? (
                  <div className="preview-empty">{data.archive.error}</div>
                ) : (
                  <div className="pa-list">
                    {data.archive?.entries.map((x, n) => (
                      <div className={'pa-row' + (x.dir ? ' dir' : '')} key={`${n}:${x.name}`}>
                        {x.dir ? <FolderIcon size={13} /> : <FileIcon size={13} />}
                        <span className="pa-name" dir="auto">
                          {x.name}
                        </span>
                        {!x.dir && <span className="pa-size">{fmtSize(x.size, false)}</span>}
                      </div>
                    ))}
                  </div>
                )}
                {data.archive?.capped && !data.archive.error && (
                  <div className="pln-more">
                    {t('… فقط {n} مورد اول نشان داده شد', { n: fa(data.archive.entries.length) })}
                  </div>
                )}
              </div>
            )}
            {officeKind && (
              <Suspense fallback={<div className="preview-empty">{t('در حال بارگذاری ویرایشگر…')}</div>}>
                <OfficeEditor
                  key={entry.path}
                  path={entry.path}
                  kind={officeKind}
                  readOnly
                  theme={theme}
                  stamp={`${entry.mtime}:${entry.size}`}
                />
              </Suspense>
            )}
            {data?.kind === 'binary' && !officeKind && (
              <div className="preview-empty">
                <FileIcon />
                {t('پیش‌نمایش برای این نوع فایل نیست')}
              </div>
            )}
            {data?.kind === 'office' && !officeKind && (
              <div className="preview-empty">
                <FileIcon />
                {t('پیش‌نمایش برای این نوع فایل نیست')}
              </div>
            )}
            {err && <div className="preview-empty">{err}</div>}
          </div>

          <div className="preview-foot">
            <div className="preview-meta" dir="auto">
              {!entry.dir && <span>{fmtSize(entry.size, false)}</span>}
              <span>{fmtDate(entry.mtime)}</span>
              {tags && tags.title && <span className="tag-pill">🎵 {tags.title}</span>}
              {tags && tags.artist && <span className="tag-pill">{tags.artist}</span>}
              {tags && tags.album && <span className="tag-pill">{tags.album}</span>}
              {tags && tags.camera && <span className="tag-pill">📷 {tags.camera}</span>}
              {tags && tags.date && <span className="tag-pill">{tags.date.slice(0, 10)}</span>}
              {tags && tags.iso && <span className="tag-pill">ISO {tags.iso}</span>}
              {data?.capped && <span className="dim">{t(t('نمایش بریده شد'))}</span>}
            </div>
            {!entry.dir && (
              <>
                {archiveEnabled && data?.kind === 'archive' && onBrowseArchive && (
                  <button className="btn" onClick={() => onBrowseArchive(entry.path)}>
                    {t('مرور آرشیو')}
                  </button>
                )}
                <button className="btn" onClick={() => onOpen(entry.path)}>
                  {t('باز کردن')}
                </button>
              </>
            )}
          </div>
        </>
      )}
    </aside>
  )
}
