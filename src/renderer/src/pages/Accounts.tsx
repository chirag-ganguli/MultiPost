import { useEffect, useState } from 'react'
import { PLATFORMS, PLATFORM_LIST, redirectUri } from '@shared/platforms'
import { SETUP_STEPS } from '@shared/setup'
import type { Account, PlatformId } from '@shared/types'
import { Avatar, Btn, Field, Icon, Modal, PlatformDot, Spinner } from '../ui'
import { compact } from '../lib'
import { useApp } from '../state'

export function Accounts(): JSX.Element {
  const { accounts, reloadAccounts, settings, toast } = useApp()
  const [setup, setSetup] = useState<PlatformId | null>(null)
  const [bsky, setBsky] = useState(false)
  const [connecting, setConnecting] = useState<PlatformId | null>(null)
  const [status, setStatus] = useState<Record<string, string>>({})
  const refreshStatus = (): void => void window.api.platforms.status().then(setStatus)
  useEffect(refreshStatus, [settings?.credentials])

  const credKey = (p: PlatformId): PlatformId => (p === 'instagram' ? 'facebook' : p)
  const hasCreds = (p: PlatformId): boolean => status[p] !== 'none'

  const connect = async (p: PlatformId): Promise<void> => {
    if (PLATFORMS[p].authType === 'password') return setBsky(true)
    if (!hasCreds(p)) return setSetup(credKey(p))
    setConnecting(p)
    try {
      const added = await window.api.accounts.connect(p)
      await reloadAccounts()
      toast(`Connected ${added.map((a) => a.name).join(', ')}`, 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setConnecting(null)
    }
  }

  const remove = async (a: Account): Promise<void> => {
    await window.api.accounts.remove(a.id)
    await reloadAccounts()
    toast(`Removed ${a.name}`)
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Accounts</h1>
          <p className="muted">Connect the profiles you want to publish to and track. Logins are stored encrypted on this computer.</p>
        </div>
      </div>

      <div className="plat-grid">
        {PLATFORM_LIST.map((p) => {
          const mine = accounts.filter((a) => a.platform === p.id)
          return (
            <section key={p.id} className="card plat">
              <div className="row gap">
                <PlatformDot platform={p.id} size={34} />
                <div className="grow">
                  <div className="strong">{p.name}</div>
                  <div className="muted small">
                    {p.video && 'Video'}{p.image && ' · Images'}{p.text && ' · Text'} · up to {p.maxCaption.toLocaleString()} chars
                  </div>
                </div>
                {p.needsApp && (
                  <button className="icon-btn" title="Use your own developer app" aria-label={`${p.name} developer app`} onClick={() => setSetup(credKey(p.id))}>
                    <Icon name="settings" size={16} />
                  </button>
                )}
              </div>

              {mine.length > 0 && (
                <div className="list">
                  {mine.map((a) => (
                    <div key={a.id} className="list-row">
                      <Avatar account={a} size={32} />
                      <div className="grow">
                        <div className="strong ellipsis">{a.name}</div>
                        <div className="muted small ellipsis">{a.handle}{a.followers !== undefined ? ` · ${compact(a.followers)} followers` : ''}</div>
                      </div>
                      {a.needsReconnect && <Btn variant="primary" onClick={() => void connect(p.id)}>Reconnect</Btn>}
                      <button className="icon-btn" aria-label={`Remove ${a.name}`} onClick={() => void remove(a)}>
                        <Icon name="trash" size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="row gap">
                <Btn variant={mine.length ? 'default' : 'primary'} icon="plus" disabled={connecting !== null} onClick={() => void connect(p.id)}>
                  {p.id === 'instagram' ? 'Connect via Facebook login' : mine.length ? 'Add another' : 'Connect'}
                </Btn>
              </div>
              {p.needsApp && !hasCreds(p.id) && mine.length === 0 && <div className="muted small">Needs a free developer app first. Click Connect for steps.</div>}
            </section>
          )
        })}
      </div>

      {setup && <SetupModal platform={setup} onClose={() => setSetup(null)} onSaved={(p) => { setSetup(null); void connect(p) }} />}
      {bsky && <BlueskyModal onClose={() => setBsky(false)} />}
      {connecting && (
        <Modal title={`Connecting ${PLATFORMS[connecting].name}`} onClose={() => { void window.api.accounts.cancelConnect() }} width={420}>
          <div className="row gap"><Spinner size={20} /><span>Finish signing in with your browser, then come back here.</span></div>
          <div className="row end mt"><Btn onClick={() => void window.api.accounts.cancelConnect()}>Cancel</Btn></div>
        </Modal>
      )}
    </div>
  )
}

function SetupModal({ platform, onClose, onSaved }: { platform: PlatformId; onClose: () => void; onSaved: (p: PlatformId) => void }): JSX.Element {
  const { settings, updateSettings, toast } = useApp()
  const info = PLATFORMS[platform]
  const cur = settings?.credentials[platform]
  const [id, setId] = useState(cur?.clientId ?? '')
  const [secret, setSecret] = useState('')
  const uri = redirectUri(settings?.oauthPort)
  const idLabel = platform === 'tiktok' ? 'Client key' : platform === 'facebook' ? 'App ID' : 'Client ID'
  const secretOptional = platform === 'x'
  const label = platform === 'facebook' ? 'Facebook & Instagram' : info.name

  return (
    <Modal title={`${label}: developer app`} onClose={onClose} width={560}>
      <p className="muted">
        {platform === 'threads' ? 'Threads uses its own app ID and secret (found under Use cases > Threads API in your Meta app). ' : ''}
        {SETUP_STEPS[platform] ? '' : info.setupNote}
      </p>
      {SETUP_STEPS[platform] && <ol className="steps">{SETUP_STEPS[platform]!.map((s) => <li key={s}>{s}</li>)}</ol>}
      <div className="notice stack-sm">
        <div className="row between">
          <span>Redirect URI to register:</span>
          <button className="link" onClick={() => { void navigator.clipboard.writeText(uri); toast('Copied') }}>Copy</button>
        </div>
        <code>{uri}</code>
      </div>
      <button className="link" onClick={() => void window.api.open(info.devUrl)}>Open developer portal <Icon name="external" size={12} /></button>
      <Field label={idLabel}><input value={id} onChange={(e) => setId(e.target.value.trim())} autoFocus /></Field>
      <Field label={secretOptional ? 'Client secret (optional)' : 'Client secret'}><input type="password" value={secret} placeholder={cur?.clientId ? 'Saved. Leave blank to keep it.' : ''} onChange={(e) => setSecret(e.target.value.trim())} /></Field>
      <div className="row end gap mt">
        <Btn onClick={onClose}>Cancel</Btn>
        <Btn
          variant="primary"
          disabled={!id || (!secret && !secretOptional && !(cur?.clientId && cur.clientId === id))}
          onClick={async () => {
            await updateSettings({ credentials: { ...settings?.credentials, [platform]: { clientId: id, clientSecret: secret } } })
            onSaved(platform === 'facebook' ? 'facebook' : platform)
          }}
        >
          Save and connect
        </Btn>
      </div>
    </Modal>
  )
}

function BlueskyModal({ onClose }: { onClose: () => void }): JSX.Element {
  const { reloadAccounts, toast } = useApp()
  const [handle, setHandle] = useState('')
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const submit = async (): Promise<void> => {
    setBusy(true)
    setErr('')
    try {
      const r = await window.api.accounts.connect('bluesky', { identifier: handle, password: pw })
      await reloadAccounts()
      toast(`Connected ${r[0]?.handle}`, 'success')
      onClose()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Connect Bluesky" onClose={onClose} width={440}>
      <p className="muted">Use an App Password, never your main password.</p>
      <button className="link" onClick={() => void window.api.open(PLATFORMS.bluesky.devUrl)}>Create an App Password <Icon name="external" size={12} /></button>
      <Field label="Handle"><input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="you.bsky.social" autoFocus /></Field>
      <Field label="App Password"><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="xxxx-xxxx-xxxx-xxxx" onKeyDown={(e) => e.key === 'Enter' && handle && pw && void submit()} /></Field>
      {err && <div className="bad-text small">{err}</div>}
      <div className="row end gap mt">
        <Btn onClick={onClose}>Cancel</Btn>
        <Btn variant="primary" disabled={!handle || !pw || busy} onClick={() => void submit()}>{busy ? 'Connecting…' : 'Connect'}</Btn>
      </div>
    </Modal>
  )
}
