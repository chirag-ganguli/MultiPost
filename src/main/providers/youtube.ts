import { PLATFORMS } from '@shared/platforms'
import type { Credentials, RemotePost } from '@shared/types'
import { runOAuth } from '../oauth'
import type { Tokens } from '../store'
import { ReconnectError, RetryableError, type Provider } from './types'
import { emptyMetrics, fileSize, form, http, mimeFor, num, readChunk } from './util'

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN = 'https://oauth2.googleapis.com/token'
const API = 'https://www.googleapis.com/youtube/v3'
const SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/yt-analytics.readonly'
].join(' ')

const need = (c?: Credentials): Credentials => {
  if (!c?.clientId) throw new Error('Add your Google OAuth client ID and secret in Settings > Developer apps first.')
  return c
}

const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` })

function toTokens(r: any, prev?: Tokens): Tokens {
  return {
    accessToken: r.access_token,
    refreshToken: r.refresh_token ?? prev?.refreshToken,
    expiresAt: Date.now() + (num(r.expires_in) || 3600) * 1000 - 60_000
  }
}

export const youtube: Provider = {
  info: PLATFORMS.youtube,

  async connect({ creds, port }) {
    const c = need(creds)
    const r = await runOAuth(port, (redirect, state, pkce) =>
      `${AUTH}?${form({
        client_id: c.clientId,
        redirect_uri: redirect,
        response_type: 'code',
        scope: SCOPES,
        state,
        access_type: 'offline',
        prompt: 'consent',
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256'
      })}`
    )
    const tok = await http(TOKEN, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form({
        client_id: c.clientId,
        client_secret: c.clientSecret,
        code: r.code,
        code_verifier: r.verifier,
        grant_type: 'authorization_code',
        redirect_uri: r.redirectUri
      })
    })
    const tokens = toTokens(tok)
    const ch = await http(`${API}/channels?part=snippet,statistics&mine=true`, { headers: auth(tokens) })
    const item = ch.items?.[0]
    if (!item) throw new Error('This Google account has no YouTube channel.')
    return [
      {
        account: {
          id: `youtube:${item.id}`,
          platform: 'youtube',
          externalId: item.id,
          name: item.snippet.title,
          handle: item.snippet.customUrl ?? item.snippet.title,
          avatar: item.snippet.thumbnails?.default?.url,
          followers: num(item.statistics?.subscriberCount)
        },
        tokens
      }
    ]
  },

  async refresh(t, creds) {
    if (t.expiresAt && t.expiresAt > Date.now()) return t
    if (!t.refreshToken) throw new ReconnectError()
    const c = need(creds)
    try {
      const r = await http(TOKEN, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: form({
          client_id: c.clientId,
          client_secret: c.clientSecret,
          refresh_token: t.refreshToken,
          grant_type: 'refresh_token'
        })
      })
      return toTokens(r, t)
    } catch (e) {
      if (e instanceof RetryableError) throw e
      throw new ReconnectError()
    }
  },

  async publish({ post, tokens, signal, report, autoShorts }) {
    const video = post.media.find((m) => m.kind === 'video')
    if (!video) throw new Error('YouTube needs a video.')
    let description = post.fullText
    const vertical = video.width && video.height ? video.height >= video.width : false
    if (autoShorts && vertical && (video.durationSec ?? 999) <= 180 && !/#shorts/i.test(description)) {
      description = `${description}\n\n#Shorts`.trim()
    }
    const size = await fileSize(video.path)
    const mime = mimeFor(video.path, 'video/*')
    const init = await http<Response>(`${API.replace('/youtube/v3', '/upload/youtube/v3')}/videos?uploadType=resumable&part=snippet,status`, {
      method: 'POST',
      raw: true,
      signal,
      headers: {
        ...auth(tokens),
        'content-type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Length': String(size),
        'X-Upload-Content-Type': mime
      },
      body: JSON.stringify({
        snippet: { title: post.title.slice(0, 100), description, tags: post.hashtags.map((h) => h.slice(1)).slice(0, 15) },
        status: { privacyStatus: post.privacy, selfDeclaredMadeForKids: false }
      })
    })
    if (!init.ok) throw new Error(`YouTube rejected the upload: ${init.status} ${(await init.text()).slice(0, 300)}`)
    const location = init.headers.get('location')
    if (!location) throw new Error('YouTube did not return an upload URL.')

    const CHUNK = 16 * 1024 * 1024 // multiple of 256 KiB
    let offset = 0
    let result: any
    while (offset < size) {
      const buf = await readChunk(video.path, offset, Math.min(CHUNK, size - offset))
      const end = offset + buf.length - 1
      const res = await http<Response>(location, {
        method: 'PUT',
        raw: true,
        signal,
        headers: { 'content-length': String(buf.length), 'content-range': `bytes ${offset}-${end}/${size}`, 'content-type': mime },
        body: buf
      })
      if (res.status === 308) {
        const range = res.headers.get('range')
        offset = range ? Number(range.split('-')[1]) + 1 : end + 1
      } else if (res.ok) {
        result = await res.json()
        offset = size
      } else if (res.status >= 500 || res.status === 429) {
        throw new RetryableError(`YouTube upload error ${res.status}`)
      } else {
        throw new Error(`YouTube upload failed: ${res.status} ${(await res.text()).slice(0, 300)}`)
      }
      report(Math.min(99, Math.round((offset / size) * 100)))
    }
    if (!result?.id) throw new Error('YouTube did not confirm the upload.')
    report(100, 'YouTube is processing the video', 'processing')
    return { id: result.id, url: `https://youtu.be/${result.id}` }
  },

  async fetchFollowers(account, tokens) {
    const r = await http(`${API}/channels?part=statistics&mine=true`, { headers: auth(tokens) })
    const s = r.items?.[0]?.statistics
    return s ? num(s.subscriberCount) : undefined
  },

  async fetchPosts(account, tokens, _c, limit = 50): Promise<RemotePost[]> {
    const ch = await http(`${API}/channels?part=contentDetails&mine=true`, { headers: auth(tokens) })
    const uploads = ch.items?.[0]?.contentDetails?.relatedPlaylists?.uploads
    if (!uploads) return []
    const pl = await http(`${API}/playlistItems?part=contentDetails&maxResults=${Math.min(limit, 50)}&playlistId=${uploads}`, {
      headers: auth(tokens)
    })
    const ids: string[] = (pl.items ?? []).map((i: any) => i.contentDetails.videoId)
    if (!ids.length) return []
    const v = await http(`${API}/videos?part=snippet,statistics&id=${ids.join(',')}`, { headers: auth(tokens) })
    return (v.items ?? []).map((i: any) => ({
      id: i.id,
      accountId: account.id,
      platform: 'youtube' as const,
      title: i.snippet.title,
      text: i.snippet.description ?? '',
      url: `https://youtu.be/${i.id}`,
      thumbnail: i.snippet.thumbnails?.medium?.url,
      publishedAt: Date.parse(i.snippet.publishedAt),
      kind: 'video' as const,
      metrics: {
        ...emptyMetrics(),
        views: num(i.statistics?.viewCount),
        likes: num(i.statistics?.likeCount),
        comments: num(i.statistics?.commentCount)
      }
    }))
  }
}
