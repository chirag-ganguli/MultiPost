import { PLATFORMS } from '@shared/platforms'
import type { Account, RemotePost } from '@shared/types'
import type { Tokens } from '../store'
import { ReconnectError, RetryableError, type Provider } from './types'
import { emptyMetrics, fileSize, form, http, mimeFor, num, poll, readChunk } from './util'

const ENTRYWAY = 'https://bsky.social'
const PUBLIC = 'https://public.api.bsky.app'
const VIDEO = 'https://video.bsky.app'

interface Session {
  accessJwt: string
  refreshJwt: string
  did: string
  handle: string
  didDoc?: { service?: { id: string; serviceEndpoint: string }[] }
}

const pdsOf = (s: Session): string =>
  s.didDoc?.service?.find((x) => x.id === '#atproto_pds')?.serviceEndpoint ?? ENTRYWAY

function toTokens(s: Session): Tokens {
  return {
    accessToken: s.accessJwt,
    refreshToken: s.refreshJwt,
    expiresAt: Date.now() + 80 * 60 * 1000,
    extra: { did: s.did, handle: s.handle, pds: pdsOf(s) }
  }
}

const auth = (t: Tokens, extra: Record<string, string> = {}) => ({ Authorization: `Bearer ${t.accessToken}`, ...extra })

/** Byte-offset facets so hashtags and links are clickable. */
function facets(text: string): unknown[] {
  const out: unknown[] = []
  const enc = new TextEncoder()
  const byteIndex = (charIdx: number): number => enc.encode(text.slice(0, charIdx)).length
  for (const m of text.matchAll(/(^|\s)(#[\p{L}\p{N}_]+)/gu)) {
    const tag = m[2]
    const start = (m.index ?? 0) + m[1].length
    out.push({
      index: { byteStart: byteIndex(start), byteEnd: byteIndex(start + tag.length) },
      features: [{ $type: 'app.bsky.richtext.facet#tag', tag: tag.slice(1) }]
    })
  }
  for (const m of text.matchAll(/https?:\/\/[^\s)]+/g)) {
    const start = m.index ?? 0
    out.push({
      index: { byteStart: byteIndex(start), byteEnd: byteIndex(start + m[0].length) },
      features: [{ $type: 'app.bsky.richtext.facet#link', uri: m[0] }]
    })
  }
  return out
}

async function createSession(identifier: string, password: string): Promise<Session> {
  return http<Session>(`${ENTRYWAY}/xrpc/com.atproto.server.createSession`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identifier, password })
  })
}

async function uploadBlob(pds: string, t: Tokens, path: string, signal: AbortSignal): Promise<unknown> {
  const buf = await readChunk(path, 0, await fileSize(path))
  const r = await http(`${pds}/xrpc/com.atproto.repo.uploadBlob`, {
    method: 'POST',
    signal,
    headers: auth(t, { 'content-type': mimeFor(path) }),
    body: buf
  })
  return r.blob
}

export const bluesky: Provider = {
  info: PLATFORMS.bluesky,

  async connect({ fields }) {
    const id = fields?.identifier?.trim().replace(/^@/, '')
    if (!id || !fields?.password) throw new Error('Enter your handle and an App Password.')
    let s: Session
    try {
      s = await createSession(id, fields.password.trim())
    } catch (e) {
      throw new Error(`Bluesky sign-in failed. Use an App Password, not your main password. (${(e as Error).message})`)
    }
    const prof = await http(`${PUBLIC}/xrpc/app.bsky.actor.getProfile?${form({ actor: s.did })}`).catch(() => ({}) as any)
    return [
      {
        account: {
          id: `bluesky:${s.did}`,
          platform: 'bluesky',
          externalId: s.did,
          name: prof.displayName || s.handle,
          handle: '@' + s.handle,
          avatar: prof.avatar,
          followers: num(prof.followersCount)
        },
        tokens: toTokens(s)
      }
    ]
  },

  async refresh(t) {
    if (t.expiresAt && t.expiresAt > Date.now()) return t
    if (!t.refreshToken) throw new ReconnectError()
    try {
      const s = await http<Session>(`${t.extra?.pds ?? ENTRYWAY}/xrpc/com.atproto.server.refreshSession`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${t.refreshToken}` }
      })
      return toTokens(s)
    } catch (e) {
      if (e instanceof RetryableError) throw e
      throw new ReconnectError('Bluesky session expired. Reconnect with your App Password.')
    }
  },

  async publish({ account, tokens, post, signal, report }) {
    const pds = tokens.extra?.pds ?? ENTRYWAY
    const did = tokens.extra?.did ?? account.externalId
    const video = post.media.find((m) => m.kind === 'video')
    const images = post.media.filter((m) => m.kind === 'image')
    let embed: unknown

    if (video) {
      const host = new URL(pds).host
      const svc = await http(
        `${pds}/xrpc/com.atproto.server.getServiceAuth?${form({
          aud: `did:web:${host}`,
          lxm: 'com.atproto.repo.uploadBlob',
          exp: Math.floor(Date.now() / 1000) + 30 * 60
        })}`,
        { headers: auth(tokens), signal }
      )
      const buf = await readChunk(video.path, 0, await fileSize(video.path))
      report(20, 'Uploading video')
      const up = await http<Response>(`${VIDEO}/xrpc/app.bsky.video.uploadVideo?${form({ did, name: video.name })}`, {
        method: 'POST',
        raw: true,
        signal,
        headers: { Authorization: `Bearer ${svc.token}`, 'content-type': 'video/mp4' },
        body: buf
      })
      const upBody: any = await up.json().catch(() => ({}))
      if (!up.ok && upBody.error !== 'already_exists') throw new Error(`Bluesky video upload failed: ${upBody.message ?? up.status}`)
      const jobId: string = upBody.jobId ?? upBody.jobStatus?.jobId
      report(60, 'Bluesky is processing the video', 'processing')
      const blob = await poll(
        async () => {
          const s = await http(`${VIDEO}/xrpc/app.bsky.video.getJobStatus?${form({ jobId })}`, { signal })
          const js = s.jobStatus
          if (js?.state === 'JOB_STATE_COMPLETED' && js.blob) return js.blob
          if (js?.state === 'JOB_STATE_FAILED') throw new Error(`Bluesky could not process the video: ${js.error ?? js.message ?? 'unknown'}`)
          return undefined
        },
        { intervalMs: 2500, timeoutMs: 10 * 60 * 1000, signal, what: 'Bluesky to process the video' }
      )
      embed = {
        $type: 'app.bsky.embed.video',
        video: blob,
        ...(video.width && video.height ? { aspectRatio: { width: video.width, height: video.height } } : {})
      }
    } else if (images.length) {
      const out: unknown[] = []
      for (let i = 0; i < images.length; i++) {
        const blob = await uploadBlob(pds, tokens, images[i].path, signal)
        out.push({ alt: '', image: blob, ...(images[i].width && images[i].height ? { aspectRatio: { width: images[i].width, height: images[i].height } } : {}) })
        report(Math.round(((i + 1) / images.length) * 100))
      }
      embed = { $type: 'app.bsky.embed.images', images: out }
    }

    const record = {
      $type: 'app.bsky.feed.post',
      text: post.fullText,
      createdAt: new Date().toISOString(),
      facets: facets(post.fullText),
      ...(embed ? { embed } : {})
    }
    const create = (rec: unknown) =>
      http(`${pds}/xrpc/com.atproto.repo.createRecord`, {
        method: 'POST',
        signal,
        headers: auth(tokens, { 'content-type': 'application/json' }),
        body: JSON.stringify({ repo: did, collection: 'app.bsky.feed.post', record: rec })
      })
    const r = await create(record)
    const rkey = String(r.uri).split('/').pop()
    if (post.firstComment) {
      try {
        const ref = { uri: r.uri, cid: r.cid }
        await create({
          $type: 'app.bsky.feed.post',
          text: post.firstComment,
          createdAt: new Date().toISOString(),
          facets: facets(post.firstComment),
          reply: { root: ref, parent: ref }
        })
      } catch {
        /* non-fatal */
      }
    }
    return { id: r.uri, url: `https://bsky.app/profile/${tokens.extra?.handle ?? account.handle.replace('@', '')}/post/${rkey}` }
  },

  async fetchFollowers(account) {
    const p = await http(`${PUBLIC}/xrpc/app.bsky.actor.getProfile?${form({ actor: account.externalId })}`)
    return num(p.followersCount)
  },

  async fetchPosts(account: Account, _t: Tokens, _c, limit = 50): Promise<RemotePost[]> {
    const r = await http(
      `${PUBLIC}/xrpc/app.bsky.feed.getAuthorFeed?${form({ actor: account.externalId, limit: Math.min(limit, 100), filter: 'posts_no_replies' })}`
    )
    return (r.feed ?? [])
      .filter((f: any) => !f.reason && f.post.author?.did === account.externalId)
      .map((f: any): RemotePost => {
        const p = f.post
        const rkey = String(p.uri).split('/').pop()
        const e = p.embed
        const kind = e?.$type?.includes('video') ? 'video' : e?.$type?.includes('images') ? 'image' : 'text'
        return {
          id: p.uri,
          accountId: account.id,
          platform: 'bluesky',
          text: p.record?.text ?? '',
          url: `https://bsky.app/profile/${account.handle.replace('@', '')}/post/${rkey}`,
          thumbnail: e?.thumbnail ?? e?.images?.[0]?.thumb,
          publishedAt: Date.parse(p.record?.createdAt ?? p.indexedAt),
          kind,
          metrics: {
            ...emptyMetrics(),
            likes: num(p.likeCount),
            comments: num(p.replyCount),
            shares: num(p.repostCount) + num(p.quoteCount),
            saves: num(p.bookmarkCount)
          }
        }
      })
  }
}
