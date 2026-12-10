import { kurtosisPearson, mean, normCdf, normPpf, ols, rng, skew, std } from './mathx.js'

export function sharpe(r, ann) {
  if (r.length < 2) return 0
  const s = std(r, 1)
  return s === 0 || !Number.isFinite(s) ? 0 : (mean(r) / s) * Math.sqrt(ann)
}

// Luck test: shuffle 20-day blocks of the position series against the real returns.
export function blockPermutationPvalue(pos, ret, ann, nPerm = 500, block = 20, seed = 0) {
  const n = pos.length, obs = sharpe(pos.map((p, i) => p * ret[i]), ann)
  const R = rng(seed), nb = Math.ceil(n / block)
  const blocks = Array.from({ length: nb }, (_, i) => pos.slice(i * block, (i + 1) * block))
  let hits = 0; const buf = new Array(n)
  for (let k = 0; k < nPerm; k++) {
    const order = R.permutation(nb); let j = 0
    for (const bi of order) { for (const v of blocks[bi]) { if (j >= n) break; buf[j] = v * ret[j]; j++ } }
    if (sharpe(buf, ann) >= obs) hits++
  }
  return [obs, (hits + 1) / (nPerm + 1)]
}

// Deflated Sharpe ratio (Bailey & López de Prado, 2014), per-period units.
export function deflatedSharpe(r, nTrials, srVar) {
  const T = r.length; const s = std(r, 1)
  if (T < 30 || s === 0) return 0
  const sr = mean(r) / s, g3 = skew(r), g4 = kurtosisPearson(r)
  const n = Math.max(Math.floor(nTrials), 2), emc = 0.5772156649
  const sr0 = Math.sqrt(Math.max(srVar, 1e-12)) * ((1 - emc) * normPpf(1 - 1 / n) + emc * normPpf(1 - 1 / (n * Math.E)))
  const denom = Math.sqrt(Math.max(1 - g3 * sr + ((g4 - 1) / 4) * sr ** 2, 1e-12))
  return normCdf(((sr - sr0) * Math.sqrt(T - 1)) / denom)
}

// Augmented Dickey-Fuller test with a constant, lags picked by AIC (like arch.unitroot.ADF defaults).
// p-value from MacKinnon (1994) response surface, constant-only case, one series.
export function adfPvalue(y) {
  const n = y.length, maxLag = Math.ceil(12 * Math.pow(n / 100, 0.25))
  const dy = y.slice(1).map((v, i) => v - y[i])
  const fit = (lags, start) => {
    const X = [], Y = []
    for (let t = start; t < dy.length; t++) {
      const row = [y[t], 1]; for (let l = 1; l <= lags; l++) row.push(dy[t - l])
      X.push(row); Y.push(dy[t])
    }
    return ols(X, Y)
  }
  let best = null, bestLag = 0
  for (let l = 0; l <= maxLag; l++) {
    const r = fit(l, maxLag), k = l + 2
    const aic = r.n * Math.log(r.ssr / r.n) + 2 * k
    if (!best || aic < best) { best = aic; bestLag = l }
  }
  const r = fit(bestLag, bestLag)
  return mackinnonP(r.beta[0] / r.se[0])
}
function mackinnonP(tau) {
  const smallp = [2.1659, 1.4412, 0.038269], largep = [1.7339, 0.93202, -0.12745, -0.010368]
  if (tau > 2.74) return 1; if (tau < -18.83) return 0
  const poly = (c, x) => c.reduce((s, v, i) => s + v * x ** i, 0)
  return normCdf(tau <= -1.61 ? poly(smallp, tau) : poly(largep, tau))
}
