import { app, BrowserWindow, Menu, nativeImage, nativeTheme, net, protocol, shell, Tray } from 'electron'
import { join } from 'path'
import { pathToFileURL } from 'url'
import icon from '../../resources/icon.png?asset'
import { allowDraftMedia, allowedMedia, registerIpc } from './ipc'
import { hasActiveWork, hasScheduled, setEmitter, startScheduler, stopScheduler } from './publisher'
import { data, flushStore, initStore } from './store'
import { syncAll } from './sync'
import { setUpdateEmitter, startUpdateChecks } from './updater'

protocol.registerSchemesAsPrivileged([
  { scheme: 'mp-media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
])

let win: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => showWindow())
}

function showWindow(): void {
  if (!win) return createWindow()
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function createWindow(): void {
  const mac = process.platform === 'darwin'
  win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 1000,
    minHeight: 640,
    show: false,
    title: 'MultiPost',
    icon,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0d0e14' : '#f6f7fb',
    titleBarStyle: mac ? 'hiddenInset' : 'default',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  win.once('ready-to-show', () => win?.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('http://localhost') && !url.startsWith('file://')) e.preventDefault()
  })
  win.on('close', (e) => {
    if (quitting) return
    if (data().settings.trayOnClose && (hasScheduled() || hasActiveWork())) {
      e.preventDefault()
      win?.hide()
    }
  })
  win.on('closed', () => (win = null))

  if (process.env['ELECTRON_RENDERER_URL']) void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

function createTray(): void {
  const img = nativeImage.createFromPath(icon).resize({ width: 18, height: 18 })
  tray = new Tray(img)
  tray.setToolTip('MultiPost')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open MultiPost', click: showWindow },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          quitting = true
          app.quit()
        }
      }
    ])
  )
  tray.on('click', showWindow)
}

app.whenReady().then(() => {
  initStore()
  allowDraftMedia()
  nativeTheme.themeSource = data().settings.theme

  protocol.handle('mp-media', (req) => {
    const url = new URL(req.url)
    const path = decodeURIComponent(url.pathname.slice(1))
    if (!allowedMedia.has(path)) return new Response('Forbidden', { status: 403 })
    return net.fetch(pathToFileURL(path).toString(), { headers: req.headers, bypassCustomProtocolHandlers: true })
  })

  registerIpc()
  setEmitter((job) => {
    if (win && !win.isDestroyed()) win.webContents.send('job:update', job)
  })
  setUpdateEmitter((s) => {
    if (win && !win.isDestroyed()) win.webContents.send('update:state', s)
  })
  createWindow()
  createTray()
  startUpdateChecks()
  startScheduler()
  // Warm the analytics cache in the background. Failures are surfaced on the Analytics page.
  void syncAll(false).catch(() => undefined)

  app.on('activate', showWindow)
})

app.on('before-quit', () => {
  quitting = true
  stopScheduler()
  try {
    flushStore()
  } catch {
    /* nothing useful to do while quitting */
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
