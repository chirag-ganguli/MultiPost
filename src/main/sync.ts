import type { Account, RemotePost } from '@shared/types'
import { freshTokens } from './accounts'
import { providers } from './providers'
import { data, save } from './store'
import { getCreds } from './credentials'

const TTL = 15 * 60 * 1000
let lastSync = 0
export const getLastSync = (): number => lastSync

const today = (): string => new Date().toISOString().slice(0, 10)

export function snapshotFollowers(account: Account, followers: number): void {
  const d = data()
  const list = (d.snapshots[account.id] ??= [])
  const last = list[list.length - 1]
  if (last?.date === today()) last.followers = followers
  else list.push({ date: today(), followers })
  if (list.length > 800) list.splice(0, list.length - 800)
}

/** Refreshes posts + followers for one account. Throws on failure so the caller can surface it. */
export async function syncAccount(account: Account, force = false): Promise<RemotePost[]> {
  const d = data()
  const cache = d.postsCache[account.id]
  if (!force && cache && Date.now() - cache.fetchedAt < TTL) return cache.posts
  const tokens = await freshTokens(account)
  const creds = getCreds(account.platform)
  const p = providers[account.platform]
  const [posts, followers] = await Promise.all([
    p.fetchPosts(account, tokens, creds),
    p.fetchFollowers(account, tokens, creds).catch(() => undefined)
  ])
  d.postsCache[account.id] = { fetchedAt: Date.now(), posts }
  if (followers !== undefined) {
    account.followers = followers
    snapshotFollowers(account, followers)
  }
  save()
  return posts
}

export async function syncAll(force = false): Promise<{ accountId: string; message: string }[]> {
  const errors: { accountId: string; message: string }[] = []
  await Promise.all(
    data().accounts.map(async (a) => {
      try {
        await syncAccount(a, force)
      } catch (e) {
        errors.push({ accountId: a.id, message: (e as Error).message })
      }
    })
  )
  lastSync = Date.now()
  return errors
}

export function allPosts(): RemotePost[] {
  const d = data()
  const ids = new Set(d.accounts.map((a) => a.id))
  return Object.entries(d.postsCache)
    .filter(([id]) => ids.has(id))
    .flatMap(([, c]) => c.posts)
    .sort((a, b) => b.publishedAt - a.publishedAt)
}
