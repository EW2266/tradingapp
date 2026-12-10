// Today: which approved strategies fire today, GARCH stop, Monte Carlo + Kelly size, portfolio VaR and
// your limits. Output = trade tickets waiting for approval. Also proposes exits when a signal switches off.
import { garchSigma } from './garch.js'
import { mean, normPpf, quantile, rng } from './mathx.js'
import { markToMarket, newLedger, PaperBroker } from './ledger.js'
import { costRate } from './research.js'
import { pctChange } from './series.js'
import { FAMILY_BY_KEY } from './strategies.js'

const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d

export function monteCarlo(pool, horizon, stopPct, cost, nPaths, seed = 0) {
  if (pool.length < 30) return null
  const R = rng(seed), out = new Float64Array(nPaths); let hits = 0
  for (let k = 0; k < nPaths; k++) {
    let v = 1, hit = false
    for (let h = 0; h < horizon; h++) { v *= 1 + pool[R.int(pool.length)]; if (v - 1 <= -stopPct) hit = true }
    if (hit) hits++
    out[k] = (hit ? -stopPct : v - 1) - 2 * cost
  }
  const wins = [], losses = []
  for (const x of out) (x > 0 ? wins : losses).push(x)
  const p = wins.length / nPaths, b = wins.length ? mean(wins) : 0, a = losses.length ? -mean(losses) : 1e-9
  const kelly = b > 0 && a > 0 ? p / a - (1 - p) / b : b === 0 ? -1 : 1
  return { p_win: round(p, 4), avg_win: round(b, 5), avg_loss: round(a, 5), stop_hit_rate: round(hits / nPaths, 4),
    kelly_full: round(kelly, 4), p5: round(quantile(out, 0.05), 5), median: round(quantile(out, 0.5), 5) }
}

// returns: {symbol: {dates, r}}; book: {symbol: signed notional}
export function portfolioVar(book, returns, conf) {
  const syms = Object.keys(book).filter((s) => returns[s] && book[s] !== 0)
  if (!syms.length) return [0, 0]
  const maps = syms.map((s) => new Map(returns[s].dates.map((d, i) => [d, returns[s].r[i]])))
  let dates = [...new Set(syms.flatMap((s) => returns[s].dates))].sort()
  dates = dates.filter((d) => maps.every((m) => Number.isFinite(m.get(d)))).slice(-500)
  const X = dates.map((d) => maps.map((m) => m.get(d))), w = syms.map((s) => book[s])
  const pnl = X.map((row) => row.reduce((s, v, j) => s + v * w[j], 0))
  const hist = -quantile(pnl, 1 - conf)
  const k = syms.length, mu = Array.from({ length: k }, (_, j) => mean(X.map((r) => r[j])))
  let v = 0
  for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) {
    let c = 0; for (const r of X) c += (r[a] - mu[a]) * (r[b] - mu[b])
    v += w[a] * w[b] * c / (X.length - 1)
  }
  const param = normPpf(conf) * Math.sqrt(v) - mean(pnl)
  return [Math.max(hist, 0), Math.max(param, 0)]
}

function legsFor(strat, side, notional, prices, beta) {
  const s = strat.symbols
  if (s.length === 1) return [{ symbol: s[0], side: side > 0 ? 'BUY' : 'SELL', notional: round(notional, 2), qty: round((side * notional) / prices[s[0]], 6), ref_price: prices[s[0]] }]
  const [a, b] = s, wa = 1 / (1 + Math.abs(beta)), wb = Math.abs(beta) / (1 + Math.abs(beta)), sb = -Math.sign(beta) * side
  return [
    { symbol: a, side: side > 0 ? 'BUY' : 'SELL', notional: round(notional * wa, 2), qty: round((side * notional * wa) / prices[a], 6), ref_price: prices[a] },
    { symbol: b, side: sb > 0 ? 'BUY' : 'SELL', notional: round(notional * wb, 2), qty: round((sb * notional * wb) / prices[b], 6), ref_price: prices[b] },
  ]
}

export const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const famData = (fam, syms, data) => (fam.kind === 'single' ? data[syms[0]] : { a: data[syms[0]], b: data[syms[1]] })

// state: {ledger, tickets, approved}. Mutates and returns it. loader(symbol) -> Promise<frame>
export async function runToday(cfg, state, loader, log = () => {}, tick = () => new Promise((r) => setTimeout(r, 0))) {
  const tc = cfg.today, lim = cfg.limits, broker = PaperBroker
  const approved = state.approved?.strategies || []
  const led = state.ledger || newLedger(cfg)
  const tickets = state.tickets || []
  const findTicket = (id) => tickets.find((t) => t.id === id)

  const needed = new Set([...Object.keys(led.positions), ...approved.flatMap((s) => s.symbols)])
  for (const p of Object.values(led.positions)) { const t = p.ticket && findTicket(p.ticket); if (t) t.legs.forEach((l) => needed.add(l.symbol)) }
  const data = {}, rets = {}
  for (const s of [...needed].sort()) {
    log(`Loading prices for ${s}`)
    try { data[s] = await loader(s) } catch (e) { log(`Could not load ${s}: ${e.message}`); continue }
    rets[s] = { dates: data[s].dates, r: pctChange(data[s].close) }
  }
  const prices = Object.fromEntries(Object.entries(data).map(([s, f]) => [s, f.close[f.close.length - 1]]))

  // stops
  for (const [sym, p] of Object.entries({ ...led.positions })) {
    const px = prices[sym]
    if (p.stop == null || px == null) continue
    if ((p.qty > 0 && px <= p.stop) || (p.qty < 0 && px >= p.stop)) {
      broker.execute(cfg, led, [{ symbol: sym, qty: -p.qty, ref_price: px }], 'Stop-loss hit (paper)', p.ticket)
      log(`Stop-loss hit (paper ledger): ${sym} closed at ${px.toFixed(4)}, beyond its stop ${p.stop.toFixed(4)}.`)
    }
  }
  const equity = markToMarket(led, prices), today = localDate()
  const prev = Object.entries(led.equity_marks).filter(([k]) => k < today).sort().map(([, v]) => v)
  led.equity_marks[today] = round(equity, 2)
  led.last_prices = { ...(led.last_prices || {}), ...prices }
  log(`Paper account equity: ${equity.toLocaleString('en-US', { maximumFractionDigits: 2 })} (simulated, not a real account)`)

  // drop today's old pending tickets
  for (let i = tickets.length - 1; i >= 0; i--) if (tickets[i].status === 'pending_approval') tickets.splice(i, 1)
  const todays = tickets.filter((t) => t.id.startsWith(`T${today.replaceAll('-', '')}`)).length
  const fresh = []
  const nextId = () => `T${today.replaceAll('-', '')}-${String(todays + fresh.length + 1).padStart(2, '0')}`

  // exits first
  const groups = {}
  for (const [s, p] of Object.entries(led.positions)) if (p.ticket) (groups[p.ticket] ||= []).push(s)
  for (const [tid, syms] of Object.entries(groups)) {
    const t = findTicket(tid)
    if (!t || (t.kind || 'entry') !== 'entry') continue
    const fam = FAMILY_BY_KEY[t.strategy.split(':')[0]], all = t.legs.map((l) => l.symbol)
    if (all.some((s) => !data[s])) continue
    const { pos, dates } = fam.fn(famData(fam, all, data), t.params, cfg.research.allow_short, { beta: t.beta })
    const now = pos[pos.length - 1], opened = t.legs[0].side === 'BUY' ? 1 : -1
    if (now === 0 || Math.sign(now) !== opened) {
      fresh.push({ id: nextId(), kind: 'exit', status: 'pending_approval', mode: 'paper', strategy: t.strategy, family_name: t.family_name,
        params: t.params, signal_asof: dates[dates.length - 1], closes_ticket: t.id, created: today,
        legs: syms.map((s) => { const q = led.positions[s].qty; return { symbol: s, side: q > 0 ? 'SELL' : 'BUY', qty: round(-q, 6), ref_price: prices[s], notional: round(Math.abs(q) * prices[s], 2), stop: null } }),
        reason: `The ${t.strategy} signal is no longer active, so the strategy says to close.` })
      log(`· ${t.strategy}: signal switched off, proposing to close the position from ${t.id}`)
    }
  }

  const halted = prev.length && equity / prev[prev.length - 1] - 1 <= -lim.daily_loss_limit_pct
  if (halted) log(`Today's paper loss is beyond your ${lim.daily_loss_limit_pct * 100}% daily limit, so no new entries today.`)
  else if (!approved.length) log('No approved strategies: none passed all three gates in the last research run. No new entries today.')

  let book = Object.fromEntries(Object.entries(led.positions).map(([s, p]) => [s, p.qty * (prices[s] ?? p.avg_price)]))
  let openN = new Set(Object.entries(led.positions).map(([s, p]) => p.ticket || s)).size
  const taken = new Set()
  for (const st of halted ? [] : approved) {
    await tick()
    const fam = FAMILY_BY_KEY[st.family], syms = st.symbols
    if (syms.some((s) => !data[s])) { log(`· ${st.id}: no price data today, skipped`); continue }
    const { pos, ret, dates } = fam.fn(famData(fam, syms, data), st.params, cfg.research.allow_short, { beta: st.beta })
    const side = pos[pos.length - 1], asof = dates[dates.length - 1]
    if (side === 0) { log(`· ${st.id}: no signal today`); continue }
    if (syms.some((s) => led.positions[s] || taken.has(s))) { log(`· ${st.id}: ${syms.join('/')} already held or already ticketed today, not doubling up`); continue }
    if (openN >= lim.max_open_positions) { log(`· ${st.id}: already at your limit of ${lim.max_open_positions} open positions`); continue }
    const [sigma, gparams] = garchSigma(ret, tc.garch_window_days)
    const stopPct = tc.stop_sigma_mult * sigma * Math.sqrt(tc.holding_days)
    const cost = costRate(cfg, syms[0]) * syms.length
    const mc = monteCarlo(st.oos_inpos_returns, tc.holding_days, stopPct, cost, tc.mc_paths)
    if (!mc) { log(`· ${st.id}: too few out-of-sample days in position for a Monte Carlo, skipped`); continue }
    let f = tc.kelly_fraction * mc.kelly_full
    if (f <= 0) { log(`· ${st.id}: Kelly = ${mc.kelly_full.toFixed(3)} ≤ 0, so the right size is zero. No ticket.`); continue }
    f = Math.min(f, lim.max_position_pct, lim.max_risk_per_trade_pct / stopPct)
    const grossNow = Object.values(book).reduce((s, v) => s + Math.abs(v), 0)
    f = Math.min(f, Math.max(lim.max_gross_exposure_pct - grossNow / equity, 0))
    if (f <= 0) { log(`· ${st.id}: total exposure is already at your limit`); continue }
    const legs = legsFor(st, side > 0 ? 1 : -1, f * equity, prices, st.beta)
    for (const lg of legs) lg.stop = fam.kind === 'single' ? round(lg.side === 'BUY' ? lg.ref_price * (1 - stopPct) : lg.ref_price * (1 + stopPct), 6) : null
    const trialBook = (scale) => { const tb = { ...book }; for (const lg of legs) tb[lg.symbol] = (tb[lg.symbol] || 0) + scale * (lg.side === 'BUY' ? lg.notional : -lg.notional); return tb }
    let scale = 1, trial = trialBook(1), [vh, vp] = portfolioVar(trial, rets, lim.var_confidence)
    const cap = lim.max_portfolio_var_pct * equity
    while (Math.max(vh, vp) > cap && scale > 0.05) { scale *= 0.8; trial = trialBook(scale);[vh, vp] = portfolioVar(trial, rets, lim.var_confidence) }
    if (Math.max(vh, vp) > cap) { log(`· ${st.id}: adding this would push portfolio VaR over your limit. No ticket.`); continue }
    if (scale < 1) for (const lg of legs) { lg.notional = round(lg.notional * scale, 2); lg.qty = round(lg.qty * scale, 6) }
    book = trial; syms.forEach((s) => taken.add(s)); openN++
    fresh.push({ id: nextId(), kind: 'entry', status: 'pending_approval', mode: 'paper', strategy: st.id, family_name: st.family_name,
      source: st.source, params: st.params, beta: st.beta ?? null, signal_asof: asof, created: today, legs,
      account_fraction: round(f * scale, 4), equity_at_ticket: round(equity, 2),
      garch: { sigma_1d: round(sigma, 5), params: gparams, stop_pct: round(stopPct, 5) },
      monte_carlo: mc, mc_paths: tc.mc_paths, holding_days: tc.holding_days, kelly_fraction_used: tc.kelly_fraction,
      var_1d: { historical: round(vh, 2), parametric: round(vp, 2), limit: round(cap, 2), confidence: lim.var_confidence } })
    log(`· ${st.id}: signal today, ticket created (${(f * scale * 100).toFixed(2)}% of the account)`)
  }
  tickets.push(...fresh)
  log(fresh.length ? `${fresh.length} new ticket(s) waiting for your approval.` : 'No new tickets today.')
  return { ...state, ledger: led, tickets, newTickets: fresh }
}

export function approve(cfg, state, id, confirm) {
  if (String(confirm).trim().toLowerCase() !== 'yes') throw new Error("Approval needs an explicit 'yes'.")
  const t = state.tickets.find((x) => x.id === id)
  if (!t) throw new Error(`Ticket ${id} not found`)
  if (t.status !== 'pending_approval') throw new Error(`Ticket ${id} is already ${t.status}`)
  const led = state.ledger || (state.ledger = newLedger(cfg))
  if (t.kind === 'exit') {
    const legs = t.legs.filter((l) => led.positions[l.symbol]).map((l) => ({ ...l, qty: -led.positions[l.symbol].qty }))
    t.fills = PaperBroker.execute(cfg, led, legs, `Exit approved (paper) ${t.strategy}`, id)
  } else t.fills = PaperBroker.execute(cfg, led, t.legs, `Entry approved (paper) ${t.strategy}`, id, t.strategy)
  t.status = 'filled_paper'
  return t
}

export function reject(state, id) {
  const t = state.tickets.find((x) => x.id === id)
  if (!t || t.status !== 'pending_approval') throw new Error(`No pending ticket ${id}`)
  t.status = 'rejected_by_user'
  return t
}

export function closePosition(cfg, state, symbol, price) {
  const p = state.ledger.positions[symbol]
  if (!p) throw new Error(`No open position in ${symbol}`)
  return PaperBroker.execute(cfg, state.ledger, [{ symbol, qty: -p.qty, ref_price: price }], 'Closed manually (paper)', p.ticket)
}
