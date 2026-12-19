import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Account, PostDraft, PostJob, Settings, UpdateState } from '@shared/types'
import { emptyDraft } from './lib'

export type Page = 'compose' | 'queue' | 'content' | 'analytics' | 'accounts' | 'settings'

export interface Toast {
  id: number
  kind: 'info' | 'error' | 'success'
  text: string
}

interface Ctx {
  page: Page
  go: (p: Page) => void
  accounts: Account[]
  reloadAccounts: () => Promise<void>
  settings: Settings | null
  updateSettings: (patch: Partial<Settings>) => Promise<void>
  jobs: PostJob[]
  reloadJobs: () => Promise<void>
  draft: PostDraft
  setDraft: (d: PostDraft | ((d: PostDraft) => PostDraft)) => void
  resetDraft: () => void
  custom: boolean
  setCustom: (v: boolean) => void
  activeJobId: string | null
  setActiveJobId: (id: string | null) => void
  update: UpdateState | null
  toast: (text: string, kind?: Toast['kind']) => void
  toasts: Toast[]
  dismissToast: (id: number) => void
}

const C = createContext<Ctx>(null as unknown as Ctx)
export const useApp = (): Ctx => useContext(C)

export function AppProvider({ children }: { children: ReactNode }): JSX.Element {
  const [page, go] = useState<Page>('compose')
  const [accounts, setAccounts] = useState<Account[]>([])
  const [settings, setSettings] = useState<Settings | null>(null)
  const [jobs, setJobs] = useState<PostJob[]>([])
  const [draft, setDraft] = useState<PostDraft>(emptyDraft)
  const [custom, setCustom] = useState(false)
  const [activeJobId, setActiveJobId] = useState<string | null>(null)
  const [update, setUpdate] = useState<UpdateState | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const toastId = useRef(0)
  const defaultsApplied = useRef(false)

  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), [])
  const toast = useCallback(
    (text: string, kind: Toast['kind'] = 'info') => {
      const id = ++toastId.current
      setToasts((t) => [...t, { id, kind, text }])
      setTimeout(() => dismissToast(id), kind === 'error' ? 8000 : 4000)
    },
    [dismissToast]
  )

  const reloadAccounts = useCallback(async () => setAccounts(await window.api.accounts.list()), [])
  const reloadJobs = useCallback(async () => setJobs(await window.api.jobs.list()), [])
  const updateSettings = useCallback(async (patch: Partial<Settings>) => {
    setSettings(await window.api.settings.set(patch))
  }, [])

  useEffect(() => {
    void (async () => {
      const [a, s, j] = await Promise.all([window.api.accounts.list(), window.api.settings.get(), window.api.jobs.list()])
      setAccounts(a)
      setSettings(s)
      setJobs(j)
      if (!defaultsApplied.current) {
        defaultsApplied.current = true
        const ids = new Set(a.map((x) => x.id))
        const targets = s.defaultTargets.filter((t) => ids.has(t))
        if (targets.length) setDraft((d) => ({ ...d, targets }))
      }
    })()
    void window.api.updates.state().then(setUpdate)
    const offUpdate = window.api.updates.onState(setUpdate)
    const offJob = window.api.onJob((job) => {
      setJobs((prev) => {
        const i = prev.findIndex((p) => p.id === job.id)
        if (i === -1) return [job, ...prev]
        const next = prev.slice()
        next[i] = job
        return next
      })
    })
    return () => {
      offUpdate()
      offJob()
    }
  }, [])

  const resetDraft = useCallback(() => {
    setDraft((d) => ({ ...emptyDraft(), targets: d.targets }))
    setCustom(false)
    setActiveJobId(null)
  }, [])

  const value = useMemo<Ctx>(
    () => ({
      page, go, accounts, reloadAccounts, settings, updateSettings, jobs, reloadJobs,
      draft, setDraft, resetDraft, custom, setCustom, activeJobId, setActiveJobId, update, toast, toasts, dismissToast
    }),
    [page, accounts, reloadAccounts, settings, updateSettings, jobs, reloadJobs, draft, resetDraft, custom, activeJobId, update, toast, toasts, dismissToast]
  )
  return <C.Provider value={value}>{children}</C.Provider>
}
