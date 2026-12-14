/**
 * The download surface shared by main and the window: one URL, several ranges, resumable.
 * Torrents are deliberately absent — this engine speaks HTTP(S) only.
 */
export type DownloadState = 'running' | 'paused' | 'done' | 'error' | 'cancelled'

export type Download = {
  id: string
  url: string
  /** the file this download owns (already made unique, never overwrites) */
  target: string | null
  dir: string
  name: string
  state: DownloadState
  /** null while the server has not promised a length */
  total: number | null
  done: number
  /** bytes per second over the last sample */
  speed: number
  error: string
  /** byte ranges run at once; 1 means the server refused Range */
  lanes: number
}
