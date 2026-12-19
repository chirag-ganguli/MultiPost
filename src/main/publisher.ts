import { Notification } from 'electron'
import { promises as fs } from 'fs'
import { PLATFORMS } from '@shared/platforms'
import { resolvePost, validatePost } from '@shared/resolve'
import type { Account, PostDraft, PostJob, TargetState } from '@shared/types'
import { freshTokens, getAccount } from './accounts'
import { providers } from './providers'
import { getCreds } from './credentials'
import { ReconnectError, RetryableError } from './providers/types'
import { sleep } from './providers/util'
import { data, save, uid } from './store'

const controllers = new Map<string, AbortController>()
const lastEmit = new Map<string, number>()
const MAX_ATTEMPTS = 3
let emitter: ((job: PostJob) => void) | null = null
let ticker: NodeJS.Timeout | null = null

export function setEmitter(fn: (job: PostJob) => void): void {
  emitter = fn
}

function emit(job: PostJob, throttle = false): void {
  if (throttle) {
    const now = Date.now()
    if (now - (lastEmit.get(job.id) ?? 0) < 250) return
    lastEmit.set(job.id, now)
  }
  emitter?.(job)
  save()
}

export function listJobs(): PostJob[] {
  return data().jobs
}

export function createJob(input: PostDraft): PostJob {
  const draft: PostDraft = { ...input, id: uid('d_'), updatedAt: Date.now() }
  if (!draft.targets.length) throw new Error('Pick at least one account to post to.')
  const problems: string[] = []
  const targets: Record<string, TargetState> = {}
  const scheduled = !!draft.scheduledAt && draft.scheduledAt > Date.now() + 10_000

  for (const id of draft.targets) {
    const acc = getAccount(id)
    if (!acc) {
      problems.push('A selected account no longer exists.')
      continue
    }
    for (const issue of validatePost(draft, acc))
      if (issue.level === 'error') problems.push(`${PLATFORMS[acc.platform].name} (${acc.name}): ${issue.message}`)
    targets[id] = {
      accountId: id,
      platform: acc.platform,
      status: scheduled ? 'scheduled' : 'queued',
      progress: 0,
      attempts: 0
    }
  }
  if (problems.length) throw new Error(problems.join('\n'))

  const job: PostJob = {
    id: uid('j_'),
    draft,
    status: scheduled ? 'scheduled' : 'running',
    targets,
    createdAt: Date.now(),
    scheduledAt: scheduled ? draft.scheduledAt : undefined
  }
  data().jobs.unshift(job)
  if (data().jobs.length > 500) data().jobs.length = 500
  emit(job)
  if (!scheduled) void runJob(job)
  return job
}

function finalize(job: PostJob): void {
  const states = Object.values(job.targets)
  const ok = states.filter((t) => t.status === 'published').length
  const canceled = states.filter((t) => t.status === 'canceled').length
  const failed = states.filter((t) => t.status === 'failed').length
  if (canceled === states.length) job.status = 'canceled'
  else if (ok === states.length) job.status = 'done'
  else if (ok > 0) job.status = 'partial'
  else job.status = failed ? 'failed' : 'canceled'
  job.finishedAt = Date.now()
  emit(job)
  if (data().settings.notifications && Notification.isSupported()) {
    const title = job.status === 'done' ? 'Posted everywhere' : job.status === 'partial' ? 'Posted to some platforms' : job.status === 'failed' ? 'Posting failed' : 'Posting canceled'
    new Notification({ title: `MultiPost: ${title}`, body: `${ok} of ${states.length} accounts published.` }).show()
  }
}

async function runJob(job: PostJob): Promise<void> {
  const ctrl = new AbortController()
  controllers.set(job.id, ctrl)
  job.status = 'running'
  job.finishedAt = undefined
  const pending = Object.values(job.targets).filter((t) => t.status === 'scheduled' || t.status === 'queued')
  for (const t of pending) t.status = 'queued'
  emit(job)
  try {
    await Promise.all(pending.map((t) => runTarget(job, t, ctrl.signal)))
  } finally {
    controllers.delete(job.id)
    lastEmit.delete(job.id)
    finalize(job)
  }
}

async function runTarget(job: PostJob, t: TargetState, signal: AbortSignal): Promise<void> {
  const account = getAccount(t.accountId)
  if (!account) {
    t.status = 'failed'
    t.error = 'This account was removed.'
    emit(job)
    return
  }
  while (t.attempts < MAX_ATTEMPTS) {
    t.attempts++
    t.status = 'uploading'
    t.progress = 0
    t.error = undefined
    t.message = t.attempts > 1 ? `Retry ${t.attempts - 1} of ${MAX_ATTEMPTS - 1}` : undefined
    emit(job)
    try {
      for (const m of job.draft.media) await fs.access(m.path).catch(() => {
        throw new Error(`File not found: ${m.name}. Was it moved or deleted?`)
      })
      const result = await realPublish(job, account, t, signal)
      t.status = 'published'
      t.progress = 100
      t.remoteId = result.id
      t.url = result.url
      t.message = undefined
      const cache = data().postsCache[account.id]
      if (cache) cache.fetchedAt = 0 // refresh from the platform next time
      emit(job)
      return
    } catch (e) {
      const err = e as Error
      if (err.name === 'AbortError' || signal.aborted) {
        t.status = 'canceled'
        t.message = undefined
        emit(job)
        return
      }
      const retry = err instanceof RetryableError && t.attempts < MAX_ATTEMPTS
      if (retry) {
        t.message = `${err.message}. Retrying shortly`
        emit(job)
        try {
          await sleep(5000 * 3 ** (t.attempts - 1), signal)
        } catch {
          t.status = 'canceled'
          emit(job)
          return
        }
        continue
      }
      t.status = 'failed'
      t.error = err instanceof ReconnectError ? err.message : err.message || 'Unknown error'
      t.message = undefined
      emit(job)
      return
    }
  }
}

async function realPublish(job: PostJob, account: Account, t: TargetState, signal: AbortSignal) {
  const tokens = await freshTokens(account)
  const post = resolvePost(job.draft, account)
  return providers[account.platform].publish({
    account,
    tokens,
    creds: getCreds(account.platform),
    post,
    signal,
    autoShorts: data().settings.autoShorts,
    report: (progress, message, phase) => {
      t.progress = progress
      if (phase) t.status = phase
      if (message) t.message = message
      emit(job, true)
    }
  })
}

export function cancelJob(id: string): PostJob | undefined {
  const job = data().jobs.find((j) => j.id === id)
  if (!job) return undefined
  const ctrl = controllers.get(id)
  if (ctrl) {
    ctrl.abort()
    return job
  }
  if (job.status === 'scheduled') {
    for (const t of Object.values(job.targets)) t.status = 'canceled'
    finalizeSilently(job)
  }
  return job
}

function finalizeSilently(job: PostJob): void {
  job.status = 'canceled'
  job.finishedAt = Date.now()
  emit(job)
}

export function retryJob(id: string, accountId?: string): PostJob | undefined {
  const job = data().jobs.find((j) => j.id === id)
  if (!job || controllers.has(id)) return job
  let any = false
  for (const t of Object.values(job.targets)) {
    if ((t.status === 'failed' || t.status === 'canceled') && (!accountId || t.accountId === accountId)) {
      t.status = 'queued'
      t.attempts = 0
      t.progress = 0
      t.error = undefined
      any = true
    }
  }
  if (any) void runJob(job)
  return job
}

export function rescheduleJob(id: string, at: number | null): PostJob | undefined {
  const job = data().jobs.find((j) => j.id === id)
  if (!job || job.status !== 'scheduled') return job
  if (at === null || at <= Date.now() + 10_000) {
    void runJob(job)
  } else {
    job.scheduledAt = at
    job.draft.scheduledAt = at
    emit(job)
  }
  return job
}

export function deleteJob(id: string): void {
  cancelJob(id)
  data().jobs = data().jobs.filter((j) => j.id !== id)
  save()
}

export function startScheduler(): void {
  const tick = (): void => {
    const now = Date.now()
    for (const j of data().jobs) {
      if (j.status === 'scheduled' && j.scheduledAt && j.scheduledAt <= now && !controllers.has(j.id)) void runJob(j)
    }
  }
  tick()
  ticker = setInterval(tick, 15_000)
}

export function stopScheduler(): void {
  if (ticker) clearInterval(ticker)
  for (const c of controllers.values()) c.abort()
}

export const hasActiveWork = (): boolean => controllers.size > 0
export const hasScheduled = (): boolean => data().jobs.some((j) => j.status === 'scheduled')
