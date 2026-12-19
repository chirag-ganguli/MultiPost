import { createServer, Server } from 'http'
import { createHash, randomBytes } from 'crypto'
import { shell } from 'electron'

export interface OAuthResult {
  code: string
  verifier: string
  redirectUri: string
}

export const b64url = (b: Buffer): string => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export function makePkce(): { verifier: string; challenge: string; challengeHex: string } {
  const verifier = b64url(randomBytes(48))
  const digest = createHash('sha256').update(verifier).digest()
  return { verifier, challenge: b64url(digest), challengeHex: digest.toString('hex') }
}

let active: Server | null = null
let cancelActive: (() => void) | null = null

export function cancelOAuth(): void {
  cancelActive?.()
}

const PAGE = (title: string, body: string): string => `<!doctype html><meta charset="utf-8"><title>${title}</title>
<body style="font-family:system-ui;background:#0b0b12;color:#fff;display:grid;place-items:center;height:100vh;margin:0">
<div style="text-align:center"><h1 style="font-size:22px">${title}</h1><p style="opacity:.7">${body}</p></div></body>`

/**
 * Opens the system browser at `buildUrl(redirectUri, state)` and waits for the loopback redirect.
 * Only one flow can run at a time; starting a new one cancels the previous.
 */
export async function runOAuth(
  port: number,
  buildUrl: (redirectUri: string, state: string, pkce: ReturnType<typeof makePkce>) => string
): Promise<OAuthResult> {
  cancelActive?.()
  const state = b64url(randomBytes(16))
  const pkce = makePkce()
  const redirectUri = `http://127.0.0.1:${port}/callback`

  return new Promise<OAuthResult>((resolve, reject) => {
    const timeout = setTimeout(() => {
      server.close()
      active = null
      cancelActive = null
      reject(new Error('Sign-in timed out after 5 minutes.'))
    }, 5 * 60 * 1000)
    cancelActive = () => {
      clearTimeout(timeout)
      server.close()
      active = null
      cancelActive = null
      reject(new Error('Sign-in canceled.'))
    }

    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`)
      if (url.pathname !== '/callback') {
        res.writeHead(404).end()
        return
      }
      const err = url.searchParams.get('error_description') || url.searchParams.get('error')
      const code = url.searchParams.get('code')
      const gotState = url.searchParams.get('state')
      const done = (): void => {
        clearTimeout(timeout)
        server.close()
        active = null
        cancelActive = null
      }
      if (err) {
        res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE('Connection failed', 'You can close this tab.'))
        done()
        reject(new Error(err))
      } else if (!code || gotState !== state) {
        res.writeHead(400, { 'content-type': 'text/html' }).end(PAGE('Invalid response', 'State mismatch.'))
        done()
        reject(new Error('OAuth state mismatch. Please try again.'))
      } else {
        res
          .writeHead(200, { 'content-type': 'text/html' })
          .end(PAGE('Connected to MultiPost', 'You can close this tab and return to the app.'))
        done()
        resolve({ code, verifier: pkce.verifier, redirectUri })
      }
    })
    active = server
    server.on('error', (e: NodeJS.ErrnoException) => {
      clearTimeout(timeout)
      active = null
      reject(
        new Error(
          e.code === 'EADDRINUSE'
            ? `Port ${port} is in use. Change the sign-in port in Settings.`
            : `Could not start sign-in listener: ${e.message}`
        )
      )
    })
    server.listen(port, '127.0.0.1', () => {
      shell.openExternal(buildUrl(redirectUri, state, pkce)).catch(reject)
    })
  })
}
