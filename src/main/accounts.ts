import type { Account, ConnectFields, PlatformId } from '@shared/types'
import { PLATFORMS } from '@shared/platforms'
import { data, deleteToken, getToken, save, setToken, type Tokens } from './store'
import { providers } from './providers'
import { getCreds } from './credentials'
import { ReconnectError } from './providers/types'

export function listAccounts(): Account[] {
  return data().accounts
}

export function getAccount(id: string): Account | undefined {
  return data().accounts.find((a) => a.id === id)
}

export async function connectAccount(platform: PlatformId, fields?: ConnectFields): Promise<Account[]> {
  const p = providers[platform]
  const s = data().settings
  const connected = await p.connect({ creds: getCreds(platform), port: s.oauthPort, fields })
  const added: Account[] = []
  for (const c of connected) {
    setToken(c.account.id, c.tokens)
    const existing = data().accounts.find((a) => a.id === c.account.id)
    const acc: Account = { ...c.account, connectedAt: existing?.connectedAt ?? Date.now(), needsReconnect: false }
    if (existing) Object.assign(existing, acc)
    else data().accounts.push(acc)
    added.push(acc)
  }
  save()
  return added
}

export function removeAccount(id: string): void {
  const d = data()
  d.accounts = d.accounts.filter((a) => a.id !== id)
  delete d.postsCache[id]
  delete d.snapshots[id]
  d.settings.defaultTargets = d.settings.defaultTargets.filter((t) => t !== id)
  deleteToken(id)
  save()
}

/** Tokens guaranteed to be valid now, refreshing and persisting them if needed. */
export async function freshTokens(account: Account): Promise<Tokens> {
  const t = getToken(account.id)
  if (!t) {
    account.needsReconnect = true
    save()
    throw new ReconnectError(`No saved login for ${account.name}. Reconnect this account.`)
  }
  try {
    const next = await providers[account.platform].refresh(t, getCreds(account.platform))
    if (next !== t) setToken(account.id, next)
    if (account.needsReconnect) {
      account.needsReconnect = false
      save()
    }
    return next
  } catch (e) {
    if (e instanceof ReconnectError) {
      account.needsReconnect = true
      save()
    }
    throw e
  }
}

export const platformName = (p: PlatformId): string => PLATFORMS[p].name
