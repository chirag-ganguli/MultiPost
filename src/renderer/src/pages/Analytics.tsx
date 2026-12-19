import { useEffect, useState } from 'react'
import { PLATFORMS } from '@shared/platforms'
import type { AnalyticsSummary } from '@shared/types'
import { AreaChart, BarList, Heatmap } from '../charts'
import { Btn, Empty, Icon, PlatformDot, Segmented, Spinner } from '../ui'
import { DAYS, classNames, compact, full, hourLabel, pct } from '../lib'
import { useApp } from '../state'

type Metric = 'views' | 'engagement' | 'posts'

function Delta({ cur, prev }: { cur: number; prev: number }): JSX.Element | null {
  const p = pct(cur, prev)
  if (p === null) return <span className="delta up">new</span>
  if (Math.abs(p) < 0.5) return <span className="delta">no change</span>
  return <span className={classNames('delta', p > 0 ? 'up' : 'down')}>{p > 0 ? '▲' : '▼'} {Math.abs(p).toFixed(p > 99 ? 0 : 1)}%</span>
}

export function Analytics(): JSX.Element {
  const { accounts, go } = useApp()
  const [days, setDays] = useState(30)
  const [data, setData] = useState<AnalyticsSummary | null>(null)
  const [loading, setLoading] = useState(false)
  const [metric, setMetric] = useState<Metric>('views')
  const [err, setErr] = useState('')

  const load = async (refresh: boolean): Promise<void> => {
    setLoading(true)
    setErr('')
    try {
      setData(await window.api.analytics.get(days, refresh))
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void load(false)
  }, [days, accounts.length])

  if (!accounts.length)
    return (
      <div className="page">
        <Empty icon="analytics" title="No data yet">Connect your accounts to see combined analytics.</Empty>
        <div className="center"><Btn variant="primary" onClick={() => go('accounts')}>Connect accounts</Btn></div>
      </div>
    )

  const t = data?.totals
  const pv = data?.previous
  const engagement = t ? t.likes + t.comments + t.shares + t.saves : 0
  const prevEng = pv ? pv.likes + pv.comments + pv.shares + pv.saves : 0
  const chart = (data?.byDay ?? []).map((d) => ({
    label: new Date(d.date + 'T00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    value: metric === 'views' ? d.views : metric === 'engagement' ? d.engagement : d.posts
  }))

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Analytics</h1>
          <p className="muted">
            Performance of posts published in the selected period, across all connected accounts.
            {data?.lastSync ? ` Synced ${new Date(data.lastSync).toLocaleTimeString()}.` : ''}
          </p>
        </div>
        <div className="row gap">
          <Segmented value={days} onChange={setDays} options={[{ value: 7, label: '7 days' }, { value: 30, label: '30 days' }, { value: 90, label: '90 days' }, { value: 365, label: '1 year' }]} />
          <Btn icon="download" onClick={() => void window.api.analytics.exportCsv()}>Export CSV</Btn>
          <Btn icon="refresh" onClick={() => void load(true)} disabled={loading}>{loading ? 'Syncing…' : 'Refresh'}</Btn>
        </div>
      </div>

      {err && <div className="banner bad"><Icon name="alert" size={16} />{err}</div>}
      {data?.errors.length ? (
        <div className="banner bad">
          <Icon name="alert" size={16} />
          <div>{data.errors.map((e) => `${accounts.find((a) => a.id === e.accountId)?.name ?? e.accountId}: ${e.message}`).join(' · ')}</div>
        </div>
      ) : null}

      {!data || !t || !pv ? (
        <div className="center pad"><Spinner size={26} /></div>
      ) : (
        <>
          <div className="kpis">
            <div className="kpi"><span className="kpi-l">Views</span><span className="kpi-v">{compact(t.views)}</span><Delta cur={t.views} prev={pv.views} /></div>
            <div className="kpi"><span className="kpi-l">Engagement</span><span className="kpi-v">{compact(engagement)}</span><Delta cur={engagement} prev={prevEng} /></div>
            <div className="kpi"><span className="kpi-l">Engagement rate</span><span className="kpi-v">{t.engagementRate.toFixed(1)}%</span><span className="delta">engagement / views</span></div>
            <div className="kpi"><span className="kpi-l">Followers</span><span className="kpi-v">{compact(t.followers)}</span><span className={classNames('delta', t.followerDelta >= 0 ? 'up' : 'down')}>{t.followerDelta >= 0 ? '+' : ''}{compact(t.followerDelta)} in period</span></div>
            <div className="kpi"><span className="kpi-l">Posts</span><span className="kpi-v">{t.posts}</span><Delta cur={t.posts} prev={pv.posts} /></div>
          </div>

          <section className="card">
            <div className="card-head">
              <h2>Trend</h2>
              <Segmented value={metric} onChange={setMetric} options={[{ value: 'views', label: 'Views' }, { value: 'engagement', label: 'Engagement' }, { value: 'posts', label: 'Posts' }]} />
            </div>
            <AreaChart data={chart} />
          </section>

          <div className="grid2 stretch">
            <section className="card">
              <div className="card-head"><h2>By platform</h2><span className="muted small">views</span></div>
              <BarList rows={data.byPlatform.map((p) => ({ key: p.platform, label: PLATFORMS[p.platform].name, value: p.views, color: PLATFORMS[p.platform].color, right: `${compact(p.views)} · ${p.posts} posts` }))} />
            </section>
            <section className="card">
              <div className="card-head"><h2>Follower growth</h2><span className="muted small">all accounts</span></div>
              {data.followerHistory.length > 1 ? (
                <AreaChart data={data.followerHistory.map((f) => ({ label: new Date(f.date + 'T00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), value: f.followers }))} height={170} color="var(--good)" zoom />
              ) : (
                <p className="muted">Follower history builds up daily from now on. Come back tomorrow.</p>
              )}
            </section>
          </div>

          <section className="card flush">
            <div className="card-head pad"><h2>Accounts</h2></div>
            <table className="table">
              <thead><tr><th>Account</th><th className="num">Followers</th><th className="num">Change</th><th className="num">Posts</th><th className="num">Views</th><th className="num">Likes</th><th className="num">Comments</th><th className="num">Eng. rate</th></tr></thead>
              <tbody>
                {data.byAccount.map((a) => (
                  <tr key={a.accountId}>
                    <td><div className="row gap"><PlatformDot platform={a.platform} size={20} /><span className="ellipsis">{a.name}</span></div></td>
                    <td className="num">{full(a.followers)}</td>
                    <td className={classNames('num', a.followerDelta >= 0 ? 'ok-text' : 'bad-text')}>{a.followerDelta >= 0 ? '+' : ''}{full(a.followerDelta)}</td>
                    <td className="num">{a.posts}</td>
                    <td className="num">{compact(a.metrics.views)}</td>
                    <td className="num">{compact(a.metrics.likes)}</td>
                    <td className="num">{compact(a.metrics.comments)}</td>
                    <td className="num">{a.engagementRate.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="card">
            <div className="card-head"><h2>Top posts</h2></div>
            {data.topPosts.length === 0 ? <p className="muted">No posts in this period.</p> : (
              <div className="top-list">
                {data.topPosts.map((p, i) => (
                  <button key={p.id} className="top-row" onClick={() => void window.api.open(p.url)}>
                    <span className="rank">{i + 1}</span>
                    <span className="mini-thumb" style={p.thumbnail ? { backgroundImage: `url(${p.thumbnail})` } : undefined} />
                    <span className="grow ellipsis left">{p.title || p.text}</span>
                    <PlatformDot platform={p.platform} size={18} />
                    <span className="metrics"><span><Icon name="eye" size={13} />{compact(p.metrics.views)}</span><span><Icon name="heart" size={13} />{compact(p.metrics.likes)}</span></span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <h2>Best time to post</h2>
              <span className="muted small">from all your past posts</span>
            </div>
            {data.bestSlots.length > 0 && (
              <div className="row gap wrap mb">
                {data.bestSlots.map((s) => (
                  <span key={`${s.weekday}-${s.hour}`} className="pill ok"><Icon name="zap" size={12} /> {DAYS[s.weekday]} {hourLabel(s.hour)}</span>
                ))}
              </div>
            )}
            <Heatmap grid={data.heatmap} />
          </section>
        </>
      )}
    </div>
  )
}
