import { createReadStream } from 'fs'
import { Readable } from 'stream'
import { PLATFORMS } from '@shared/platforms'
import type { Account, Credentials, RemotePost } from '@shared/types'
import { runOAuth } from '../oauth'
import type { Tokens } from '../store'
import type { ConnectedAccount, Provider } from './types'
import { RetryableError } from './types'
import { emptyMetrics, fileSize, form, http, mimeFor, num, poll, readChunk } from './util'

const V = 'v21.0'
const G = `https://graph.facebook.com/${V}`
const GV = `https://graph-video.facebook.com/${V}`
const SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'pages_manage_engagement',
  'read_insights',
  'instagram_basic',
  'instagram_content_publish',
  'instagram_manage_comments',
  'instagram_manage_insights',
  'business_management'
].join(',')

const need = (c?: Credentials): Credentials => {
  if (!c?.clientId) throw new Error('Add your Meta app ID and secret in Settings > Developer apps first.')
  return c
}

async function connectMeta(creds: Credentials | undefined, port: number): Promise<ConnectedAccount[]> {
  const c = need(creds)
  const r = await runOAuth(port, (redirect, state) =>
    `https://www.facebook.com/${V}/dialog/oauth?${form({
      client_id: c.clientId,
      redirect_uri: redirect,
      state,
      scope: SCOPES,
      response_type: 'code'
    })}`
  )
  const short = await http(`${G}/oauth/access_token?${form({
    client_id: c.clientId,
    client_secret: c.clientSecret,
    redirect_uri: r.redirectUri,
    code: r.code
  })}`)
  const long = await http(`${G}/oauth/access_token?${form({
    grant_type: 'fb_exchange_token',
    client_id: c.clientId,
    client_secret: c.clientSecret,
    fb_exchange_token: short.access_token
  })}`)
  const pages = await http(
    `${G}/me/accounts?${form({
      fields:
        'id,name,access_token,picture{url},followers_count,fan_count,username,instagram_business_account{id,username,name,profile_picture_url,followers_count}',
      limit: 100,
      access_token: long.access_token
    })}`
  )
  const out: ConnectedAccount[] = []
  for (const p of pages.data ?? []) {
    const tokens: Tokens = { accessToken: p.access_token }
    out.push({
      account: {
        id: `facebook:${p.id}`,
        platform: 'facebook',
        externalId: p.id,
        name: p.name,
        handle: p.username ?? p.name,
        avatar: p.picture?.data?.url,
        followers: num(p.followers_count ?? p.fan_count)
      },
      tokens
    })
    const ig = p.instagram_business_account
    if (ig) {
      out.push({
        account: {
          id: `instagram:${ig.id}`,
          platform: 'instagram',
          externalId: ig.id,
          name: ig.name ?? ig.username,
          handle: '@' + ig.username,
          avatar: ig.profile_picture_url,
          followers: num(ig.followers_count)
        },
        tokens
      })
    }
  }
  if (!out.length) throw new Error('No Facebook Pages were found for this login. Make sure you selected a Page when asked.')
  return out
}

const gtoken = (t: Tokens) => ({ access_token: t.accessToken })

async function graphPost<T = any>(url: string, body: Record<string, string | number | undefined>, signal?: AbortSignal): Promise<T> {
  return http<T>(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: form(body),
    signal
  })
}

async function fbMultipart<T = any>(url: string, fields: Record<string, string>, file?: { name: string; data: Blob }, signal?: AbortSignal): Promise<T> {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) fd.append(k, v)
  if (file) fd.append(file.name, file.data, 'upload')
  return http<T>(url, { method: 'POST', body: fd, signal })
}

export const facebook: Provider = {
  info: PLATFORMS.facebook,
  connect: ({ creds, port }) => connectMeta(creds, port),
  refresh: async (t) => t,

  async publish({ account, tokens, post, signal, report }) {
    const page = account.externalId
    const token = tokens.accessToken
    const video = post.media.find((m) => m.kind === 'video')
    const images = post.media.filter((m) => m.kind === 'image')
    let postId: string
    let url: string

    if (video) {
      const size = await fileSize(video.path)
      const start = await graphPost(`${GV}/${page}/videos`, { upload_phase: 'start', file_size: size, access_token: token }, signal)
      let { start_offset, end_offset } = start as { start_offset: string; end_offset: string }
      const session = start.upload_session_id as string
      while (Number(start_offset) < size) {
        const s = Number(start_offset)
        const len = Number(end_offset) - s
        const chunk = await readChunk(video.path, s, len)
        const r = await fbMultipart(
          `${GV}/${page}/videos`,
          { upload_phase: 'transfer', upload_session_id: session, start_offset: String(s), access_token: token },
          { name: 'video_file_chunk', data: new Blob([new Uint8Array(chunk)]) },
          signal
        )
        start_offset = r.start_offset
        end_offset = r.end_offset
        report(Math.min(99, Math.round((Number(start_offset) / size) * 100)))
      }
      const fin = await graphPost(
        `${GV}/${page}/videos`,
        {
          upload_phase: 'finish',
          upload_session_id: session,
          title: post.title || undefined,
          description: post.fullText,
          access_token: token
        },
        signal
      )
      if (fin.success === false) throw new Error('Facebook did not accept the video.')
      postId = start.video_id as string
      url = `https://www.facebook.com/${page}/videos/${postId}`
      report(100, 'Facebook is processing the video', 'processing')
    } else if (images.length) {
      const ids: string[] = []
      for (let i = 0; i < images.length; i++) {
        const data = await readChunk(images[i].path, 0, await fileSize(images[i].path))
        const single = images.length === 1
        const r = await fbMultipart(
          `${G}/${page}/photos`,
          { access_token: token, published: single ? 'true' : 'false', ...(single ? { caption: post.fullText } : {}) },
          { name: 'source', data: new Blob([new Uint8Array(data)], { type: mimeFor(images[i].path) }) },
          signal
        )
        ids.push(r.id)
        if (single) postId = r.post_id ?? r.id
        report(Math.round(((i + 1) / images.length) * 100))
      }
      if (images.length === 1) {
        postId = postId! ?? ids[0]
      } else {
        const body: Record<string, string> = { message: post.fullText, access_token: token }
        ids.forEach((id, i) => (body[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id })))
        const r = await graphPost(`${G}/${page}/feed`, body, signal)
        postId = r.id
      }
      url = `https://www.facebook.com/${postId!}`
    } else {
      const r = await graphPost(`${G}/${page}/feed`, { message: post.fullText, access_token: token }, signal)
      postId = r.id
      url = `https://www.facebook.com/${postId}`
    }

    if (post.firstComment) {
      try {
        await graphPost(`${G}/${postId!}/comments`, { message: post.firstComment, access_token: token }, signal)
      } catch {
        /* The post is live; a failed first comment should not fail the whole publish. */
      }
    }
    return { id: postId!, url }
  },

  async fetchFollowers(account, tokens) {
    const r = await http(`${G}/${account.externalId}?${form({ fields: 'followers_count,fan_count', ...gtoken(tokens) })}`)
    return num(r.followers_count ?? r.fan_count)
  },

  async fetchPosts(account, tokens, _c, limit = 30): Promise<RemotePost[]> {
    const r = await http(
      `${G}/${account.externalId}/posts?${form({
        fields:
          'id,message,created_time,permalink_url,full_picture,attachments{media_type},shares,reactions.summary(true).limit(0),comments.summary(true).limit(0)',
        limit,
        ...gtoken(tokens)
      })}`
    )
    const posts: RemotePost[] = await Promise.all(
      (r.data ?? []).map(async (p: any): Promise<RemotePost> => {
        let views = 0
        try {
          const ins = await http(`${G}/${p.id}/insights?${form({ metric: 'post_impressions', ...gtoken(tokens) })}`)
          views = num(ins.data?.[0]?.values?.[0]?.value)
        } catch {
          /* insights are best-effort, some post types do not expose them */
        }
        const type = String(p.attachments?.data?.[0]?.media_type ?? '')
        return {
          id: p.id,
          accountId: account.id,
          platform: 'facebook',
          text: p.message ?? '',
          url: p.permalink_url ?? `https://www.facebook.com/${p.id}`,
          thumbnail: p.full_picture,
          publishedAt: Date.parse(p.created_time),
          kind: type.includes('video') ? 'video' : type.includes('photo') ? 'image' : 'text',
          metrics: {
            ...emptyMetrics(),
            views,
            likes: num(p.reactions?.summary?.total_count),
            comments: num(p.comments?.summary?.total_count),
            shares: num(p.shares?.count)
          }
        }
      })
    )
    return posts
  }
}

export const instagram: Provider = {
  info: PLATFORMS.instagram,
  connect: ({ creds, port }) => connectMeta(creds, port),
  refresh: async (t) => t,

  async publish({ account, tokens, post, signal, report }) {
    const video = post.media.find((m) => m.kind === 'video')
    if (!video) throw new Error('Instagram needs a video (Reel).')
    const ig = account.externalId
    const token = tokens.accessToken
    const size = await fileSize(video.path)
    const container = await graphPost(
      `${G}/${ig}/media`,
      {
        media_type: 'REELS',
        upload_type: 'resumable',
        caption: post.fullText,
        share_to_feed: 'true',
        access_token: token
      },
      signal
    )
    const res = await fetch(container.uri as string, {
      method: 'POST',
      headers: { Authorization: `OAuth ${token}`, offset: '0', file_size: String(size) },
      body: Readable.toWeb(createReadStream(video.path)) as unknown as BodyInit,
      // @ts-expect-error required by undici for streaming request bodies
      duplex: 'half',
      signal
    })
    if (!res.ok) {
      const t = await res.text()
      if (res.status >= 500 || res.status === 429) throw new RetryableError(`Instagram upload error ${res.status}`)
      throw new Error(`Instagram upload failed: ${res.status} ${t.slice(0, 300)}`)
    }
    report(100, 'Instagram is processing the Reel', 'processing')
    await poll(
      async () => {
        const s = await http(`${G}/${container.id}?${form({ fields: 'status_code,status', access_token: token })}`)
        if (s.status_code === 'FINISHED') return true
        if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new Error(`Instagram could not process the video: ${s.status ?? s.status_code}`)
        return undefined
      },
      { intervalMs: 5000, timeoutMs: 15 * 60 * 1000, signal, what: 'Instagram to process the video' }
    )
    const pub = await graphPost(`${G}/${ig}/media_publish`, { creation_id: container.id, access_token: token }, signal)
    let url: string | undefined
    try {
      const m = await http(`${G}/${pub.id}?${form({ fields: 'permalink', access_token: token })}`)
      url = m.permalink
    } catch {
      /* permalink is optional */
    }
    if (post.firstComment) {
      try {
        await graphPost(`${G}/${pub.id}/comments`, { message: post.firstComment, access_token: token }, signal)
      } catch {
        /* non-fatal */
      }
    }
    return { id: pub.id, url }
  },

  async fetchFollowers(account, tokens) {
    const r = await http(`${G}/${account.externalId}?${form({ fields: 'followers_count', ...gtoken(tokens) })}`)
    return num(r.followers_count)
  },

  async fetchPosts(account, tokens, _c, limit = 30): Promise<RemotePost[]> {
    const r = await http(
      `${G}/${account.externalId}/media?${form({
        fields: 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count',
        limit,
        ...gtoken(tokens)
      })}`
    )
    return Promise.all(
      (r.data ?? []).map(async (p: any): Promise<RemotePost> => {
        let views = 0
        let saves = 0
        let shares = 0
        try {
          const ins = await http(`${G}/${p.id}/insights?${form({ metric: 'views,saved,shares', ...gtoken(tokens) })}`)
          for (const d of ins.data ?? []) {
            const v = num(d.values?.[0]?.value ?? d.total_value?.value)
            if (d.name === 'views') views = v
            if (d.name === 'saved') saves = v
            if (d.name === 'shares') shares = v
          }
        } catch {
          /* best-effort */
        }
        return {
          id: p.id,
          accountId: account.id,
          platform: 'instagram',
          text: p.caption ?? '',
          url: p.permalink,
          thumbnail: p.thumbnail_url ?? p.media_url,
          publishedAt: Date.parse(p.timestamp),
          kind: p.media_type === 'VIDEO' ? 'video' : p.media_type === 'IMAGE' || p.media_type === 'CAROUSEL_ALBUM' ? 'image' : 'other',
          metrics: { views, likes: num(p.like_count), comments: num(p.comments_count), shares, saves }
        }
      })
    )
  }
}

export type { Account }
