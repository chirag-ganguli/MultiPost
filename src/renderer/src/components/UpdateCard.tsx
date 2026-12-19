import { useState } from 'react'
import { Btn, Icon } from '../ui'
import { useApp } from '../state'

/** Sidebar notice shown only while an update is available, downloading or ready. */
export function UpdateCard(): JSX.Element | null {
  const { update, toast, go } = useApp()
  const [busy, setBusy] = useState(false)
  if (!update || !['available', 'downloading', 'ready'].includes(update.status)) return null

  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  const inApp = update.mode === 'in-app'

  return (
    <div className="update-card" role="status">
      <div className="update-title">
        <Icon name="download" size={15} />
        {update.status === 'ready' ? 'Update ready' : update.status === 'downloading' ? 'Downloading update' : 'Update available'}
      </div>
      <div className="small muted">
        {update.status === 'ready'
          ? inApp ? `Restart to install ${update.version}.` : `${update.version} saved to Downloads.`
          : `MultiPost ${update.version} is out. You have ${update.currentVersion}.`}
      </div>
      {update.status === 'downloading' && (
        <div className="bar"><span style={{ width: `${update.percent ?? 0}%` }} /></div>
      )}
      <div className="row gap">
        {update.status === 'available' && (
          <Btn variant="primary" disabled={busy} onClick={() => void run(() => window.api.updates.install())}>
            {inApp ? 'Update' : 'Download'}
          </Btn>
        )}
        {update.status === 'ready' && (
          <Btn variant="primary" disabled={busy} onClick={() => void run(() => window.api.updates.restart())}>
            {inApp ? 'Restart and update' : 'Open installer'}
          </Btn>
        )}
        <button className="link small" onClick={() => go('settings')}>Details</button>
      </div>
    </div>
  )
}
