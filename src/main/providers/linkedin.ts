import { PLATFORMS } from '@shared/platforms'
import type { Credentials, RemotePost } from '@shared/types'
import { runOAuth } from '../oauth'
import type { Tokens } from '../store'
import { ReconnectError, RetryableError, type Provider } from './types'
import { fileSize, form, http, mimeFor, num, poll, readChunk } from './util'

/** LinkedIn retires API versions about a year after release. Bump this when requests start failing with NONEXISTENT_VERSION. */
const LI_VERSION = '202511'
const REST = 'https://api.linkedin.com/rest'

const need = (c?: Credentials): Credentials => {
  if (!c?.clientId) throw new Error('Add your LinkedIn client ID and secret in Settings > Developer apps first.')
  return c
}

const hdr = (t: Tokens): Record<string, string> => ({
  Authorization: `Bearer ${t.accessToken}`,
  'LinkedIn-Version': LI_VERSION,
  'X-Restli-Protocol-Version': '2.0.0'
})

function toTokens(r: any, prev?: Tokens): Tokens {
  return {
    accessToken: r.access_token,
    refreshToken: r.refresh_token ?? prev?.refreshToken,
    expiresAt: Date.now() + num(r.expires_in) * 1000 - 24 * 3600_000
  }
}

export const linkedin: Provider = {
  info: PLATFORMS.linkedin,

  async connect({ creds, port }) {
    const c = need(creds)
    const r = await runOAuth(port, (redirect, state) =>
      `https://www.linkedin.com/oauth/v2/authorization?${form({
        response_type: 'code',
        client_id: c.clientId,
        redirect_uri: redirect,
        state,
        scope: 'openid profile w_member_social'
      })}`
    )
    const tok = await http('https://www.linkedin.com/oauth/v2/accessToken', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form({
        grant_type: 'authorization_code',
        code: r.code,
        client_id: c.clientId,
        client_secret: c.clientSecret,
        redirect_uri: r.redirectUri
      })
    })
    const tokens = toTokens(tok)
    const me = await http('https://api.linkedin.com/v2/userinfo', { headers: { Authorization: `Bearer ${tokens.accessToken}` } })
    return [
      {
        account: {
          id: `linkedin:${me.sub}`,
          platform: 'linkedin',
          externalId: me.sub,
          name: me.name,
          handle: me.email ?? me.name,
          avatar: me.picture
        },
        tokens
      }
    ]
  },

  async refresh(t, creds) {
    if (t.expiresAt && t.expiresAt > Date.now()) return t
    if (!t.refreshToken) throw new ReconnectError('LinkedIn session expired (60 day limit). Reconnect this account.')
    const c = need(creds)
    try {
      const r = await http('https://www.linkedin.com/oauth/v2/accessToken', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: form({ grant_type: 'refresh_token', refresh_token: t.refreshToken, client_id: c.clientId, client_secret: c.clientSecret })
      })
      return toTokens(r, t)
    } catch (e) {
      if (e instanceof RetryableError) throw e
      throw new ReconnectError()
    }
  },

  async publish({ account, tokens, post, signal, report }) {
    const owner = `urn:li:person:${account.externalId}`
    const video = post.media.find((m) => m.kind === 'video')
    const image = post.media.find((m) => m.kind === 'image')
    let content: Record<string, unknown> | undefined

    if (video) {
      const size = await fileSize(video.path)
      const init = await http(`${REST}/videos?action=initializeUpload`, {
        method: 'POST',
        signal,
        headers: { ...hdr(tokens), 'content-type': 'application/json' },
        body: JSON.stringify({ initializeUploadRequest: { owner, fileSizeBytes: size, uploadCaptions: false, uploadThumbnail: false } })
      })
      const v = init.value
      if (!v?.uploadInstructions) throw new Error('LinkedIn did not return upload instructions.')
      const etags: string[] = []
      const parts = v.uploadInstructions as { uploadUrl: string; firstByte: number; lastByte: number }[]
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i]
        const buf = await readChunk(video.path, p.firstByte, p.lastByte - p.firstByte + 1)
        const res = await http<Response>(p.uploadUrl, {
          method: 'PUT',
          raw: true,
          signal,
          headers: { 'content-type': 'application/octet-stream' },
          body: buf
        })
        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) throw new RetryableError(`LinkedIn upload error ${res.status}`)
          throw new Error(`LinkedIn upload failed: ${res.status} ${(await res.text()).slice(0, 300)}`)
        }
        etags.push((res.headers.get('etag') ?? '').replace(/"/g, ''))
        report(Math.round(((i + 1) / parts.length) * 100))
      }
      await http(`${REST}/videos?action=finalizeUpload`, {
        method: 'POST',
        signal,
        headers: { ...hdr(tokens), 'content-type': 'application/json' },
        body: JSON.stringify({ finalizeUploadRequest: { video: v.video, uploadToken: v.uploadToken ?? '', uploadedPartIds: etags } })
      })
      report(100, 'LinkedIn is processing the video', 'processing')
      await poll(
        async () => {
          const s = await http(`${REST}/videos/${encodeURIComponent(v.video)}`, { headers: hdr(tokens), signal })
          if (s.status === 'AVAILABLE') return true
          if (s.status === 'PROCESSING_FAILED') throw new Error('LinkedIn could not process the video.')
          return undefined
        },
        { intervalMs: 4000, timeoutMs: 15 * 60 * 1000, signal, what: 'LinkedIn to process the video' }
      )
      content = { media: { title: post.title || video.name, id: v.video } }
    } else if (image) {
      const init = await http(`${REST}/images?action=initializeUpload`, {
        method: 'POST',
        signal,
        headers: { ...hdr(tokens), 'content-type': 'application/json' },
        body: JSON.stringify({ initializeUploadRequest: { owner } })
      })
      const buf = await readChunk(image.path, 0, await fileSize(image.path))
      const res = await http<Response>(init.value.uploadUrl, {
        method: 'PUT',
        raw: true,
        signal,
        headers: { Authorization: `Bearer ${tokens.accessToken}`, 'content-type': mimeFor(image.path) },
        body: buf
      })
      if (!res.ok) throw new Error(`LinkedIn image upload failed: ${res.status}`)
      content = { media: { title: post.title || image.name, id: init.value.image } }
      report(100)
    }

    const res = await http<Response>(`${REST}/posts`, {
      method: 'POST',
      raw: true,
      signal,
      headers: { ...hdr(tokens), 'content-type': 'application/json' },
      body: JSON.stringify({
        author: owner,
        commentary: post.fullText,
        visibility: 'PUBLIC',
        distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
        ...(content ? { content } : {}),
        lifecycleState: 'PUBLISHED',
        isReshareDisabledByAuthor: false
      })
    })
    if (!res.ok) {
      const t = await res.text()
      if (res.status >= 500 || res.status === 429) throw new RetryableError(`LinkedIn error ${res.status}`)
      throw new Error(`LinkedIn rejected the post: ${res.status} ${t.slice(0, 300)}`)
    }
    const id = res.headers.get('x-restli-id') ?? ''
    return { id, url: id ? `https://www.linkedin.com/feed/update/${id}` : undefined }
  },

  // Reading member analytics needs LinkedIn's restricted r_member_social scope, so these return nothing.
  async fetchFollowers() {
    return undefined
  },
  async fetchPosts(): Promise<RemotePost[]> {
    return []
  }
}
