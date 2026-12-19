import { PLATFORMS } from '@shared/platforms'
import type { Credentials, Privacy, RemotePost } from '@shared/types'
import { runOAuth } from '../oauth'
import type { Tokens } from '../store'
import { ReconnectError, RetryableError, type Provider } from './types'
import { emptyMetrics, fileSize, form, http, num, poll, readChunk } from './util'

const API = 'https://open.tiktokapis.com/v2'

const need = (c?: Credentials): Credentials => {
  if (!c?.clientId) throw new Error('Add your TikTok client key and secret in Settings > Developer apps first.')
  return c
}

const privacyMap: Record<Privacy, string> = {
  public: 'PUBLIC_TO_EVERYONE',
  unlisted: 'MUTUAL_FOLLOW_FRIENDS',
  private: 'SELF_ONLY'
}

function toTokens(r: any): Tokens {
  return {
    accessToken: r.access_token,
    refreshToken: r.refresh_token,
    expiresAt: Date.now() + num(r.expires_in) * 1000 - 120_000,
    extra: { openId: r.open_id ?? '' }
  }
}

const bearer = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` })

export const tiktok: Provider = {
  info: PLATFORMS.tiktok,

  async connect({ creds, port }) {
    const c = need(creds)
    const r = await runOAuth(port, (redirect, state, pkce) =>
      `https://www.tiktok.com/v2/auth/authorize/?${form({
        client_key: c.clientId,
        scope: 'user.info.basic,user.info.stats,video.list,video.publish,video.upload',
        response_type: 'code',
        redirect_uri: redirect,
        state,
        code_challenge: pkce.challengeHex,
        code_challenge_method: 'S256'
      })}`
    )
    const tok = await http(`${API}/oauth/token/`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form({
        client_key: c.clientId,
        client_secret: c.clientSecret,
        code: r.code,
        grant_type: 'authorization_code',
        redirect_uri: r.redirectUri,
        code_verifier: r.verifier
      })
    })
    if (tok.error) throw new Error(tok.error_description ?? tok.error)
    const tokens = toTokens(tok)
    const u = await http(`${API}/user/info/?fields=open_id,display_name,avatar_url,follower_count,username`, { headers: bearer(tokens) })
    const user = u.data?.user
    if (!user) throw new Error('TikTok did not return a profile.')
    return [
      {
        account: {
          id: `tiktok:${user.open_id}`,
          platform: 'tiktok',
          externalId: user.open_id,
          name: user.display_name,
          handle: user.username ? '@' + user.username : user.display_name,
          avatar: user.avatar_url,
          followers: num(user.follower_count)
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
      const r = await http(`${API}/oauth/token/`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: form({ client_key: c.clientId, client_secret: c.clientSecret, grant_type: 'refresh_token', refresh_token: t.refreshToken })
      })
      if (r.error) throw new ReconnectError()
      return toTokens(r)
    } catch (e) {
      if (e instanceof RetryableError) throw e
      throw new ReconnectError()
    }
  },

  async publish({ tokens, post, signal, report }) {
    const video = post.media.find((m) => m.kind === 'video')
    if (!video) throw new Error('TikTok needs a video.')
    const size = await fileSize(video.path)
    const MB = 1024 * 1024
    // TikTok: chunks of 5-64 MB, last chunk may be up to 128 MB. Files under 64 MB go in one piece.
    const chunkSize = size <= 64 * MB ? size : 32 * MB
    const total = Math.max(1, Math.floor(size / chunkSize))
    const init = await http(`${API}/post/publish/video/init/`, {
      method: 'POST',
      signal,
      headers: { ...bearer(tokens), 'content-type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({
        post_info: {
          title: post.fullText.slice(0, 2200),
          privacy_level: privacyMap[post.privacy],
          disable_duet: false,
          disable_comment: false,
          disable_stitch: false
        },
        source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: chunkSize, total_chunk_count: total }
      })
    })
    if (init.error?.code && init.error.code !== 'ok') throw new Error(`TikTok: ${init.error.message ?? init.error.code}`)
    const { publish_id, upload_url } = init.data
    for (let i = 0; i < total; i++) {
      const start = i * chunkSize
      const end = i === total - 1 ? size - 1 : start + chunkSize - 1
      const buf = await readChunk(video.path, start, end - start + 1)
      const res = await http<Response>(upload_url, {
        method: 'PUT',
        raw: true,
        signal,
        headers: {
          'content-type': 'video/mp4',
          'content-length': String(buf.length),
          'content-range': `bytes ${start}-${end}/${size}`
        },
        body: buf
      })
      if (!res.ok && res.status !== 206) {
        if (res.status >= 500 || res.status === 429) throw new RetryableError(`TikTok upload error ${res.status}`)
        throw new Error(`TikTok upload failed: ${res.status} ${(await res.text()).slice(0, 300)}`)
      }
      report(Math.round(((i + 1) / total) * 100))
    }
    report(100, 'TikTok is processing the video', 'processing')
    const status = await poll(
      async () => {
        const s = await http(`${API}/post/publish/status/fetch/`, {
          method: 'POST',
          signal,
          headers: { ...bearer(tokens), 'content-type': 'application/json; charset=UTF-8' },
          body: JSON.stringify({ publish_id })
        })
        const st = s.data?.status
        if (st === 'PUBLISH_COMPLETE') return s.data
        if (st === 'FAILED') throw new Error(`TikTok rejected the post: ${s.data?.fail_reason ?? 'unknown reason'}`)
        return undefined
      },
      { intervalMs: 4000, timeoutMs: 10 * 60 * 1000, signal, what: 'TikTok to finish publishing' }
    )
    const id = String(status.publicaly_available_post_id?.[0] ?? status.publicly_available_post_id?.[0] ?? publish_id)
    return { id, url: undefined }
  },

  async fetchFollowers(_a, tokens) {
    const u = await http(`${API}/user/info/?fields=follower_count`, { headers: bearer(tokens) })
    return u.data?.user ? num(u.data.user.follower_count) : undefined
  },

  async fetchPosts(account, tokens, _c, limit = 20): Promise<RemotePost[]> {
    const r = await http(
      `${API}/video/list/?fields=id,title,cover_image_url,share_url,create_time,view_count,like_count,comment_count,share_count`,
      {
        method: 'POST',
        headers: { ...bearer(tokens), 'content-type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({ max_count: Math.min(limit, 20) })
      }
    )
    return (r.data?.videos ?? []).map(
      (v: any): RemotePost => ({
        id: v.id,
        accountId: account.id,
        platform: 'tiktok',
        text: v.title ?? '',
        url: v.share_url,
        thumbnail: v.cover_image_url,
        publishedAt: num(v.create_time) * 1000,
        kind: 'video',
        metrics: { ...emptyMetrics(), views: num(v.view_count), likes: num(v.like_count), comments: num(v.comment_count), shares: num(v.share_count) }
      })
    )
  }
}
