import type { CommandId } from './commands'

/**
 * One colour per command for the toolbar glyphs. Pure ships no coloured action icons — its whole
 * action sheet is a symbolic `currentColor` set — so the toolbar keeps the app's own glyphs and
 * paints them with Pure's palette. The values are CSS variables, so light and dark each keep their
 * own contrast instead of one fixed hex that only works on one surface.
 */
export const CMD_COLOR: Record<CommandId, string> = {
  // create
  newItem: 'var(--tb-green)',
  mkdir: 'var(--tb-green)',
  newTab: 'var(--tb-green)',
  bookmark: 'var(--tb-yellow)',
  bookmarkBar: 'var(--tb-yellow)',
  // transfer
  copy: 'var(--tb-blue)',
  copyFiles: 'var(--tb-blue)',
  cutFiles: 'var(--tb-orange)',
  paste: 'var(--tb-teal)',
  move: 'var(--tb-green)',
  sync: 'var(--tb-teal)',
  cloud: 'var(--tb-blue)',
  compress: 'var(--tb-orange)',
  extract: 'var(--tb-green)',
  // edit
  edit: 'var(--tb-purple)',
  rename: 'var(--tb-orange)',
  batchRename: 'var(--tb-orange)',
  look: 'var(--tb-pink)',
  presets: 'var(--tb-purple)',
  // destroy
  trash: 'var(--tb-red)',
  hardDelete: 'var(--tb-red)',
  closeTab: 'var(--tb-red)',
  closeViewer: 'var(--tb-red)',
  // measure / inspect
  size: 'var(--tb-yellow)',
  indexSizes: 'var(--tb-yellow)',
  properties: 'var(--tb-blue)',
  diff: 'var(--tb-purple)',
  dupes: 'var(--tb-orange)',
  // navigation and view
  undo: 'var(--tb-grey)',
  redo: 'var(--tb-grey)',
  download: 'var(--tb-teal)',
  rules: 'var(--tb-orange)',
  selectAll: 'var(--tb-blue)',
  refresh: 'var(--tb-green)',
  up: 'var(--tb-blue)',
  reopenTab: 'var(--tb-blue)',
  nextTab: 'var(--tb-grey)',
  addressBar: 'var(--tb-blue)',
  toggleView: 'var(--tb-purple)',
  zoomIn: 'var(--tb-blue)',
  zoomOut: 'var(--tb-blue)',
  toggleLayout: 'var(--tb-blue)',
  flat: 'var(--tb-blue)',
  saveFormat: 'var(--tb-blue)',
  previewPane: 'var(--tb-purple)',
  filter: 'var(--tb-yellow)',
  hidden: 'var(--tb-grey)',
  searchIndex: 'var(--tb-yellow)',
  // media
  music: 'var(--tb-teal)',
  videoWindow: 'var(--tb-pink)',
  gallery: 'var(--tb-purple)',
  // tools
  terminal: 'var(--tb-teal)',
  reveal: 'var(--tb-blue)',
  remote: 'var(--tb-teal)',
  prefs: 'var(--tb-grey)',
  checkUpdate: 'var(--tb-green)'
}
