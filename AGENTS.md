# Mindex — notes for agents

Desktop app that indexes and browses a local comic/manga collection. Electron,
React, SQLite. `CLAUDE.md` is a symlink to this file; edit this one.

Keep this file to decisions and facts that are not obvious from the code. When
a decision here changes, update it in the same change.

## Commands

Requires Node 22.12+ (`.nvmrc`). Node 20 cannot install the current toolchain.

```sh
npm ci --include=dev   # also rebuilds better-sqlite3 for Electron (postinstall)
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
- **Files open through the OS handler** (`shell.openPath` in `ipc.ts`), with
  errors surfaced to the user rather than swallowed.
- **Icons are inline SVG** collected in `src/renderer/src/components/icons.tsx`.

## Toolchain notes

- TypeScript 7 removed `baseUrl`; path aliases in `tsconfig.web.json` are
  written relative (`./src/...`). The `@` alias is also declared in
  `electron.vite.config.ts`, which is what the bundler uses.
- `src/renderer/src/env.d.ts` pulls in `vite/client` types so CSS and asset
  imports type-check.
- Routing uses `react-router-dom` 7. React Router 8 ships as `react-router`
  only and needs Node 22.22+; moving to it is a separate, deliberate change.
- Tailwind 4 runs through `@tailwindcss/vite`. There is no PostCSS config.

## Planned: minlay integration

`../minlay` is a companion comic viewer. Mindex will launch it and exchange
bookmark events with it through a shared event log; neither app opens the
other's database. The contract and the mindex-side work (reader chooser,
volume read as an ordered chapter list, page bookmarks) are specified in
`../minlay/AGENTS.md` and `../minlay/tmp/SPEC.md`. Nothing for it exists in
this repo yet.
