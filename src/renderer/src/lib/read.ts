import { api } from './api'
import { showError } from '../components/StatusToast'
import type { ReadResult } from '../types'

// "Read" goes through the reader the user has chosen. The first time, none has
// been chosen yet: the main process answers `needsReader`, we ask, and then
// carry on with the read that was requested.

type ChooserRequest = { resolve(chosen: boolean): void }

let pending: ChooserRequest | null = null
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of [...listeners]) listener()
}

export function subscribeReaderChooser(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function isReaderChooserOpen(): boolean {
  return pending !== null
}

/** Called by the chooser dialog: true once a reader was saved, false on cancel. */
export function closeReaderChooser(chosen: boolean): void {
  const request = pending
  pending = null
  notify()
  request?.resolve(chosen)
}

function askForReader(): Promise<boolean> {
  // A second read while the dialog is up just joins the same question.
  if (pending) pending.resolve(false)
  return new Promise((resolve) => {
    pending = { resolve }
    notify()
  })
}

async function run(attempt: () => Promise<ReadResult>): Promise<void> {
  let result = await attempt()
  if (!result.ok && 'needsReader' in result) {
    if (!(await askForReader())) return
    result = await attempt()
  }
  if (!result.ok && 'error' in result) showError(result.error)
}

/** `page` (0-based) opens the chapter at a bookmarked page, where the reader supports it. */
export function readChapter(chapterId: number, page?: number): Promise<void> {
  return run(() => api.readChapter(chapterId, page))
}

export function readVolume(volumeId: number): Promise<void> {
  return run(() => api.readVolume(volumeId))
}
