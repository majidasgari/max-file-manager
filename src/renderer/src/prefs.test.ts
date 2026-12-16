import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_FONT_FAMILY, DEFAULT_TOOLBAR, DEFAULTS, cleanFontFamily, folderFormatFor, fontStack, mergePrefs, migrateLegacy } from './prefs.ts'
import { DEFAULT_SHORTCUTS } from './commands.ts'

test('mergePrefs fills defaults and rejects nonsense', () => {
  const p = mergePrefs({ theme: 'neon' as any, layout: 'triple' as any, foldersFirst: undefined })
  assert.equal(p.theme, 'dark')
  assert.equal(p.layout, 'dual')
  assert.equal(p.dualSplit, 0.5)
  assert.equal(p.foldersFirst, true)
  assert.equal(p.titlebar, 'app')
  assert.deepEqual(p.iconDirs, [])
})

test('mergePrefs keeps real values and coerces booleans', () => {
  const p = mergePrefs({ theme: 'light', layout: 'single', sidebar: 'float', rounded: false, dualSplit: 0.65 })
  assert.equal(p.theme, 'light')
  assert.equal(p.layout, 'single')
  assert.equal(p.sidebar, 'float')
  assert.equal(p.rounded, false)
  assert.equal(mergePrefs({}).tabShape, 'classic')
  assert.equal(mergePrefs({ tabShape: 'pill' }).tabShape, 'pill')
  assert.equal(mergePrefs({ tabShape: 'nonsense' as any }).tabShape, 'classic')
  assert.equal(p.dualSplit, 0.65)
  assert.equal(p.sidebarWidth, 208)
  assert.equal(p.confirmDelete, DEFAULTS.confirmDelete)
  assert.equal(mergePrefs({ dualSplit: 0.95 }).dualSplit, 0.8)
  assert.equal(mergePrefs({ dualSplit: 0.05 }).dualSplit, 0.2)
  assert.equal(mergePrefs({ sidebarWidth: 100 }).sidebarWidth, 160)
  assert.equal(mergePrefs({ sidebarWidth: 800 }).sidebarWidth, 600)
  assert.equal(mergePrefs({ sidebarWidth: 320 }).sidebarWidth, 320)
  assert.equal(p.sidebarTone, 0)
  assert.equal(mergePrefs({ sidebarTone: 0 }).sidebarTone, 0)
  assert.equal(mergePrefs({ sidebarTone: 3 }).sidebarTone, 3)
  assert.equal(mergePrefs({ sidebarTone: 5 }).sidebarTone, 5)
  assert.equal(mergePrefs({ sidebarTone: 6 }).sidebarTone, 6)
  assert.equal(mergePrefs({ sidebarTone: 7 as any }).sidebarTone, 0)
  assert.equal(mergePrefs({ sidebarTone: -1 as any }).sidebarTone, 0)
  assert.equal(p.contentTone, 0)
  assert.equal(mergePrefs({ contentTone: 2 }).contentTone, 2)
  assert.equal(mergePrefs({ contentTone: 9 as any }).contentTone, 0)
  assert.deepEqual(p.sidebarCollapsed, [])
  assert.deepEqual(mergePrefs({ sidebarCollapsed: ['places', 'labels'] }).sidebarCollapsed, ['places', 'labels'])
  assert.deepEqual(mergePrefs({ sidebarCollapsed: 'invalid' as any }).sidebarCollapsed, [])
  assert.equal(p.showSymlink, false)
  assert.equal(mergePrefs({ showSymlink: true }).showSymlink, true)
  assert.equal(mergePrefs({ showSymlink: 'yes' as any }).showSymlink, false)
})

test('startup mode: session, folder and This PC survive; nonsense falls back', () => {
  assert.equal(mergePrefs({}).startup, 'session')
  assert.equal(mergePrefs({ startup: 'session' }).startup, 'session')
  assert.equal(mergePrefs({ startup: 'folder' }).startup, 'folder')
  assert.equal(mergePrefs({ startup: 'thisPc' }).startup, 'thisPc')
  assert.equal(mergePrefs({ startup: 'desktop' as never }).startup, 'session')
})

test('language: English is the default, Persian survives, nonsense falls back', () => {
  assert.equal(mergePrefs({}).lang, 'en')
  assert.equal(mergePrefs({ lang: 'fa' }).lang, 'fa')
  assert.equal(mergePrefs({ lang: 'de' as never }).lang, 'en')
})

test('file icons: bundled Pure by default, old “theme” becomes the OS theme', () => {
  assert.equal(mergePrefs({}).fileIcons, 'pure')
  assert.equal(mergePrefs({ fileIcons: 'pure' }).fileIcons, 'pure')
  assert.equal(mergePrefs({ fileIcons: 'system' }).fileIcons, 'system')
  assert.equal(mergePrefs({ fileIcons: 'line' }).fileIcons, 'line')
  assert.equal(mergePrefs({ fileIcons: 'theme' as never }).fileIcons, 'system')
  assert.equal(mergePrefs({ fileIcons: 'neon' as never }).fileIcons, 'pure')
})

test('colour theme: default survives, known ids keep, unknown falls back', () => {
  assert.equal(mergePrefs({}).colorTheme, 'default')
  assert.equal(mergePrefs({ colorTheme: 'wine' }).colorTheme, 'wine')
  assert.equal(mergePrefs({ colorTheme: 'neon' as never }).colorTheme, 'default')
})

test('caption buttons: known themes and sides keep, nonsense falls back', () => {
  assert.equal(mergePrefs({}).titlebarButtons, 'default')
  assert.equal(mergePrefs({}).titlebarSide, 'right')
  assert.equal(mergePrefs({ titlebarButtons: 'mcmojave' }).titlebarButtons, 'mcmojave')
  assert.equal(mergePrefs({ titlebarButtons: 'windows' }).titlebarButtons, 'windows')
  assert.equal(mergePrefs({ titlebarButtons: 'minimal' }).titlebarButtons, 'minimal')
  assert.equal(mergePrefs({ titlebarButtons: 'aqua' as never }).titlebarButtons, 'default')
  assert.equal(mergePrefs({ titlebarSide: 'left' }).titlebarSide, 'left')
  assert.equal(mergePrefs({ titlebarSide: 'top' as never }).titlebarSide, 'right')
})

test('layout: tabs stay on top, horizontal and the sidebar on the left by default', () => {
  assert.equal(mergePrefs({}).tabsPlace, 'top')
  assert.equal(mergePrefs({}).tabsVertical, false)
  assert.equal(mergePrefs({}).sidebarSide, 'left')
  assert.equal(mergePrefs({ tabsPlace: 'bottom' }).tabsPlace, 'bottom')
  assert.equal(mergePrefs({ tabsVertical: true }).tabsVertical, true)
  assert.equal(mergePrefs({ sidebarSide: 'right' }).sidebarSide, 'right')
  assert.equal(mergePrefs({ tabsPlace: 'left' as never }).tabsPlace, 'top')
  assert.equal(mergePrefs({ tabsVertical: 'yes' as never }).tabsVertical, false)
  assert.equal(mergePrefs({ sidebarSide: 'top' as never }).sidebarSide, 'left')
})

test('mergePrefs drops non-string icon dirs', () => {
  const p = mergePrefs({ iconDirs: ['/icons', 42 as any, ''] })
  assert.deepEqual(p.iconDirs, ['/icons'])
})

test('migrateLegacy folds the old top-level keys into prefs', () => {
  const p = migrateLegacy({
    theme: 'light',
    view: 'grid',
    hidden: true,
    chrome: { customTitlebar: false, rounded: false },
    ui: { sidebar: 'float', sidebarOpen: false, iconDirs: ['/p'], iconTheme: 'breeze' }
  })
  assert.deepEqual(p, {
    theme: 'light',
    view: 'grid',
    showHidden: true,
    titlebar: 'system',
    rounded: false,
    sidebar: 'float',
    sidebarOpen: false,
    iconDirs: ['/p'],
    iconTheme: 'breeze'
  })
})

test('named layouts, filters and file-type colours survive only in valid form', () => {
  const p = mergePrefs({
    layouts: {
      good: { layout: 'single', view: 'compact', columns: ['size', 'bogus'], sidebar: 'float' },
      bad: 'nope'
    } as never,
    filters: { تصاویر: '*.jpg', empty: '   ' } as never,
    fileTypes: { PDF: '#4f8ff0', '.txt': '#4fb56a', bad: 'red', evil: '#zzzzzz' } as never
  })
  assert.deepEqual(Object.keys(p.layouts), ['good'])
  assert.deepEqual(p.layouts.good.columns, ['size'], 'unknown columns are dropped')
  assert.equal(p.layouts.good.layout, 'single')
  assert.equal(p.layouts.good.view, 'compact')
  assert.deepEqual(Object.keys(p.filters), ['تصاویر'])
  assert.deepEqual(p.fileTypes, { pdf: '#4f8ff0', txt: '#4fb56a' })
})

test('fontFamily: empty by default, trimmed, and never breaks the declaration', () => {
  assert.equal(mergePrefs({}).fontFamily, '')
  assert.equal(mergePrefs({ fontFamily: '  Inter  ' }).fontFamily, 'Inter')
  assert.equal(mergePrefs({ fontFamily: 42 as never }).fontFamily, '')
  assert.equal(cleanFontFamily('Inter; color: red'), 'Inter color: red')
  assert.equal(cleanFontFamily('x{}()<>\\/y'), 'xy')
  assert.ok(cleanFontFamily('a'.repeat(300)).length <= 120)
})

test('fontStack keeps a full stack and gives a single family a Persian fallback', () => {
  assert.equal(fontStack(''), DEFAULT_FONT_FAMILY)
  assert.match(fontStack('Inter'), /^Inter, Vazirmatn/)
  assert.equal(fontStack('Inter, sans-serif'), 'Inter, sans-serif')
})

test('tab colours: only absolute paths and real hex colours survive', () => {
  assert.deepEqual(mergePrefs({}).tabColors, {})
  const p = mergePrefs({
    tabColors: {
      '/home/max/Downloads': '#4f8ff0',
      'C:\\Users\\max': '#e0564d',
      relative: '#4fb56a',
      '/home/max/Documents': 'not-a-colour'
    } as never
  })
  assert.deepEqual(p.tabColors, { '/home/max/Downloads': '#4f8ff0', 'C:\\Users\\max': '#e0564d' })
})

test('global search moves to Ctrl+K once, then a deliberate old binding is kept', () => {
  const old = { shortcuts: { ...DEFAULT_SHORTCUTS, searchIndex: 'Ctrl+Shift+K' } }
  assert.equal(mergePrefs(old).shortcuts.searchIndex, 'Ctrl+K')
  assert.equal(mergePrefs({ ...old, prefsVersion: 2 }).shortcuts.searchIndex, 'Ctrl+Shift+K')
})

test('customCommands: valid entries keep, invalid/empty entries rejected', () => {
  assert.deepEqual(mergePrefs({}).customCommands, [])
  const p = mergePrefs({
    customCommands: [
      { id: 'c1', label: 'Open in Code', pattern: 'py, js', command: 'code %f' },
      { id: 'c2', label: 'Open in Terminal', pattern: 'folder', command: 'kitty --directory %f' },
      { id: 'bad1', label: '', pattern: 'pdf', command: 'evince %f' },
      { id: 'bad2', label: 'Bad Command', pattern: '', command: 'test' },
      'not-an-object' as any
    ]
  })
  assert.equal(p.customCommands.length, 2)
  assert.equal(p.customCommands[0].label, 'Open in Code')
  assert.equal(p.customCommands[0].pattern, 'py, js')
  assert.equal(p.customCommands[0].command, 'code %f')
  assert.equal(p.customCommands[1].pattern, 'folder')
})

test('tree pane: side, width and auto-focus survive only in valid form', () => {
  const left = mergePrefs({ treePane: 'left', treeWidth: 300, treeAutoFocus: false })
  assert.equal(left.treePane, 'left')
  assert.equal(left.treeWidth, 300)
  assert.equal(left.treeAutoFocus, false)
  assert.equal(mergePrefs({ treePane: 'right' }).treePane, 'right')
  assert.equal(mergePrefs({ treePane: 'top' as never }).treePane, 'off')
  assert.equal(mergePrefs({ treeWidth: 5 }).treeWidth, 160)
  assert.equal(mergePrefs({ treeWidth: 9999 }).treeWidth, 520)
  assert.equal(mergePrefs({}).treeAutoFocus, true)
})

test('gallery info sidebar: on by default and a chosen state survives', () => {
  assert.equal(mergePrefs({}).galleryInfo, true)
  assert.equal(mergePrefs({ galleryInfo: false }).galleryInfo, false)
  assert.equal(mergePrefs({ galleryInfo: 'nonsense' as never }).galleryInfo, true)
})

test('ignore list: defaults hide metadata files and junk entries are dropped', () => {
  assert.deepEqual(mergePrefs({}).ignoreFiles, [
    '.directory',
    'desktop.ini',
    '$RECYCLE.BIN',
    'lost+found',
    'msdownld.tmp'
  ])
  // a list saved before the OS junk folders joined the default grows into the new one
  assert.deepEqual(mergePrefs({ ignoreFiles: ['.directory', 'desktop.ini'] }).ignoreFiles, [
    '.directory',
    'desktop.ini',
    '$RECYCLE.BIN',
    'lost+found',
    'msdownld.tmp'
  ])
  // anything the user actually touched is left exactly as it is
  assert.deepEqual(mergePrefs({ ignoreFiles: ['.directory'] }).ignoreFiles, ['.directory'])
  assert.deepEqual(
    mergePrefs({ ignoreFiles: ['.directory', 'desktop.ini', '*.bak'] }).ignoreFiles,
    ['.directory', 'desktop.ini', '*.bak']
  )
  assert.deepEqual(mergePrefs({ ignoreFiles: ['  .DS_Store ', '', 'x/y', 42 as never] }).ignoreFiles, [
    '.DS_Store'
  ])
  assert.deepEqual(mergePrefs({ ignoreFiles: [] }).ignoreFiles, [])
  assert.deepEqual(
    mergePrefs({ ignoreFiles: ['.directory', '.DIRECTORY'] }).ignoreFiles,
    ['.directory']
  )
})

test('removable devices: shown by default, can be turned off', () => {
  assert.equal(mergePrefs({}).sidebarDrives, true)
  assert.equal(mergePrefs({ sidebarDrives: false }).sidebarDrives, false)
  assert.equal(mergePrefs({ sidebarDrives: 'no' as never }).sidebarDrives, true)
})

test('sidebar sections: default order survives, unknown/missing ids are repaired', () => {
  const def = mergePrefs({})
  assert.deepEqual(def.sidebarOrder, ['tabs', 'places', 'remote', 'cloud', 'bookmarks', 'recents'])
  assert.deepEqual(def.sidebarHidden, [])
  assert.deepEqual(
    mergePrefs({ sidebarOrder: ['bookmarks', 'places'] }).sidebarOrder,
    ['bookmarks', 'places', 'tabs', 'remote', 'cloud', 'recents']
  )
  assert.deepEqual(
    mergePrefs({ sidebarOrder: ['cloud', 'cloud', 'nope' as never] }).sidebarOrder,
    ['cloud', 'tabs', 'places', 'remote', 'bookmarks', 'recents']
  )
  assert.deepEqual(
    mergePrefs({ sidebarOrder: 'bad' as never }).sidebarOrder,
    ['tabs', 'places', 'remote', 'cloud', 'bookmarks', 'recents']
  )
  assert.deepEqual(mergePrefs({ sidebarHidden: ['remote', 'remote', 'x' as never] }).sidebarHidden, ['remote'])
  assert.deepEqual(mergePrefs({ sidebarHidden: 'bad' as never }).sidebarHidden, [])
})

test('recent inline files: cleaned, deduped, count defaults to 8 and is clamped', () => {
  assert.deepEqual(mergePrefs({}).recentInline, [])
  assert.equal(mergePrefs({}).sidebarRecentCount, 8)
  assert.equal(mergePrefs({ sidebarRecentCount: 0 }).sidebarRecentCount, 1)
  assert.equal(mergePrefs({ sidebarRecentCount: 99 }).sidebarRecentCount, 30)
  assert.equal(mergePrefs({ sidebarRecentCount: 'x' as never }).sidebarRecentCount, 8)
  const recents = mergePrefs({
    recentInline: [
      { path: 'C:/docs/a.pdf', kind: 'pdf' },
      { path: 'C:/docs/a.pdf', kind: 'pdf' },
      { path: 'relative/b.png', kind: 'gallery' },
      { path: 'C:/docs/b.txt', kind: 'bogus' },
      { path: '/home/u/c.md', kind: 'text' }
    ] as never
  }).recentInline
  assert.deepEqual(recents, [
    { path: 'C:/docs/a.pdf', kind: 'pdf' },
    { path: '/home/u/c.md', kind: 'text' }
  ])
})

test('toolbar: visible by default, only an explicit false hides it', () => {
  assert.equal(mergePrefs({}).toolbarVisible, true)
  assert.equal(mergePrefs({ toolbarVisible: false }).toolbarVisible, false)
  assert.equal(mergePrefs({ toolbarVisible: 'no' as never }).toolbarVisible, true)
})

test('toolbar: v3 puts the zoom pair at the head of the view group once', () => {
  const old = [
    'newItem', 'copy', 'move', 'sync', 'edit', 'rename', 'trash', 'size',
    'look', 'previewPane', 'undo', 'newTab', 'flat', 'dupes', 'terminal'
  ]
  const p = mergePrefs({ prefsVersion: 2, toolbar: old })
  assert.equal(p.prefsVersion, 3)
  assert.deepEqual(p.toolbar.slice(8, 11), ['zoomOut', 'zoomIn', 'look'])
  // merging the migrated value again must not add it twice
  const again = mergePrefs({ ...p })
  assert.equal(again.toolbar.filter((id) => id === 'zoomIn').length, 1)
  assert.equal(again.toolbar.filter((id) => id === 'zoomOut').length, 1)
  // a custom toolbar with no view command still gains them, at the end
  assert.deepEqual(mergePrefs({ prefsVersion: 2, toolbar: ['newItem', 'copy', 'trash'] }).toolbar.slice(-2), [
    'zoomOut',
    'zoomIn'
  ])
  // the shipped default carries them too
  assert.ok(DEFAULT_TOOLBAR.includes('zoomIn') && DEFAULT_TOOLBAR.includes('zoomOut'))
})

test('folder view memory: on by default and only stored views are gated', () => {
  // an old prefs file without the key gets the default, nonsense is not trusted either
  assert.equal(mergePrefs({}).rememberFolderView, true)
  assert.equal(mergePrefs({ rememberFolderView: false }).rememberFolderView, false)
  assert.equal(mergePrefs({ rememberFolderView: 'no' as never }).rememberFolderView, true)
  assert.equal(mergePrefs({ view: 'compact' }).view, 'compact')

  const fmt = { view: 'grid' as const, sortKey: 'size', sortAsc: true, group: 'type' as const }
  assert.deepEqual(folderFormatFor(fmt, true), fmt)
  assert.deepEqual(folderFormatFor(fmt, false), { sortKey: 'size', sortAsc: true, group: 'type' })
  // the pane's own state is not mutated, so turning the key back on restores its view
  assert.equal(fmt.view, 'grid')
})

test('Places tree: expanded folders are absolute paths, deduped and capped', () => {
  assert.deepEqual(mergePrefs({}).sidebarTreeOpen, [])
  assert.deepEqual(
    mergePrefs({ sidebarTreeOpen: ['/home', '/home', 'relative', '/data', 42 as never] }).sidebarTreeOpen,
    ['/home', '/data']
  )
  const many = Array.from({ length: 400 }, (_, i) => `/d${i}`)
  assert.equal(mergePrefs({ sidebarTreeOpen: many }).sidebarTreeOpen.length, 300)
})

test('sync jobs and pair directions: invalid disk values are dropped, valid ones survive', () => {
  const good = {
    id: 'job-1',
    left: '/a',
    right: '/b',
    direction: 'both',
    compareBy: 'hash',
    ignore: ['*.log'],
    enabled: true
  }
  const p = mergePrefs({
    syncJobs: [good, { id: 'bad', left: 'relative', right: '/b' }, null] as never,
    syncPairDirs: { '/a\u0000/b': 'rtl', x: 'sideways' } as never
  })
  assert.equal(p.syncJobs.length, 1)
  assert.equal(p.syncJobs[0].direction, 'both')
  assert.equal(p.syncJobs[0].compareBy, 'hash')
  assert.deepEqual(p.syncPairDirs, { '/a\u0000/b': 'rtl' })
  assert.deepEqual(mergePrefs({}).syncJobs, [])
  assert.deepEqual(mergePrefs({ syncJobs: 'nope' as never }).syncJobs, [])
  assert.deepEqual(mergePrefs({ syncPairDirs: null as never }).syncPairDirs, {})
})

test('the conflict policy survives, and the old two checkboxes migrate onto it', () => {
  assert.equal(mergePrefs({}).transferConflict, 'keep')
  assert.equal(mergePrefs({ transferConflict: 'overwrite' }).transferConflict, 'overwrite')
  assert.equal(mergePrefs({ transferConflict: 'nonsense' as any }).transferConflict, 'keep')
  // a state written before the policy existed
  assert.equal(mergePrefs({ transferSkipExisting: true } as any).transferConflict, 'skip')
  assert.equal(mergePrefs({ transferNewerOnly: true } as any).transferConflict, 'newer')
  // an explicit policy wins over a stale flag
  assert.equal(
    mergePrefs({ transferConflict: 'overwrite', transferSkipExisting: true } as any).transferConflict,
    'overwrite'
  )
})

test('the archive engine is opt-in with a bounded ZIP browse size', () => {
  const off = mergePrefs({})
  assert.equal(off.archiveEnabled, false)
  assert.equal(off.archiveZipMaxMB, 100)
  assert.equal(mergePrefs({ archiveEnabled: true }).archiveEnabled, true)
  assert.equal(mergePrefs({ archiveEnabled: 'yes' as any }).archiveEnabled, false)
  assert.equal(mergePrefs({ archiveZipMaxMB: 0 }).archiveZipMaxMB, 0)
  assert.equal(mergePrefs({ archiveZipMaxMB: 512 }).archiveZipMaxMB, 512)
  assert.equal(mergePrefs({ archiveZipMaxMB: -5 as any }).archiveZipMaxMB, 100)
  assert.equal(mergePrefs({ archiveZipMaxMB: 99999 }).archiveZipMaxMB, 100)
})
