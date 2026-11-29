import { app, dialog, shell, type BrowserWindow } from 'electron'
import { spawn } from 'child_process'
import { existsSync, readFileSync } from 'fs'
import { basename, delimiter, join } from 'path'
import { pathToFileURL } from 'url'
import { getChapterFile, getVolume } from './comics'
import { getDb } from './db'

// Which application opens comics, and how "read" is carried out for each kind.
//
//   minlay  — the companion viewer. Gets an ordered list of chapter files for
//             a volume, so no whole-volume archive is needed.
//   system  — whatever the OS has associated with the file type.
//   custom  — any executable, launched with the file path as its only argument.
//
// Only minlay understands a list of files. For the other two a volume falls
// back to its archive when it has one, otherwise to its first chapter.

export type ReaderKind = 'minlay' | 'system' | 'custom'

export interface ReaderConfig {
  kind: ReaderKind
  /**
   * Executable path. Null for `system`, and for `minlay` when it is found
   * automatically, so the reader keeps working if minlay moves or updates.
   */
  path: string | null
}

export type ReadResult =
  | { ok: true }
  | { ok: false; error: string }
  /** No reader has been chosen yet; the renderer asks, then retries. */
  | { ok: false; needsReader: true }

const SETTING_KEY = 'reader'
const READER_KINDS: readonly ReaderKind[] = ['minlay', 'system', 'custom']

export function getReader(): ReaderConfig | null {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(SETTING_KEY) as
    | { value: string }
    | undefined
  if (!row) return null
  try {
    const parsed = JSON.parse(row.value) as Partial<ReaderConfig>
    if (!parsed.kind || !READER_KINDS.includes(parsed.kind)) return null
    if (parsed.kind === 'system') return { kind: 'system', path: null }
    const path = typeof parsed.path === 'string' && parsed.path ? parsed.path : null
    if (parsed.kind === 'custom' && !path) return null
    return { kind: parsed.kind, path }
  } catch {
    return null
  }
}

export function setReader(config: ReaderConfig): { ok: boolean; error?: string } {
  if (!config || !READER_KINDS.includes(config.kind)) {
    return { ok: false, error: 'Unknown reader type.' }
  }
  const path = config.kind === 'system' ? null : config.path || null
  if (path && !existsSync(path)) return { ok: false, error: `Application not found: ${path}` }
  if (config.kind === 'custom' && !path) return { ok: false, error: 'Choose the application to use.' }
  if (config.kind === 'minlay' && !path && !detectMinlay()) {
    return { ok: false, error: 'Minlay was not found. Choose where it is installed.' }
  }
  getDb()
    .prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    )
    .run(SETTING_KEY, JSON.stringify({ kind: config.kind, path }))
  return { ok: true }
}

/**
 * How to start minlay without being told where it is. Minlay records its own
 * launch command in the shared folder every time it runs (the same way
 * mindex does for minlay), which covers an installer, an AppImage and a
 * development checkout alike. Failing that, the usual install locations.
 */
function findMinlay(): string[] | null {
  try {
    const file = join(app.getPath('appData'), 'min-shared', 'minlay.json')
    const data = JSON.parse(readFileSync(file, 'utf8')) as { exec?: unknown }
    if (
      Array.isArray(data.exec) &&
      data.exec.length > 0 &&
      data.exec.every((part) => typeof part === 'string') &&
      existsSync(data.exec[0])
    ) {
      return data.exec as string[]
    }
  } catch {
    // Minlay has not run yet, or the file is unreadable: try the fallbacks.
  }

  const isWindows = process.platform === 'win32'
  const names = isWindows ? ['minlay.exe', 'Minlay.exe'] : ['minlay']
  const candidates: string[] = []
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (dir) for (const name of names) candidates.push(join(dir, name))
  }
  if (isWindows) {
    for (const base of [process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs'), process.env.ProgramFiles]) {
      if (!base) continue
      for (const folder of ['Minlay', 'minlay']) candidates.push(join(base, folder, 'Minlay.exe'))
    }
  } else {
    candidates.push('/opt/Minlay/minlay')
  }
  const found = candidates.find((candidate) => existsSync(candidate))
  return found ? [found] : null
}

/** Where minlay was found, for display. Null when it has to be chosen by hand. */
export function detectMinlay(): string | null {
  const command = findMinlay()
  // A development checkout runs as "electron <app folder>"; the folder is the
  // part worth showing.
  return command ? command[command.length - 1] : null
}

/**
 * The command that starts minlay: a location chosen by hand if it still
 * exists, otherwise wherever minlay was found.
 */
function minlayCommand(reader: ReaderConfig): string[] | null {
  if (reader.path && existsSync(reader.path)) return [reader.path]
  return findMinlay()
}

export async function pickReaderExecutable(win: BrowserWindow): Promise<string | null> {
  const picked = await dialog.showOpenDialog(win, {
    title: 'Choose Application',
    properties: ['openFile'],
    // Linux executables have no extension to filter on (AppImages aside).
    filters:
      process.platform === 'win32'
        ? [{ name: 'Applications', extensions: ['exe'] }]
        : [{ name: 'All Files', extensions: ['*'] }],
    defaultPath: process.platform === 'win32' ? process.env.ProgramFiles : app.getPath('home')
  })
  return picked.canceled || picked.filePaths.length === 0 ? null : picked.filePaths[0]
}

async function openWithSystem(filePath: string): Promise<ReadResult> {
  try {
    // openPath takes a raw filesystem path, so nothing needs escaping. Building
    // a file:// URI by interpolation instead silently corrupts any name
    // containing '#', '?' or '%' — the URI parser reads them as a fragment,
    // query, or percent-escape and the path never reaches the handler.
    const openPathError = await shell.openPath(filePath)
    if (!openPathError) return { ok: true }

    // Fall back to a file:// URI — more reliable on some Linux desktops. Built
    // via pathToFileURL so every reserved character is encoded properly.
    await shell.openExternal(pathToFileURL(filePath).href)
    return { ok: true }
  } catch (err) {
    console.error('reader: system open failed for', filePath, err)
    return { ok: false, error: String(err) }
  }
}

/** Starts the reader detached, so it outlives mindex and never blocks it. */
function launch(command: string[] | null, args: string[]): Promise<ReadResult> {
  if (!command || !existsSync(command[0])) {
    return Promise.resolve({
      ok: false,
      error: 'The reader could not be found. Choose it again in Settings.'
    })
  }
  const [executable, ...leading] = command
  return new Promise((resolve) => {
    const child = spawn(executable, [...leading, ...args], { detached: true, stdio: 'ignore' })
    child.once('error', (err) => {
      console.error('reader: failed to launch', executable, err)
      resolve({ ok: false, error: `Could not start ${basename(executable)}: ${err.message}` })
    })
    child.once('spawn', () => {
      child.unref()
      resolve({ ok: true })
    })
  })
}

/** A missing file usually means the folder was renamed or moved since the last scan. */
function missingFile(files: string[]): ReadResult | null {
  const missing = files.find((file) => !existsSync(file))
  if (!missing) return null
  console.error('reader: path does not exist:', missing)
  return { ok: false, error: `File not found on disk: ${basename(missing)}` }
}

function openSingle(reader: ReaderConfig, filePath: string): Promise<ReadResult> {
  const missing = missingFile([filePath])
  if (missing) return Promise.resolve(missing)
  if (reader.kind === 'system') return openWithSystem(filePath)
  return launch(reader.kind === 'minlay' ? minlayCommand(reader) : [reader.path!], [filePath])
}

/** `page` (0-based) opens the chapter there. Only minlay can honour it. */
export async function readChapter(chapterId: number, page?: number): Promise<ReadResult> {
  const reader = getReader()
  if (!reader) return { ok: false, needsReader: true }

  const file = getChapterFile(chapterId)
  if (!file) return { ok: false, error: 'No file recorded for this item — try refreshing the comic.' }

  if (reader.kind === 'minlay' && Number.isInteger(page)) {
    const missing = missingFile([file])
    if (missing) return missing
    return launch(minlayCommand(reader), ['--page', String(page), file])
  }
  return openSingle(reader, file)
}

export async function readVolume(volumeId: number): Promise<ReadResult> {
  const reader = getReader()
  if (!reader) return { ok: false, needsReader: true }

  const volume = getVolume(volumeId)
  if (!volume) return { ok: false, error: 'Volume not found.' }

  const archive = (volume.file as string | null) ?? null
  const chapterFiles = (volume.chapters as Array<{ file: string }>).map((chapter) => chapter.file)

  if (reader.kind === 'minlay' && chapterFiles.length > 0) {
    const missing = missingFile(chapterFiles)
    if (missing) return missing
    // The volume directory is the book key: stable across rescans, and it stays
    // the same when a chapter is added, so minlay can still resume the volume.
    return launch(minlayCommand(reader), ['--key', volume.directory as string, ...chapterFiles])
  }

  const fallback = archive ?? chapterFiles[0]
  if (!fallback) return { ok: false, error: 'This volume has nothing to read.' }
  return openSingle(reader, fallback)
}
