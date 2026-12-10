// Strategy library. Every rule only uses data up to day t; the backtest trades it on day t+1.
// Each family returns {dates, pos, ret}: position in [-1, 1] and the traded instrument's daily return.
import { polyfit1 } from './mathx.js'
import { alignClose, fillna, pctChange, rollingMax, rollingMean, rollingMin, rollingStd, shift } from './series.js'

function holdState(el, es, xl, xs) {
  const pos = new Array(el.length).fill(0); let cur = 0
  for (let t = 0; t < pos.length; t++) {
    if (cur > 0 && xl[t]) cur = 0
    else if (cur < 0 && xs[t]) cur = 0
    if (cur === 0) { if (el[t]) cur = 1; else if (es[t]) cur = -1 }
    pos[t] = cur
  }
  return pos
}
const zscore = (x, w) => { const m = rollingMean(x, w), s = rollingStd(x, w); return fillna(x.map((v, i) => (v - m[i]) / s[i])) }

function tsmom(d, p, allowShort) {
  const c = d.close, lag = shift(c, p.lookback)
  let pos = c.map((v, i) => (Number.isNaN(lag[i]) ? 0 : Math.sign(v / lag[i] - 1)))
  if (!allowShort) pos = pos.map((x) => Math.max(x, 0))
  return { dates: d.dates, pos, ret: fillna(pctChange(c)) }
}
function meanReversion(d, p, allowShort) {
  const z = zscore(d.close, p.window), k = p.z_entry
  const pos = holdState(z.map((v) => v < -k), z.map((v) => v > k && allowShort), z.map((v) => v >= 0), z.map((v) => v <= 0))
  return { dates: d.dates, pos, ret: fillna(pctChange(d.close)) }
}
function breakout(d, p, allowShort) {
  const c = d.close
  const hi = shift(rollingMax(d.high, p.entry)), lo = shift(rollingMin(d.low, p.entry))
  const exLo = shift(rollingMin(d.low, p.exit)), exHi = shift(rollingMax(d.high, p.exit))
  const pos = holdState(c.map((v, i) => v > hi[i]), c.map((v, i) => v < lo[i] && allowShort), c.map((v, i) => v < exLo[i]), c.map((v, i) => v > exHi[i]))
  return { dates: d.dates, pos, ret: fillna(pctChange(c)) }
}
export function hedgeRatio(logA, logB) { const [beta, alpha] = polyfit1(logB, logA); return [beta, alpha] }

function pairs(d, p, allowShort, { trainEnd, beta } = {}) {
  const { dates, cols: [a, b] } = alignClose([d.a, d.b])
  const la = a.map(Math.log), lb = b.map(Math.log)
  if (beta == null) {
    const n = trainEnd ? dates.filter((x) => x <= trainEnd).length : dates.length
    beta = hedgeRatio(la.slice(0, n), lb.slice(0, n))[0]
  }
  const z = zscore(la.map((v, i) => v - beta * lb[i]), p.window), k = p.z_entry
  const pos = holdState(z.map((v) => v < -k), z.map((v) => v > k), z.map((v) => v >= 0), z.map((v) => v <= 0))
  const ra = pctChange(a), rb = pctChange(b)
  const ret = fillna(ra.map((v, i) => (v - beta * rb[i]) / (1 + Math.abs(beta))))
  return { dates, pos, ret }
}

const grid = (g) => Object.keys(g).reduce((acc, k) => acc.flatMap((o) => g[k].map((v) => ({ ...o, [k]: v }))), [{}])

export const FAMILIES = [
  { key: 'tsmom', name: 'Time-series momentum', fn: tsmom, grid: { lookback: [20, 60, 120, 250] }, kind: 'single',
    source: 'Lecture 1 lists momentum as a family of systematic strategies. Rule: classic time-series momentum (hold if the price is up over the last N days).' },
  { key: 'mean_reversion', name: 'Mean reversion', fn: meanReversion, grid: { window: [10, 20, 50], z_entry: [1.5, 2.0] }, kind: 'single',
    source: 'Lecture 8 (time series: stationarity, autoregression). Enter when price is k standard deviations below its moving average, exit when it returns.' },
  { key: 'breakout', name: 'Channel breakout', fn: breakout, grid: { entry: [20, 55], exit: [10, 20] }, kind: 'single',
    source: 'Not from the course: the classic Donchian channel breakout, included as a control group.' },
  { key: 'pairs', name: 'Cointegrated pairs', fn: pairs, grid: { window: [20, 60], z_entry: [1.5, 2.0] }, kind: 'pair',
    source: "Lecture 12 (time series III: cointegration). Hedge ratio from the Engle-Granger two-step method; trade the spread's z-score." },
].map((f) => ({ ...f, params: grid(f.grid) }))
export const FAMILY_BY_KEY = Object.fromEntries(FAMILIES.map((f) => [f.key, f]))
