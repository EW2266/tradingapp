// Checks the phone engine against the original Python engine on the same prices.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { garchSigma } from '../src/engine/garch.js'
import { normCdf, normPpf } from '../src/engine/mathx.js'
import { runResearch } from '../src/engine/research.js'
import { pctChange, fillna } from '../src/engine/series.js'
import { adfPvalue } from '../src/engine/stats.js'
import { approve, portfolioVar, runToday } from '../src/engine/today.js'
import { alignClose } from '../src/engine/series.js'

const ref = JSON.parse(readFileSync(new URL('./fixtures/reference.json', import.meta.url)))
const loader = async (s) => ref.frames[s]
const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: js ${a} vs py ${b}`)

test('normal distribution', () => {
  close(normCdf(1.96), 0.9750021048517795, 1e-12, 'cdf'); close(normCdf(-7), 1.279812543885835e-12, 1e-20, 'cdf tail')
  close(normPpf(0.99), 2.3263478740408408, 1e-10, 'ppf'); close(normPpf(1e-6), -4.753424308822899, 1e-8, 'ppf tail')
})

let js
test('research matches Python', async () => {
  js = await runResearch(ref.config, loader)
  const py = Object.fromEntries(ref.research.results.map((r) => [r.id, r]))
  assert.equal(js.results.length, ref.research.results.length)
  assert.equal(js.n_param_trials, ref.research.n_param_trials)
  for (const r of js.results) {
    const p = py[r.id]
    // deterministic parts: exact (to rounding)
    assert.deepEqual(r.folds, p.folds, r.id + ' folds')
    for (const k of ['oos_gross_sharpe', 'oos_net_sharpe', 'stress_cost_sharpe', 'fold_hit_ratio', 'oos_net_total_return', 'oos_max_drawdown', 'time_in_market'])
      close(r[k], p[k], 2e-3, `${r.id} ${k}`)
    close(r.deflated_sharpe_prob, p.deflated_sharpe_prob, 2e-3, `${r.id} dsr`)
    assert.equal(r.oos_inpos_returns.length, p.oos_inpos_returns.length, r.id + ' pool')
    if (p.beta != null) close(r.beta, p.beta, 1e-9, 'beta')
    // random part (different RNG): p-values agree statistically
    close(r.perm_p, p.perm_p, Math.max(0.05, 4 * Math.sqrt(p.perm_p * (1 - p.perm_p) / 2000)), `${r.id} perm_p`)
    assert.equal(r.status, p.status, r.id + ' status')
  }
})

test('GARCH matches arch', () => {
  for (const [s, [sigma, params]] of Object.entries(ref.garch)) {
    const [js, jp] = garchSigma(fillna(pctChange(ref.frames[s].close)), 1000)
    close(js, sigma, sigma * 0.01, `${s} sigma`) // parameters are weakly identified on calm data; the forecast is what matters
  }
})

test('VaR and ADF match', () => {
  const rets = Object.fromEntries(Object.entries(ref.frames).map(([s, f]) => [s, { dates: f.dates, r: pctChange(f.close) }]))
  const [h, p] = portfolioVar({ EDGE_MOM: 10000, NOISE_A: -5000, PB: 3000 }, rets, 0.99)
  close(h, ref.var[0], 1e-6, 'hist VaR'); close(p, ref.var[1], 1e-6, 'param VaR')
  const { cols: [a, b] } = alignClose([ref.frames.PA, ref.frames.PB])
  close(adfPvalue(a.map((v, i) => Math.log(v) - 0.9 * Math.log(b[i]))), ref.adf.pair, 0.02, 'adf pair')
  close(adfPvalue(ref.frames.NOISE_A.close.map(Math.log)), ref.adf.rw, 0.02, 'adf random walk')
})

test('today -> approve -> exit flow', async () => {
  let state = { approved: { strategies: js.results.filter((r) => r.status === 'APPROVED') }, tickets: [], ledger: null }
  state = await runToday(ref.config, state, loader)
  const entries = state.newTickets.filter((t) => t.kind === 'entry')
  assert.ok(entries.length >= 1, 'expected entry tickets')
  // same ticket the Python app produced on this market: BUY 5.2348 EDGE_MOM, 10% of the account
  close(entries[0].legs[0].qty, 5.234807, 1e-6, 'ticket qty'); close(entries[0].legs[0].stop, 1782.34, 0.5, 'stop')
  assert.throws(() => approve(ref.config, state, entries[0].id, 'no'))
  for (const t of entries) approve(ref.config, state, t.id, 'yes')
  assert.ok(Object.keys(state.ledger.positions).length >= 1)
  const pair = entries.find((t) => t.legs.length === 2)
  if (pair) assert.ok(pair.legs[0].side !== pair.legs[1].side || pair.beta < 0, 'pair legs opposite')
  // force an exit by making a held strategy's signal impossible
  const t0 = entries.find((t) => t.strategy.startsWith('tsmom'))
  t0.params = { lookback: 100000 }
  state = await runToday(ref.config, state, loader)
  const ex = state.newTickets.find((t) => t.kind === 'exit')
  assert.ok(ex, 'exit ticket')
  approve(ref.config, state, ex.id, 'yes')
  assert.ok(!state.ledger.positions[t0.legs[0].symbol])
})
