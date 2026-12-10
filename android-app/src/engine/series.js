// Minimal pandas-like helpers on plain arrays. A price frame = {dates: string[], open, high, low, close: number[]}.

export const shift = (a, k = 1) => a.map((_, i) => (i - k >= 0 && i - k < a.length ? a[i - k] : NaN))
export const pctChange = (a) => a.map((x, i) => (i === 0 ? NaN : x / a[i - 1] - 1))
export const fillna = (a, v = 0) => a.map((x) => (Number.isNaN(x) ? v : x))

export function rollingMean(a, w) {
  const out = new Array(a.length).fill(NaN); let s = 0
  for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= w) s -= a[i - w]; if (i >= w - 1) out[i] = s / w }
  return out
}
export function rollingStd(a, w) { // ddof=1, two-pass per window for accuracy
  const out = new Array(a.length).fill(NaN)
  for (let i = w - 1; i < a.length; i++) {
    let m = 0; for (let j = i - w + 1; j <= i; j++) m += a[j]; m /= w
    let s = 0; for (let j = i - w + 1; j <= i; j++) s += (a[j] - m) ** 2
    out[i] = Math.sqrt(s / (w - 1))
  }
  return out
}
export function rollingMax(a, w) { const o = new Array(a.length).fill(NaN); for (let i = w - 1; i < a.length; i++) { let m = -Infinity; for (let j = i - w + 1; j <= i; j++) m = Math.max(m, a[j]); o[i] = m } return o }
export function rollingMin(a, w) { const o = new Array(a.length).fill(NaN); for (let i = w - 1; i < a.length; i++) { let m = Infinity; for (let j = i - w + 1; j <= i; j++) m = Math.min(m, a[j]); o[i] = m } return o }

// Inner-join several frames on date; returns {dates, cols: [closeA, closeB, ...]}
export function alignClose(frames) {
  const maps = frames.map((f) => new Map(f.dates.map((d, i) => [d, f.close[i]])))
  const dates = frames[0].dates.filter((d) => maps.every((m) => m.has(d) && !Number.isNaN(m.get(d))))
  return { dates, cols: maps.map((m) => dates.map((d) => m.get(d))) }
}

// numpy.array_split(range(a, b), k)
export function arraySplit(a, b, k) {
  const n = b - a, base = Math.floor(n / k), extra = n % k, out = []
  let s = a
  for (let i = 0; i < k; i++) { const len = base + (i < extra ? 1 : 0); out.push([s, s + len - 1]); s += len }
  return out
}
