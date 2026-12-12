import { app } from 'electron'
import { chmodSync, existsSync, mkdirSync, unlinkSync, writeFileSync } from 'fs'
import { createServer, type Server, type Socket } from 'net'
import { userInfo } from 'os'
import { join } from 'path'
import { t } from './i18n'

// The local API other apps on this machine (minlay) use to read and change
// library data. Mindex owns that data; nothing else opens its database.
//
// Transport: a Unix socket (a named pipe on Windows) reachable only by this
// user, carrying JSON-RPC 2.0 messages, one per line. What the methods do
// lives in remote.ts; this file only moves messages.
//
// Discovery: mindex.json next to the socket says where the socket is and how
// to start mindex, so a client can launch it in the background when needed.

// 2: details.list, favorites.set, bookmarks.flag, tag groups. Additions only,
// so an older client still works; clients compare this to know what is there.
export const PROTOCOL_VERSION = 2

export type RemoteHandler = (params: Record<string, unknown>) => unknown | Promise<unknown>

/** Thrown by handlers for failures the caller should see as an error reply. */
export class RemoteError extends Error {}

let server: Server | null = null
const clients = new Set<Socket>()
let onClientsChanged: (count: number) => void = () => {}

function sharedDir(): string {
  return join(app.getPath('appData'), 'min-shared')
}

function socketPath(): string {
  return process.platform === 'win32'
    ? `\\\\.\\pipe\\mindex-${userInfo().username}`
    : join(sharedDir(), 'mindex.sock')
}

/** How to start this app again: an AppImage's own path changes every run. */
function launchCommand(): string[] {
  if (process.env.APPIMAGE) return [process.env.APPIMAGE]
  return app.isPackaged ? [process.execPath] : [process.execPath, app.getAppPath()]
}

export function clientCount(): number {
  return clients.size
}

export function setClientsChangedCallback(callback: (count: number) => void): void {
  onClientsChanged = callback
}

/** Sends a notification (no reply expected) to every connected client. */
export function notifyClients(method: string, params: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n'
  for (const client of clients) client.write(line)
}

async function handleLine(
  socket: Socket,
  line: string,
  handlers: Record<string, RemoteHandler>
): Promise<void> {
  let message: { id?: unknown; method?: unknown; params?: unknown }
  try {
    message = JSON.parse(line)
  } catch {
    return
  }
  const reply = (body: Record<string, unknown>): void => {
    // A message without an id is a notification and gets no reply.
    if (message.id === undefined || socket.destroyed) return
    socket.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, ...body }) + '\n')
  }

  const handler = typeof message.method === 'string' ? handlers[message.method] : undefined
  if (!handler) {
    reply({ error: { code: -32601, message: t('api.unknownMethod', { method: String(message.method) }) } })
    return
  }
  try {
    const params =
      message.params && typeof message.params === 'object'
        ? (message.params as Record<string, unknown>)
        : {}
    reply({ result: (await handler(params)) ?? null })
  } catch (err) {
    if (!(err instanceof RemoteError)) console.error('server: handler failed', message.method, err)
    reply({ error: { code: -32000, message: err instanceof Error ? err.message : String(err) } })
  }
}

/** Mindex works without the API, so failing to listen is logged, not fatal. */
export function startServer(handlers: Record<string, RemoteHandler>): void {
  try {
    mkdirSync(sharedDir(), { recursive: true })
    const path = socketPath()
    // This process holds the single-instance lock, so a socket file left on
    // disk can only be stale.
    if (process.platform !== 'win32' && existsSync(path)) unlinkSync(path)

    server = createServer((socket) => {
      clients.add(socket)
      onClientsChanged(clients.size)
      socket.setEncoding('utf8')

      let buffer = ''
      socket.on('data', (chunk: string) => {
        buffer += chunk
        let newline: number
        while ((newline = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, newline).trim()
          buffer = buffer.slice(newline + 1)
          if (line) void handleLine(socket, line, handlers)
        }
      })
      socket.on('error', () => {})
      socket.on('close', () => {
        clients.delete(socket)
        onClientsChanged(clients.size)
      })
    })
    server.on('error', (err) => console.error('server: local API error', err))
    server.listen(path, () => {
      if (process.platform !== 'win32') chmodSync(path, 0o600)
      writeFileSync(
        join(sharedDir(), 'mindex.json'),
        JSON.stringify({ protocol: PROTOCOL_VERSION, socket: path, exec: launchCommand() }, null, 2)
      )
    })
  } catch (err) {
    console.error('server: local API unavailable', err)
    server = null
  }
}

export function stopServer(): void {
  for (const client of clients) client.destroy()
  server?.close()
  server = null
  // mindex.json stays: it is how a client finds out how to start mindex.
  if (process.platform !== 'win32') {
    try {
      unlinkSync(socketPath())
    } catch {
      // Already gone.
    }
  }
}
