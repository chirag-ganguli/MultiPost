import { useMemo, useState } from 'react'
import { PLATFORMS } from '@shared/platforms'
import type { PostJob } from '@shared/types'
import { Btn, Empty, Icon, Modal, PlatformDot, Segmented } from '../ui'
import { DAYS, classNames, fmtDateTime, toLocalInput } from '../lib'
import { useApp } from '../state'
import { statusLabel } from './Compose'

type View = 'upcoming' | 'history' | 'calendar'

export function Queue(): JSX.Element {
  const { jobs } = useApp()
  const [view, setView] = useState<View>('upcoming')
  const upcoming = jobs.filter((j) => j.status === 'scheduled' || j.status === 'running').sort((a, b) => (a.scheduledAt ?? a.createdAt) - (b.scheduledAt ?? b.createdAt))
  const history = jobs.filter((j) => j.status !== 'scheduled' && j.status !== 'running')
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Queue</h1>
          <p className="muted">Scheduled posts publish while MultiPost is running (it stays in the tray when you close the window).</p>
        </div>
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'upcoming', label: `Upcoming${upcoming.length ? ` (${upcoming.length})` : ''}` },
            { value: 'history', label: 'History' },
            { value: 'calendar', label: 'Calendar' }
          ]}
        />
      </div>
      {view === 'calendar' ? (
        <CalendarView jobs={jobs} />
      ) : (
        <div className="stack">
          {(view === 'upcoming' ? upcoming : history).map((j) => <JobCard key={j.id} job={j} />)}
          {(view === 'upcoming' ? upcoming : history).length === 0 && (
            <Empty icon={view === 'upcoming' ? 'clock' : 'queue'} title={view === 'upcoming' ? 'Nothing scheduled' : 'No history yet'}>
              {view === 'upcoming' ? 'Schedule a post from the New post screen.' : 'Posts you publish will show up here.'}
            </Empty>
          )}
        </div>
      )}
    </div>
  )
}

function JobCard({ job }: { job: PostJob }): JSX.Element {
  const { accounts, setDraft, setCustom, setActiveJobId, go, toast, reloadJobs } = useApp()
  const [resched, setResched] = useState(false)
  const [when, setWhen] = useState(() => job.scheduledAt ?? Date.now() + 3600_000)
  const d = job.draft
  const thumb = d.media[0]?.thumb
  const states = Object.values(job.targets)
  const text = d.title || d.caption || '(no text)'
  const fail = states.filter((t) => t.status === 'failed')

  const duplicate = (): void => {
    setDraft({ ...d, id: Math.random().toString(36).slice(2), scheduledAt: undefined, createdAt: Date.now(), updatedAt: Date.now() })
    setCustom(Object.keys(d.overrides).length > 0)
    setActiveJobId(null)
    go('compose')
  }
  const run = (p: Promise<unknown>): void => void p.catch((e: Error) => toast(e.message, 'error'))

  return (
    <article className="job">
      <div className="job-thumb" style={thumb ? { backgroundImage: `url(${thumb})` } : undefined}>
        {!thumb && <Icon name={d.media[0]?.kind === 'image' ? 'image' : d.media.length ? 'film' : 'message'} size={22} />}
      </div>
      <div className="job-body">
        <div className="row between">
          <div className="strong ellipsis">{text}</div>
          <span className={classNames('status', job.status === 'done' ? 'published' : job.status === 'partial' ? 'processing' : job.status)}>
            {job.status === 'scheduled' ? fmtDateTime(job.scheduledAt ?? 0) : job.status === 'done' ? 'Published' : job.status === 'partial' ? 'Partly published' : job.status === 'running' ? 'Publishing' : job.status === 'failed' ? 'Failed' : 'Canceled'}
          </span>
        </div>
        <div className="job-targets">
          {states.map((t) => {
            const a = accounts.find((x) => x.id === t.accountId)
            return (
              <span key={t.accountId} className={classNames('job-t', t.status)} title={`${a?.name ?? t.accountId}: ${statusLabel(t.status)}${t.error ? ' - ' + t.error : ''}`}>
                <PlatformDot platform={t.platform} size={18} />
                <span>{a?.name ?? PLATFORMS[t.platform].name}</span>
                {t.status === 'published' && t.url ? (
                  <button className="icon-btn tiny" aria-label="Open post" onClick={() => void window.api.open(t.url!)}><Icon name="external" size={12} /></button>
                ) : (
                  <em>{statusLabel(t.status)}{t.status === 'uploading' ? ` ${t.progress}%` : ''}</em>
                )}
              </span>
            )
          })}
        </div>
        {fail.length > 0 && <div className="bad-text small pre ellipsis2">{fail[0].error}</div>}
        <div className="row gap wrap">
          {job.status === 'scheduled' && (
            <>
              <Btn icon="clock" onClick={() => setResched(true)}>Reschedule</Btn>
              <Btn icon="send" onClick={() => run(window.api.jobs.reschedule(job.id, null))}>Post now</Btn>
              <Btn variant="ghost" onClick={() => run(window.api.jobs.cancel(job.id))}>Cancel</Btn>
            </>
          )}
          {job.status === 'running' && <Btn icon="stop" variant="danger" onClick={() => run(window.api.jobs.cancel(job.id))}>Cancel</Btn>}
          {(job.status === 'failed' || job.status === 'partial' || job.status === 'canceled') && states.some((t) => t.status === 'failed' || t.status === 'canceled') && (
            <Btn icon="retry" onClick={() => run(window.api.jobs.retry(job.id))}>Retry failed</Btn>
          )}
          <Btn icon="copy" variant="ghost" onClick={duplicate}>Duplicate</Btn>
          {job.status !== 'running' && (
            <Btn icon="trash" variant="ghost" onClick={() => run(window.api.jobs.remove(job.id).then(reloadJobs))}>Delete</Btn>
          )}
        </div>
      </div>
      {resched && (
        <Modal title="Reschedule" onClose={() => setResched(false)} width={400}>
          <input type="datetime-local" className="dt full" value={toLocalInput(when)} min={toLocalInput(Date.now())} onChange={(e) => e.target.value && setWhen(new Date(e.target.value).getTime())} />
          <div className="row end gap mt">
            <Btn onClick={() => setResched(false)}>Cancel</Btn>
            <Btn variant="primary" disabled={when <= Date.now() + 30_000} onClick={() => { run(window.api.jobs.reschedule(job.id, when)); setResched(false) }}>Save</Btn>
          </div>
        </Modal>
      )}
    </article>
  )
}

function CalendarView({ jobs }: { jobs: PostJob[] }): JSX.Element {
  const [month, setMonth] = useState(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const cells = useMemo(() => {
    const start = new Date(month)
    start.setDate(1 - start.getDay())
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start)
      d.setDate(start.getDate() + i)
      return d
    })
  }, [month])
  const by = useMemo(() => {
    const m = new Map<string, PostJob[]>()
    for (const j of jobs) {
      const t = new Date(j.scheduledAt ?? j.createdAt)
      const k = `${t.getFullYear()}-${t.getMonth()}-${t.getDate()}`
      m.set(k, [...(m.get(k) ?? []), j])
    }
    return m
  }, [jobs])
  const today = new Date()
  return (
    <section className="card">
      <div className="card-head">
        <h2>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
        <div className="row gap">
          <Btn onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>Prev</Btn>
          <Btn onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)) }}>Today</Btn>
          <Btn onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>Next</Btn>
        </div>
      </div>
      <div className="cal">
        {DAYS.map((d) => <div key={d} className="cal-h">{d}</div>)}
        {cells.map((d) => {
          const list = by.get(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`) ?? []
          const isToday = d.toDateString() === today.toDateString()
          return (
            <div key={d.toISOString()} className={classNames('cal-c', d.getMonth() !== month.getMonth() && 'out', isToday && 'today')}>
              <span className="cal-n">{d.getDate()}</span>
              {list.slice(0, 3).map((j) => (
                <div key={j.id} className={classNames('cal-e', j.status)} title={`${fmtDateTime(j.scheduledAt ?? j.createdAt)}: ${j.draft.title || j.draft.caption}`}>
                  {new Date(j.scheduledAt ?? j.createdAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })} {j.draft.title || j.draft.caption || 'Post'}
                </div>
              ))}
              {list.length > 3 && <div className="muted small">+{list.length - 3} more</div>}
            </div>
          )
        })}
      </div>
    </section>
  )
}
