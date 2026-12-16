import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import 'vazirmatn/Vazirmatn-Variable-font-face.css'
import App from './App'
import { PortalPicker } from './PortalPicker'
import { StandaloneEditor, StandaloneGallery } from './Standalone'
import { StandaloneMusic } from './StandaloneMusic'
import { StandaloneVideo } from './StandaloneVideo'
import { StandalonePdf } from './StandalonePdf'
import { StandaloneHuge } from './StandaloneHuge'
import { StandaloneOffice } from './StandaloneOffice'
import './style.css'
import { refreshUserFonts, registerBundledFonts } from './fonts'

// Monaco is a large chunk and only ever used by its own window, so it must stay out of every
// window's boot path; that is why the whole code window is lazy instead of just the engine.
const StandaloneCode = lazy(() =>
  import('./StandaloneCode').then((m) => ({ default: m.StandaloneCode }))
)
const StandaloneEpub = lazy(() =>
  import('./StandaloneEpub').then((m) => ({ default: m.StandaloneEpub }))
)

// Bundled faces are declared before the first paint; imported ones arrive a tick later.
registerBundledFonts()
void refreshUserFonts()

const params = new URLSearchParams(window.location.search)
const portal = params.get('portal') === '1'
const viewerPath = params.get('path') ?? ''
const galleryWindow = params.get('gallery') === '1'
const editorWindow = params.get('editor') === '1'
const musicWindow = params.get('music') === '1'
const videoWindow = params.get('video') === '1'
const pdfWindow = params.get('pdf') === '1'
const officeWindow = params.get('office') === '1'
const codeWindow = params.get('code') === '1'
const epubWindow = params.get('epub') === '1'
const hugeWindow = params.get('huge') === '1'

const screen = portal ? (
  <PortalPicker />
) : hugeWindow ? (
  <StandaloneHuge path={viewerPath} />
) : galleryWindow ? (
  <StandaloneGallery path={viewerPath} />
) : editorWindow ? (
  <StandaloneEditor path={viewerPath} />
) : musicWindow ? (
  <StandaloneMusic path={viewerPath} />
) : videoWindow ? (
  <StandaloneVideo path={viewerPath} />
) : pdfWindow ? (
  <StandalonePdf path={viewerPath} />
) : officeWindow ? (
  <StandaloneOffice path={viewerPath} />
) : codeWindow ? (
  <Suspense fallback={<div className="boot">…</div>}>
    <StandaloneCode path={viewerPath} />
  </Suspense>
) : epubWindow ? (
  <Suspense fallback={<div className="boot">…</div>}>
    <StandaloneEpub path={viewerPath} />
  </Suspense>
) : (
  <App />
)

createRoot(document.getElementById('root')!).render(<StrictMode>{screen}</StrictMode>)
