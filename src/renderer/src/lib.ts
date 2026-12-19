import type { MediaItem, PostDraft } from '@shared/types'

export const uid = (p = ''): string => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)

export const emptyDraft = (): PostDraft => ({
  id: uid('d_'),
  media: [],
  caption: '',
  title: '',
  hashtags: '',
  firstComment: '',
  privacy: 'public',
  targets: [],
  overrides: {},
  createdAt: Date.now(),
  updatedAt: Date.now()
})

export function compact(n: number): string {
  if (!Number.isFinite(n)) return '0'
  const abs = Math.abs(n)
  if (abs >= 1e9) return (n / 1e9).toFixed(abs >= 1e10 ? 0 : 1).replace(/\.0$/, '') + 'B'
  if (abs >= 1e6) return (n / 1e6).toFixed(abs >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M'
  if (abs >= 1e3) return (n / 1e3).toFixed(abs >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'K'
  return String(Math.round(n))
}

export const full = (n: number): string => Math.round(n).toLocaleString()

export function pct(cur: number, prev: number): number | null {
  if (!prev) return cur ? null : 0
  return ((cur - prev) / prev) * 100
}

export function bytes(n: number): string {
  if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(1) + ' GB'
  if (n >= 1024 ** 2) return (n / 1024 ** 2).toFixed(1) + ' MB'
  return Math.max(1, Math.round(n / 1024)) + ' KB'
}

export function ago(t: number): string {
  const s = Math.round((Date.now() - t) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export const fmtDateTime = (t: number): string =>
  new Date(t).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** Value for <input type="datetime-local"> in local time. */
export function toLocalInput(t: number): string {
  const d = new Date(t)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const hourLabel = (h: number): string => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`

/** Next date at the given weekday/hour, strictly in the future. */
export function nextSlot(weekday: number, hour: number): number {
  const d = new Date()
  d.setMinutes(0, 0, 0)
  d.setHours(hour)
  let add = (weekday - d.getDay() + 7) % 7
  if (add === 0 && d.getTime() <= Date.now() + 15 * 60_000) add = 7
  d.setDate(d.getDate() + add)
  return d.getTime()
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e) => {
        clearTimeout(t)
        reject(e)
      }
    )
  })
}

function drawThumb(src: CanvasImageSource, w: number, h: number): string {
  const max = 360
  const scale = Math.min(1, max / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * scale))
  c.height = Math.max(1, Math.round(h * scale))
  c.getContext('2d')?.drawImage(src, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.75)
}

/** Reads duration, size and a thumbnail using the browser's own decoders. Formats it cannot decode simply get no thumbnail. */
export async function probeMedia(item: MediaItem): Promise<MediaItem> {
  const url = window.api.media.url(item.path)
  try {
    if (item.kind === 'image') {
      const img = new Image()
      img.src = url
      await withTimeout(img.decode(), 8000)
      return { ...item, width: img.naturalWidth, height: img.naturalHeight, thumb: drawThumb(img, img.naturalWidth, img.naturalHeight) }
    }
    const v = document.createElement('video')
    v.muted = true
    v.preload = 'metadata'
    v.src = url
    await withTimeout(new Promise<void>((res, rej) => {
      v.onloadedmetadata = () => res()
      v.onerror = () => rej(new Error('decode'))
    }), 8000)
    const out: MediaItem = { ...item, durationSec: v.duration, width: v.videoWidth, height: v.videoHeight }
    try {
      v.currentTime = Math.min(1, v.duration * 0.1)
      await withTimeout(new Promise<void>((res) => (v.onseeked = () => res())), 5000)
      out.thumb = drawThumb(v, v.videoWidth, v.videoHeight)
    } catch {
      /* thumbnail is optional */
    }
    v.removeAttribute('src')
    v.load()
    return out
  } catch {
    return item
  }
}

export function classNames(...c: (string | false | null | undefined)[]): string {
  return c.filter(Boolean).join(' ')
}
