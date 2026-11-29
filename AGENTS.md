# Mindex — notes for agents

Desktop app that indexes and browses a local comic/manga collection. Electron,
React, SQLite. `CLAUDE.md` is a symlink to this file; edit this one.

Keep this file to decisions and facts that are not obvious from the code. When
a decision here changes, update it in the same change.

## Commands

Requires Node 22.12+ (`.nvmrc`). Node 20 cannot install the current toolchain.

```sh
npm ci --include=dev   # no compiler needed; install scripts are off (.npmrc)
npm run dev            # hot-reload dev app
npm run typecheck      # tsc over main/preload and renderer
npm run build          # bundle main, preload, renderer into out/
npm run package:linux  # AppImage + deb into dist/
npm run package:win    # NSIS installer into dist/
```

There is no test suite. Verify changes with `npm run typecheck`, `npm run
build`, and by running the app.

## Layout

See the "Project structure" section of `README.md` for the file-by-file map.
In short: `src/main` is the Node side, `src/preload` exposes a typed API over
`contextBridge`, `src/renderer/src` is the React UI.

## Architecture decisions

- **IPC is the only bridge.** The renderer never touches Node. Every capability
  is a handler in `src/main/ipc.ts`, exposed in `src/preload/index.ts`, and
  typed again in `src/renderer/src/lib/api.ts`. Adding a capability means
  touching all three. `ipc.ts` only wires; logic lives in the domain modules.
- **The scanner derives everything from names.** Folder and file names are the
  source of truth for comic, author, volume and chapter (`src/main/scan.ts`).
  The layout in `README.md` is strict by design.
- **Paths are stored relative to their source root**, so a library can be moved
  by repointing its source. Anything that leaves the app (opening a file,
  talking to another program) must resolve to an absolute path first.
- **Schema changes are forward-only migrations** in `src/main/db.ts`. Bump
  `SCHEMA_VERSION`, add a `migrateVxtoVy`, and update the `SCHEMA` string so a
  fresh database matches a migrated one. Backups record the schema version and
  refuse to import from a newer one.
- **The database lives in Electron's `userData`** (`mindex.db`), with cover
  images alongside it. `var/` and `tmp/` in the repo are git-ignored scratch.
- **Local images are served through the `local-file://` protocol**
  (`src/main/index.ts`), not `file://`.
- **Favourite and bookmark are independent flags** on comic, volume and
  chapter. A bookmark anywhere under a comic makes the comic show in the
  "bookmarks only" filter (`BOOKMARK_VISIBLE_SQL` in `src/main/comics.ts`).
- **Reading goes through a chosen reader** (`src/main/reader.ts`), stored as
  JSON under the `reader` settings key. Three kinds: `minlay`, `system` (OS
  handler), `custom` (any executable, given one file path). The renderer sends
  a chapter or volume id, never a path; main resolves the files. With no
  reader saved, main answers `needsReader`, the renderer shows the chooser
  dialog (`lib/read.ts`, `ReaderChooserModal`) and retries. Only minlay gets a
  volume as an ordered list of chapter files (`--key <volume directory>`);
  the others get the volume archive, or failing that the first chapter.
- **Minlay is found, not configured.** Minlay writes its launch command to
  `<appData>/min-shared/minlay.json` each time it runs; `findMinlay` in
  `reader.ts` reads that, then falls back to `PATH` and the usual install
  folders. The `minlay` reader is normally saved with no path, so it keeps
  working when minlay moves or updates. A path chosen by hand takes priority
  while it exists. A `custom` reader whose executable is gone is an error,
  not a silent fallback.
- **`open-file` is for folders only** (comic directory, source path). It still
  uses the OS handler, with errors surfaced rather than swallowed.
- **Icons are inline SVG** collected in `src/renderer/src/components/icons.tsx`.

## Toolchain notes

- **Install scripts are off** (`ignore-scripts=true` in `.npmrc`).
  better-sqlite3 13 ships N-API binaries in its package that work in Node and
  Electron alike, but `npm ci` ignores its `gypfile: false` and tries to
  compile it, which fails on a machine with no C++ toolchain. Nothing else
  here needs an install script. Do not add `electron-rebuild` back, and keep
  `npmRebuild: false` in `electron-builder.yml` for the same reason.
- Electron downloads its binary on first run, not on install. The `dev` and
  `start` scripts run `install-electron` first, which does nothing once the
  binary is there. Without it electron-vite fails with "Electron uninstall".
- TypeScript 7 removed `baseUrl`; path aliases in `tsconfig.web.json` are
  written relative (`./src/...`). The `@` alias is also declared in
  `electron.vite.config.ts`, which is what the bundler uses.
- `src/renderer/src/env.d.ts` pulls in `vite/client` types so CSS and asset
  imports type-check.
- Routing uses `react-router-dom` 7. React Router 8 ships as `react-router`
  only and needs Node 22.22+; moving to it is a separate, deliberate change.
- Tailwind 4 runs through `@tailwindcss/vite`. There is no PostCSS config.

## minlay integration and the local API

`../minlay` is a companion comic viewer. Mindex owns library data; minlay
reads and changes it only through mindex's local API and never opens the
database. Mindex is the only server.

- **Transport** (`src/main/server.ts`): JSON-RPC 2.0, one message per line,
  over a Unix socket at `<appData>/min-shared/mindex.sock` (a named pipe on
  Windows), readable only by the user. `mindex.json` beside it tells clients
  where the socket is and how to start mindex.
- **Methods** (`src/main/remote.ts`): `hello`, `resolve`, `bookmarks.list`,
  `bookmarks.add`, `bookmarks.remove`, `tags.get`, `tags.search`, `tags.add`,
  `tags.remove`, `unlock.request`. Notifications to clients:
  `bookmarks.changed`, `tags.changed`, `visibility.changed`.
- **Clients address things by absolute file path**, never by row id. The
  server maps a path to its comic, volume and chapter (`resolveFile` in
  `bookmarks.ts`) and re-checks access on every call.
- **The API obeys the same hidden-content rule as the windows.** Files in a
  hidden library and hidden tags are left out unless hidden content is
  currently revealed, and the reply says `locked` without saying what was
  left out. A concealed hidden tag cannot be attached by guessing its name.
  `unlock.request` brings up the normal PIN prompt in a mindex window; the
  PIN never crosses the API.
- **A chapter's** pageless bookmark flag is exposed as a whole-file bookmark
  (`page: null`). Volume and comic flags are not exposed: neither is a file.
- **Page bookmarks** live in `page_bookmark`, keyed by absolute file path so
  they survive rescans. Queries join them with the
  `abs_path(source, relative)` SQL function registered in `initDb`.
- **Anything that changes tags or bookmarks must announce it** to windows and
  to API clients: use `tagsChanged()` in `tags.ts` and `bookmarksChanged()`
  in `bookmarks.ts` rather than sending to one window.
- **Lifecycle** (`src/main/index.ts`): mindex is single-instance. Started with
  `--background` it has no window. It quits when it has no window and no API
  client, so closing the window while minlay is reading leaves it running.
- `src/main/reader.ts` launches minlay: a chapter as one file (optionally
  `--page n`), a volume as its ordered chapter files with
  `--key <volume directory>`.

To test without touching real data, run with `XDG_CONFIG_HOME` set to a
temporary directory (a short path: Unix socket paths are limited to about 100
characters). That moves `userData` and the socket.
