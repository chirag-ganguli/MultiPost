import { PLATFORMS } from '@shared/platforms'
import type { Credentials, RemotePost } from '@shared/types'
import { runOAuth } from '../oauth'
import type { Tokens } from '../store'
import { ReconnectError, RetryableError, type Provider } from './types'
import { emptyMetrics, fileSize, form, http, mimeFor, num, poll, readChunk } from './util'

const API = 'https://api.x.com/2'
const SCOPES = 'tweet.read tweet.write users.read offline.access media.write'

const need = (c?: Credentials): Credentials => {
  if (!c?.clientId) throw new Error('Add your X OAuth 2.0 client ID (and secret if you have one) in Settings > Developer apps first.')
  return c
}

const tokenHeaders = (c: Credentials): Record<string, string> => ({
  'content-type': 'application/x-www-form-urlencoded',
  ...(c.clientSecret ? { Authorization: 'Basic ' + Buffer.from(`${c.clientId}:${c.clientSecret}`).toString('base64') } : {})
})

function toTokens(r: any, prev?: Tokens): Tokens {
  return {
    accessToken: r.access_token,
    refreshToken: r.refresh_token ?? prev?.refreshToken,
    expiresAt: Date.now() + num(r.expires_in) * 1000 - 120_000
  }
}

const bearer = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` })

async function uploadMedia(tokens: Tokens, path: string, kind: 'video' | 'image', signal: AbortSignal, report: (p: number) => void): Promise<string> {
  const size = await fileSize(path)
  const mime = mimeFor(path)
  const init = await http(`${API}/media/upload/initialize`, {
    method: 'POST',
    signal,
    headers: { ...bearer(tokens), 'content-type': 'application/json' },
    body: JSON.stringify({ media_type: mime, total_bytes: size, media_category: kind === 'video' ? 'tweet_video' : 'tweet_image' })
  })
  const id: string = init.data?.id
  if (!id) throw new Error('X did not start the media upload.')
  const CHUNK = 4 * 1024 * 1024
  let index = 0
  for (let off = 0; off < size; off += CHUNK, index++) {
    const buf = await readChunk(path, off, Math.min(CHUNK, size - off))
    const fd = new FormData()
    fd.append('segment_index', String(index))
    fd.append('media', new Blob([new Uint8Array(buf)], { type: mime }), 'chunk')
    await http(`${API}/media/upload/${id}/append`, { method: 'POST', body: fd, headers: bearer(tokens), signal })
    report(Math.min(95, Math.round(((off + buf.length) / size) * 95)))
  }
  const fin = await http(`${API}/media/upload/${id}/finalize`, { method: 'POST', headers: bearer(tokens), signal })
  if (fin.data?.processing_info) {
    await poll(
      async () => {
        const s = await http(`${API}/media/upload?${form({ command: 'STATUS', media_id: id })}`, { headers: bearer(tokens), signal })
        const p = s.data?.processing_info
        if (!p || p.state === 'succeeded') return true
        if (p.state === 'failed') throw new Error(`X could not process the media: ${p.error?.message ?? 'unknown error'}`)
        return undefined
      },
      { intervalMs: 3000, timeoutMs: 10 * 60 * 1000, signal, what: 'X to process the media' }
    )
  }
  return id
}

export const x: Provider = {
  info: PLATFORMS.x,

  async connect({ creds, port }) {
    const c = need(creds)
    const r = await runOAuth(port, (redirect, state, pkce) =>
      `https://x.com/i/oauth2/authorize?${form({
        response_type: 'code',
        client_id: c.clientId,
        redirect_uri: redirect,
        scope: SCOPES,
        state,
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256'
      })}`
    )
    const tok = await http(`${API}/oauth2/token`, {
      method: 'POST',
      headers: tokenHeaders(c),
      body: form({ code: r.code, grant_type: 'authorization_code', client_id: c.clientId, redirect_uri: r.redirectUri, code_verifier: r.verifier })
    })
    const tokens = toTokens(tok)
    const me = await http(`${API}/users/me?user.fields=profile_image_url,public_metrics`, { headers: bearer(tokens) })
    const u = me.data
    return [
      {
        account: {
          id: `x:${u.id}`,
          platform: 'x',
          externalId: u.id,
          name: u.name,
          handle: '@' + u.username,
          avatar: u.profile_image_url,
          followers: num(u.public_metrics?.followers_count)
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
      const r = await http(`${API}/oauth2/token`, {
        method: 'POST',
        headers: tokenHeaders(c),
        body: form({ grant_type: 'refresh_token', refresh_token: t.refreshToken, client_id: c.clientId })
      })
      return toTokens(r, t)
    } catch (e) {
      if (e instanceof RetryableError) throw e
      throw new ReconnectError()
    }
  },

  async publish({ account, tokens, post, signal, report }) {
    const ids: string[] = []
    const media = post.media
    for (let i = 0; i < media.length; i++) {
      const base = (i / media.length) * 100
      const span = 100 / media.length
      ids.push(await uploadMedia(tokens, media[i].path, media[i].kind, signal, (p) => report(Math.round(base + (p * span) / 100))))
    }
    report(100, 'Posting', 'processing')
    const body: Record<string, unknown> = { text: post.fullText }
    if (ids.length) body.media = { media_ids: ids }
    const r = await http(`${API}/tweets`, {
      method: 'POST',
      signal,
      headers: { ...bearer(tokens), 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })
    const id: string = r.data?.id
    if (!id) throw new Error('X did not return a post id.')
    if (post.firstComment) {
      try {
        await http(`${API}/tweets`, {
          method: 'POST',
          signal,
          headers: { ...bearer(tokens), 'content-type': 'application/json' },
          body: JSON.stringify({ text: post.firstComment, reply: { in_reply_to_tweet_id: id } })
        })
      } catch {
        /* non-fatal */
      }
    }
    return { id, url: `https://x.com/${account.handle.replace('@', '')}/status/${id}` }
  },

  async fetchFollowers(account, tokens) {
    const r = await http(`${API}/users/me?user.fields=public_metrics`, { headers: bearer(tokens) })
    return r.data?.public_metrics ? num(r.data.public_metrics.followers_count) : undefined
  },

  async fetchPosts(account, tokens, _c, limit = 50): Promise<RemotePost[]> {
    const r = await http(
      `${API}/users/${account.externalId}/tweets?${form({
        'tweet.fields': 'created_at,public_metrics,attachments',
        max_results: Math.max(5, Math.min(limit, 100)),
        exclude: 'retweets,replies'
      })}`,
      { headers: bearer(tokens) }
    )
    return (r.data ?? []).map((t: any): RemotePost => {
      const m = t.public_metrics ?? {}
      return {
        id: t.id,
        accountId: account.id,
        platform: 'x',
        text: t.text,
        url: `https://x.com/${account.handle.replace('@', '')}/status/${t.id}`,
        publishedAt: Date.parse(t.created_at),
        kind: t.attachments?.media_keys ? 'video' : 'text',
        metrics: {
          ...emptyMetrics(),
          views: num(m.impression_count),
          likes: num(m.like_count),
          comments: num(m.reply_count),
          shares: num(m.retweet_count) + num(m.quote_count),
          saves: num(m.bookmark_count)
        }
      }
    })
  }
}
