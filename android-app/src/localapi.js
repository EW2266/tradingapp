// Runs the whole app on the device. Same routes the desktop app's server had, handled locally.
import { createStore, del, get, set } from 'idb-keyval'
import { DEFAULTS, deepMerge } from './engine/config.js'
import { cachedLast, makeLoader } from './engine/data.js'
import { markToMarket, newLedger, PaperBroker } from './engine/ledger.js'
import { runResearch } from './engine/research.js'
import { approve, closePosition, reject, runToday } from './engine/today.js'

const db = createStore('paper-trader', 'kv')
const priceCache = { get: (k) => get(k, db), set: (k, v) => set(k, v, db) }

const DEMO_SYMBOLS = ['NOISE_A', 'NOISE_B', 'NOISE_C', 'EDGE_MOM']
let demoData = null
const demoLoader = async (s) => {
  demoData ||= (await import('./assets/demo-market.json')).default
  if (!demoData[s]) throw new Error(`${s} is not in the demo market`)
  return demoData[s]
}

export async function getConfig() { return deepMerge(DEFAULTS, (await get('config', db)) || {}) }
async function cfgFor(source) {
  const cfg = await getConfig()
  if (source === 'demo') cfg.universe = { stocks_etfs: DEMO_SYMBOLS, crypto: [], pairs: [] }
  return cfg
}
const loaderFor = (source, cfg) => (source === 'demo' ? demoLoader : makeLoader(cfg, priceCache))
const stateKey = (s) => `state:${s}`
async function loadState(source, cfg) {
  const st = (await get(stateKey(source), db)) || { ledger: null, tickets: [], approved: null, lastRun: null }
  st.ledger ||= newLedger(cfg)
  return st
}
const saveState = (source, st) => { const { newTickets, ...rest } = st; return set(stateKey(source), rest, db) }

// ---- jobs ----
const JOBS = {}
const running = () => Object.values(JOBS).find((j) => j.status === 'running') || null
function startJob(kind, source, fn) {
  if (running()) throw new Error(`A ${running().kind} job is already running. Wait for it to finish.`)
  const job = { id: Math.random().toString(36).slice(2, 12), kind, source, status: 'running', log: [], error: null, started: new Date().toISOString() }
  JOBS[job.id] = job
  const log = (m) => job.log.push(`${new Date().toTimeString().slice(0, 8)}  ${m}`)
  setTimeout(async () => {
    try { await fn(log); job.status = 'done' } catch (e) { job.status = 'error'; job.error = e.message; log(`Error: ${e.message}`) }
    job.finished = new Date().toISOString()
  }, 0)
  return { ...job }
}

async function lastPrices(source, cfg, led) {
  const prices = { ...(led.last_prices || {}) }
  for (const s of Object.keys(led.positions)) {
    try {
      const px = source === 'demo' ? (await demoLoader(s)).close.at(-1) : await cachedLast(priceCache, s)
      if (px != null) prices[s] = px
    } catch { /* keep last known */ }
  }
  return prices
}

const concepts = Object.entries(import.meta.glob('./concepts/*.md', { query: '?raw', import: 'default', eager: true }))
const ORDER = ['sharpe', 'walk_forward', 'luck_test', 'costs', 'momentum', 'mean_reversion', 'breakout', 'cointegration', 'garch', 'monte_carlo', 'kelly', 'var']
const CONCEPTS = ORDER.map((key) => {
  const body = concepts.find(([p]) => p.endsWith(`/${key}.md`))[1]
  return { key, title: body.split('\n')[0].replace(/^#\s*/, '').split(':')[0], body }
})

const slim = (run) => run && { ...run, results: run.results.map(({ oos_inpos_returns, ...r }) => r) }

async function handle(method, path, body) {
  const url = new URL(path, 'http://local'), source = url.searchParams.get('source') || 'demo', p = url.pathname
  let m
  if (p === '/api/status') {
    const cfg = await cfgFor(source), st = await loadState(source, cfg), led = st.ledger
    const prices = await lastPrices(source, cfg, led)
    return {
      source, broker: PaperBroker.name, live: false, starting_equity: cfg.account.starting_equity,
      equity: markToMarket(led, prices), cash: led.cash, equity_marks: led.equity_marks,
      positions: Object.entries(led.positions).map(([s, q]) => {
        const px = prices[s] ?? q.avg_price
        return { symbol: s, qty: q.qty, avg_price: q.avg_price, last_price: px, value: q.qty * px, pnl: q.qty * (px - q.avg_price), stop: q.stop, ticket: q.ticket, strategy: q.strategy }
      }),
      last_research: st.approved?.run_at || null, approved_count: st.approved?.strategies.length || 0,
      approved: (st.approved?.strategies || []).map((a) => ({ id: a.id, family_name: a.family_name, oos_net_sharpe: a.oos_net_sharpe })),
      pending_tickets: st.tickets.filter((t) => t.status === 'pending_approval').length, job: running(),
    }
  }
  if (p === '/api/research' && method === 'POST') {
    const cfg = await cfgFor(source)
    return startJob('research', source, async (log) => {
      const run = await runResearch(cfg, loaderFor(source, cfg), log)
      const st = await loadState(source, cfg)
      st.lastRun = run
      st.approved = { run_at: run.run_at, strategies: run.results.filter((r) => r.status === 'APPROVED') }
      await saveState(source, st)
    })
  }
  if (p === '/api/research/latest') { const st = await loadState(source, await cfgFor(source)); return { run: slim(st.lastRun) } }
  if (p === '/api/today' && method === 'POST') {
    const cfg = await cfgFor(source)
    return startJob('today', source, async (log) => {
      const st = await runToday(cfg, await loadState(source, cfg), loaderFor(source, cfg), log)
      await saveState(source, st)
    })
  }
  if (p === '/api/tickets') {
    const st = await loadState(source, await cfgFor(source))
    return { tickets: [...st.tickets].reverse().slice(0, 300) }
  }
  if ((m = p.match(/^\/api\/tickets\/([^/]+)\/(approve|reject)$/))) {
    if (running()) throw new Error('Wait for the running job to finish.')
    const cfg = await cfgFor(source), st = await loadState(source, cfg)
    const t = m[2] === 'approve' ? approve(cfg, st, m[1], body?.confirm) : reject(st, m[1])
    await saveState(source, st)
    return t
  }
  if (p === '/api/positions/close') {
    if (running()) throw new Error('Wait for the running job to finish.')
    const cfg = await cfgFor(source), st = await loadState(source, cfg)
    const px = (await lastPrices(source, cfg, st.ledger))[body.symbol]
    if (px == null) throw new Error(`No recent price for ${body.symbol}`)
    const fills = closePosition(cfg, st, body.symbol, px)
    await saveState(source, st)
    return { fills }
  }
  if (p === '/api/ledger') {
    const st = await loadState(source, await cfgFor(source))
    return { history: [...st.ledger.history].reverse(), cash: st.ledger.cash, equity_marks: st.ledger.equity_marks }
  }
  if (p === '/api/ledger/reset') {
    if (body?.confirm !== 'reset') throw new Error('Confirmation missing')
    const st = (await get(stateKey(source), db)) || {}
    await set(stateKey(source), { ...st, ledger: null, tickets: [] }, db)
    return { ok: true }
  }
  if (p === '/api/config') {
    if (method === 'PUT') await set('config', deepMerge((await get('config', db)) || {}, body), db)
    if (method === 'DELETE') await del('config', db)
    return getConfig()
  }
  if (p === '/api/concepts') return CONCEPTS
  if ((m = p.match(/^\/api\/jobs\/(.+)$/))) { const j = JOBS[m[1]]; if (!j) throw new Error('No such job'); return { ...j, log: [...j.log] } }
  throw new Error(`Unknown route ${p}`)
}

export const local = (method, path, body) => handle(method, path, body)
