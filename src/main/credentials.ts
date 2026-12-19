import type { Credentials, PlatformId } from '@shared/types'
import { PLATFORMS } from '@shared/platforms'
import { data, getToken, setToken } from './store'

/**
 * Developer-app credentials baked in at build time (MAIN_VITE_<PLATFORM>_CLIENT_ID / _CLIENT_SECRET).
 * When present, end users only click Connect and sign in with their normal login.
 * A user's own credentials from Settings take priority.
 */
const env = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {})

const KEYS: Partial<Record<PlatformId, string>> = {
  youtube: 'YOUTUBE',
  facebook: 'FACEBOOK',
  threads: 'THREADS',
  tiktok: 'TIKTOK',
  x: 'X',
  linkedin: 'LINKEDIN'
}

const bundled = (p: PlatformId): Credentials | undefined => {
  const k = KEYS[p]
  const id = k ? env[`MAIN_VITE_${k}_CLIENT_ID`] : undefined
  return id ? { clientId: id, clientSecret: env[`MAIN_VITE_${k}_CLIENT_SECRET`] ?? '' } : undefined
}

/** Instagram signs in through the Facebook (Meta) app. */
export const credentialKey = (p: PlatformId): PlatformId => (p === 'instagram' ? 'facebook' : p)

/** Credentials the user typed in. Kept in the encrypted store, never in the plain settings file. */
function stored(k: PlatformId): Credentials | undefined {
  const t = getToken('cred:' + k)
  if (!t) return undefined
  try {
    const c = JSON.parse(t.accessToken) as Credentials
    return c.clientId ? c : undefined
  } catch {
    return undefined
  }
}

export function saveUserCreds(all: Partial<Record<PlatformId, Credentials>>): void {
  const shown: Partial<Record<PlatformId, Credentials>> = {}
  for (const [p, c] of Object.entries(all) as [PlatformId, Credentials][]) {
    if (!c?.clientId) continue
    const old = stored(p)
    // The UI never receives secrets back, so a blank secret on an unchanged ID means keep the saved one.
    if (!(old && old.clientId === c.clientId && !c.clientSecret)) setToken('cred:' + p, { accessToken: JSON.stringify(c) })
    shown[p] = { clientId: c.clientId, clientSecret: '' }
  }
  data().settings.credentials = shown
}

export function getCreds(platform: PlatformId): Credentials | undefined {
  const k = credentialKey(platform)
  return stored(k) ?? bundled(k)
}

export type CredStatus = 'custom' | 'bundled' | 'none' | 'not-needed'

export function credentialStatus(): Record<PlatformId, CredStatus> {
  const out = {} as Record<PlatformId, CredStatus>
  for (const id of Object.keys(PLATFORMS) as PlatformId[]) {
    if (!PLATFORMS[id].needsApp) out[id] = 'not-needed'
    else if (stored(credentialKey(id))) out[id] = 'custom'
    else out[id] = bundled(credentialKey(id)) ? 'bundled' : 'none'
  }
  return out
}
