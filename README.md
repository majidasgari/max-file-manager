# Max. File Manager

**A two-pane desktop file manager built to the Directory Opus class — for Linux (KDE first), Windows and macOS.**

Real tabs, four views in every pane, viewers that open *inside* the pane without losing your tabs and breadcrumbs, a read-only Git-aware listing, a streaming viewer for multi-gigabyte logs, real document editors (Office, OpenDocument, CSV, Markdown, Monaco code, EPUB), a PDF annotator, a transfer queue with native fast copy and undo, cloud folders, remote servers, archives, an indexed search with a command launcher, its own download manager, and a loopback agent API over the *same* operations the UI calls. Electron + TypeScript + React, with the complete **Pure** icon set (3,044 SVGs) inside the app so files look the same on every machine. **English by default**, Persian (RTL) one click away, and every path and file name keeps its own direction.

![two panes: a Git repository with status marks beside a photo grid](docs/screenshot-main.png)

## By the numbers

| | |
|---|---|
| **3** desktop systems | Linux (KDE/Plasma first), Windows, macOS — one codebase |
| **4** views per pane | details, thumbnails, compact, Miller columns — plus flat, filtered and search listings |
| **56** commands | one registry; toolbar, overflow ribbon, status bar and shortcut editor read it |
| **145** agent tools | loopback MCP API over the same main-process functions the UI calls |
| **18** settings pages | appearance, layout, columns, toolbar, keys, agents, search, file types, editors, archive, transfer, clouds, operations, launch, advanced, about… |
| **3,044** icons | the full Pure set ships inside the app, offline |
| **10** colour palettes | on top of dark / light / auto, plus 7 embedded fonts and any system font |
| **650+** unit tests | transfers, archives, hashes, sync, cloud, keys, prefs, CSV, git, downloads, rules, large files |
| **0** telemetry | no accounts, no analytics; the one download is the optional ODF runtime you ask for |

## At a glance

| | |
|---|---|
| **Two panes, real tabs** | pinned tabs, drag to reorder, rename, lock (a locked tab opens a new tab instead of navigating), per-tab colour, folder icon, tab menu, `Ctrl+T`/`Ctrl+W`, reopen a closed tab, per-pane back/forward history |
| **Viewers in the pane** | with *open in this window* on, text, Markdown, PDF, Office, code, large logs, EPUB, images, audio and video open inside the pane's own tab — tabs and breadcrumbs stay, the open file is the last crumb |
| **A folder that remembers itself** | view, columns, sort, grouping, colour, icon, labels, stars, notes and pins live in the folder's own `.mfm.json`, so a folder opens next month the way you left it — and other file managers see it too |
| **Large files never hang the app** | a 4 GB log opens in a second, scrolls virtualized, searches with progress and cancel, and jumps to any line number |
| **Nothing is overwritten** | an existing name becomes `name (2).ext`; delete goes to the OS trash unless you hold `Shift`; every transfer is one undo step (redo for moves and renames) |
| **Transfers never block the UI** | a queue with byte progress, speed, pause/resume, cancel, hold/start, per-file log, a conflict policy (keep / overwrite / skip / newer), and a native fast-copy engine |
| **Documents, not previews** | DOCX, PPTX, XLSX open in a real editor; ODT, ODS, ODP run LibreOffice WASM offline; CSV/TSV open in a virtual grid; PDF annotations are written into the PDF; Markdown has a visual editor, source view and PDF export |
| **Code and books** | optional Monaco editor for programming files (per-language workers, drafts, atomic save) and an optional EPUB reader with its own font, size, spacing and margin settings |
| **Git without a network** | a read-only Git pane: branch, per-file `M/A/D/R/?/U` marks, folder dots, filters, diff against `HEAD` and history — status loads *after* the rows, never delays a listing |
| **Archives** | an in-app ZIP/tar engine (ZIP64, AES/ZipCrypto, tar + gzip/zstd), plus 7z/RAR/ISO reading through 7-Zip when installed; ZIP members can be renamed/removed in place |
| **Local, remote, cloud, USB** | FTP/FTPS/SFTP/S3 tabs, Google Drive, Dropbox, OneDrive and WebDAV folders kept in step by a three-way comparison, plus removable drives that mount and eject from the sidebar ([docs/CLOUD.md](docs/CLOUD.md), [docs/REMOTE.md](docs/REMOTE.md)) |
| **It can be the system file manager** | answers the XDG file-chooser portal on Linux, registers as the shell's folder handler on Windows (and takes over `Win+E` with a low-level hook), handles `Show in folder` with the file selected, opens folders from the macOS shell, has a tray, global hotkeys and a launcher |
| **Agents, off by default** | a bearer-token loopback API exposing 145 tools over the *same* main-process functions the UI calls ([docs/MCP.md](docs/MCP.md)) |
| **The file view never runs web content** | `contextIsolation`, no `fs` and no `file://` in the renderer; images and PDFs travel over `mfm://`, which serves absolute paths only |

## Why it feels different

- **The app remembers the folder, not a global default.** A folder carries its own view, sort, grouping, columns, colour, icon, labels and notes. Going back to it — next week, on another machine — restores that, instead of imposing whatever you last used elsewhere.
- **Viewers belong to the tab.** Inline viewers stand in front of the file list but keep the tab strip and the breadcrumb alive; the opened file becomes its own crumb, `Up` returns to the folder holding the file with it selected, and `Esc` or one Close goes back to the list.
- **Nothing disappears quietly.** Name collisions are renamed, deletes use the OS trash, extraction defaults to "keep both", background sync skips conflicting paths and waits for you, and unsaved editor buffers come back as drafts instead of being written over your file.
- **One engine, many doors.** The toolbar button, the keyboard shortcut, the context menu, the drag-and-drop target and the agent API all call the same main-process functions. There is no second, weaker path for automation.
- **Built for huge inputs.** Listings are paged (2,000 rows at a time, with "n of total" in the status bar), and every list, tree, sync workspace, CSV grid and log view is virtualized: a 100,000-file folder or a 4 GB log mounts only the visible slice.
- **Offline first, with one honest download.** Everything except the optional ODF runtime works with no network. That runtime (~52 MB of LibreOffice WASM) is fetched once from `cdn.zetaoffice.net` when you enable ODF, verified against pinned SHA-256 hashes, stored under `userData/zetaoffice`, and then runs completely offline in its own isolated origin.

## Panes, tabs and four views

**Details** with sortable columns, **grid** with real thumbnails, **compact** (Dolphin's icon list) and **Miller columns** that show up to three read-only ancestor columns beside the current folder. `Ctrl+Shift+V` cycles them; each folder keeps its own view, sort, grouping and columns in `.mfm.json`. Group by name, type, extension, size or date with a header block per group, exactly like Dolphin.

![details view with labels, stars and pins](docs/screenshot-list.png)

- Columns: type, size, date (ISO or Jalali), permissions, owner, hard links, image dimensions, star rating — show, hide and resize them; a small multi-line caption under each name is configurable per field.
- Colour labels (8 colours), star ratings, per-file notes, pinned files and a coloured dot in front of the name; labels drive `#label` filters and the sidebar counts.
- Per-folder colour and icon (Pure's coloured folder variants, the OS theme, or line glyphs) written into the folder itself.
- A real **folder tree** beside the panes (`TreePane.tsx`): lazy loading, symlinked branches, "reveal current folder" by row index, virtualized rows, and its place/width/docked-follow behaviour in preferences.
- A **bookmarks bar** under the title bar (`Ctrl+Shift+B`) that shares the same bookmark list as the sidebar — reorder by dragging, rename, drop a folder on it to add.
- **Sidebar sections you arrange**: tabs, Places, Remote, Clouds, Bookmarks, Recent — reorder them, hide the ones you do not use; **Recent** lists files reopened inline (newest first, count configurable).
- **Removable drives** in the sidebar: unmounted media is listed with a mount action (`udisksctl`), mounted media gets a safe eject button.
- **Presets** (`Ctrl+Shift+P`): save and recall named layouts and named filters, so "work on the NAS" or "only videos" is one click.
- Rubber-band selection, type-to-filter, an inline address bar (`Ctrl+L` or the pencil button), a `~` prefix, and a properties sheet with permissions (real `chmod`), checksums and tags.
- `Ctrl` + wheel changes the grid tile size (80–240 px); zoom commands do the same from the ribbon and the status bar.

![tabs as a vertical column in the sidebar](docs/screenshot-vertical-tabs.png)

## Viewers that live in the pane

With **open in this window** enabled (`prefs.inlineViewers`, Settings → Embedded editors and media), opening a file replaces the file list *inside the pane* — the tab strip and breadcrumb stay where they are and the opened file is appended as the last crumb. The file crumb edits the address, the parent crumbs navigate, `Up` leaves the document and lands in the folder that holds it with the file selected, and `Esc` or the single Close button returns to the list. Everything the standalone windows do works here too: PDF, Office, ODF, CSV, Monaco code, EPUB, Markdown/text editor, the large-file viewer, image gallery, audio and video. With the option off, each viewer opens in its own window as before.

- **Preview** (`F3`) sits beside the list: images, audio, video, PDF, sandboxed HTML (scripts stripped), archive listings and text with syntax colouring and per-line direction — Persian lines right-aligned, code always LTR.
- **Editor** (`F4`): a visual Markdown surface (Milkdown/Crepe — slash menu, tables, task lists, code blocks) or the highlighted source view, atomic `Ctrl+S`, and one-button PDF export with embedded Vazirmatn. Unsaved buffers are kept as drafts that are offered back after a crash — never written over your file silently.
- **Gallery** (`Space`): full-window or in-pane image browsing with zoom, pan, rotate, crop, resize, filmstrip, slideshow, live colour adjustments, and image copy to the clipboard. Edits are saved back to the original or as a copy.
- **Video** (`Ctrl+Shift+M`) and **Music** (`Ctrl+M`) are windows of their own, so they survive switching folders; a **mini player** strip above the status bar keeps playback controls when the music panel is closed.

![inline markdown editor with tabs and breadcrumbs kept](docs/screenshot-editor.png)

![side preview beside the list](docs/screenshot-preview.png)

## Large files: the streaming log viewer

Text files past the editor's 8 MB ceiling — `.log`, `.txt`, `.ttl`, Markdown, extensionless files and programming extensions — open automatically in a read-only **large-file viewer**, in the pane when inline viewers are on and otherwise in its own window. The menu row *Large file viewer…* opens it for any local file, and the agent tool is `open_huge`.

- The main process **never reads the file whole**: a one-pass scan builds a sparse line index (one checkpoint every 200 lines), lines are read by byte offset, and search streams 4 MB chunks with progress and cancel. Long lines are truncated for display, not buffered.
- The list is virtualized and the scrollbar height is capped so that even tens of millions of lines stay addressable; **go to line**, `Home`/`End`, `PageUp`/`PageDown` and `Ctrl+F` search results all jump exactly to the line, with the hit highlighted.
- Measured on a 4.1 GB file with 48,450,000 lines: first rows in 0.45 s, full index in ~7 s, line jumps exact to the last line, whole-file search with a progress pill and cancel — the UI stayed responsive throughout (worst IPC round-trip 14 ms while indexing).

![streaming large-file viewer with search results inside the pane](docs/screenshot-huge.png)

## Documents, code and books

The optional document engines are separate switches under **Settings → Embedded editors and media**, each with its own lazy chunk, so turning one on or opening one format never loads the others:

- **Office** (EigenPal): DOCX, PPTX and XLSX open in a real editor as *documents* — formatting, tables, styles and an editable spreadsheet. Fonts installed on the system are resolved on demand (`fc-list` on Linux) and offered in the font picker, including Persian families. `Ctrl+S` writes back to the same file atomically with an `.mfm-backup` beside it.
- **OpenDocument** (ZetaOffice): ODT, ODS and ODP run LibreOffice itself as WebAssembly through `zetajs`, in an isolated `mfm-zeta://` origin with COOP/COEP so Emscripten threads work. The runtime is downloaded once (~52 MB, progress bar in Settings), pinned by SHA-256 and verified before every serve; the editor is then **fully offline** with the same atomic save and backup.
- **CSV / TSV** (Glide Data Grid): a virtualized spreadsheet view that reads the delimiter and BOM, handles RFC 4180 quoting and multi-line cells, edits cells, pastes blocks, resizes columns, adds rows/columns and searches with `Ctrl+F` — then serializes byte-faithfully and saves atomically.
- **Code** (Monaco, optional): programming files open with syntax colouring, completion and per-language workers, atomic save, drafts and a close-confirmation when dirty.
- **EPUB** (foliate-js, optional): a vendored, script-free reader with a nested table of contents, page navigation, progress, theme-following pages and reading settings (font, size, line spacing, margin, justification) stored in preferences. Book scripts never run (`sandbox` without `allow-scripts`).
- **PDF** (optional): read-only viewing everywhere, plus an annotation editor that stores highlights and notes *inside the PDF* (`/Annots`, no sidecar), keeping a backup on every save. In the Markdown editor a resizable PDF half can sit next to the source (`prefs.pdfSplit`), and the reader keeps its page and viewpoint across saves. PDF and EPUB pages follow the app theme.

![video window](docs/screenshot-video.png)

![music window](docs/screenshot-music.png)

MKV/AVI and other containers Chromium cannot demux are prepared by system FFmpeg **without re-encoding**: the streams are copied into an MP4 and cached in `~/.config/max-file-manager/video-cache`, so each file is prepared once and opens instantly afterwards. Video features include a folder playlist, subtitles (external SRT/VTT and embedded tracks), chapters, speed, loop, frame capture, byte-range seeking and real fullscreen. Music has cover art, tags, playlist, seek and volume; an `.m3u`/`.m3u8` opens straight into the playlist.

## Git in the pane

Open any local repository folder and the pane shows its Git state — read-only on purpose: no fetch, pull, push, credentials or writes to the repository.

- The status bar carries the **branch** chip; files get their letter (`M`/`A`/`D`/`R`/`?`/`U`) in the name column, folders a coloured dot for the worst state under them, and the pane can filter to changed files only.
- *Compare with HEAD* opens the line diff, and *git log* lists the commits that touched a file.
- `git status --porcelain=v1 -z` runs with a fixed argv, `--no-optional-locks` (status never rewrites the index), an 8-second timeout, and a per-folder cache — the renderer asks *after* the rows are on screen, so a slow repository never delays a listing. Without `git` installed the feature simply stays off.

![Git-aware pane with modified, added and deleted marks](docs/screenshot-git.png)

## Moving files: queue, fast copy and undo

- **Transfer queue**: byte progress, speed, pause/resume, cancel, per-item errors, a per-file log (a rolling window of copied files plus the complete skipped/failed lists) and a conflict policy chosen once — keep both / overwrite / skip / newer — honoured by every transfer path. Items can be added to the queue, held, started together or removed before they run.
- **Native fast copy**: a parallel planner drives a small native helper (Windows `CopyFile2`, Linux `copy_file_range`), falling back to the portable copy path when it does not apply.
- **Undo/redo**: transfers, batch renames and new folders undo with `Ctrl+Z`; moves and renames redo with `Ctrl+Y`. Deletes use the OS trash and are intentionally not undoable.
- **Folder rules** (`Ctrl+Alt+R`): a small rule language — glob, extension, kind, size, age → move, move into, rename, trash — with a preview that is exactly the list *Apply* runs; moves never overwrite, trash goes to the recycle bin. Agent tools `rule_plan` / `rule_apply`.
- **Paged folders**: `fs:list` reads names first (one `readdir`), sorts, then stats only the requested page; the pane appends the next page and the status bar says «n of total». A 100,000-file folder went from ~8 s for the whole listing to ~0.5 s per 2,000-row page.

## Archives

The archive engine is opt-in (Settings → Archive) and auto-browsing ZIPs is capped by a size you choose; when enabled, zip and tar/tar.gz/tar.zst open as listings, `F5` extracts into the other pane, and archives are created and extracted by an in-app engine: streamed ZIP with ZIP64, levels 0–9, AES-128/192/256 or legacy ZipCrypto passwords, comments, timestamps, permissions and symlinks; tar with PAX long names plus gzip/zstd. Listing never reads entry data and extraction never buffers the archive, so large files stay cheap. Extraction honours a four-way conflict policy, verifies CRC/HMAC, refuses zip-slip paths, reports byte progress, and can pick the "smart" destination for you; a member of a ZIP can be renamed or removed in place (the archive is rewritten and the old file kept as `.mfm-backup`). Reading **7z, RAR and ISO** uses the installed `7z`/`7za` with fixed argv and `-p-` (no password prompt, no password in `ps`); a missing binary is a plain message. Passwords live only in memory — never in prefs, argv or the agent log ([docs/ARCHIVES.md](docs/ARCHIVES.md)).

## Cloud folders, remote servers and downloads

A Drive, Dropbox, OneDrive or WebDAV folder becomes a tab that stays in step with the provider: a three-way baseline (local, remote, last common state) decides per path whether to upload, download, conflict or skip, so a run never re-uploads a tree another client already filled. Conflicts are listed per path and clickable; background runs skip conflicting paths, leave an orange badge and wait for you. Per-file state badges come from the last comparison, folders show their worst descendant, and scheduling honours each provider's floor with backoff. OAuth tokens and passwords live in the OS keyring (`safeStorage`), never in a config file, and hash comparison uses the server's ETag cache so a second run does not download the tree again.

FTP, FTPS (explicit and implicit), SFTP (password, private key or SSH agent, `~/.ssh/config` import, `known_hosts` verification) and S3-compatible buckets (AWS, MinIO, Ceph) open as tabs and work as transfer endpoints in both directions; preview, editor and gallery read through a local cache.

The built-in **download manager** (`Ctrl+Shift+J`, or the header button) uses the app's own HTTP engine — `Range` probing, several parallel lanes, `.part` files resumed where they stopped, a persistent queue that survives restarts, and `freeName` so an existing file is never overwritten. A copied link pre-fills the dialog; paused downloads stay on disk until resumed or cancelled. Agent tools: `download_start`, `download_pause`, `download_resume`, `download_cancel`, `downloads_list`.

## Finding things and launching

An SQLite FTS5 index over the folders you choose (with exclusions) answers instantly and jumps to the containing folder with the file selected — keyboard first, Persian queries included. `Ctrl+K` opens it from anywhere.

![indexed search overlay](docs/screenshot-search.png)

- **Launcher** (`Alt+Space` by default, rebindable): applications, the name index, bookmarks and commands in one box.
- **Quick look** (`Alt+Q` by default): opens the selected file in a standalone preview window.
- The walker behind "find here" is breadth-first with a time budget, checks names before `stat`, and skips excluded trees, so searching your home folder returns in seconds instead of minutes.
- **Understanding a folder**: a contents chart (donut of size/count by extension, biggest files, first-level folder shares — a bounded scan that says "approximate"), folder size (`F9`), duplicate detection by content hash, folder compare (`Ctrl+Shift+Y`) with ignore patterns and trash-safe deletes, file diff (`Ctrl+Shift+Z`), and persistent **sync jobs** with schedules, history, restore, optional rsync, age encryption and restic versions ([docs/SYNC.md](docs/SYNC.md)). Ignore rules come in four kinds (glob, regex, path, size) and are applied during the walk, so "delete extras" can never delete something you told it to ignore.

## Images, tags and metadata

- **ID3v2.2/2.3/2.4** tags are read *and written* in place — merging, never rewriting frames nobody asked to change — so titles, artists, album art, track numbers and covers can be fixed in bulk; auto-numbering follows the selection order.
- **EXIF** stays read-only and is shown in previews and properties.
- **Batch image conversion** to JPEG/PNG/WebP/BMP with a longest side and quality.
- **Checksums** for MD5, SHA-1, SHA-256 and SHA-512, with paste-and-compare in the properties sheet.
- **Export a listing** to CSV (UTF-8 BOM, so Excel shows Persian) or a styled PDF/HTML table.
- **Set as desktop wallpaper** on KDE/Plasma, with a fill mode.

## The desktop, not just a window

- **System file manager**: on Linux the app can answer `org.freedesktop.impl.portal.FileChooser`, so a browser's or Electron's "open/save file" dialog becomes this window, with the same views — including the per-folder view, sort and grouping memory. On Windows it registers a shell verb for real folders and drives (never for `Folder`, so Control Panel stays in Explorer) and keeps the previous value to restore.
- **`Win+E` takeover** on Windows through a small low-level keyboard hook, so the Explorer key opens this window; the hook dies with the app and a Run entry keeps it alive after login if you want that. The window actively raises itself when launched from outside.
- **`Show in folder` selects the file**: browsers call `SHOpenFolderAndSelectItems`, which only hands over the folder — a small helper registers a hidden shell window so the opened window selects and scrolls to that exact file (`src/main/win-reveal/Reveal.cs`).
- **Tray and global hotkeys**: minimize or close to the tray with a real way back, one configurable system-wide shortcut (`Super+E` by default), the launcher key and the quick-look key — failures are reported, not swallowed, because Wayland may refuse them.
- **Shortcuts like the system makes them**: a real `.lnk` on Windows with target, "Start in" and icon filled in like Explorer, a symlink everywhere else, on disk or on the desktop.
- **Open with…** lists the applications the OS itself would offer — `.desktop` + `xdg-mime` on Linux, `SHAssocEnumHandlers` (the same API Explorer uses, so packaged Store apps appear) on Windows, LaunchServices through JXA on macOS — with real icons, a per-extension default, and your own shell commands per extension or for every folder, with `%f`/`{path}` substituted and run detached.
- **Terminal here** (`Ctrl+Alt+T`) using the terminal you choose (auto-detected list), a desktop-settings link, and an update check that only opens the release page — it never downloads and runs anything.
- **Drag out that works everywhere**: files drag to Telegram, Dolphin, browsers and drop zones on Wayland (native Wayland window, `XdgFileTransferPortal` disabled so Qt/Electron targets receive `text/uri-list`) and on Windows, and pasting files copied from Explorer/Finder/Dolphin works in the other direction.

## Settings

One typed preferences object in SQLite, persisted atomically with the window and session state: **18 pages** — appearance and colour, window and layout, file display, columns, toolbar, shortcuts (with conflict detection), agents, search, file types, default applications, archive, embedded editors and media, transfers, clouds, file operations, startup (including the opt-in launch), advanced, and about. Ten colour palettes on top of light/dark/auto, seven embedded open-source fonts plus any installed or imported font, a live English/Persian switch, custom commands, drives, sidebar section order, and a rebindable key for every command.

![settings — appearance](docs/screenshot-settings.png)

The roadmap the pages were derived from: [docs/PREFERENCES.md](docs/PREFERENCES.md).

## Agents (MCP), off by default

A loopback HTTP API with a bearer token (`~/.config/max-file-manager/mcp.json`, mode `600`) exposes **145 tools** over the same operations the UI uses — files, transfers, the index, archives, tags, colours, ratings, downloads, folder rules, cloud folders, sync, players, git status, the window itself, drives, terminal, the UI and the document viewers (`open_huge`, `open_code`, `open_epub`…) — plus a dependency-free stdio bridge (`bin/mfm-mcp.mjs`) and an append-only audit log that records the tool and the *shape* of its arguments, never file contents. Modes: `off` (default), `read`, `write`.

![agents settings](docs/screenshot-agents.png)

## Keyboard (defaults, all rebindable)

- `F5` copy · `F6` move · `F7` new folder · `Ctrl+N` new file from a template · `F2` rename (batch when several are selected) · `Shift+F2` batch rename
- `F8` trash · `Shift+Delete` delete permanently · `F9` folder size · `F3` preview · `F4` editor/gallery/player · `Ctrl+Z` undo · `Ctrl+Y` redo
- `Alt+←`/`Alt+→` back and forward · `Backspace` up · `Tab` switch pane · `Ctrl+L` inline address · type to filter · `Alt+Space` launcher · `Alt+Q` quick look
- `Ctrl+K` search · `Ctrl+Shift+Y` folder sync · `Ctrl+Shift+Z` diff two files · `Ctrl+Shift+D` duplicates · `Ctrl+Shift+F` flat view · `Ctrl+H` hidden files · `Ctrl+D` bookmark · `Ctrl+Shift+B` bookmark bar · `Ctrl+Shift+P` presets · `Ctrl+Shift+J` download · `Ctrl+Alt+R` folder rule
- `Ctrl+M` music · `Ctrl+Shift+M` video window · `Space` gallery · `Ctrl+Shift+V` cycle view · `Ctrl+Alt+T` terminal here
- `Ctrl+T`/`Ctrl+W` new/close tab · `Ctrl+Shift+T` reopen tab · `Ctrl+Tab` next tab · `Ctrl+Shift+L` one/two panes
- `Ctrl+,` settings · `Alt+Enter` properties · `Esc` clear selection and close overlays

## Run it

```sh
npm install
npm run dev        # dev window with hot reload
npm test           # unit tests: transfers, undo, search, archives, previews, hashes, folder meta,
                   # icon packs, keys, prefs, sorting, templates, cloud compare, sync/rsync/restic,
                   # images, tags, shortcuts, office/PDF/CSV plumbing, git, downloads, rules, large files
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

Listing, stat, transfers, hashing, archive reading, Git status and the SQLite index are native `fs`/`crypto` work in the main process; the renderer only paints. That buys one codebase for KDE, Windows and macOS, and a UI that can be rebuilt cheaply as the feature set grows (panes, tabs, virtual lists, toolbars, dialogs, editors, log viewer). It costs a ~150 MB memory baseline against a native toolkit, and OS integration (context menus, thumbnails, tray, fullscreen, file dialogs, foreground raising) has to be written by hand instead of coming from the desktop environment.

## Layout

```
src/main/index.ts        window and chrome, filesystem IPC, folder sizes, session state, mfm:// and
                         thumb://, tray and global hotkeys, office/PDF/CSV plumbing, huge-file IPC
src/main/huge-file.ts    streaming line index + chunked search for multi-GB logs
src/main/git.ts          read-only git status, diff, log (fixed argv, no writes)
src/main/download.ts     HTTP Range download engine: lanes, .part resume, persistent queue
src/main/rules.ts        folder rules: plan then apply (glob/size/age/templates)
src/main/fast-copy.ts    native copy helper planner (CopyFile2 / copy_file_range)
src/main/win-reveal/     SHOpenFolderAndSelectItems helper (Windows Show in folder)
src/main/win-activate/   foreground raise helper (Windows)
src/main/zetaoffice.ts   offline ZetaOffice/zetajs runtime: on-demand download, mfm-zeta:// serving,
                         mfm-app:// assets and the COOP/COEP headers Emscripten threads need
src/main/jobs.ts         transfer queue: progress, pause, cancel, undo, batch rename, mkdir, templates
src/main/ops.ts          trash/permanent delete and freeName — the only place that deletes
src/main/search.ts       recursive walk, name matcher, content search, duplicate finder
src/main/searchdb.ts     SQLite FTS5 index of the chosen folders
src/main/zip-archive.ts  ZIP listing/ZIP64, streaming extraction, AES/ZipCrypto, creation
src/main/tar-archive.ts  tar (ustar/pax/GNU) with gzip and zstd
src/main/seven.ts        7z / RAR / ISO reading through the installed 7-Zip
src/main/archives.ts     archive surface: format detection, sources, conflict policy, progress
src/main/meta.ts         per-folder colour/icon/labels/notes/pins in the folder's own .mfm.json
src/main/sync-*.ts       compare/plan/apply, baseline, jobs, rsync, age, restic, schedule
src/main/cloud-*.ts      Drive / Dropbox / OneDrive / WebDAV clients, the sync engine and its store
src/main/remotes.ts      FTP, SFTP and S3 profiles with keyring-backed secrets
src/main/preview.ts      previews for text, images, audio, video, archives — with size caps
src/main/player.ts       video jobs, FFmpeg cache, subtitles, frame capture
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
src/renderer/src/        React UI: App, Pane, TabStrip, Sidebar, TreePane, BookmarkBar, Launcher,
                         PortalPicker, Preferences, VideoPlayer, MusicPlayer, Standalone*,
                         HugeViewer, CodeEditor, EpubReader, Editor, OfficeEditor,
                         office-docx/pptx/xlsx/odf/csv, PdfPreview, Gallery, PreviewPanel,
                         DownloadDialog, RulesDialog, SyncWorkspace, i18n.ts, prefs.ts, format.ts,
                         themes.ts, commands.ts, pure-set.ts
src/renderer/src/csv-core.ts        pure RFC 4180 CSV/TSV parser, serializer, delimiter detector
src/renderer/src/office-csv.tsx     virtualized CSV/TSV editor (Glide Data Grid)
bin/mfm-mcp.mjs          dependency-free stdio MCP bridge
docs/                    FEATURES.md (Opus matrix), PREFERENCES.md, MCP.md, CLOUD.md,
                         REMOTE.md, SYNC.md, ARCHIVES.md, INTEGRATION.md, RELEASE.md
AGENTS.md                rules for agents working in this repo
```

## License

MIT
