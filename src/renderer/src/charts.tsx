import { useEffect, useMemo, useRef, useState } from 'react'
import { DAYS, compact, hourLabel } from './lib'

interface Pt {
  label: string
  value: number
}

function niceMax(v: number): number {
  if (v <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  const n = v / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p
}

export function AreaChart({ data, color = 'var(--accent)', height = 220, fmt = compact, zoom = false }: { data: Pt[]; color?: string; height?: number; fmt?: (n: number) => string; zoom?: boolean }): JSX.Element {
  const [hover, setHover] = useState<number | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const [W, setW] = useState(800)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(Math.max(200, Math.round(el.clientWidth))))
    ro.observe(el)
    setW(Math.max(200, Math.round(el.clientWidth)))
    return () => ro.disconnect()
  }, [])
  const pad = { l: 44, r: 12, t: 12, b: 26 }
  const dmax = Math.max(...data.map((d) => d.value), 0)
  const dmin = data.length ? Math.min(...data.map((d) => d.value)) : 0
  const spread = Math.max(dmax - dmin, dmax * 0.02, 1)
  const min = zoom ? Math.max(0, Math.floor(dmin - spread * 0.2)) : 0
  const max = zoom ? Math.ceil(dmax + spread * 0.2) : niceMax(dmax)
  const iw = W - pad.l - pad.r
  const ih = height - pad.t - pad.b
  const x = (i: number): number => pad.l + (data.length <= 1 ? iw / 2 : (i / (data.length - 1)) * iw)
  const y = (v: number): number => pad.t + ih - ((v - min) / (max - min || 1)) * ih
  const line = useMemo(() => data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(' '), [data, min, max, height, W])
  const area = data.length ? `${line} L${x(data.length - 1)},${pad.t + ih} L${x(0)},${pad.t + ih} Z` : ''
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => min + t * (max - min))
  const labelEvery = Math.max(1, Math.ceil(data.length / 7))
  const gid = useMemo(() => 'g' + Math.random().toString(36).slice(2, 7), [])

  return (
    <div className="chart" ref={box} onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${height}`} width={W} height={height} role="img">
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.35" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="grid" />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="axis">{fmt(t)}</text>
          </g>
        ))}
        {data.map((d, i) =>
          i % labelEvery === 0 ? (
            <text key={i} x={x(i)} y={height - 6} textAnchor={i === 0 ? 'start' : i > data.length - 1 - labelEvery / 2 ? 'end' : 'middle'} className="axis">{d.label}</text>
          ) : null
        )}
        {area && <path d={area} fill={`url(#${gid})`} />}
        <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        {hover !== null && data[hover] && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} className="cursor" />
            <circle cx={x(hover)} cy={y(data[hover].value)} r="4" fill={color} />
          </g>
        )}
        <rect
          x={pad.l}
          y={pad.t}
          width={iw}
          height={ih}
          fill="transparent"
          onMouseMove={(e) => {
            const r = (e.currentTarget as SVGRectElement).getBoundingClientRect()
            const rel = (e.clientX - r.left) / r.width
            setHover(Math.max(0, Math.min(data.length - 1, Math.round(rel * (data.length - 1)))))
          }}
        />
      </svg>
      {hover !== null && data[hover] && (
        <div className="tip" style={{ left: `${(x(hover) / W) * 100}%` }}>
          <b>{fmt(data[hover].value)}</b>
          <span>{data[hover].label}</span>
        </div>
      )}
    </div>
  )
}

export function BarList({ rows }: { rows: { key: string; label: string; value: number; color: string; right?: string }[] }): JSX.Element {
  const max = Math.max(...rows.map((r) => r.value), 1)
  return (
    <div className="barlist">
      {rows.map((r) => (
        <div key={r.key} className="barrow">
          <span className="barlabel">{r.label}</span>
          <span className="bartrack">
            <span style={{ width: `${(r.value / max) * 100}%`, background: r.color }} />
          </span>
          <span className="barval">{r.right ?? compact(r.value)}</span>
        </div>
      ))}
      {!rows.length && <div className="muted">No data in this period.</div>}
    </div>
  )
}

export function Heatmap({ grid }: { grid: number[][] }): JSX.Element {
  const max = Math.max(...grid.flat(), 1)
  const [tip, setTip] = useState<string>('')
  return (
    <div className="heat">
      <div className="heat-grid">
        <span />
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h} className="heat-h">{h % 6 === 0 ? hourLabel(h).replace(' ', '').toLowerCase() : ''}</span>
        ))}
        {grid.map((row, wd) => (
          <div key={wd} className="heat-row">
            <span className="heat-d">{DAYS[wd]}</span>
            {row.map((v, h) => (
              <span
                key={h}
                className="heat-c"
                style={{ background: v ? `color-mix(in srgb, var(--accent) ${Math.round(12 + (v / max) * 88)}%, transparent)` : undefined }}
                onMouseEnter={() => setTip(v ? `${DAYS[wd]} ${hourLabel(h)}: avg ${compact(v)} engagement score` : `${DAYS[wd]} ${hourLabel(h)}: no posts yet`)}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="muted small">{tip || 'Hover a cell for details. Darker means better performance.'}</div>
    </div>
  )
}

export function Sparkline({ values, color = 'var(--accent)' }: { values: number[]; color?: string }): JSX.Element {
  if (values.length < 2) return <svg width="100%" height="28" />
  const max = Math.max(...values)
  const min = Math.min(...values)
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${26 - ((v - min) / (max - min || 1)) * 24}`).join(' ')
  return (
    <svg viewBox="0 0 100 28" width="100%" height="28" preserveAspectRatio="none">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
