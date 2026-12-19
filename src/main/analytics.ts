import type { AccountSummary, AnalyticsSummary, DayPoint, Metrics, PlatformId, RemotePost } from '@shared/types'
import { data } from './store'
import { allPosts, getLastSync } from './sync'

const engagement = (m: Metrics): number => m.likes + m.comments + m.shares + m.saves
const zero = (): Metrics => ({ views: 0, likes: 0, comments: 0, shares: 0, saves: 0 })
const add = (a: Metrics, b: Metrics): Metrics => ({
  views: a.views + b.views,
  likes: a.likes + b.likes,
  comments: a.comments + b.comments,
  shares: a.shares + b.shares,
  saves: a.saves + b.saves
})
const dayKey = (t: number): string => {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function computeAnalytics(days: number, errors: { accountId: string; message: string }[] = []): AnalyticsSummary {
  const d = data()
  const now = Date.now()
  const from = now - days * 86400_000
  const prevFrom = from - days * 86400_000
  const posts = allPosts()
  const inRange = posts.filter((p) => p.publishedAt >= from)
  const prevRange = posts.filter((p) => p.publishedAt >= prevFrom && p.publishedAt < from)

  const sum = (list: RemotePost[]): Metrics => list.reduce((m, p) => add(m, p.metrics), zero())
  const cur = sum(inRange)
  const prev = sum(prevRange)

  // Followers: latest value per account and change over the range, from daily snapshots.
  const fromKey = dayKey(from)
  const byAccount: AccountSummary[] = d.accounts.map((a) => {
    const mine = inRange.filter((p) => p.accountId === a.id)
    const m = sum(mine)
    const snaps = d.snapshots[a.id] ?? []
    const latest = a.followers ?? snaps[snaps.length - 1]?.followers ?? 0
    const baseline = snaps.find((s) => s.date >= fromKey)?.followers ?? latest
    return {
      accountId: a.id,
      platform: a.platform,
      name: a.name,
      followers: latest,
      followerDelta: latest - baseline,
      posts: mine.length,
      metrics: m,
      engagementRate: m.views ? (engagement(m) / m.views) * 100 : 0
    }
  })
  const followers = byAccount.reduce((s, a) => s + a.followers, 0)
  const followerDelta = byAccount.reduce((s, a) => s + a.followerDelta, 0)

  // Daily buckets for the chart, keyed by publish date.
  const buckets = new Map<string, DayPoint>()
  for (let i = days - 1; i >= 0; i--) {
    const k = dayKey(now - i * 86400_000)
    buckets.set(k, { date: k, posts: 0, views: 0, engagement: 0 })
  }
  for (const p of inRange) {
    const b = buckets.get(dayKey(p.publishedAt))
    if (!b) continue
    b.posts++
    b.views += p.metrics.views
    b.engagement += engagement(p.metrics)
  }

  // Follower history across all accounts, summed per day with forward-fill.
  const histDates = new Set<string>()
  for (const a of d.accounts) for (const s of d.snapshots[a.id] ?? []) if (s.date >= fromKey) histDates.add(s.date)
  const followerHistory = [...histDates].sort().map((date) => ({
    date,
    followers: d.accounts.reduce((sum2, a) => {
      const list = d.snapshots[a.id] ?? []
      let v = 0
      for (const s of list) {
        if (s.date <= date) v = s.followers
        else break
      }
      return sum2 + v
    }, 0)
  }))

  const platforms = new Map<PlatformId, { views: number; engagement: number; posts: number }>()
  for (const p of inRange) {
    const e = platforms.get(p.platform) ?? { views: 0, engagement: 0, posts: 0 }
    e.views += p.metrics.views
    e.engagement += engagement(p.metrics)
    e.posts++
    platforms.set(p.platform, e)
  }

  // Best time to post: average engagement by local weekday/hour over all known posts.
  const sumGrid = Array.from({ length: 7 }, () => new Array<number>(24).fill(0))
  const cnt = Array.from({ length: 7 }, () => new Array<number>(24).fill(0))
  for (const p of posts) {
    const dt = new Date(p.publishedAt)
    sumGrid[dt.getDay()][dt.getHours()] += engagement(p.metrics) + p.metrics.views * 0.02
    cnt[dt.getDay()][dt.getHours()]++
  }
  const heatmap = sumGrid.map((row, wd) => row.map((v, h) => (cnt[wd][h] ? v / cnt[wd][h] : 0)))
  const slots: { weekday: number; hour: number; score: number }[] = []
  heatmap.forEach((row, weekday) => row.forEach((score, hour) => score > 0 && slots.push({ weekday, hour, score })))
  slots.sort((a, b) => b.score - a.score)

  const total = engagement(cur)
  return {
    rangeDays: days,
    totals: {
      ...cur,
      posts: inRange.length,
      followers,
      followerDelta,
      engagementRate: cur.views ? (total / cur.views) * 100 : 0
    },
    previous: { ...prev, posts: prevRange.length },
    byDay: [...buckets.values()],
    byAccount: byAccount.sort((a, b) => b.metrics.views - a.metrics.views),
    byPlatform: [...platforms.entries()].map(([platform, v]) => ({ platform, ...v })).sort((a, b) => b.views - a.views),
    followerHistory,
    topPosts: [...inRange].sort((a, b) => b.metrics.views + engagement(b.metrics) * 5 - (a.metrics.views + engagement(a.metrics) * 5)).slice(0, 8),
    heatmap,
    bestSlots: slots.slice(0, 5),
    lastSync: getLastSync() || undefined,
    errors
  }
}

export function postsToCsv(posts: RemotePost[], accountNames: Record<string, string>): string {
  const esc = (v: unknown): string => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`
  const head = ['platform', 'account', 'published', 'title', 'text', 'url', 'views', 'likes', 'comments', 'shares', 'saves']
  const rows = posts.map((p) =>
    [
      p.platform,
      accountNames[p.accountId] ?? p.accountId,
      new Date(p.publishedAt).toISOString(),
      p.title ?? '',
      p.text,
      p.url,
      p.metrics.views,
      p.metrics.likes,
      p.metrics.comments,
      p.metrics.shares,
      p.metrics.saves
    ]
      .map(esc)
      .join(',')
  )
  return [head.join(','), ...rows].join('\n')
}
