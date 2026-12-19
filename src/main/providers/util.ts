import { open, stat } from 'fs/promises'
import { RetryableError } from './types'

export interface HttpOpts {
  method?: string
  headers?: Record<string, string>
  body?: BodyInit | Buffer | null
  signal?: AbortSignal
  /** Return raw Response instead of parsing JSON. */
  raw?: boolean
}

function describe(body: unknown): string {
  if (!body) return ''
  if (typeof body === 'string') return body.slice(0, 400)
  const b = body as Record<string, any>
  const e = b.error ?? b.errors ?? b
  if (typeof e === 'string') return b.error_description ? `${e}: ${b.error_description}` : e
  if (Array.isArray(e)) return e.map((x) => x.message ?? x.detail ?? JSON.stringify(x)).join('; ')
  return (
    e.message ?? e.error_user_msg ?? b.detail ?? b.title ?? b.message ?? JSON.stringify(b).slice(0, 400)
  )
}

/** fetch + JSON with readable errors. 429/5xx become RetryableError. */
export async function http<T = any>(url: string, opts: HttpOpts = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, { method: opts.method ?? 'GET', headers: opts.headers, body: opts.body as BodyInit | null | undefined, signal: opts.signal })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new RetryableError(`Network error: ${(e as Error).message}`)
  }
  if (opts.raw) return res as unknown as T
  const text = await res.text()
  let body: unknown = text
  try {
    body = text ? JSON.parse(text) : {}
  } catch {
    /* keep text */
  }
  if (!res.ok) {
    const msg = `${res.status} ${describe(body) || res.statusText}`
    if (res.status === 429 || res.status >= 500) throw new RetryableError(msg)
    const err = new Error(msg) as Error & { status: number; body: unknown }
    err.status = res.status
    err.body = body
    throw err
  }
  return body as T
}

export const form = (o: Record<string, string | number | undefined>): string =>
  new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString()

export const qs = form

export async function fileSize(path: string): Promise<number> {
  return (await stat(path)).size
}

/** Reads [start, start+length) from a file without loading the entire file. */
export async function readChunk(path: string, start: number, length: number): Promise<Buffer> {
  const fh = await open(path, 'r')
  try {
    const buf = Buffer.alloc(length)
    const { bytesRead } = await fh.read(buf, 0, length, start)
    return bytesRead === length ? buf : buf.subarray(0, bytesRead)
  } finally {
    await fh.close()
  }
}

export const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'))
    const onAbort = (): void => {
      clearTimeout(t)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })

export async function poll<T>(
  fn: () => Promise<T | undefined>,
  opts: { intervalMs: number; timeoutMs: number; signal?: AbortSignal; what: string }
): Promise<T> {
  const end = Date.now() + opts.timeoutMs
  while (Date.now() < end) {
    const r = await fn()
    if (r !== undefined) return r
    await sleep(opts.intervalMs, opts.signal)
  }
  throw new Error(`Timed out waiting for ${opts.what}.`)
}

export function mimeFor(path: string, fallback = 'application/octet-stream'): string {
  const ext = path.toLowerCase().split('.').pop()
  const map: Record<string, string> = {
    mp4: 'video/mp4',
    mov: 'video/quicktime',
    m4v: 'video/mp4',
    webm: 'video/webm',
    avi: 'video/x-msvideo',
    mkv: 'video/x-matroska',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp'
  }
  return (ext && map[ext]) || fallback
}

export const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

export const emptyMetrics = () => ({ views: 0, likes: 0, comments: 0, shares: 0, saves: 0 })
