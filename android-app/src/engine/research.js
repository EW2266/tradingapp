// Research: walk-forward + luck test + costs. A strategy must pass all three gates.
import { mean, std, variance } from './mathx.js'
import { arraySplit } from './series.js'
import { adfPvalue, blockPermutationPvalue, deflatedSharpe, sharpe } from './stats.js'
import { FAMILIES, hedgeRatio } from './strategies.js'
import { alignClose } from './series.js'

export const GATES = ['Out-of-sample', 'Luck test', 'Costs']
export const isCrypto = (s) => s.includes('/')
export const annFactor = (s) => (isCrypto(s) ? 365 : 252)
export function costRate(cfg, s) {
  const c = cfg.costs
  return (isCrypto(s) ? c.crypto_fee_bps + c.crypto_slippage_bps : c.stock_fee_bps + c.stock_slippage_bps) / 1e4
}

export function strategyReturns(pos, ret, cost) {
  const held = pos.map((_, i) => (i === 0 ? 0 : pos[i - 1]))
  const gross = held.map((h, i) => h * ret[i])
  const net = gross.map((g, i) => g - Math.abs(i === 0 ? held[0] : held[i] - held[i - 1]) * cost)
  return { gross, net, held }
}

export function walkForward(fam, data, symbols, cfg) {
  const rc = cfg.research
  const ann = Math.max(...symbols.map(annFactor)), cost = costRate(cfg, symbols[0]) * symbols.length
  const idx = fam.kind === 'single' ? data.dates : alignClose([data.a, data.b]).dates
  const minTrain = Math.floor(rc.min_train_years * ann)
  if (idx.length < minTrain + 2 * ann) return [null, 'not enough price history']
  const segs = arraySplit(minTrain, idx.length, rc.walk_forward_folds)
  // positions don't depend on the fold except for pairs (hedge ratio fit on training data)
  const cacheByParam = new Map()
  const G = [], N = [], P = [], R = [], D = [], folds = []
  let chosen = null
  for (const [s0, s1] of segs) {
    const trainEnd = idx[s0 - 1]
    let best = null, bestSr = -Infinity, bestSer = null
    for (const p of fam.params) {
      const key = JSON.stringify(p) + (fam.kind === 'pair' ? trainEnd : '')
      let res = cacheByParam.get(key)
      if (!res) {
        const out = fam.fn(data, p, rc.allow_short, { trainEnd })
        res = { ...strategyReturns(out.pos, out.ret, cost), ret: out.ret }
        cacheByParam.set(key, res)
      }
      const sr = sharpe(res.net.slice(0, s0), ann) // parameters chosen on the training window only
      if (sr > bestSr) { best = p; bestSr = sr; bestSer = res }
    }
    const sl = (a) => a.slice(s0, s1 + 1)
    G.push(...sl(bestSer.gross)); N.push(...sl(bestSer.net)); P.push(...sl(bestSer.held)); R.push(...sl(bestSer.ret)); D.push(...sl(idx))
    folds.push({ test_from: idx[s0], test_to: idx[s1], params: best, oos_gross_sharpe: round(sharpe(sl(bestSer.gross), ann), 3) })
    chosen = best
  }
  return [{ ann, cost, gross: G, net: N, pos: P, ret: R, dates: D, folds, params: chosen }, null]
}

const round = (x, d) => (x == null || !Number.isFinite(x) ? x : Math.round(x * 10 ** d) / 10 ** d)

function curve(dates, net, points = 150) {
  let c = 1; const cum = net.map((r) => (c *= 1 + r) - 1)
  const step = Math.max(1, Math.floor(cum.length / points)), out = []
  for (let i = 0; i < cum.length; i += step) out.push([dates[i], round(cum[i], 4)])
  if (out[out.length - 1][0] !== dates[dates.length - 1]) out.push([dates[dates.length - 1], round(cum[cum.length - 1], 4)])
  return out
}

export function* candidates(cfg) {
  const u = cfg.universe, singles = [...(u.stocks_etfs || []), ...(u.crypto || [])]
  for (const fam of FAMILIES) {
    if (fam.kind === 'single') for (const s of singles) yield [`${fam.key}:${s}`, fam, [s]]
    else for (const [a, b] of u.pairs || []) yield [`${fam.key}:${a}~${b}`, fam, [a, b]]
  }
}

// loader(symbol) -> Promise<frame>. log(msg). Yields to the UI between candidates.
export async function runResearch(cfg, loader, log = () => {}, tick = () => new Promise((r) => setTimeout(r, 0))) {
  const rc = cfg.research, stress = cfg.costs.stress_multiplier
  const cache = {}, errors = [], wf = {}, results = []
  const load = async (s) => {
    if (!(s in cache)) { log(`Loading prices for ${s}`); try { cache[s] = await loader(s) } catch (e) { cache[s] = e } }
    return cache[s]
  }
  for (const [cid, fam, symbols] of candidates(cfg)) {
    const parts = await Promise.all(symbols.map(load))
    const bad = parts.find((p) => p instanceof Error)
    if (bad) { errors.push({ id: cid, reason: `could not load prices: ${bad.message}` }); continue }
    const data = fam.kind === 'single' ? parts[0] : { a: parts[0], b: parts[1] }
    log(`Walk-forward test: ${cid}`); await tick()
    let out, why
    try { [out, why] = walkForward(fam, data, symbols, cfg) } catch (e) { out = null; why = `error: ${e.message}` }
    if (!out) { errors.push({ id: cid, reason: why }); continue }
    wf[cid] = { fam, symbols, o: out }
  }
  const ids = Object.keys(wf)
  const nTrials = ids.reduce((s, id) => s + wf[id].fam.params.length, 0), nCand = ids.length
  const oosSr = ids.map((id) => { const g = wf[id].o.gross, s = std(g, 1); return s > 0 ? mean(g) / s : 0 })
  const srVar = oosSr.length > 1 ? variance(oosSr, 0) : 1e-4
  log(`Luck test: ${rc.permutations} shuffles for each of ${nCand} candidates`)
  const perm = {}
  for (const id of ids) { const { o } = wf[id]; perm[id] = blockPermutationPvalue(o.pos, o.ret, o.ann, rc.permutations)[1]; await tick() }
  const ranked = ids.map((id) => [id, perm[id]]).sort((a, b) => a[1] - b[1])
  let bhPass = new Set()
  ranked.forEach(([, pv], i) => { if (pv <= (rc.gate_fdr_q * (i + 1)) / ranked.length) bhPass = new Set(ranked.slice(0, i + 1).map((x) => x[0])) })

  for (const id of ids) {
    const { fam, symbols, o } = wf[id], ann = o.ann
    const grossSr = sharpe(o.gross, ann)
    const hit = mean(o.folds.map((f) => (f.oos_gross_sharpe > 0 ? 1 : 0)))
    const g1 = grossSr >= rc.gate_oos_sharpe && hit >= rc.gate_fold_hit_ratio
    const dsr = deflatedSharpe(o.gross, nCand, srVar)
    const g2 = bhPass.has(id) && dsr >= rc.gate_dsr
    const netSr = sharpe(o.net, ann)
    const stressSr = sharpe(o.gross.map((g, i) => g - (g - o.net[i]) * stress), ann)
    const g3 = netSr >= rc.gate_net_sharpe && stressSr > 0
    const extra = {}
    if (fam.kind === 'pair') {
      const { cols: [a, b] } = alignClose([cache[symbols[0]], cache[symbols[1]]])
      const la = a.map(Math.log), lb = b.map(Math.log), [beta] = hedgeRatio(la, lb)
      extra.beta = beta; extra.adf_p = adfPvalue(la.map((v, i) => v - beta * lb[i]))
    }
    const inPos = o.net.map((n, i) => [n, o.pos[i]]).filter(([, p]) => p !== 0).map(([n, p]) => n * Math.sign(p))
    const years = o.net.length / ann
    let eq = 1, peak = 1, dd = 0
    for (const r of o.net) { eq *= 1 + r; peak = Math.max(peak, eq); dd = Math.min(dd, eq / peak - 1) }
    const total = eq - 1
    results.push({
      id, family: fam.key, family_name: fam.name, source: fam.source, symbols,
      status: g1 && g2 && g3 ? 'APPROVED' : 'REJECTED',
      failed_gates: GATES.filter((_, i) => ![g1, g2, g3][i]), gates: { oos: g1, luck: g2, costs: g3 },
      params: o.params, ...extra, oos_from: o.folds[0].test_from, oos_to: o.folds[o.folds.length - 1].test_to,
      oos_gross_sharpe: round(grossSr, 3), fold_hit_ratio: round(hit, 2), perm_p: round(perm[id], 4),
      deflated_sharpe_prob: round(dsr, 3), oos_net_sharpe: round(netSr, 3), stress_cost_sharpe: round(stressSr, 3),
      oos_net_total_return: round(total, 4), oos_net_cagr: years > 0 && total > -1 ? round((1 + total) ** (1 / years) - 1, 4) : null,
      oos_max_drawdown: round(dd, 4), time_in_market: round(mean(o.pos.map((p) => (p !== 0 ? 1 : 0))), 3),
      folds: o.folds, oos_curve: curve(o.dates, o.net), oos_inpos_returns: inPos.map((x) => round(x, 6)),
    })
  }
  const ok = results.filter((r) => r.status === 'APPROVED').length
  log(`Done: ${ok} approved, ${results.length - ok} rejected, ${errors.length} skipped`)
  return {
    run_at: new Date().toISOString().slice(0, 19), n_candidates: results.length, n_param_trials: nTrials, skipped: errors, results,
    gates_config: { ...Object.fromEntries(Object.entries(rc).filter(([k]) => k.startsWith('gate_'))), stress_multiplier: stress },
  }
}
