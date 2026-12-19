import { PLATFORMS } from './platforms'
import type { Account, MediaItem, PlatformId, PostDraft, Privacy } from './types'

export interface ResolvedPost {
  caption: string
  title: string
  hashtags: string[]
  /** caption + hashtags, trimmed to platform limits by the caller if needed. */
  fullText: string
  firstComment: string
  privacy: Privacy
  media: MediaItem[]
  extra: Record<string, string>
}

export function parseHashtags(input: string): string[] {
  return Array.from(
    new Set(
      input
        .split(/[\s,]+/)
        .map((t) => t.trim().replace(/^#+/, ''))
        .filter(Boolean)
        .map((t) => '#' + t.replace(/[^\p{L}\p{N}_]/gu, ''))
        .filter((t) => t.length > 1)
    )
  )
}

export function resolvePost(draft: PostDraft, account: Pick<Account, 'id' | 'platform'>): ResolvedPost {
  const o = draft.overrides[account.id] ?? {}
  const caption = (o.caption ?? draft.caption).trim()
  const hashtags = parseHashtags(o.hashtags ?? draft.hashtags)
  const fullText = [caption, hashtags.join(' ')].filter(Boolean).join('\n\n')
  const info = PLATFORMS[account.platform]
  const title = (o.title ?? draft.title ?? '').trim()
  const privacy = o.privacy ?? draft.privacy
  return {
    caption,
    title: info.hasTitle ? title : '',
    hashtags,
    fullText,
    firstComment: (o.firstComment ?? draft.firstComment).trim(),
    privacy: info.privacyOptions.includes(privacy) ? privacy : 'public',
    media: draft.media,
    extra: o.extra ?? {}
  }
}

export interface Issue {
  level: 'error' | 'warn'
  message: string
}

export function validatePost(draft: PostDraft, account: Pick<Account, 'id' | 'platform'>): Issue[] {
  const info = PLATFORMS[account.platform]
  const r = resolvePost(draft, account)
  const issues: Issue[] = []
  const videos = r.media.filter((m) => m.kind === 'video')
  const images = r.media.filter((m) => m.kind === 'image')

  if (r.media.length === 0) {
    if (!info.text) issues.push({ level: 'error', message: `${info.name} needs a video${info.image ? ' or image' : ''}.` })
    else if (!r.fullText) issues.push({ level: 'error', message: 'Add some text or media.' })
  }
  if (videos.length > 1) issues.push({ level: 'error', message: 'Only one video per post is supported.' })
  if (videos.length && images.length) issues.push({ level: 'error', message: 'Cannot mix video and images.' })
  if (videos.length && !info.video) issues.push({ level: 'error', message: `${info.name} does not support video posts here.` })
  if (images.length && !info.image) issues.push({ level: 'error', message: `${info.name} does not support image posts here.` })
  if (images.length > info.maxImages && info.image)
    issues.push({ level: 'error', message: `Max ${info.maxImages} image${info.maxImages > 1 ? 's' : ''} on ${info.name}.` })

  for (const v of videos) {
    if (v.durationSec && v.durationSec > info.maxVideoSeconds)
      issues.push({ level: 'error', message: `Video is ${fmtDur(v.durationSec)}, max is ${fmtDur(info.maxVideoSeconds)}.` })
    if (v.durationSec && info.minVideoSeconds && v.durationSec < info.minVideoSeconds)
      issues.push({ level: 'error', message: `Video must be at least ${info.minVideoSeconds}s.` })
    if (v.size > info.maxVideoMB * 1024 * 1024)
      issues.push({ level: 'error', message: `Video is larger than ${info.maxVideoMB} MB.` })
  }
  if (account.platform === 'bluesky') {
    for (const i of images)
      if (i.size > 976 * 1024) issues.push({ level: 'error', message: 'Bluesky images must be under 976 KB.' })
  }
  if (account.platform === 'x') {
    for (const i of images) if (i.size > 5 * 1024 * 1024) issues.push({ level: 'error', message: 'X images must be under 5 MB.' })
  }

  const len = [...r.fullText].length
  if (len > info.maxCaption)
    issues.push({ level: 'error', message: `Text is ${len} characters, ${info.name} allows ${info.maxCaption}.` })
  if (info.hasTitle && info.maxTitle && [...r.title].length > info.maxTitle)
    issues.push({ level: 'error', message: `Title is over ${info.maxTitle} characters.` })
  if (account.platform === 'youtube' && !r.title) issues.push({ level: 'error', message: 'YouTube needs a title.' })
  if (info.mediaNeedsPublicUrl && r.media.length && !r.extra.mediaUrl)
    issues.push({ level: 'error', message: `${info.name} needs a public URL for the media. Paste one in this tab.` })
  if (account.platform === 'tiktok' && r.privacy === 'public')
    issues.push({ level: 'warn', message: 'Unaudited TikTok apps are forced to private posts.' })
  if (account.platform === 'instagram' && videos[0]?.width && videos[0].height) {
    const ratio = videos[0].width / videos[0].height
    if (ratio > 1) issues.push({ level: 'warn', message: 'Instagram Reels work best in vertical (9:16).' })
  }
  if (account.platform === 'tiktok' && videos[0]?.width && videos[0].height && videos[0].width > videos[0].height)
    issues.push({ level: 'warn', message: 'TikTok works best in vertical (9:16).' })
  return issues
}

export function fmtDur(sec: number): string {
  const s = Math.round(sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  return h ? `${h}h ${m}m` : m ? `${m}m ${r}s` : `${r}s`
}

export function platformOf(id: string): PlatformId {
  return id.split(':')[0] as PlatformId
}
