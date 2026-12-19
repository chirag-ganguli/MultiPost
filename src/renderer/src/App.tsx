import { useEffect } from 'react'
import { Icon, type IconName } from './ui'
import { AppProvider, useApp, type Page } from './state'
import { Compose } from './pages/Compose'
import { Queue } from './pages/Queue'
import { Content } from './pages/Content'
import { Analytics } from './pages/Analytics'
import { Accounts } from './pages/Accounts'
import { Settings } from './pages/Settings'
import { classNames } from './lib'
import { UpdateCard } from './components/UpdateCard'

const NAV: { id: Page; label: string; icon: IconName }[] = [
  { id: 'compose', label: 'New post', icon: 'compose' },
  { id: 'queue', label: 'Queue', icon: 'queue' },
  { id: 'content', label: 'Content', icon: 'content' },
  { id: 'analytics', label: 'Analytics', icon: 'analytics' },
  { id: 'accounts', label: 'Accounts', icon: 'accounts' }
]

function Shell(): JSX.Element {
  const { page, go, jobs, toasts, dismissToast, settings } = useApp()
  const active = jobs.filter((j) => j.status === 'running').length
  const scheduled = jobs.filter((j) => j.status === 'scheduled').length

  useEffect(() => {
    document.body.classList.add(`os-${window.api.os}`)
  }, [])

  // Cmd/Ctrl + 1..5 switch pages.
  useEffect(() => {
    const h = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const i = Number(e.key) - 1
      if (i >= 0 && i < NAV.length) {
        e.preventDefault()
        go(NAV[i].id)
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [go])

  return (
    <div className="shell">
      <nav className="sidebar">
        <div className="brand">
          <span className="logo"><Icon name="send" size={16} /></span>
          <span>MultiPost</span>
        </div>
        {NAV.map((n) => (
          <button key={n.id} className={classNames('nav', page === n.id && 'active')} onClick={() => go(n.id)}>
            <Icon name={n.icon} />
            <span>{n.label}</span>
            {n.id === 'queue' && (active > 0 || scheduled > 0) && <span className="badge">{active || scheduled}</span>}
          </button>
        ))}
        <div className="grow" />
        <UpdateCard />
        <button className={classNames('nav', page === 'settings' && 'active')} onClick={() => go('settings')}>
          <Icon name="settings" />
          <span>Settings</span>
        </button>
      </nav>
      <main className="content">
        <div className="drag-strip" />
        <div hidden={page !== 'compose'}><Compose /></div>
        {page === 'queue' && <Queue />}
        {page === 'content' && <Content />}
        {page === 'analytics' && <Analytics />}
        {page === 'accounts' && <Accounts />}
        {page === 'settings' && settings && <Settings />}
      </main>
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={classNames('toast', t.kind)} onClick={() => dismissToast(t.id)}>
            <Icon name={t.kind === 'error' ? 'alert' : t.kind === 'success' ? 'check' : 'info'} size={16} />
            <span className="pre">{t.text}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function App(): JSX.Element {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  )
}
