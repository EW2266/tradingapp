// GARCH(1,1) with constant mean and normal errors (lecture 9). Maximum likelihood via Nelder-Mead,
// same likelihood, backcast and forecast as Python's arch package.
import { mean, nelderMead, variance } from './mathx.js'

const sig = (x) => 1 / (1 + Math.exp(-x))
const logit = (p) => Math.log(p / (1 - p))

function unpack(th) {
  const s = sig(th[3]) * 0.99999, u = sig(th[2])
  return { mu: th[0], omega: Math.exp(th[1]), alpha: s * u, beta: s * (1 - u) }
}

function negLogLik(r, p, backcast) {
  let s2 = backcast, ll = 0, e = 0
  for (let t = 0; t < r.length; t++) {
    if (t > 0) s2 = p.omega + p.alpha * e * e + p.beta * s2
    e = r[t] - p.mu
    ll += Math.log(2 * Math.PI) + Math.log(s2) + (e * e) / s2
  }
  return 0.5 * ll
}

// returns: daily returns (fractions). Fit on the last `window`, scaled ×100 like the Python code.
export function garchSigma(returns, window) {
  const r = returns.filter((x) => Number.isFinite(x)).slice(-window).map((x) => x * 100)
  const m = mean(r), v = variance(r, 0)
  const tau = Math.min(75, r.length); let w = 0, bc = 0
  for (let i = 0; i < tau; i++) { const wi = 0.94 ** i; w += wi; bc += wi * (r[i] - m) ** 2 }
  const backcast = bc / w
  const f = (th) => { const p = unpack(th); const v = negLogLik(r, p, backcast); return Number.isFinite(v) ? v : 1e300 }
  let best = null
  for (const [a, b] of [[0.05, 0.9], [0.1, 0.85], [0.1, 0.6], [0.2, 0.7], [0.03, 0.95]]) {
    const th0 = [m, Math.log(v * (1 - a - b)), logit(a / (a + b)), logit((a + b) / 0.99999)]
    let res = nelderMead(f, th0, { maxIter: 4000, tol: 1e-12 })
    res = nelderMead(f, res.x, { maxIter: 4000, tol: 1e-12 }) // restart to polish
    if (!best || res.fx < best.fx) best = res
  }
  const p = unpack(best.x)
  // one-step forecast
  let s2 = backcast, e = 0
  for (let t = 0; t < r.length; t++) { if (t > 0) s2 = p.omega + p.alpha * e * e + p.beta * s2; e = r[t] - p.mu }
  const next = p.omega + p.alpha * e * e + p.beta * s2
  const r6 = (x) => Math.round(x * 1e6) / 1e6
  return [Math.sqrt(next) / 100, { mu: r6(p.mu), omega: r6(p.omega), 'alpha[1]': r6(p.alpha), 'beta[1]': r6(p.beta) }]
}
