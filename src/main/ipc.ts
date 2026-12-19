import { app, dialog, ipcMain, nativeTheme, shell } from 'electron'
import { promises as fs } from 'fs'
import { basename, extname } from 'path'
import type { MediaItem, PostDraft, Settings } from '@shared/types'
import { connectAccount, getAccount, listAccounts, removeAccount } from './accounts'
import { computeAnalytics, postsToCsv } from './analytics'
import { credentialStatus, saveUserCreds } from './credentials'
import { cancelOAuth } from './oauth'
import { cancelJob, createJob, deleteJob, listJobs, rescheduleJob, retryJob } from './publisher'
import { mimeFor } from './providers/util'
import { data, save } from './store'
import { allPosts, syncAll } from './sync'
import { applyUpdate, checkForUpdate, getUpdateState, installUpdate } from './updater'

const VIDEO = new Set(['.mp4', '.mov', '.m4v', '.webm', '.avi', '.mkv'])
const IMAGE = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp'])

/** Only files the user picked or dropped may be served to the renderer. */
export const allowedMedia = new Set<string>()

async function registerPaths(paths: string[]): Promise<MediaItem[]> {
  const out: MediaItem[] = []
  for (const p of paths) {
    const ext = extname(p).toLowerCase()
    const kind = VIDEO.has(ext) ? 'video' : IMAGE.has(ext) ? 'image' : null
    if (!kind) continue
    try {
      const st = await fs.stat(p)
      if (!st.isFile()) continue
      allowedMedia.add(p)
      out.push({ path: p, name: basename(p), size: st.size, kind, mime: mimeFor(p) })
    } catch {
      /* unreadable file, skip */
    }
  }
  return out
}

// Draft media paths come back from the renderer after a restart, so re-allow them.
export function allowDraftMedia(): void {
  for (const d of data().drafts) for (const m of d.media) allowedMedia.add(m.path)
  for (const j of data().jobs) for (const m of j.draft.media) allowedMedia.add(m.path)
}

type Handler = (...args: any[]) => unknown | Promise<unknown>

function handle(channel: string, fn: Handler): void {
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      return { ok: true, data: await fn(...args) }
    } catch (e) {
      return { ok: false, error: (e as Error).message || String(e) }
    }
  })
}

export function registerIpc(): void {
  handle('accounts:list', () => listAccounts())
  handle('accounts:connect', (platform, fields) => connectAccount(platform, fields))
  handle('accounts:cancelConnect', () => cancelOAuth())
  handle('accounts:remove', (id) => removeAccount(id))

  handle('updates:state', () => getUpdateState())
  handle('updates:check', () => checkForUpdate())
  handle('updates:install', () => installUpdate())
  handle('updates:restart', () => applyUpdate())
  handle('platforms:status', () => credentialStatus())
  handle('settings:get', () => data().settings)
  handle('settings:set', (patch: Partial<Settings>) => {
    const s = data().settings
    const { credentials, ...rest } = patch
    if (credentials) saveUserCreds(credentials)
    Object.assign(s, rest)
    if (patch.theme) nativeTheme.themeSource = patch.theme
    if (patch.openAtLogin !== undefined && app.isPackaged) app.setLoginItemSettings({ openAtLogin: patch.openAtLogin })
    if (patch.oauthPort !== undefined && (!Number.isInteger(patch.oauthPort) || patch.oauthPort < 1024 || patch.oauthPort > 65535))
      throw new Error('Port must be between 1024 and 65535.')
    save()
    return s
  })

  handle('media:pick', async () => {
    const r = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Videos and images', extensions: [...VIDEO, ...IMAGE].map((e) => e.slice(1)) }
      ]
    })
    return r.canceled ? [] : registerPaths(r.filePaths)
  })
  handle('media:register', (paths: string[]) => registerPaths(paths))

  handle('jobs:list', () => listJobs())
  handle('jobs:create', (draft: PostDraft) => createJob(draft))
  handle('jobs:cancel', (id) => void cancelJob(id))
  handle('jobs:retry', (id, accountId) => void retryJob(id, accountId))
  handle('jobs:reschedule', (id, at) => void rescheduleJob(id, at))
  handle('jobs:remove', (id) => deleteJob(id))

  handle('drafts:list', () => data().drafts)
  handle('drafts:save', (draft: PostDraft) => {
    const d = data()
    const next = { ...draft, updatedAt: Date.now() }
    const i = d.drafts.findIndex((x) => x.id === draft.id)
    if (i >= 0) d.drafts[i] = next
    else d.drafts.unshift(next)
    save()
    return next
  })
  handle('drafts:remove', (id) => {
    data().drafts = data().drafts.filter((d) => d.id !== id)
    save()
  })

  handle('content:list', async (refresh?: boolean) => {
    const errors = await syncAll(!!refresh)
    return { posts: allPosts(), errors }
  })

  handle('analytics:get', async (days: number, refresh?: boolean) => {
    const errors = await syncAll(!!refresh)
    return computeAnalytics(Math.min(Math.max(Math.round(days) || 30, 1), 365), errors)
  })
  handle('analytics:exportCsv', async () => {
    const r = await dialog.showSaveDialog({
      defaultPath: `multipost-analytics-${new Date().toISOString().slice(0, 10)}.csv`,
      filters: [{ name: 'CSV', extensions: ['csv'] }]
    })
    if (r.canceled || !r.filePath) return null
    const names = Object.fromEntries(listAccounts().map((a) => [a.id, `${a.name} (${a.handle})`]))
    await fs.writeFile(r.filePath, '\ufeff' + postsToCsv(allPosts(), names), 'utf8')
    return r.filePath
  })

  handle('open', (url: string) => {
    if (!/^https?:\/\//i.test(url)) throw new Error('Only web links can be opened.')
    return shell.openExternal(url)
  })
}

export { getAccount }
