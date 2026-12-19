import { app, safeStorage } from 'electron'
import { promises as fs, existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'fs'
import { join } from 'path'
import { DEFAULT_OAUTH_PORT } from '@shared/platforms'
import type { Account, PostDraft, PostJob, RemotePost, Settings } from '@shared/types'

export interface Tokens {
  accessToken: string
  refreshToken?: string
  /** epoch ms */
  expiresAt?: number
  extra?: Record<string, string>
}

export interface Snapshot {
  date: string
  followers: number
}

interface DB {
  accounts: Account[]
  jobs: PostJob[]
  drafts: PostDraft[]
  settings: Settings
  snapshots: Record<string, Snapshot[]>
  postsCache: Record<string, { fetchedAt: number; posts: RemotePost[] }>
}

const defaultSettings = (): Settings => ({
  theme: 'light',
  trayOnClose: true,
  openAtLogin: false,
  credentials: {},
  hashtagSets: [],
  templates: [],
  defaultTargets: [],
  autoShorts: true,
  notifications: true,
  autoCheckUpdates: true,
  oauthPort: DEFAULT_OAUTH_PORT
})

const empty = (): DB => ({
  accounts: [],
  jobs: [],
  drafts: [],
  settings: defaultSettings(),
  snapshots: {},
  postsCache: {}
})

let db: DB = empty()
let tokens: Record<string, string> = {} // accountId -> encrypted base64
let dbPath = ''
let tokenPath = ''
let saveTimer: NodeJS.Timeout | null = null

function readJson<T>(path: string, fallback: T): T {
  try {
    if (!existsSync(path)) return fallback
    return JSON.parse(readFileSync(path, 'utf8')) as T
  } catch {
    return fallback
  }
}

function atomicWrite(path: string, data: string): void {
  const tmp = path + '.tmp'
  writeFileSync(tmp, data, 'utf8')
  renameSync(tmp, path)
}

export function initStore(): void {
  const dir = app.getPath('userData')
  mkdirSync(dir, { recursive: true })
  dbPath = join(dir, 'multipost-data.json')
  tokenPath = join(dir, 'multipost-tokens.json')
  const loaded = readJson<Partial<DB>>(dbPath, {})
  db = { ...empty(), ...loaded, settings: { ...defaultSettings(), ...(loaded.settings ?? {}) } }
  tokens = readJson<Record<string, string>>(tokenPath, {})
  // Jobs that were mid-flight when the app closed cannot be resumed; mark them failed so the user can retry.
  for (const j of db.jobs) {
    if (j.status === 'running') {
      j.status = 'failed'
      for (const t of Object.values(j.targets)) {
        if (t.status === 'uploading' || t.status === 'processing' || t.status === 'queued') {
          t.status = 'failed'
          t.error = 'The app closed during upload. Retry to start again.'
        }
      }
    }
  }
}

export function flushStore(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = null
  atomicWrite(dbPath, JSON.stringify(db))
}

export function save(): void {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    fs.writeFile(dbPath + '.tmp', JSON.stringify(db), 'utf8')
      .then(() => fs.rename(dbPath + '.tmp', dbPath))
      .catch((e) => console.error('save failed', e))
  }, 250)
}

export const data = (): DB => db

export function setToken(accountId: string, t: Tokens): void {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure storage is not available on this system, refusing to save credentials in plain text.')
  }
  tokens[accountId] = safeStorage.encryptString(JSON.stringify(t)).toString('base64')
  atomicWrite(tokenPath, JSON.stringify(tokens))
}

export function getToken(accountId: string): Tokens | null {
  const enc = tokens[accountId]
  if (!enc) return null
  try {
    return JSON.parse(safeStorage.decryptString(Buffer.from(enc, 'base64'))) as Tokens
  } catch {
    return null
  }
}

export function deleteToken(accountId: string): void {
  delete tokens[accountId]
  atomicWrite(tokenPath, JSON.stringify(tokens))
}

export function uid(prefix = ''): string {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}
