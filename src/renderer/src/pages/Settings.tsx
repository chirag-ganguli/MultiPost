import { useState } from 'react'
import { Btn, Field, Icon, Segmented, Spinner, Toggle } from '../ui'
import { useApp } from '../state'

export function Settings(): JSX.Element {
  const { settings, updateSettings, toast, accounts, update } = useApp()
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const [tags, setTags] = useState('')
  const [port, setPort] = useState(String(settings?.oauthPort ?? 53682))
  if (!settings) return <div className="page" />
  const rnd = (): string => Math.random().toString(36).slice(2)

  return (
    <div className="page narrow">
      <div className="page-head"><div><h1>Settings</h1></div></div>

      <section className="card">
        <h2>About and updates</h2>
        <div className="setting">
          <div>
            <div className="strong">MultiPost {update?.currentVersion}</div>
            <div className="muted small">
              {update?.status === 'checking' && 'Checking for updates…'}
              {update?.status === 'up-to-date' && 'You are on the latest version.'}
              {update?.status === 'available' && `Version ${update.version} is available.`}
              {update?.status === 'downloading' && `Downloading ${update.percent ?? 0}%`}
              {update?.status === 'ready' && 'Update downloaded.'}
              {update?.status === 'unconfigured' && 'Update source is not set up in this build.'}
              {update?.status === 'error' && <span className="bad-text">{update.error}</span>}
              {(!update || update.status === 'idle') && 'Not checked yet.'}
            </div>
          </div>
          <Btn disabled={busy || update?.status === 'checking' || update?.status === 'downloading'} onClick={async () => { setBusy(true); try { await window.api.updates.check() } finally { setBusy(false) } }}>
            {update?.status === 'checking' ? <Spinner /> : <Icon name="refresh" size={16} />} Check for updates
          </Btn>
        </div>
        {update?.status === 'available' && update.notes && <pre className="notes">{update.notes}</pre>}
        {update?.url && update.status === 'available' && <button className="link" onClick={() => void window.api.open(update.url!)}>View release on GitHub <Icon name="external" size={12} /></button>}
        <div className="setting"><div><div className="strong">Check automatically</div><div className="muted small">At startup and every few hours. Only contacts GitHub.</div></div>
          <Toggle on={settings.autoCheckUpdates} onChange={(v) => void updateSettings({ autoCheckUpdates: v })} label="Check for updates automatically" />
        </div>
      </section>

      <section className="card">
        <h2>General</h2>
        <div className="setting"><div><div className="strong">Theme</div></div>
          <Segmented value={settings.theme} onChange={(v) => void updateSettings({ theme: v })} options={[{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
        </div>
        <div className="setting"><div><div className="strong">Keep running in the tray</div><div className="muted small">Closing the window keeps scheduled posts publishing.</div></div>
          <Toggle on={settings.trayOnClose} onChange={(v) => void updateSettings({ trayOnClose: v })} label="Keep running in the tray" />
        </div>
        <div className="setting"><div><div className="strong">Start at login</div><div className="muted small">Takes effect in the installed app.</div></div>
          <Toggle on={settings.openAtLogin} onChange={(v) => void updateSettings({ openAtLogin: v })} label="Start at login" />
        </div>
        <div className="setting"><div><div className="strong">Notifications</div><div className="muted small">Desktop alert when a post finishes.</div></div>
          <Toggle on={settings.notifications} onChange={(v) => void updateSettings({ notifications: v })} label="Notifications" />
        </div>
        <div className="setting"><div><div className="strong">Auto-tag Shorts</div><div className="muted small">Adds #Shorts to vertical YouTube videos of 3 minutes or less.</div></div>
          <Toggle on={settings.autoShorts} onChange={(v) => void updateSettings({ autoShorts: v })} label="Auto-tag Shorts" />
        </div>
      </section>

      <section className="card">
        <h2>Default accounts</h2>
        <p className="muted small">Pre-selected whenever the app starts.</p>
        <div className="chips">
          {accounts.map((a) => {
            const on = settings.defaultTargets.includes(a.id)
            return (
              <button key={a.id} className={on ? 'chip-btn on' : 'chip-btn'} onClick={() => void updateSettings({ defaultTargets: on ? settings.defaultTargets.filter((x) => x !== a.id) : [...settings.defaultTargets, a.id] })}>
                {on && <Icon name="check" size={13} />} {a.name}
              </button>
            )
          })}
          {!accounts.length && <span className="muted small">No accounts yet.</span>}
        </div>
      </section>

      <section className="card">
        <h2>Hashtag sets</h2>
        <div className="list">
          {settings.hashtagSets.map((s) => (
            <div key={s.id} className="list-row">
              <div className="grow"><div className="strong">{s.name}</div><div className="muted small ellipsis">{s.tags}</div></div>
              <button className="icon-btn" aria-label={`Delete ${s.name}`} onClick={() => void updateSettings({ hashtagSets: settings.hashtagSets.filter((x) => x.id !== s.id) })}><Icon name="trash" size={15} /></button>
            </div>
          ))}
        </div>
        <div className="row gap wrap">
          <input style={{ width: 160 }} placeholder="Set name" value={name} onChange={(e) => setName(e.target.value)} />
          <input className="grow" placeholder="#tag1 #tag2 #tag3" value={tags} onChange={(e) => setTags(e.target.value)} />
          <Btn disabled={!name.trim() || !tags.trim()} icon="plus" onClick={() => { void updateSettings({ hashtagSets: [...settings.hashtagSets, { id: rnd(), name: name.trim(), tags: tags.trim() }] }); setName(''); setTags('') }}>Add</Btn>
        </div>
      </section>

      <section className="card">
        <h2>Caption templates</h2>
        {settings.templates.length === 0 && <p className="muted small">Save templates from the New post screen.</p>}
        <div className="list">
          {settings.templates.map((t) => (
            <div key={t.id} className="list-row">
              <div className="grow"><div className="strong">{t.name}</div><div className="muted small ellipsis">{t.caption}</div></div>
              <button className="icon-btn" aria-label={`Delete ${t.name}`} onClick={() => void updateSettings({ templates: settings.templates.filter((x) => x.id !== t.id) })}><Icon name="trash" size={15} /></button>
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>Sign-in</h2>
        <Field label="Local sign-in port" hint="Redirect URI is http://127.0.0.1:PORT/callback. Re-register it in your developer apps if you change this.">
          <div className="row gap">
            <input style={{ width: 120 }} inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))} />
            <Btn onClick={async () => { try { await updateSettings({ oauthPort: Number(port) }); toast('Saved', 'success') } catch (e) { toast((e as Error).message, 'error') } }}>Save</Btn>
          </div>
        </Field>
      </section>
    </div>
  )
}
