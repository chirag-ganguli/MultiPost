import type { Account, Credentials, PlatformInfo, RemotePost } from '@shared/types'
import type { ResolvedPost } from '@shared/resolve'
import type { Tokens } from '../store'

export interface ConnectContext {
  creds?: Credentials
  port: number
  fields?: { identifier?: string; password?: string }
}

export interface ConnectedAccount {
  account: Omit<Account, 'connectedAt'>
  tokens: Tokens
}

export interface PublishContext {
  account: Account
  tokens: Tokens
  creds?: Credentials
  post: ResolvedPost
  signal: AbortSignal
  autoShorts: boolean
  /** progress 0..100 plus optional status text; phase flips status uploading -> processing. */
  report: (progress: number, message?: string, phase?: 'uploading' | 'processing') => void
}

export interface PublishResult {
  id: string
  url?: string
}

export interface Provider {
  info: PlatformInfo
  connect(ctx: ConnectContext): Promise<ConnectedAccount[]>
  /** Returns fresh tokens (may be the same object). Throws if the user must reconnect. */
  refresh(tokens: Tokens, creds?: Credentials): Promise<Tokens>
  publish(ctx: PublishContext): Promise<PublishResult>
  fetchPosts(account: Account, tokens: Tokens, creds?: Credentials, limit?: number): Promise<RemotePost[]>
  fetchFollowers(account: Account, tokens: Tokens, creds?: Credentials): Promise<number | undefined>
}

export class ReconnectError extends Error {
  constructor(message = 'Your session expired. Reconnect this account.') {
    super(message)
    this.name = 'ReconnectError'
  }
}

export class RetryableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RetryableError'
  }
}
