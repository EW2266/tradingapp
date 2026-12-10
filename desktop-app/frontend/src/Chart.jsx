import { useRef, useState } from 'react'

// Single-series line chart with crosshair + tooltip. points: [[label, value], ...]
export default function LineChart({ points, height = 180, format = (v) => v, baseline }) {
  const ref = useRef(null)
  const [hover, setHover] = useState(null)
  if (!points || points.length < 2) return <div className="muted small">Not enough data to chart yet.</div>
  const W = 640, H = height, pad = { l: 56, r: 12, t: 10, b: 22 }
  const vals = points.map((p) => p[1])
  let lo = Math.min(...vals), hi = Math.max(...vals)
  if (baseline != null) { lo = Math.min(lo, baseline); hi = Math.max(hi, baseline) }
  if (hi === lo) { hi += 1; lo -= 1 }
  const x = (i) => pad.l + (i / (points.length - 1)) * (W - pad.l - pad.r)
  const y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b)
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[1]).toFixed(1)}`).join('')
  const ticks = [lo, (lo + hi) / 2, hi]
  const onMove = (e) => {
    const r = ref.current.getBoundingClientRect()
    const px = ((e.clientX - r.left) / r.width) * W
    const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (points.length - 1))
    setHover(Math.max(0, Math.min(points.length - 1, i)))
  }
  return (
    <div className="chart">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img">
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="grid" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="axis">{format(t)}</text>
          </g>
        ))}
        {baseline != null && <line x1={pad.l} x2={W - pad.r} y1={y(baseline)} y2={y(baseline)} className="baseline" />}
        <text x={pad.l} y={H - 4} className="axis">{points[0][0]}</text>
        <text x={W - pad.r} y={H - 4} textAnchor="end" className="axis">{points[points.length - 1][0]}</text>
        <path d={d} className="line" />
        {hover != null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} className="crosshair" />
            <circle cx={x(hover)} cy={y(points[hover][1])} r="4.5" className="dot" />
          </g>
        )}
      </svg>
      {hover != null && (
        <div className="tooltip" style={{ left: `${(x(hover) / W) * 100}%` }}>
          <div className="muted small">{points[hover][0]}</div>
          <div>{format(points[hover][1])}</div>
        </div>
      )}
    </div>
  )
}
