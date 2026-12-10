// Small numeric toolkit (replaces numpy / scipy / pandas pieces the engine needs).

export const mean = (a) => { let s = 0; for (const x of a) s += x; return s / a.length }
export function std(a, ddof = 1) {
  const n = a.length; if (n - ddof <= 0) return NaN
  const m = mean(a); let s = 0; for (const x of a) s += (x - m) ** 2
  return Math.sqrt(s / (n - ddof))
}
export const variance = (a, ddof = 0) => std(a, ddof) ** 2

export function quantile(a, q) { // numpy 'linear'
  const s = Float64Array.from(a).sort(); const pos = (s.length - 1) * q
  const lo = Math.floor(pos), hi = Math.ceil(pos)
  return s[lo] + (s[hi] - s[lo]) * (pos - lo)
}
export function skew(a) { // scipy.stats.skew, bias=True
  const m = mean(a); let m2 = 0, m3 = 0
  for (const x of a) { const d = x - m; m2 += d * d; m3 += d * d * d }
  m2 /= a.length; m3 /= a.length
  return m2 === 0 ? 0 : m3 / m2 ** 1.5
}
export function kurtosisPearson(a) { // scipy.stats.kurtosis(fisher=False), bias=True
  const m = mean(a); let m2 = 0, m4 = 0
  for (const x of a) { const d = x - m; m2 += d * d; m4 += d ** 4 }
  m2 /= a.length; m4 /= a.length
  return m2 === 0 ? 3 : m4 / (m2 * m2)
}

// Normal distribution
export function erf(x) { // Abramowitz-Stegun 7.1.26 is too coarse; use a high-precision series/continued fraction
  const sign = x < 0 ? -1 : 1; x = Math.abs(x)
  if (x < 3) { // Taylor series
    let sum = x, term = x, k = 0
    while (Math.abs(term) > 1e-17 * Math.abs(sum)) { k++; term *= -x * x / k; sum += term / (2 * k + 1); if (k > 200) break }
    return sign * 2 / Math.sqrt(Math.PI) * sum
  }
  return sign * (1 - erfcLarge(x))
}
function erfcLarge(x) { // continued fraction (Lentz), x >= 3
  let f = x, C = x, D = 0, tiny = 1e-300
  for (let i = 1; i < 300; i++) {
    const a = i / 2
    D = x + a * D; D = D === 0 ? tiny : 1 / D
    C = x + a / C; if (C === 0) C = tiny
    const delta = C * D; f *= delta
    if (Math.abs(delta - 1) < 1e-16) break
  }
  return Math.exp(-x * x) / Math.sqrt(Math.PI) / f
}
export const normCdf = (x) => x < -3 ? 0.5 * erfcLarge(-x / Math.SQRT2) : x > 3 ? 1 - 0.5 * erfcLarge(x / Math.SQRT2) : 0.5 * (1 + erf(x / Math.SQRT2))
export function normPpf(p) { // Acklam + one Halley refinement step
  if (p <= 0) return -Infinity; if (p >= 1) return Infinity
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239]
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1]
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783]
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416]
  const pl = 0.02425; let x
  if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1) }
  else if (p <= 1 - pl) { const q = p - 0.5, r = q * q; x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1) }
  else { const q = Math.sqrt(-2 * Math.log(1 - p)); x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1) }
  const e = normCdf(x) - p, u = e * Math.sqrt(2 * Math.PI) * Math.exp(x * x / 2)
  return x - u / (1 + x * u / 2)
}

// Seeded RNG (xoshiro128**). Results differ from numpy's generator, but are reproducible.
export function rng(seed = 0) {
  let s = [0x9e3779b9 ^ seed, 0x243f6a88 + seed, 0xb7e15162, 0xdeadbeef ^ (seed * 7919)].map((x) => x >>> 0)
  const rotl = (x, k) => (x << k) | (x >>> (32 - k))
  const next = () => {
    const r = Math.imul(rotl(Math.imul(s[1], 5), 7), 9) >>> 0, t = s[1] << 9
    s[2] ^= s[0]; s[3] ^= s[1]; s[1] ^= s[2]; s[0] ^= s[3]; s[2] ^= t; s[3] = rotl(s[3], 11)
    return r / 4294967296
  }
  for (let i = 0; i < 20; i++) next()
  return {
    random: next,
    int: (n) => Math.floor(next() * n),
    permutation(n) { const a = Array.from({ length: n }, (_, i) => i); for (let i = n - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a },
  }
}

// Least squares y = slope*x + intercept (np.polyfit deg 1)
export function polyfit1(x, y) {
  const mx = mean(x), my = mean(y); let sxy = 0, sxx = 0
  for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2 }
  const slope = sxy / sxx
  return [slope, my - slope * mx]
}

// OLS with design matrix X (rows) -> {beta, se, ssr}
export function ols(X, y) {
  const n = X.length, k = X[0].length
  const XtX = Array.from({ length: k }, () => new Array(k).fill(0)), Xty = new Array(k).fill(0)
  for (let i = 0; i < n; i++) for (let a = 0; a < k; a++) { Xty[a] += X[i][a] * y[i]; for (let b = 0; b < k; b++) XtX[a][b] += X[i][a] * X[i][b] }
  const inv = invert(XtX)
  const beta = inv.map((row) => row.reduce((s, v, j) => s + v * Xty[j], 0))
  let ssr = 0; for (let i = 0; i < n; i++) { const e = y[i] - X[i].reduce((s, v, j) => s + v * beta[j], 0); ssr += e * e }
  const s2 = ssr / (n - k)
  return { beta, se: inv.map((r, i) => Math.sqrt(s2 * r[i])), ssr, n }
}
export function invert(M) {
  const n = M.length, A = M.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))])
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r
    ;[A[c], A[p]] = [A[p], A[c]]
    const d = A[c][c]; for (let j = 0; j < 2 * n; j++) A[c][j] /= d
    for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c]; for (let j = 0; j < 2 * n; j++) A[r][j] -= f * A[c][j] }
  }
  return A.map((r) => r.slice(n))
}

// Nelder-Mead minimizer
export function nelderMead(f, x0, { step = 0.1, maxIter = 2000, tol = 1e-10 } = {}) {
  const n = x0.length
  let pts = [x0.slice()]
  for (let i = 0; i < n; i++) { const p = x0.slice(); p[i] += p[i] !== 0 ? step * Math.abs(p[i]) + step : step; pts.push(p) }
  let vals = pts.map(f)
  for (let it = 0; it < maxIter; it++) {
    const order = vals.map((v, i) => i).sort((a, b) => vals[a] - vals[b])
    pts = order.map((i) => pts[i]); vals = order.map((i) => vals[i])
    if (Math.abs(vals[n] - vals[0]) < tol * (Math.abs(vals[0]) + tol)) break
    const c = new Array(n).fill(0); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += pts[i][j] / n
    const lerp = (t) => c.map((cj, j) => cj + t * (pts[n][j] - cj))
    const xr = lerp(-1), fr = f(xr)
    if (fr < vals[0]) { const xe = lerp(-2), fe = f(xe); if (fe < fr) { pts[n] = xe; vals[n] = fe } else { pts[n] = xr; vals[n] = fr } }
    else if (fr < vals[n - 1]) { pts[n] = xr; vals[n] = fr }
    else {
      const xc = fr < vals[n] ? lerp(-0.5) : lerp(0.5), fc = f(xc)
      if (fc < Math.min(fr, vals[n])) { pts[n] = xc; vals[n] = fc }
      else { for (let i = 1; i <= n; i++) { pts[i] = pts[i].map((v, j) => pts[0][j] + 0.5 * (v - pts[0][j])); vals[i] = f(pts[i]) } }
    }
  }
  return { x: pts[0], fx: vals[0] }
}
