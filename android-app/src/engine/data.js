// Free daily prices, no API keys: Yahoo Finance chart API for stocks/ETFs, OKX public candles for crypto.
// On Android the app's native HTTP layer makes these requests, so browser CORS rules don't apply.
import { isCrypto } from './research.js'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function getJson(url) {
  const r = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!r.ok) throw new Error(`HTTP ${r.status} from ${new URL(url).host}`)
  return r.json()
}

export async function fetchYahoo(symbol, years) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${years}y&interval=1d&events=div%2Csplit`
  const j = await getJson(url)
  const res = j?.chart?.result?.[0]
  if (!res?.timestamp) throw new Error(j?.chart?.error?.description || `Yahoo returned no data for ${symbol}`)
  const q = res.indicators.quote[0], adj = res.indicators.adjclose?.[0]?.adjclose
  const off = res.meta?.gmtoffset ?? 0
  const out = { dates: [], open: [], high: [], low: [], close: [] }
  res.timestamp.forEach((t, i) => {
    const c = q.close[i]
    if (c == null || q.open[i] == null || q.high[i] == null || q.low[i] == null) return
    const f = adj?.[i] != null ? adj[i] / c : 1 // auto-adjust for splits and dividends, like yfinance
    const d = new Date((t + off) * 1000).toISOString().slice(0, 10)
    if (out.dates.length && out.dates[out.dates.length - 1] === d) return
    out.dates.push(d); out.open.push(q.open[i] * f); out.high.push(q.high[i] * f); out.low.push(q.low[i] * f); out.close.push(c * f)
  })
  return out
}

export async function fetchOkx(symbol, years) {
  const inst = symbol.replace('/', '-'), since = Date.now() - years * 365 * 86400000
  let after = '', rows = []
  for (let page = 0; page < 60; page++) {
    const j = await getJson(`https://www.okx.com/api/v5/market/history-candles?instId=${inst}&bar=1Dutc&limit=100${after ? `&after=${after}` : ''}`)
    if (j.code !== '0') throw new Error(`OKX: ${j.msg || j.code}`)
    if (!j.data.length) break
    rows.push(...j.data)
    const oldest = Number(j.data[j.data.length - 1][0])
    if (oldest <= since) break
    after = String(oldest)
    await sleep(120) // stay under OKX's public rate limit
  }
  if (!rows.length) throw new Error(`OKX returned no data for ${symbol}`)
  rows = rows.filter((r) => r[8] !== '0' && Number(r[0]) >= since).sort((a, b) => Number(a[0]) - Number(b[0])) // drop the unfinished candle
  const out = { dates: [], open: [], high: [], low: [], close: [] }
  for (const r of rows) {
    const d = new Date(Number(r[0])).toISOString().slice(0, 10)
    if (out.dates[out.dates.length - 1] === d) continue
    out.dates.push(d); out.open.push(+r[1]); out.high.push(+r[2]); out.low.push(+r[3]); out.close.push(+r[4])
  }
  return out
}

// cache: {get(key), set(key, value)}. Refetch when older than refreshHours; fall back to the cache on network errors.
export function makeLoader(cfg, cache, refreshHours = 12) {
  return async (symbol) => {
    const key = `prices:${symbol}`, hit = await cache.get(key)
    if (hit && Date.now() - hit.at < refreshHours * 3600000) return hit.frame
    try {
      const frame = isCrypto(symbol) ? await fetchOkx(symbol, cfg.data.years) : await fetchYahoo(symbol, cfg.data.years)
      await cache.set(key, { at: Date.now(), frame })
      return frame
    } catch (e) {
      if (hit) return hit.frame
      throw e
    }
  }
}

export async function cachedLast(cache, symbol) {
  const hit = await cache.get(`prices:${symbol}`)
  return hit ? hit.frame.close[hit.frame.close.length - 1] : null
}
