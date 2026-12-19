import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PLATFORMS } from '@shared/platforms'
import { fmtDur, parseHashtags, resolvePost, validatePost, type Issue } from '@shared/resolve'
import type { Account, MediaItem, PlatformOverride, PostDraft, PostJob, Privacy } from '@shared/types'
import { Avatar, Btn, Counter, Empty, Field, Icon, Modal, PlatformDot, Segmented, Spinner } from '../ui'
import { DAYS, bytes, classNames, emptyDraft, fmtDateTime, hourLabel, nextSlot, probeMedia, toLocalInput } from '../lib'
import { useApp } from '../state'

const ALL = 'all'

export function Compose(): JSX.Element {
  const { draft, setDraft, accounts, custom, setCustom, activeJobId, jobs, go } = useApp()
  const job = activeJobId ? jobs.find((j) => j.id === activeJobId) : undefined
  const [tab, setTab] = useState<string>(ALL)

  const targets = useMemo(() => accounts.filter((a) => draft.targets.includes(a.id)), [accounts, draft.targets])
  useEffect(() => {
    if (tab !== ALL && !draft.targets.includes(tab)) setTab(ALL)
  }, [draft.targets, tab])

  if (!accounts.length) {
    return (
      <div className="page">
        <Empty icon="accounts" title="Connect an account to start posting">
          Link YouTube, Instagram, TikTok and more, then post to all of them at once.
        </Empty>
        <div className="center">
          <Btn variant="primary" icon="plus" onClick={() => go('accounts')}>
            Connect accounts
          </Btn>
        </div>
      </div>
    )
  }

  if (job) return <Progress job={job} />

  return (
    <div className="page compose">
      <div className="compose-main">
        <ComposeHeader />
        <MediaZone />
        <TargetPicker />
        <Editor tab={tab} setTab={setTab} targets={targets} />
      </div>
      <aside className="compose-side">
        <Side tab={tab} setTab={setTab} targets={targets} custom={custom} setCustom={setCustom} />
      </aside>
      <ActionBar targets={targets} />
    </div>
  )
}

/* ---------------------------------------------------------------- header */

function ComposeHeader(): JSX.Element {
  const { draft, setDraft, resetDraft, toast } = useApp()
  const [open, setOpen] = useState(false)
  const dirty = draft.media.length || draft.caption || draft.title
  return (
    <div className="page-head">
      <div>
        <h1>New post</h1>
        <p className="muted">Add media, pick accounts, write once or customize per platform.</p>
      </div>
      <div className="row gap">
        <Btn icon="layers" onClick={() => setOpen(true)}>
          Drafts
        </Btn>
        <Btn
          icon="save"
          disabled={!dirty}
          onClick={async () => {
            await window.api.drafts.save(draft)
            toast('Draft saved', 'success')
          }}
        >
          Save draft
        </Btn>
        {dirty ? (
          <Btn variant="ghost" onClick={resetDraft}>
            Clear
          </Btn>
        ) : null}
      </div>
      {open && <DraftsModal onClose={() => setOpen(false)} onLoad={(d) => { setDraft(d); setOpen(false) }} />}
    </div>
  )
}

function DraftsModal({ onClose, onLoad }: { onClose: () => void; onLoad: (d: PostDraft) => void }): JSX.Element {
  const [drafts, setDrafts] = useState<PostDraft[] | null>(null)
  const { toast, setCustom } = useApp()
  useEffect(() => {
    void window.api.drafts.list().then(setDrafts)
  }, [])
  const load = async (d: PostDraft): Promise<void> => {
    const ok = await window.api.media.register(d.media.map((m) => m.path))
    const have = new Set(ok.map((m) => m.path))
    const missing = d.media.length - have.size
    if (missing) toast(`${missing} file${missing > 1 ? 's' : ''} from this draft could not be found`, 'error')
    setCustom(Object.keys(d.overrides).length > 0)
    onLoad({ ...d, media: d.media.filter((m) => have.has(m.path)) })
  }
  return (
    <Modal title="Drafts" onClose={onClose}>
      {drafts === null ? (
        <Spinner />
      ) : drafts.length === 0 ? (
        <p className="muted">No saved drafts yet.</p>
      ) : (
        <div className="list">
          {drafts.map((d) => (
            <div key={d.id} className="list-row">
              <div className="grow">
                <div className="strong ellipsis">{d.title || d.caption.slice(0, 60) || 'Untitled draft'}</div>
                <div className="muted small">
                  {d.media.length} file{d.media.length === 1 ? '' : 's'} · {d.targets.length} account{d.targets.length === 1 ? '' : 's'} · edited {new Date(d.updatedAt).toLocaleDateString()}
                </div>
              </div>
              <Btn onClick={() => void load(d)}>Open</Btn>
              <button
                className="icon-btn"
                aria-label="Delete draft"
                onClick={async () => {
                  await window.api.drafts.remove(d.id)
                  setDrafts((x) => x?.filter((y) => y.id !== d.id) ?? null)
                }}
              >
                <Icon name="trash" size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}

/* ---------------------------------------------------------------- media */

function MediaZone(): JSX.Element {
  const { draft, setDraft, toast } = useApp()
  const [drag, setDrag] = useState(false)
  const [busy, setBusy] = useState(false)

  const add = useCallback(
    async (items: MediaItem[]) => {
      if (!items.length) return
      setBusy(true)
      try {
        const probed = await Promise.all(items.map(probeMedia))
        setDraft((d) => {
          const known = new Set(d.media.map((m) => m.path))
          const fresh = probed.filter((m) => !known.has(m.path))
          const first = fresh.find((m) => m.kind === 'video') ?? fresh[0]
          return {
            ...d,
            media: [...d.media, ...fresh],
            title: d.title || !first ? d.title : first.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 100)
          }
        })
      } finally {
        setBusy(false)
      }
    },
    [setDraft]
  )

  const onDrop = async (e: React.DragEvent): Promise<void> => {
    e.preventDefault()
    setDrag(false)
    const paths = Array.from(e.dataTransfer.files).map((f) => window.api.media.pathForFile(f)).filter(Boolean)
    const items = await window.api.media.register(paths)
    if (items.length < paths.length) toast('Some files were skipped. Use MP4, MOV, WebM, JPG, PNG, GIF or WebP.', 'error')
    await add(items)
  }

  return (
    <section
      className={classNames('dropzone', drag && 'drag', draft.media.length > 0 && 'has')}
      onDragOver={(e) => {
        e.preventDefault()
        setDrag(true)
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={onDrop}
    >
      {draft.media.length === 0 ? (
        <button className="drop-empty" onClick={async () => add(await window.api.media.pick())}>
          <Icon name="upload" size={28} />
          <strong>{busy ? 'Reading file…' : 'Drop a video or images here'}</strong>
          <span className="muted">or click to browse. Text-only posts work too for X, Threads, Bluesky, LinkedIn and Facebook.</span>
        </button>
      ) : (
        <div className="media-grid">
          {draft.media.map((m) => (
            <div key={m.path} className="media-card">
              <div className="media-thumb" style={m.thumb ? { backgroundImage: `url(${m.thumb})` } : undefined}>
                {!m.thumb && <Icon name={m.kind === 'video' ? 'film' : 'image'} size={28} />}
                {m.kind === 'video' && <span className="play"><Icon name="video" size={14} /></span>}
                <button
                  className="media-x"
                  aria-label={`Remove ${m.name}`}
                  onClick={() => setDraft((d) => ({ ...d, media: d.media.filter((x) => x.path !== m.path) }))}
                >
                  <Icon name="x" size={14} />
                </button>
              </div>
              <div className="media-meta">
                <span className="ellipsis" title={m.name}>{m.name}</span>
                <span className="muted small">
                  {bytes(m.size)}
                  {m.durationSec ? ` · ${fmtDur(m.durationSec)}` : ''}
                  {m.width ? ` · ${m.width}×${m.height}` : ''}
                </span>
              </div>
            </div>
          ))}
          <button className="media-add" onClick={async () => add(await window.api.media.pick())} disabled={busy}>
            {busy ? <Spinner /> : <Icon name="plus" size={22} />}
            <span>Add</span>
          </button>
        </div>
      )}
    </section>
  )
}

/* ---------------------------------------------------------------- targets */

function TargetPicker(): JSX.Element {
  const { accounts, draft, setDraft, go } = useApp()
  const all = accounts.length > 0 && accounts.every((a) => draft.targets.includes(a.id))
  const toggle = (id: string): void =>
    setDraft((d) => ({ ...d, targets: d.targets.includes(id) ? d.targets.filter((t) => t !== id) : [...d.targets, id] }))
  return (
    <section className="card">
      <div className="card-head">
        <h2>Post to</h2>
        <div className="row gap">
          <button className="link" onClick={() => setDraft((d) => ({ ...d, targets: all ? [] : accounts.map((a) => a.id) }))}>
            {all ? 'Deselect all' : 'Select all'}
          </button>
          <button className="link" onClick={() => go('accounts')}>
            Manage
          </button>
        </div>
      </div>
      <div className="chips">
        {accounts.map((a) => {
          const on = draft.targets.includes(a.id)
          return (
            <button key={a.id} className={classNames('acct-chip', on && 'on')} onClick={() => toggle(a.id)} aria-pressed={on} title={a.needsReconnect ? 'Needs reconnect' : a.handle}>
              <Avatar account={a} size={30} />
              <span className="acct-text">
                <span className="strong ellipsis">{a.name}</span>
                <span className="muted small ellipsis">{PLATFORMS[a.platform].name}</span>
              </span>
              {a.needsReconnect ? <Icon name="alert" size={15} className="warn-ic" /> : on ? <Icon name="check" size={16} className="ok-ic" /> : null}
            </button>
          )
        })}
      </div>
    </section>
  )
}

/* ---------------------------------------------------------------- editor */

function Editor({ tab, setTab, targets }: { tab: string; setTab: (t: string) => void; targets: Account[] }): JSX.Element {
  const { draft, setDraft, custom, setCustom, settings, updateSettings, toast } = useApp()
  const acct = tab === ALL ? undefined : targets.find((t) => t.id === tab)
  const o: PlatformOverride = acct ? draft.overrides[acct.id] ?? {} : {}
  const info = acct ? PLATFORMS[acct.platform] : undefined

  const field = <K extends 'caption' | 'title' | 'hashtags' | 'firstComment' | 'privacy'>(k: K): PostDraft[K] =>
    (acct ? (o[k] ?? draft[k]) : draft[k]) as PostDraft[K]

  const set = <K extends 'caption' | 'title' | 'hashtags' | 'firstComment' | 'privacy'>(k: K, v: PostDraft[K]): void => {
    if (!acct) setDraft((d) => ({ ...d, [k]: v }))
    else setDraft((d) => ({ ...d, overrides: { ...d.overrides, [acct.id]: { ...d.overrides[acct.id], [k]: v } } }))
  }
  const setExtra = (k: string, v: string): void => {
    if (!acct) return
    setDraft((d) => ({
      ...d,
      overrides: { ...d.overrides, [acct.id]: { ...d.overrides[acct.id], extra: { ...d.overrides[acct.id]?.extra, [k]: v } } }
    }))
  }

  const showTitle = acct ? !!info?.hasTitle : targets.some((t) => PLATFORMS[t.platform].hasTitle)
  const showFirst = acct ? !!info?.firstComment : targets.some((t) => PLATFORMS[t.platform].firstComment)
  const privacyOpts: Privacy[] = acct ? info!.privacyOptions : (['public', 'unlisted', 'private'] as Privacy[]).filter((p) => targets.some((t) => PLATFORMS[t.platform].privacyOptions.includes(p)))

  const caption = field('caption')
  const tightest = useMemo(() => {
    if (!targets.length) return null
    return targets.reduce((m, t) => (PLATFORMS[t.platform].maxCaption < PLATFORMS[m.platform].maxCaption ? t : m))
  }, [targets])
  const resolvedLen = acct ? [...resolvePost(draft, acct).fullText].length : [...[draft.caption, parseHashtags(draft.hashtags).join(' ')].filter(Boolean).join('\n\n')].length
  const limit = acct ? info!.maxCaption : tightest ? PLATFORMS[tightest.platform].maxCaption : 5000

  const [tplOpen, setTplOpen] = useState(false)
  const [saveTpl, setSaveTpl] = useState(false)
  const [tplName, setTplName] = useState('')
  const taRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = taRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(360, Math.max(120, el.scrollHeight)) + 'px'
  }, [caption, tab])

  return (
    <section className="card">
      <div className="card-head">
        <h2>Caption</h2>
        <Segmented
          value={custom ? 'custom' : 'same'}
          onChange={(v) => {
            setCustom(v === 'custom')
            if (v === 'same') setTab(ALL)
          }}
          options={[
            { value: 'same', label: 'Same for all' },
            { value: 'custom', label: 'Customize per platform' }
          ]}
        />
      </div>

      {custom && targets.length > 0 && (
        <div className="tabs">
          <button className={classNames('tab', tab === ALL && 'active')} onClick={() => setTab(ALL)}>
            Shared
          </button>
          {targets.map((t) => {
            const has = !!draft.overrides[t.id] && Object.keys(draft.overrides[t.id]).length > 0
            return (
              <button key={t.id} className={classNames('tab', tab === t.id && 'active')} onClick={() => setTab(t.id)}>
                <PlatformDot platform={t.platform} size={16} />
                <span className="ellipsis">{PLATFORMS[t.platform].name}</span>
                {has && <i className="dot" title="Customized" />}
              </button>
            )
          })}
        </div>
      )}

      {acct && (
        <div className="notice">
          <Icon name="info" size={15} />
          <span>
            Editing <b>{acct.name}</b> only. Empty fields use the shared text.
          </span>
          <button className="link" onClick={() => setDraft((d) => { const ov = { ...d.overrides }; delete ov[acct.id]; return { ...d, overrides: ov } })}>
            Reset to shared
          </button>
        </div>
      )}

      {showTitle && (
        <Field label="Title" hint={info?.maxTitle ? <Counter used={[...field('title')].length} max={info.maxTitle} /> : undefined}>
          <input
            value={field('title')}
            placeholder={acct ? draft.title || 'Title' : 'Video title (YouTube, Facebook, LinkedIn)'}
            onChange={(e) => set('title', e.target.value)}
          />
        </Field>
      )}

      <Field label="Text" hint={<Counter used={resolvedLen} max={limit} />}>
        <textarea
          ref={taRef}
          value={acct ? o.caption ?? '' : draft.caption}
          placeholder={acct ? draft.caption || 'Write a caption…' : 'Write a caption…'}
          onChange={(e) => set('caption', e.target.value)}
          rows={4}
        />
      </Field>
      {!acct && tightest && targets.length > 1 && resolvedLen > PLATFORMS[tightest.platform].maxCaption * 0.8 && (
        <div className="muted small">
          Shortest limit is {PLATFORMS[tightest.platform].name} ({PLATFORMS[tightest.platform].maxCaption}). Switch to “Customize per platform” to write a longer version for others.
        </div>
      )}

      <div className="row gap wrap tools">
        <div className="pop-wrap">
          <Btn icon="hash" onClick={() => setTplOpen((v) => !v)}>
            Hashtag sets
          </Btn>
          {tplOpen && (
            <div className="pop" onMouseLeave={() => setTplOpen(false)}>
              {(settings?.hashtagSets ?? []).length === 0 && <div className="muted small pad">Create sets in Settings.</div>}
              {settings?.hashtagSets.map((s) => (
                <button key={s.id} onClick={() => { set('hashtags', [field('hashtags'), s.tags].filter(Boolean).join(' ')); setTplOpen(false) }}>
                  <b>{s.name}</b>
                  <span className="muted small ellipsis">{s.tags}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <TemplatePicker onPick={(c) => set('caption', c)} />
        <Btn icon="save" variant="ghost" disabled={!caption.trim()} onClick={() => setSaveTpl(true)}>
          Save as template
        </Btn>
      </div>

      <Field label="Hashtags" hint={<span className="muted">{parseHashtags(field('hashtags')).length} tags</span>}>
        <input value={acct ? o.hashtags ?? '' : draft.hashtags} placeholder={acct ? draft.hashtags || '#creator #tips' : '#creator #tips (spaces or commas)'} onChange={(e) => set('hashtags', e.target.value)} />
      </Field>

      <div className="grid2">
        {showFirst && (
          <Field label="First comment" hint="Facebook, Instagram, X and Bluesky">
            <input value={acct ? o.firstComment ?? '' : draft.firstComment} placeholder={acct ? draft.firstComment || 'Optional' : 'Optional, posted right after publishing'} onChange={(e) => set('firstComment', e.target.value)} />
          </Field>
        )}
        {privacyOpts.length > 1 && (
          <Field label="Visibility" hint="YouTube and TikTok">
            <select value={field('privacy')} onChange={(e) => set('privacy', e.target.value as Privacy)}>
              {privacyOpts.map((p) => (
                <option key={p} value={p}>
                  {p === 'public' ? 'Public' : p === 'unlisted' ? 'Unlisted / Friends' : 'Private'}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>

      {acct && info?.mediaNeedsPublicUrl && draft.media.length > 0 && (
        <Field label="Public media URL" hint={`${info.name} only accepts links`}>
          <input value={o.extra?.mediaUrl ?? ''} placeholder="https://…/video.mp4" onChange={(e) => setExtra('mediaUrl', e.target.value)} />
        </Field>
      )}
      {!acct && targets.some((t) => PLATFORMS[t.platform].mediaNeedsPublicUrl) && draft.media.length > 0 && (
        <div className="notice">
          <Icon name="info" size={15} />
          <span>Threads needs a public URL for media. Turn on “Customize per platform” and open the Threads tab to paste one, or deselect Threads.</span>
        </div>
      )}

      {saveTpl && (
        <Modal title="Save caption template" onClose={() => setSaveTpl(false)} width={420}>
          <Field label="Template name">
            <input autoFocus value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="e.g. Product launch" />
          </Field>
          <div className="row end gap">
            <Btn onClick={() => setSaveTpl(false)}>Cancel</Btn>
            <Btn
              variant="primary"
              disabled={!tplName.trim()}
              onClick={async () => {
                await updateSettings({ templates: [...(settings?.templates ?? []), { id: Math.random().toString(36).slice(2), name: tplName.trim(), caption }] })
                setSaveTpl(false)
                setTplName('')
                toast('Template saved', 'success')
              }}
            >
              Save
            </Btn>
          </div>
        </Modal>
      )}
    </section>
  )
}

function TemplatePicker({ onPick }: { onPick: (c: string) => void }): JSX.Element {
  const { settings } = useApp()
  const [open, setOpen] = useState(false)
  return (
    <div className="pop-wrap">
      <Btn icon="copy" onClick={() => setOpen((v) => !v)}>
        Templates
      </Btn>
      {open && (
        <div className="pop" onMouseLeave={() => setOpen(false)}>
          {(settings?.templates ?? []).length === 0 && <div className="muted small pad">Save a caption as a template to reuse it.</div>}
          {settings?.templates.map((t) => (
            <button key={t.id} onClick={() => { onPick(t.caption); setOpen(false) }}>
              <b>{t.name}</b>
              <span className="muted small ellipsis">{t.caption}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/* ---------------------------------------------------------------- side: checks + preview */

function Side({ tab, setTab, targets, custom }: { tab: string; setTab: (t: string) => void; targets: Account[]; custom: boolean; setCustom: (v: boolean) => void }): JSX.Element {
  const { draft } = useApp()
  const previewAcct = (tab !== ALL && targets.find((t) => t.id === tab)) || targets[0]
  const checks = targets.map((t) => ({ t, issues: accountIssues(draft, t) }))
  return (
    <div className="side-stack">
      <section className="card">
        <div className="card-head">
          <h2>Checks</h2>
          {targets.length > 0 && (
            <span className={classNames('pill', checks.every((c) => !c.issues.some((i) => i.level === 'error')) ? 'ok' : 'bad')}>
              {checks.filter((c) => !c.issues.some((i) => i.level === 'error')).length}/{targets.length} ready
            </span>
          )}
        </div>
        {targets.length === 0 ? (
          <p className="muted">Select at least one account.</p>
        ) : (
          <div className="checks">
            {checks.map(({ t, issues }) => {
              const err = issues.filter((i) => i.level === 'error')
              return (
                <button key={t.id} className="check" onClick={() => custom && setTab(t.id)}>
                  <PlatformDot platform={t.platform} size={22} />
                  <div className="grow">
                    <div className="strong ellipsis">{t.name}</div>
                    {issues.length === 0 ? (
                      <div className="ok-text small">Ready</div>
                    ) : (
                      issues.map((i, k) => (
                        <div key={k} className={classNames('small', i.level === 'error' ? 'bad-text' : 'warn-text')}>
                          {i.message}
                        </div>
                      ))
                    )}
                  </div>
                  <Icon name={err.length ? 'alert' : 'check'} size={16} className={err.length ? 'bad-ic' : 'ok-ic'} />
                </button>
              )
            })}
          </div>
        )}
      </section>
      {previewAcct && (
        <section className="card">
          <div className="card-head">
            <h2>Preview</h2>
            <span className="muted small">{PLATFORMS[previewAcct.platform].name}</span>
          </div>
          <Preview draft={draft} account={previewAcct} />
        </section>
      )}
    </div>
  )
}

export function accountIssues(draft: PostDraft, a: Account): Issue[] {
  const issues = validatePost(draft, a)
  if (a.needsReconnect) issues.unshift({ level: 'error', message: 'Session expired. Reconnect this account.' })
  return issues
}

function Preview({ draft, account }: { draft: PostDraft; account: Account }): JSX.Element {
  const info = PLATFORMS[account.platform]
  const r = resolvePost(draft, account)
  const chars = [...r.fullText]
  const ok = chars.slice(0, info.maxCaption).join('')
  const over = chars.slice(info.maxCaption).join('')
  const m = r.media[0]
  const ratio = m?.width && m.height ? Math.min(1.8, Math.max(0.56, m.width / m.height)) : 16 / 9
  return (
    <div className="preview">
      <div className="row gap">
        <Avatar account={account} size={34} />
        <div>
          <div className="strong">{account.name}</div>
          <div className="muted small">{account.handle} · now</div>
        </div>
      </div>
      {r.title && <div className="strong pv-title">{r.title}</div>}
      {r.fullText ? (
        <p className="pv-text">
          {ok}
          {over && <mark>{over}</mark>}
        </p>
      ) : (
        <p className="muted pv-text">Your text appears here.</p>
      )}
      {m && (
        <div className="pv-media" style={{ aspectRatio: String(ratio), backgroundImage: m.thumb ? `url(${m.thumb})` : undefined }}>
          {m.kind === 'video' && <span className="play big"><Icon name="video" size={20} /></span>}
          {r.media.length > 1 && <span className="pv-count">+{r.media.length - 1}</span>}
        </div>
      )}
      <div className="pv-actions muted">
        <Icon name="heart" size={16} />
        <Icon name="message" size={16} />
        <Icon name="share" size={16} />
        <Icon name="bookmark" size={16} />
      </div>
    </div>
  )
}

/* ---------------------------------------------------------------- bottom bar */

function ActionBar({ targets }: { targets: Account[] }): JSX.Element {
  const { draft, setDraft, toast, setActiveJobId, resetDraft, go } = useApp()
  const [mode, setMode] = useState<'now' | 'later'>('now')
  const [when, setWhen] = useState<number>(() => Math.ceil((Date.now() + 3600_000) / 900_000) * 900_000)
  const [slots, setSlots] = useState<{ weekday: number; hour: number }[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (mode !== 'later' || slots.length) return
    window.api.analytics.get(90).then((a) => setSlots(a.bestSlots.slice(0, 3))).catch(() => undefined)
  }, [mode, slots.length])

  const errors = targets.flatMap((t) => accountIssues(draft, t).filter((i) => i.level === 'error'))
  const blocked = !targets.length || errors.length > 0
  const inPast = mode === 'later' && when <= Date.now() + 30_000

  const submit = useCallback(async () => {
    if (blocked || busy || inPast) return
    setBusy(true)
    try {
      const job: PostJob = await window.api.jobs.create({ ...draft, scheduledAt: mode === 'later' ? when : undefined, updatedAt: Date.now() })
      if (mode === 'later') {
        toast(`Scheduled for ${fmtDateTime(when)}`, 'success')
        resetDraft()
        go('queue')
      } else {
        setActiveJobId(job.id)
      }
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }, [blocked, busy, inPast, draft, mode, when, toast, resetDraft, go, setActiveJobId])

  useEffect(() => {
    const h = (e: KeyboardEvent): void => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void submit()
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [submit])

  void setDraft
  void emptyDraft

  return (
    <div className="actionbar">
      <div className="row gap wrap grow">
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: 'now', label: 'Post now' },
            { value: 'later', label: 'Schedule' }
          ]}
        />
        {mode === 'later' && (
          <>
            <input
              type="datetime-local"
              className="dt"
              value={toLocalInput(when)}
              min={toLocalInput(Date.now())}
              onChange={(e) => e.target.value && setWhen(new Date(e.target.value).getTime())}
            />
            {slots.map((s, i) => (
              <button key={i} className="chip-btn" title="Based on your past posts' engagement" onClick={() => setWhen(nextSlot(s.weekday, s.hour))}>
                <Icon name="zap" size={13} /> {DAYS[s.weekday]} {hourLabel(s.hour)}
              </button>
            ))}
          </>
        )}
        {blocked && targets.length > 0 && <span className="bad-text small">{errors.length} issue{errors.length === 1 ? '' : 's'} to fix</span>}
        {inPast && <span className="bad-text small">Pick a future time</span>}
      </div>
      <Btn variant="primary" className="big" icon={mode === 'later' ? 'calendar' : 'send'} disabled={blocked || busy || inPast} onClick={() => void submit()} title="Ctrl/Cmd + Enter">
        {busy ? 'Starting…' : mode === 'later' ? `Schedule for ${targets.length} account${targets.length === 1 ? '' : 's'}` : `Post to ${targets.length || ''} account${targets.length === 1 ? '' : 's'}`}
      </Btn>
    </div>
  )
}

/* ---------------------------------------------------------------- progress */

export function statusLabel(s: string): string {
  return (
    { scheduled: 'Scheduled', queued: 'Waiting', uploading: 'Uploading', processing: 'Processing', published: 'Published', failed: 'Failed', canceled: 'Canceled' } as Record<string, string>
  )[s] ?? s
}

function Progress({ job }: { job: PostJob }): JSX.Element {
  const { accounts, resetDraft, setActiveJobId, setDraft, toast } = useApp()
  const states = Object.values(job.targets)
  const running = job.status === 'running'
  const overall = states.length ? Math.round(states.reduce((s, t) => s + (t.status === 'published' ? 100 : t.progress), 0) / states.length) : 0
  const failed = states.filter((t) => t.status === 'failed' || t.status === 'canceled')
  return (
    <div className="page narrow">
      <div className="page-head">
        <div>
          <h1>{running ? 'Publishing…' : job.status === 'done' ? 'Published everywhere' : job.status === 'partial' ? 'Published to some accounts' : job.status === 'canceled' ? 'Canceled' : 'Publishing failed'}</h1>
          <p className="muted">{running ? 'Keep MultiPost open until this finishes.' : `${states.filter((t) => t.status === 'published').length} of ${states.length} accounts succeeded.`}</p>
        </div>
      </div>
      <div className="bar big"><span style={{ width: `${running ? overall : 100}%` }} className={classNames(!running && failed.length > 0 && 'bad')} /></div>
      <section className="card">
        {states.map((t) => {
          const a = accounts.find((x) => x.id === t.accountId)
          return (
            <div key={t.accountId} className="prog-row">
              <PlatformDot platform={t.platform} size={28} />
              <div className="grow">
                <div className="row between">
                  <span className="strong">{a?.name ?? t.accountId}</span>
                  <span className={classNames('status', t.status)}>{statusLabel(t.status)}</span>
                </div>
                {(t.status === 'uploading' || t.status === 'processing' || t.status === 'queued') && (
                  <div className="bar"><span style={{ width: `${t.status === 'processing' ? 100 : t.progress}%` }} className={t.status === 'processing' ? 'pulse' : ''} /></div>
                )}
                {t.message && <div className="muted small">{t.message}</div>}
                {t.error && <div className="bad-text small pre">{t.error}</div>}
                {t.url && (
                  <button className="link small" onClick={() => void window.api.open(t.url!)}>
                    View post <Icon name="external" size={12} />
                  </button>
                )}
              </div>
              {t.status === 'failed' && (
                <Btn icon="retry" onClick={() => void window.api.jobs.retry(job.id, t.accountId).catch((e) => toast(e.message, 'error'))}>
                  Retry
                </Btn>
              )}
            </div>
          )
        })}
      </section>
      <div className="row gap end">
        {running ? (
          <Btn icon="stop" variant="danger" onClick={() => void window.api.jobs.cancel(job.id)}>
            Cancel
          </Btn>
        ) : (
          <>
            {failed.length > 1 && (
              <Btn icon="retry" onClick={() => void window.api.jobs.retry(job.id)}>
                Retry all failed
              </Btn>
            )}
            <Btn
              onClick={() => {
                setDraft(job.draft)
                setActiveJobId(null)
              }}
            >
              Edit and repost
            </Btn>
            <Btn variant="primary" icon="plus" onClick={resetDraft}>
              New post
            </Btn>
          </>
        )}
      </div>
    </div>
  )
}
