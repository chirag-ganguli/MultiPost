import { useEffect, useMemo, useState } from 'react'
import { PLATFORMS, PLATFORM_LIST } from '@shared/platforms'
import type { PlatformId, RemotePost } from '@shared/types'
import { Btn, Empty, Icon, PlatformDot, Segmented, Spinner } from '../ui'
import { ago, classNames, compact } from '../lib'
import { useApp } from '../state'

type Sort = 'date' | 'views' | 'likes' | 'comments' | 'engagement'
const eng = (p: RemotePost): number => p.metrics.likes + p.metrics.comments + p.metrics.shares + p.metrics.saves

export function Content(): JSX.Element {
  const { accounts, go } = useApp()
  const [posts, setPosts] = useState<RemotePost[] | null>(null)
  const [errors, setErrors] = useState<{ accountId: string; message: string }[]>([])
  const [loading, setLoading] = useState(false)
  const [q, setQ] = useState('')
  const [plat, setPlat] = useState<PlatformId | 'all'>('all')
  const [acct, setAcct] = useState('all')
  const [kind, setKind] = useState<'all' | 'video' | 'image' | 'text'>('all')
  const [sort, setSort] = useState<Sort>('date')
  const [view, setView] = useState<'grid' | 'list'>('grid')

  const load = async (refresh: boolean): Promise<void> => {
    setLoading(true)
    try {
      const r = await window.api.content.list(refresh)
      setPosts(r.posts)
      setErrors(r.errors)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void load(false)
  }, [accounts.length])

  const shown = useMemo(() => {
    const ql = q.trim().toLowerCase()
    const list = (posts ?? []).filter(
      (p) =>
        (plat === 'all' || p.platform === plat) &&
        (acct === 'all' || p.accountId === acct) &&
        (kind === 'all' || p.kind === kind) &&
        (!ql || (p.title ?? '').toLowerCase().includes(ql) || p.text.toLowerCase().includes(ql))
    )
    const key: Record<Sort, (p: RemotePost) => number> = {
      date: (p) => p.publishedAt,
      views: (p) => p.metrics.views,
      likes: (p) => p.metrics.likes,
      comments: (p) => p.metrics.comments,
      engagement: eng
    }
    return list.sort((a, b) => key[sort](b) - key[sort](a))
  }, [posts, q, plat, acct, kind, sort])

  const present = new Set(accounts.map((a) => a.platform))

  if (!accounts.length)
    return (
      <div className="page">
        <Empty icon="content" title="No accounts connected">Connect an account to see everything you have posted in one place.</Empty>
        <div className="center"><Btn variant="primary" onClick={() => go('accounts')}>Connect accounts</Btn></div>
      </div>
    )

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Content</h1>
          <p className="muted">Every video and post across your accounts, with live numbers.</p>
        </div>
        <div className="row gap">
          <Segmented value={view} onChange={setView} options={[{ value: 'grid', label: 'Grid' }, { value: 'list', label: 'List' }]} />
          <Btn icon="refresh" onClick={() => void load(true)} disabled={loading}>{loading ? 'Syncing…' : 'Refresh'}</Btn>
        </div>
      </div>

      <div className="filters">
        <input className="search" placeholder="Search titles and captions" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={acct} onChange={(e) => setAcct(e.target.value)}>
          <option value="all">All accounts</option>
          {accounts.filter((a) => plat === 'all' || a.platform === plat).map((a) => <option key={a.id} value={a.id}>{a.name} ({PLATFORMS[a.platform].name})</option>)}
        </select>
        <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <option value="all">All types</option><option value="video">Videos</option><option value="image">Images</option><option value="text">Text</option>
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="date">Newest</option><option value="views">Most views</option><option value="likes">Most likes</option><option value="comments">Most comments</option><option value="engagement">Most engagement</option>
        </select>
      </div>
      <div className="chips">
        <button className={classNames('chip-btn', plat === 'all' && 'on')} onClick={() => { setPlat('all'); setAcct('all') }}>All</button>
        {PLATFORM_LIST.filter((p) => present.has(p.id)).map((p) => (
          <button key={p.id} className={classNames('chip-btn', plat === p.id && 'on')} onClick={() => { setPlat(p.id); setAcct('all') }}>
            <PlatformDot platform={p.id} size={16} /> {p.name}
          </button>
        ))}
      </div>

      {errors.length > 0 && (
        <div className="banner bad">
          <Icon name="alert" size={16} />
          <div>{errors.map((e) => `${accounts.find((a) => a.id === e.accountId)?.name ?? e.accountId}: ${e.message}`).join(' · ')}</div>
        </div>
      )}

      {posts === null ? (
        <div className="center pad"><Spinner size={24} /></div>
      ) : shown.length === 0 ? (
        <Empty icon="content" title="Nothing to show">No posts match these filters, or the platforms returned no content yet.</Empty>
      ) : view === 'grid' ? (
        <div className="post-grid">
          {shown.map((p) => <PostCard key={p.id} p={p} />)}
        </div>
      ) : (
        <section className="card flush">
          <table className="table">
            <thead><tr><th>Post</th><th>Account</th><th>Date</th><th className="num">Views</th><th className="num">Likes</th><th className="num">Comments</th><th className="num">Shares</th></tr></thead>
            <tbody>
              {shown.map((p) => {
                const a = accounts.find((x) => x.id === p.accountId)
                return (
                  <tr key={p.id} onClick={() => void window.api.open(p.url)} className="click">
                    <td><div className="row gap"><span className="mini-thumb" style={p.thumbnail ? { backgroundImage: `url(${p.thumbnail})` } : undefined} /><span className="ellipsis cell-text">{p.title || p.text || '(no text)'}</span></div></td>
                    <td><div className="row gap"><PlatformDot platform={p.platform} size={18} /><span className="ellipsis">{a?.name}</span></div></td>
                    <td>{ago(p.publishedAt)}</td>
                    <td className="num">{compact(p.metrics.views)}</td><td className="num">{compact(p.metrics.likes)}</td><td className="num">{compact(p.metrics.comments)}</td><td className="num">{compact(p.metrics.shares)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
      )}
    </div>
  )
}

function PostCard({ p }: { p: RemotePost }): JSX.Element {
  return (
    <article className="pcard" onClick={() => void window.api.open(p.url)} role="link" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && void window.api.open(p.url)}>
      <div className="pcard-thumb" style={p.thumbnail ? { backgroundImage: `url(${p.thumbnail})` } : undefined}>
        {!p.thumbnail && <Icon name={p.kind === 'video' ? 'film' : p.kind === 'image' ? 'image' : 'message'} size={26} />}
        <span className="pcard-plat"><PlatformDot platform={p.platform} size={22} /></span>
        {p.kind === 'video' && <span className="play"><Icon name="video" size={13} /></span>}
      </div>
      <div className="pcard-body">
        <div className="pcard-title">{p.title || p.text || '(no text)'}</div>
        <div className="muted small">{ago(p.publishedAt)}</div>
        <div className="metrics">
          <span title="Views"><Icon name="eye" size={13} />{compact(p.metrics.views)}</span>
          <span title="Likes"><Icon name="heart" size={13} />{compact(p.metrics.likes)}</span>
          <span title="Comments"><Icon name="message" size={13} />{compact(p.metrics.comments)}</span>
          <span title="Shares"><Icon name="share" size={13} />{compact(p.metrics.shares)}</span>
        </div>
      </div>
    </article>
  )
}
