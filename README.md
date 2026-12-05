# Max. File Manager

**A two-pane desktop file manager built to the Directory Opus class — for Linux (KDE first), Windows and macOS.**

Real tabs, a transfer queue with undo, cloud folders and remote servers, an indexed search, folder comparison and sync, an archive engine, real document editing (Office, OpenDocument, CSV, Markdown), a PDF annotator, images and players, USB drives, desktop integration, and a loopback agent API over the *same* operations the UI calls. Electron + TypeScript + React, with the complete **Pure** icon set (3,000+ SVGs) inside the app so files look the same on every machine. **English by default**, Persian (RTL) one click away, and every path and file name keeps its own direction.

![two panes, grid view](docs/screenshot-main.png)

## By the numbers

| | |
|---|---|
| **3** desktop systems | Linux (KDE/Plasma first), Windows, macOS — one codebase |
| **2** independent panes | each with its own tabs, history, view, folder memory and filter |
| **52** commands | one registry; toolbar, overflow ribbon, status bar and shortcut editor read it |
| **128** agent tools | loopback API over the same main-process functions the UI calls |
| **3,000+** icons | the full Pure set ships inside the app, offline |
| **10** colour palettes | on top of dark / light / auto, plus 7 embedded fonts and any system font |
| **590** unit tests | transfers, archives, hashes, sync, cloud, keys, prefs, CSV, office plumbing |
| **0** telemetry | no accounts, no analytics; the one download is the optional ODF runtime you ask for |

## At a glance

| | |
|---|---|
| **Two panes, real tabs** | pinned tabs, drag to reorder, rename, lock (a locked tab opens a new one instead of navigating), per-tab colour, folder icon, tab menu, `Ctrl+T`/`Ctrl+W`, reopen a closed tab, per-pane back/forward history |
| **Layout is yours** | tabs on top or at the bottom, tabs as a vertical column in the sidebar, sidebar left or right, a resizable folder tree on its own, single or dual pane, four levels of file-area tint — every default is what the app did before the option existed |
| **Nothing is overwritten** | an existing name becomes `name (2).ext`; delete goes to the OS trash unless you hold `Shift`; every transfer is one undo step |
| **Transfers never block the UI** | a queue with byte progress, speed, pause/resume, cancel, per-item errors, a per-file log, and a conflict policy (keep / overwrite / skip / newer) chosen once and honoured everywhere |
| **Every folder remembered** | view, columns, sort, grouping, colour, icon, labels, stars, notes and pins live in the folder's own `.mfm.json`, so a folder opens next month the way you left it — and other file managers see it too |
| **Real documents, not previews** | DOCX, PPTX and XLSX open in a real editor; ODT, ODS and ODP run the LibreOffice WASM engine offline; CSV/TSV open in a virtual data grid; PDF annotations are written into the PDF itself; Markdown has a visual editor, source view and PDF export |
| **Local, remote, cloud, USB** | FTP/FTPS/SFTP/S3 tabs, Google Drive, Dropbox, OneDrive and WebDAV folders kept in step by a three-way comparison, plus removable drives that mount and eject from the sidebar ([docs/CLOUD.md](docs/CLOUD.md), [docs/REMOTE.md](docs/REMOTE.md)) |
| **It can be the system file manager** | answers the XDG file-chooser portal on Linux, registers as the shell's folder handler on Windows (and takes over `Win+E` with a low-level hook), opens folders from the macOS shell, has a tray, a global hotkey, and can set the desktop wallpaper |
| **One command registry** | 52 actions and every key rebindable (`commands.ts`); the toolbar, the overflow ribbon, the shortcut editor and the status bar read the same list |
| **Agents, off by default** | a bearer-token loopback API exposing 128 tools over the *same* main-process functions the UI calls ([docs/MCP.md](docs/MCP.md)) |
| **The file view never runs web content** | `contextIsolation`, no `fs` and no `file://` in the renderer; images and PDFs travel over `mfm://`, which serves absolute paths only |

## Why it feels different

- **The app remembers the folder, not a global default.** A folder carries its own view, sort, grouping, columns, colour, icon, labels and notes. Going back to it — next week, on another machine — restores that, instead of imposing whatever you last used elsewhere.
- **Nothing disappears quietly.** Name collisions are renamed, deletes use the OS trash, extraction defaults to "keep both", background sync skips conflicting paths and waits for you, and unsaved editor buffers come back as drafts instead of being written over your file.
- **One engine, many doors.** The toolbar button, the keyboard shortcut, the context menu, the drag-and-drop target and the agent API all call the same main-process functions. There is no second, weaker path for automation.
- **Offline first, with one honest download.** Everything except the optional ODF runtime works with no network. That runtime (~52 MB of LibreOffice WASM) is fetched once from `cdn.zetaoffice.net` when you enable ODF, stored under `userData/zetaoffice`, and then runs completely offline.
- **Built for huge folders.** Listings, tabs, the folder tree, the sync workspace and the CSV grid are all virtualized: a 100,000-file folder mounts only the visible slice.

## Panes, tabs and views

Three views share one keyboard and selection model: **details** with sortable columns, **grid** with real 256 px thumbnails, and **compact** (Dolphin's icon list). `Ctrl+Shift+V` cycles them; each folder keeps its own view, sort, grouping and columns in a hidden `.mfm.json`, so a folder opens next month the way you left it. Group by name, type, extension, size or date with a header block per group, exactly like Dolphin.

![details view](docs/screenshot-list.png)

- Columns: type, size, date (ISO or Jalali), permissions, owner, hard links, image dimensions, star rating — show, hide and resize them; a small multi-line caption under each name is configurable per field.
- Colour labels (8 colours), star ratings, per-file notes, pinned files and a coloured dot in front of the name; labels drive `#label` filters and the sidebar counts.
- Per-folder colour and icon (Pure's coloured folder variants, the OS theme, or line glyphs) written into the folder itself.
- A real **folder tree** beside the panes (`TreePane.tsx`): lazy loading, symlinked branches, "reveal current folder" by row index, virtualized rows so `/usr/share` cannot slow the listing, and its place/width/docked-follow behaviour in preferences.
- A **bookmarks bar** under the title bar (`Ctrl+Shift+B`) that shares the same bookmark list as the sidebar — reorder by dragging, rename, drop a folder on it to add.
- **Removable drives** in the sidebar: unmounted media is listed with a mount action (`udisksctl`), mounted media gets a safe eject button.
- **Presets** (`Ctrl+Shift+P`): save and recall named layouts and named filters, so "work on the NAS" or "only videos" is one click.
- Virtualized rendering: a 100k-entry folder mounts only the visible slice.
- Rubber-band selection, type-to-filter, an inline address bar (`Ctrl+L`), and a properties sheet with permissions (real `chmod`), checksums and tags.
- `Ctrl` + wheel changes the grid tile size (80–240 px); zoom commands do the same from the ribbon and the status bar.

![vertical tabs in the sidebar](docs/screenshot-vertical-tabs.png)

## Understanding a folder, not just listing it

- **Folder contents chart** from the folder menu: a donut of size/count by extension, the biggest files, and the first-level folders' share — a bounded scan, so the dialog says "approximate" instead of freezing the app.
- **Folder size** (`F9`) on demand or instantly from the search index; **duplicate detection** groups files by content hash and reports reclaimable bytes instead of deleting anything.
- **Compare two folders** (`Ctrl+Shift+Y`) by modification time, creation time or content hash, with ignore patterns, a differences-only view and trash-safe deletes; **diff two files** (`Ctrl+Shift+Z`).
- **Sync jobs** beyond the one-off compare: one-way and two-way with a three-way baseline, conflict resolution per path, dry runs, schedules (interval/cron/on start/on mount/on change), history and restore, optional local **rsync**, content **encryption with age**, and **restic versions** on the destination ([docs/SYNC.md](docs/SYNC.md)).
- **Ignore rules** in four kinds (glob, regex, path, size) are applied during the walk, so "delete extras" can never delete something you told it to ignore.

## Previews, editor and players

`F3` opens the preview beside the list (or in the opposite pane): images, audio, video, PDF through Chromium's own viewer, HTML in a sandboxed frame with scripts stripped, archive listings for ZIP/TAR, and text with syntax colouring and per-line direction — Persian lines right-aligned, code always LTR. A file type the app cannot render shows its own icon and opens in its application; there is no stand-in preview.

![image preview](docs/screenshot-preview.png)

`F4` is the editor: a visual Markdown surface (Milkdown/Crepe — slash menu, tables, task lists, CodeMirror blocks) or the highlighted source view, atomic `Ctrl+S`, and a one-button PDF export with embedded Vazirmatn. Opening a second text file saves the first one if it changed, and unsaved buffers are kept as drafts that are offered back after a crash — never written over your file silently.

The optional document engines are three separate switches under **Settings → Embedded editors and media**, each with its own lazy chunk, so turning one on or opening one format never loads the others:

- **Office** (EigenPal): DOCX, PPTX and XLSX open in a separate editor window as *documents* — real formatting, tables, styles, and an editable spreadsheet. Fonts installed on the system are resolved on demand (`fc-list` on Linux) and offered in the editor's font picker, including Persian families. `Ctrl+S` writes back to the same file atomically with an `.mfm-backup` beside it.
- **OpenDocument** (ZetaOffice): ODT, ODS and ODP run LibreOffice itself as WebAssembly through `zetajs`, in an isolated `mfm-zeta://` frame with COOP/COEP so Emscripten threads work. The runtime is downloaded once (~52 MB, with a progress bar in Settings) and then the editor is **fully offline**, with the same atomic save and backup.
- **CSV / TSV** (Glide Data Grid): a virtualized spreadsheet view that reads the delimiter (comma, semicolon or tab) and the BOM, handles RFC 4180 quoting and multi-line cells, lets you edit cells, paste blocks, resize columns, add rows and columns, and search with `Ctrl+F` — then serializes back byte-faithfully and saves atomically.

**PDF** (optional): read-only viewing everywhere, plus an annotation editor that stores highlights/notes *inside the PDF* (`/Annots`, no sidecar), with a backup on every save. In the Markdown editor a resizable PDF half can sit next to the source (`prefs.pdfSplit`), and the same reader keeps its page and viewpoint across saves.

Both players are windows of their own, so they survive switching folders:

- **Video** (`Ctrl+Shift+M`): the folder's video list on the side, subtitles (external SRT/VTT and embedded tracks with a CC picker), chapters, speed, loop, frame capture, byte-range seeking — and **real fullscreen**: the window goes fullscreen through the window manager, with a fallback to the display's own rectangle when the WM refuses. The player's chrome hides itself and returns on a move or a click; `Esc` leaves fullscreen without closing the window.

  ![video window](docs/screenshot-video.png)

- **Music** (`Ctrl+M`): cover art, tags, playlist, seek, volume. The sound lives in the main window, so closing the player stops playback instead of leaving a hidden stream running. An `.m3u`/`.m3u8` opens straight into the playlist.

  ![music window](docs/screenshot-music.png)

MKV/AVI and other containers Chromium cannot demux are prepared by system FFmpeg **without re-encoding**: the streams are copied into an MP4 and cached in `~/.config/max-file-manager/video-cache`, so each file is prepared once and opens instantly afterwards. The gallery (`Space`) browses a folder's images with zoom, pan, rotate, crop, resize, a filmstrip and a slideshow.

## Images, tags and metadata

- **ID3v2.2/2.3/2.4** tags are read *and written* in place — merging, never rewriting frames nobody asked to change — so titles, artists, album art, track numbers and covers can be fixed in bulk; auto-numbering follows the selection order.
- **EXIF** stays read-only and is shown in previews and properties.
- **Batch image conversion** to JPEG/PNG with a longest side and quality, from the renderer's canvas where WebP/BMP are needed and from `nativeImage` for PNG/JPEG; BMP is written from raw BGRA.
- **Checksums** for MD5, SHA-1, SHA-256 and SHA-512, with paste-and-compare in the properties sheet.
- **Export a listing** to CSV (UTF-8 BOM, so Excel shows Persian) or a styled PDF/HTML table.
- **Set as desktop wallpaper** on KDE/Plasma, with a fill mode.

## Archives

The archive engine is opt-in (Settings → Archive) and auto-browsing ZIPs is capped by a size you choose; when enabled, zip and tar/tar.gz/tar.zst open as listings, `F5` extracts into the other pane, and archives are created and extracted by an in-app engine: streamed ZIP with ZIP64, levels 0–9, AES-128/192/256 or legacy ZipCrypto passwords, comments, timestamps, permissions and symlinks; tar with PAX long names plus gzip/zstd. Listing never reads entry data and extraction never buffers the archive, so large files stay cheap. Extraction honours a four-way conflict policy, verifies CRC/HMAC, refuses zip-slip paths, reports byte progress, and can pick the "smart" destination for you ([docs/ARCHIVES.md](docs/ARCHIVES.md)). Passwords live only in memory — never in prefs, argv or the agent log.

## Cloud folders and remote servers

A Drive, Dropbox, OneDrive or WebDAV folder becomes a tab that stays in step with the provider: a three-way baseline (local, remote, last common state) decides per path whether to upload, download, conflict or skip, so a run never re-uploads a tree another client already filled. Conflicts are listed per path and clickable; background runs skip conflicting paths, leave an orange badge and wait for you. Per-file state badges come from the last comparison, folders show their worst descendant, and scheduling honours each provider's floor with backoff. OAuth tokens and passwords live in the OS keyring (`safeStorage`), never in a config file, and hash comparison uses the server's ETag cache so a second run does not download the tree again.

FTP, FTPS (explicit and implicit), SFTP (password, private key or SSH agent, `~/.ssh/config` import, `known_hosts` verification) and S3-compatible buckets (AWS, MinIO, Ceph) open as tabs and work as transfer endpoints in both directions; preview, editor and gallery read through a local cache.

## Finding things

An SQLite FTS5 index over the folders you choose (with exclusions) answers instantly and jumps to the containing folder with the file selected — keyboard first, Persian queries included. `Ctrl+K` opens it from anywhere.

![search](docs/screenshot-search.png)

The walker behind "find here" is breadth-first with a time budget, checks names before `stat`, and skips excluded trees, so searching your home folder returns in seconds instead of minutes.

## The desktop, not just a window

- **System file manager**: on Linux the app can answer `org.freedesktop.impl.portal.FileChooser`, so a browser's or Electron's "open/save file" dialog becomes this window, with the same views — including the per-folder view, sort and grouping memory. On Windows it registers a shell verb for real folders and drives (never for `Folder`, so Control Panel stays in Explorer) and keeps the previous value to restore.
- **`Win+E` takeover** on Windows through a small low-level keyboard hook, so the Explorer key opens this window; the hook dies with the app and a Run entry keeps it alive after login if you want that.
- **Tray and global hotkey**: minimize or close to the tray with a real way back, and one configurable system-wide shortcut (`Super+E` by default) — failures are reported, not swallowed, because Wayland may refuse it.
- **Shortcuts like the system makes them**: a real `.lnk` on Windows with target, "Start in" and icon filled in like Explorer (a program loses its extension, a document keeps its type icon), a symlink everywhere else, on disk or on the desktop.
- **Open with…** lists the applications the OS itself would offer — `.desktop` + `xdg-mime` on Linux, `SHAssocEnumHandlers` (the same API Explorer uses, so packaged Store apps appear) on Windows, LaunchServices through JXA on macOS — with real icons, a per-extension default, and your own shell commands per extension or for every folder, with `%f`/`{path}` substituted and run detached.
- **Terminal here** (`Ctrl+Alt+T`) using the terminal you choose (auto-detected list), a desktop-settings link, and an update check that only opens the release page — it never downloads and runs anything.

## Settings

One typed preferences object in SQLite, persisted atomically with the window and session state: 17 pages — appearance and colour, window and layout, file display, columns, toolbar, shortcuts (with conflict detection), agents, search, file types, default applications, archive, embedded editors and media, transfers, clouds, file operations, startup, advanced. Ten colour palettes on top of light/dark/auto, seven embedded open-source fonts plus any installed or imported font, a live English/Persian switch, custom commands, drives, and a rebindable key for every command.

![settings](docs/screenshot-settings.png)

The roadmap the pages were derived from: [docs/PREFERENCES.md](docs/PREFERENCES.md).

## Agents (MCP), off by default

A loopback HTTP API with a bearer token (`~/.config/max-file-manager/mcp.json`, mode `600`) exposes 128 tools over the same operations the UI uses — files, transfers, the index, tags, colours, ratings, cloud folders, players, the window itself, drives, the terminal and the UI — plus a dependency-free stdio bridge (`bin/mfm-mcp.mjs`) and an append-only audit log that records the tool and the *shape* of its arguments, never file contents. Modes: `off` (default), `read`, `write`.

![agents settings](docs/screenshot-agents.png)

## Keyboard (defaults, all rebindable)

- `F5` copy · `F6` move · `F7` new folder · `Ctrl+N` new file from a template · `F2` rename (batch when several are selected) · `Shift+F2` batch rename
- `F8` trash · `Shift+Delete` delete permanently · `F9` folder size · `F3` preview · `F4` editor/gallery/player · `Ctrl+Z` undo
- `Alt+←`/`Alt+→` back and forward · `Backspace` up · `Tab` switch pane · `Ctrl+L` inline address bar · type to filter
- `Ctrl+K` search · `Ctrl+Shift+Y` folder sync · `Ctrl+Shift+Z` diff two files · `Ctrl+Shift+D` duplicates · `Ctrl+Shift+F` flat view · `Ctrl+H` hidden files · `Ctrl+D` bookmark · `Ctrl+Shift+B` bookmark bar · `Ctrl+Shift+P` presets
- `Ctrl+M` music · `Ctrl+Shift+M` video window · `Space` gallery · `Ctrl+Shift+V` cycle view · `Ctrl+Alt+T` terminal here
- `Ctrl+T`/`Ctrl+W` new/close tab · `Ctrl+Shift+T` reopen tab · `Ctrl+Tab` next tab · `Ctrl+Shift+L` one/two panes
- `Ctrl+,` settings · `Alt+Enter` properties · `Esc` clear selection and close overlays

## Run it

```sh
npm install
npm run dev        # dev window with hot reload
npm test           # 590 unit tests: transfers, undo, search, archives, previews, hashes,
                   # folder meta, icon packs, keys, prefs, sorting, templates, cloud compare,
                   # sync/rsync/restic, images, tags, shortcuts, office/PDF/CSV plumbing
npm run typecheck
npm run build && npm start
```

Packaging:

```sh
npm run dist:linux   # AppImage + deb
npm run dist:win     # NSIS installer (build on Windows, or via wine on Linux)
npm run dist:mac     # dmg + zip (x64 and arm64 on a Mac)
```

A headless render check needs no desktop — `SMOKE_JS` drives the real UI before the shot:

```sh
SMOKE_SHOT=/tmp/mfm.png xvfb-run -a npx electron .
SMOKE_JS="[...document.querySelectorAll('.tb')][0].click()" SMOKE_SHOT=/tmp/mfm.png xvfb-run -a npx electron .
```

## Why Electron

Listing, stat, transfers, hashing, archive reading and the SQLite index are native `fs`/`crypto` work in the main process; the renderer only paints. That buys one codebase for KDE, Windows and macOS, and a UI that can be rebuilt cheaply as the feature set grows (two panes, tabs, virtual lists, toolbars, dialogs, editors). It costs a ~150 MB memory baseline against a native toolkit, and OS integration (context menus, thumbnails, tray, fullscreen, file dialogs) has to be written by hand instead of coming from the desktop environment.

## Layout

```
src/main/index.ts        window and chrome, filesystem IPC, folder sizes, session state, mfm:// and
                         thumb://, tray and global hotkey, office/PDF/CSV byte plumbing
src/main/zetaoffice.ts   offline ZetaOffice/zetajs runtime: on-demand download, mfm-zeta:// serving,
                         mfm-app:// assets and the COOP/COEP headers Emscripten threads need
src/main/jobs.ts         transfer queue: progress, pause, cancel, undo, batch rename, mkdir, templates
src/main/ops.ts          trash/permanent delete and freeName — the only place that deletes
src/main/search.ts       recursive walk, name matcher, content search, duplicate finder
src/main/searchdb.ts     SQLite FTS5 index of the chosen folders
src/main/zip-archive.ts  ZIP listing/ZIP64, streaming extraction, AES/ZipCrypto, creation
src/main/tar-archive.ts  tar (ustar/pax/GNU) with gzip and zstd
src/main/archives.ts     archive surface: format detection, sources, conflict policy, progress
src/main/meta.ts         per-folder colour/icon/labels/notes/pins in the folder's own .mfm.json
src/main/sync-*.ts       compare/plan/apply, baseline, jobs, rsync, age, restic, schedule
src/main/cloud-*.ts      Drive / Dropbox / OneDrive / WebDAV clients, the sync engine and its store
src/main/remotes.ts      FTP, SFTP and S3 profiles with keyring-backed secrets
src/main/preview.ts      previews for text, images, audio, video, archives — with size caps
src/main/player.ts       video jobs, FFmpeg cache, subtitles, frame capture
src/main/player-core.ts  playback/remux/transcode decisions, Range and SRT→VTT (pure, tested)
src/main/id3.ts          full ID3v2.2/2.3/2.4 merge writer, covers, atomic saves
src/main/breakdown.ts    bounded folder scan for the contents chart
src/main/drives.ts       removable media discovery, mount and eject
src/main/shortcut.ts     Explorer-shaped .lnk on Windows, symlinks elsewhere
src/main/apps.ts         "open with": .desktop/xdg-mime, Windows assoc handlers, macOS JXA
src/main/desktop.ts      reveal, shell namespaces, system settings, terminal, custom commands
src/main/portal*.ts      xdg-desktop-portal FileChooser backend and its profile files
src/main/wine-hook.ts    the Windows Win+E low-level hook
src/main/wallpaper.ts    KDE wallpaper fill modes
src/main/mcp.ts          loopback agent API over the same operations, token, audit log
src/preload/index.ts     the only bridge into the renderer
src/renderer/src/        React UI: App, Pane, TabStrip, Sidebar, TreePane, BookmarkBar,
                         PortalPicker, Preferences, VideoPlayer, Standalone*, Editor,
                         OfficeEditor, office-docx/pptx/xlsx/odf/csv, PdfPreview, Gallery,
                         PreviewPanel, i18n.ts, prefs.ts, format.ts, themes.ts, commands.ts,
                         pure-set.ts
src/renderer/src/csv-core.ts        pure RFC 4180 CSV/TSV parser, serializer, delimiter detector
src/renderer/src/office-csv.tsx     virtualized CSV/TSV editor (Glide Data Grid)
bin/mfm-mcp.mjs          dependency-free stdio MCP bridge
docs/                    FEATURES.md (Opus matrix), PREFERENCES.md, MCP.md, CLOUD.md,
                         REMOTE.md, SYNC.md, ARCHIVES.md, INTEGRATION.md, RELEASE.md
AGENTS.md                rules for agents working in this repo
```

## License

MIT
