import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Api } from '@shared/api'
import type { PostJob, UpdateState } from '@shared/types'

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const r = (await ipcRenderer.invoke(channel, ...args)) as { ok: boolean; data?: T; error?: string }
  if (!r.ok) throw new Error(r.error ?? 'Something went wrong.')
  return r.data as T
}

const api: Api = {
  os: process.platform,
  accounts: {
    list: () => call('accounts:list'),
    connect: (platform, fields) => call('accounts:connect', platform, fields),
    cancelConnect: () => call('accounts:cancelConnect'),
    remove: (id) => call('accounts:remove', id)
  },
  updates: {
    state: () => call('updates:state'),
    check: () => call('updates:check'),
    install: () => call('updates:install'),
    restart: () => call('updates:restart'),
    onState: (cb) => {
      const fn = (_: unknown, s: UpdateState): void => cb(s)
      ipcRenderer.on('update:state', fn)
      return () => ipcRenderer.removeListener('update:state', fn)
    }
  },
  platforms: { status: () => call('platforms:status') },
  settings: {
    get: () => call('settings:get'),
    set: (patch) => call('settings:set', patch)
  },
  media: {
    pick: () => call('media:pick'),
    register: (paths) => call('media:register', paths),
    pathForFile: (file) => webUtils.getPathForFile(file),
    url: (path) => `mp-media://local/${encodeURIComponent(path)}`
  },
  jobs: {
    list: () => call('jobs:list'),
    create: (draft) => call('jobs:create', draft),
    cancel: (id) => call('jobs:cancel', id),
    retry: (id, accountId) => call('jobs:retry', id, accountId),
    reschedule: (id, at) => call('jobs:reschedule', id, at),
    remove: (id) => call('jobs:remove', id)
  },
  drafts: {
    list: () => call('drafts:list'),
    save: (draft) => call('drafts:save', draft),
    remove: (id) => call('drafts:remove', id)
  },
  content: { list: (refresh) => call('content:list', refresh) },
  analytics: {
    get: (days, refresh) => call('analytics:get', days, refresh),
    exportCsv: () => call('analytics:exportCsv')
  },
  open: (url) => call('open', url),
  onJob: (cb) => {
    const fn = (_: unknown, job: PostJob): void => cb(job)
    ipcRenderer.on('job:update', fn)
    return () => ipcRenderer.removeListener('job:update', fn)
  }
}

contextBridge.exposeInMainWorld('api', api)
