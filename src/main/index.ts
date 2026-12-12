import { t, useSystemLanguage } from './i18n'
import { app, BrowserWindow, Menu, protocol, net } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import { initDb } from './db'
import { remoteHandlers, setUnlockHandler } from './remote'
import { clientCount, setClientsChangedCallback, startServer, stopServer } from './server'
import { registerIpcHandlers } from './ipc'
import {
  broadcastHiddenContentState,
  getHiddenContentEnabled,
  getHiddenContentVisible,
  requestShowHiddenContent,
  setHiddenContentVisible,
  setMenuRebuildCallback
} from './hiddenContent'
import { pathToFileURL } from 'url'

function buildMenu(): void {
  const isMac = process.platform === 'darwin'
  const hiddenEnabled = getHiddenContentEnabled()

  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const, label: t('menu.about', { name: app.name }) },
              { type: 'separator' as const },
              { role: 'quit' as const, label: t('menu.quitApp', { name: app.name }) }
            ]
          }
        ]
      : []),
    {
      label: t('menu.file'),
      submenu: [
        {
          label: t('menu.addLibrary'),
          accelerator: 'CmdOrCtrl+L',
          click: (): void => {
            const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
            if (win) win.webContents.send('navigate-add-library')
          }
        },
        { type: 'separator' },
        isMac
          ? { role: 'close', label: t('menu.closeWindow') }
          : { role: 'quit', label: t(process.platform === 'win32' ? 'menu.exit' : 'menu.quit') }
      ]
    },
    // Only macOS needs an Edit menu: there, copy and paste shortcuts in text
    // fields work through its menu items. Elsewhere they work without it.
    ...(isMac
      ? [
          {
            label: t('menu.edit'),
            submenu: [
              { role: 'undo' as const, label: t('menu.undo') },
              { role: 'redo' as const, label: t('menu.redo') },
              { type: 'separator' as const },
              { role: 'cut' as const, label: t('menu.cut') },
              { role: 'copy' as const, label: t('menu.copy') },
              { role: 'paste' as const, label: t('menu.paste') },
              { role: 'selectAll' as const, label: t('menu.selectAll') }
            ]
          }
        ]
      : []),
    {
      id: 'view',
      label: t('menu.view'),
      submenu: [
        { role: 'reload', label: t('menu.reload') },
        { role: 'forceReload', label: t('menu.forceReload') },
        { type: 'separator' },
        { role: 'resetZoom', label: t('menu.resetZoom') },
        { role: 'zoomIn', label: t('menu.zoomIn') },
        { role: 'zoomOut', label: t('menu.zoomOut') },
        { type: 'separator' },
        { role: 'togglefullscreen', label: t('menu.toggleFullScreen') }
      ]
    },
    {
      label: t('menu.preferences'),
      submenu: [
        {
          label: t('menu.settings'),
          click: (): void => {
            const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
            if (win) {
              win.webContents.send('navigate-settings')
            }
          }
        },
        ...(hiddenEnabled
          ? [
              { type: 'separator' as const },
              {
                label: t('menu.toggleHidden'),
                type: 'checkbox' as const,
                checked: getHiddenContentVisible(),
                click: (menuItem: Electron.MenuItem): void => {
                  if (menuItem.checked) {
                    requestShowHiddenContent()
                  } else {
                    setHiddenContentVisible(false)
                    broadcastHiddenContentState()
                  }
                }
              }
            ]
          : [])
      ]
    }
  ]

  if (is.dev) {
    const viewMenu = template.find((item) => item.id === 'view')
    if (viewMenu && Array.isArray(viewMenu.submenu)) {
      viewMenu.submenu.push({ type: 'separator' }, { role: 'toggleDevTools' })
    }
  }

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function createWindow(): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    title: t('app.name'),
    icon: join(__dirname, '../../resources/icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return mainWindow
}

// --- Running in the background -------------------------------------------------
// The reader (minlay) starts mindex with --background when it needs the local
// API and mindex is not running. That gives a mindex with no window, which
// stays only as long as something is using it.

const startedInBackground = process.argv.includes('--background')

/** How long a background start waits for its client before giving up. */
const BACKGROUND_GRACE_MS = 30_000

/** Quits once nothing needs the app: no window open and no API client connected. */
function quitIfIdle(): void {
  if (process.platform === 'darwin') return
  if (BrowserWindow.getAllWindows().length === 0 && clientCount() === 0) app.quit()
}

function showMainWindow(): BrowserWindow {
  const existing = BrowserWindow.getAllWindows()[0]
  if (!existing) return createWindow()
  if (existing.isMinimized()) existing.restore()
  existing.show()
  existing.focus()
  return existing
}

/**
 * Brings mindex forward and asks to reveal hidden content, which prompts for
 * the PIN when one is set. Used when the reader hits something locked.
 */
async function promptUnlock(): Promise<void> {
  const window = showMainWindow()
  if (window.webContents.isLoading()) {
    await new Promise<void>((resolve) => window.webContents.once('did-finish-load', () => resolve()))
    // Give the page a moment to mount the listener for the PIN prompt.
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
  requestShowHiddenContent()
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'local-file', privileges: { bypassCSP: true, stream: true, supportFetchAPI: true } }
])

// One mindex at a time: it owns the database and the API socket.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    // A background start of an already-running mindex has nothing to do.
    if (!argv.includes('--background')) showMainWindow()
  })

  app.whenReady().then(() => {
    useSystemLanguage()
    protocol.handle('local-file', (request) => {
      const url = new URL(request.url)
      const filePath = decodeURIComponent(url.pathname)
      // On Windows, pathname starts with /C:/... — strip the leading slash
      const normalizedPath = process.platform === 'win32' ? filePath.replace(/^\//, '') : filePath
      return net.fetch(pathToFileURL(normalizedPath).toString())
    })

    initDb()
    registerIpcHandlers()
    buildMenu()
    setMenuRebuildCallback(buildMenu)

    setUnlockHandler(promptUnlock)
    setClientsChangedCallback(quitIfIdle)
    startServer(remoteHandlers)

    if (startedInBackground) setTimeout(quitIfIdle, BACKGROUND_GRACE_MS)
    else createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('will-quit', stopServer)

  // Closing the window leaves mindex running while the reader still uses it.
  app.on('window-all-closed', quitIfIdle)
}
