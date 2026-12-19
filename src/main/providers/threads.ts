import { PLATFORMS } from '@shared/platforms'
import type { Credentials, RemotePost } from '@shared/types'
import { runOAuth } from '../oauth'
import type { Tokens } from '../store'
import { ReconnectError, type Provider } from './types'
import { emptyMetrics, form, http, num, poll, sleep } from './util'

const API = 'https://graph.threads.net/v1.0'
const SCOPES = 'threads_basic,threads_content_publish,threads_manage_insights,threads_read_replies'

const need = (c?: Credentials): Credentials => {
  if (!c?.clientId) throw new Error('Add your Threads app ID and secret in Settings > Developer apps first.')
  return c
}

const post = <T = any>(url: string, body: Record<string, string | undefined>, signal?: AbortSignal) =>
  http<T>(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form(body), signal })

export const threads: Provider = {
  info: PLATFORMS.threads,

  async connect({ creds, port }) {
    const c = need(creds)
    const r = await runOAuth(port, (redirect, state) =>
      `https://threads.net/oauth/authorize?${form({
        client_id: c.clientId,
        redirect_uri: redirect,
        scope: SCOPES,
        response_type: 'code',
        state
      })}`
    )
    const short = await post('https://graph.threads.net/oauth/access_token', {
      client_id: c.clientId,
      client_secret: c.clientSecret,
      grant_type: 'authorization_code',
      redirect_uri: r.redirectUri,
      code: r.code
    })
    const long = await http(
      `https://graph.threads.net/access_token?${form({
        grant_type: 'th_exchange_token',
        client_secret: c.clientSecret,
        access_token: short.access_token
      })}`
    )
    const tokens: Tokens = {
      accessToken: long.access_token,
      expiresAt: Date.now() + num(long.expires_in) * 1000 - 3600_000
    }
    const me = await http(`${API}/me?${form({ fields: 'id,username,name,threads_profile_picture_url', access_token: tokens.accessToken })}`)
    let followers: number | undefined
    try {
      followers = await threads.fetchFollowers({ externalId: me.id } as never, tokens)
    } catch {
      /* optional */
    }
    return [
      {
        account: {
          id: `threads:${me.id}`,
          platform: 'threads',
          externalId: me.id,
          name: me.name ?? me.username,
          handle: '@' + me.username,
          avatar: me.threads_profile_picture_url,
          followers
        },
        tokens
      }
    ]
  },

  async refresh(t) {
    if (t.expiresAt && t.expiresAt - Date.now() > 7 * 24 * 3600_000) return t
    try {
      const r = await http(
        `https://graph.threads.net/refresh_access_token?${form({ grant_type: 'th_refresh_token', access_token: t.accessToken })}`
      )
      return { accessToken: r.access_token, expiresAt: Date.now() + num(r.expires_in) * 1000 - 3600_000 }
    } catch (e) {
      if (t.expiresAt && t.expiresAt < Date.now()) throw new ReconnectError()
      throw e
    }
  },

  async publish({ tokens, post: p, signal, report }) {
    const token = tokens.accessToken
    const media = p.media[0]
    const body: Record<string, string | undefined> = { text: p.fullText, access_token: token }
    if (!media) body.media_type = 'TEXT'
    else if (media.kind === 'video') Object.assign(body, { media_type: 'VIDEO', video_url: p.extra.mediaUrl })
    else Object.assign(body, { media_type: 'IMAGE', image_url: p.extra.mediaUrl })
    report(10, 'Creating Threads container')
    const c = await post(`${API}/me/threads`, body, signal)
    report(40, 'Threads is processing the media', 'processing')
    if (media) {
      await poll(
        async () => {
          const s = await http(`${API}/${c.id}?${form({ fields: 'status,error_message', access_token: token })}`)
          if (s.status === 'FINISHED') return true
          if (s.status === 'ERROR' || s.status === 'EXPIRED') throw new Error(`Threads could not process the media: ${s.error_message ?? s.status}`)
          return undefined
        },
        { intervalMs: 4000, timeoutMs: 10 * 60 * 1000, signal, what: 'Threads to process the media' }
      )
    } else {
      await sleep(1000, signal)
    }
    const pub = await post(`${API}/me/threads_publish`, { creation_id: c.id, access_token: token }, signal)
    let url: string | undefined
    try {
      const m = await http(`${API}/${pub.id}?${form({ fields: 'permalink', access_token: token })}`)
      url = m.permalink
    } catch {
      /* optional */
    }
    return { id: pub.id, url }
  },

  async fetchFollowers(account, tokens) {
    const r = await http(`${API}/${account.externalId}/threads_insights?${form({ metric: 'followers_count', access_token: tokens.accessToken })}`)
    const d = r.data?.[0]
    return d ? num(d.total_value?.value ?? d.values?.[0]?.value) : undefined
  },

  async fetchPosts(account, tokens, _c, limit = 30): Promise<RemotePost[]> {
    const r = await http(
      `${API}/me/threads?${form({
        fields: 'id,text,permalink,timestamp,media_type,media_url,thumbnail_url',
        limit,
        access_token: tokens.accessToken
      })}`
    )
    return Promise.all(
      (r.data ?? []).map(async (p: any): Promise<RemotePost> => {
        const m = emptyMetrics()
        try {
          const ins = await http(`${API}/${p.id}/insights?${form({ metric: 'views,likes,replies,reposts,quotes', access_token: tokens.accessToken })}`)
          for (const d of ins.data ?? []) {
            const v = num(d.values?.[0]?.value)
            if (d.name === 'views') m.views = v
            if (d.name === 'likes') m.likes = v
            if (d.name === 'replies') m.comments = v
            if (d.name === 'reposts' || d.name === 'quotes') m.shares += v
          }
        } catch {
          /* best-effort */
        }
        return {
          id: p.id,
          accountId: account.id,
          platform: 'threads',
          text: p.text ?? '',
          url: p.permalink,
          thumbnail: p.thumbnail_url ?? p.media_url,
          publishedAt: Date.parse(p.timestamp),
          kind: p.media_type === 'VIDEO' ? 'video' : p.media_type === 'IMAGE' ? 'image' : 'text',
          metrics: m
        }
      })
    )
  }
}
