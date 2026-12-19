import { app, shell } from 'electron'
import { autoUpdater } from 'electron-updater'
import { createHash } from 'crypto'
import { createWriteStream, readFileSync, promises as fs } from 'fs'
import { join } from 'path'
import { Readable } from 'stream'
import type { UpdateState } from '@shared/types'
import { hasActiveWork } from './publisher'
import { data } from './store'

interface Asset {
  name: string
  size: number
  browser_download_url: string
  digest?: string
}

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000

let state: UpdateState = { status: 'idle', currentVersion: '', mode: 'download' }
let assets: Asset[] = []
let emitter: ((s: UpdateState) => void) | null = null
let downloadedPath: string | null = null
let wired = false

export function setUpdateEmitter(fn: (s: UpdateState) => void): void {
  emitter = fn
}

function set(patch: Partial<UpdateState>): UpdateState {
  state = { ...state, ...patch, currentVersion: app.getVersion(), mode: installMode() }
  emitter?.(state)
  return state
}

export const getUpdateState = (): UpdateState => ({ ...state, currentVersion: app.getVersion(), mode: installMode() })

/** Windows installs in-app. macOS needs a signed app for that, so it downloads the installer and opens it. */
function installMode(): UpdateState['mode'] {
  return process.platform === 'win32' && app.isPackaged ? 'in-app' : 'download'
}

/** The GitHub repository comes from the "repository" field of package.json. */
function repoInfo(): { owner: string; repo: string } | null {
  // Development only: lets tests point the updater at a local fake GitHub. Ignored in packaged builds.
  if (!app.isPackaged && process.env.MULTIPOST_UPDATE_REPO) {
    const [owner, repo] = process.env.MULTIPOST_UPDATE_REPO.split('/')
    if (owner && repo) return { owner, repo }
  }
  try {
    const pkg = JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')) as { repository?: string | { url?: string } }
    const url = (typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url ?? '').trim()
    const m = /github(?:\.com)?[:/]([^/\s]+)\/([^/\s#]+?)(?:\.git)?\/?$/i.exec(url)
    if (!m || m[1].toUpperCase() === 'OWNER') return null
    return { owner: m[1], repo: m[2] }
  } catch {
    return null
  }
}

function parse(v: string): number[] {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(v.trim())
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0]
}

export function isNewer(candidate: string, current: string): boolean {
  const a = parse(candidate)
  const b = parse(current)
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}

export async function checkForUpdate(): Promise<UpdateState> {
  if (state.status === 'downloading' || state.status === 'ready' || state.status === 'checking') return getUpdateState()
  const r = repoInfo()
  if (!r) return set({ status: 'unconfigured', error: 'The update source is not configured. Set the repository in package.json.' })
  set({ status: 'checking', error: undefined })
  try {
    const api = (!app.isPackaged && process.env.MULTIPOST_UPDATE_API) || 'https://api.github.com'
    const res = await fetch(`${api}/repos/${r.owner}/${r.repo}/releases/latest`, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'MultiPost-updater', 'x-github-api-version': '2022-11-28' }
    })
    if (res.status === 404) return set({ status: 'up-to-date', checkedAt: Date.now() }) // no releases published yet
    if (!res.ok) throw new Error(res.status === 403 ? 'GitHub rate limit reached. Try again later.' : `GitHub returned ${res.status}.`)
    const rel = (await res.json()) as { tag_name: string; body?: string; html_url: string; assets?: Asset[] }
    assets = rel.assets ?? []
    if (isNewer(rel.tag_name, app.getVersion())) {
      return set({
        status: 'available',
        version: rel.tag_name.replace(/^v/, ''),
        notes: (rel.body ?? '').slice(0, 4000),
        url: rel.html_url,
        checkedAt: Date.now()
      })
    }
    return set({ status: 'up-to-date', version: undefined, checkedAt: Date.now() })
  } catch (e) {
    return set({ status: 'error', error: `Could not check for updates. ${(e as Error).message}`, checkedAt: Date.now() })
  }
}

function wireAutoUpdater(): void {
  if (wired) return
  wired = true
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.allowPrerelease = false
  autoUpdater.on('download-progress', (p) => set({ status: 'downloading', percent: Math.round(p.percent) }))
  autoUpdater.on('update-downloaded', () => set({ status: 'ready', percent: 100 }))
  autoUpdater.on('error', (e) => set({ status: 'error', error: `Update failed. ${e?.message ?? e}` }))
}

/** Starts the download. Windows: through electron-updater. Otherwise: saves the installer into Downloads. */
export async function installUpdate(): Promise<UpdateState> {
  if (state.status !== 'available') return getUpdateState()
  const r = repoInfo()
  if (!r) return getUpdateState()
  try {
    set({ status: 'downloading', percent: 0, error: undefined })
    if (installMode() === 'in-app') {
      wireAutoUpdater()
      autoUpdater.setFeedURL({ provider: 'github', owner: r.owner, repo: r.repo })
      const found = await autoUpdater.checkForUpdates()
      if (!found?.isUpdateAvailable) throw new Error('This release has no update files. Download the installer from the release page instead.')
      await autoUpdater.downloadUpdate()
    } else {
      await downloadInstaller()
    }
  } catch (e) {
    set({ status: 'error', error: (e as Error).message })
  }
  return getUpdateState()
}

async function downloadInstaller(): Promise<void> {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
  const asset =
    process.platform === 'darwin'
      ? assets.find((a) => a.name.endsWith('.dmg') && a.name.includes(arch))
      : assets.find((a) => a.name.endsWith('.exe') && !a.name.endsWith('.blockmap'))
  if (!asset) throw new Error('No installer for this system was found in the release.')
  const res = await fetch(asset.browser_download_url, { headers: { 'user-agent': 'MultiPost-updater' } })
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}).`)
  const file = join(app.getPath('downloads'), asset.name)
  const hash = createHash('sha256')
  let got = 0
  let shown = -1
  const body = Readable.fromWeb(res.body as never)
  body.on('data', (chunk: Buffer) => {
    hash.update(chunk)
    got += chunk.length
    const pct = asset.size ? Math.min(99, Math.floor((got / asset.size) * 100)) : 0
    if (pct > shown) {
      shown = pct
      set({ status: 'downloading', percent: pct })
    }
  })
  await new Promise<void>((resolve, reject) => {
    const out = createWriteStream(file)
    body.pipe(out)
    out.on('finish', resolve)
    out.on('error', reject)
    body.on('error', reject)
  })
  if (asset.size && got !== asset.size) {
    await fs.rm(file, { force: true })
    throw new Error('The download was incomplete. Please try again.')
  }
  const digest = asset.digest?.startsWith('sha256:') ? asset.digest.slice(7) : undefined
  if (digest && digest !== hash.digest('hex')) {
    await fs.rm(file, { force: true })
    throw new Error('The downloaded file failed its integrity check. Please try again.')
  }
  downloadedPath = file
  set({ status: 'ready', percent: 100 })
}

/** Windows: closes the app, installs and relaunches. macOS: opens the downloaded disk image. */
export async function applyUpdate(): Promise<UpdateState> {
  if (state.status !== 'ready') return getUpdateState()
  if (installMode() === 'in-app') {
    if (hasActiveWork()) throw new Error('A post is still publishing. Wait for it to finish, then restart to update.')
    autoUpdater.quitAndInstall(true, true)
  } else if (downloadedPath) {
    const err = await shell.openPath(downloadedPath)
    if (err) throw new Error(err)
  }
  return getUpdateState()
}

export function startUpdateChecks(): void {
  set({})
  const run = (): void => {
    if (data().settings.autoCheckUpdates) void checkForUpdate()
  }
  setTimeout(run, 20_000)
  setInterval(run, CHECK_EVERY_MS)
}
