import { useEffect, useState } from 'react'
import { api } from '../api.js'

const LABELS = {
  limits: ['Your risk limits', {
    max_position_pct: 'Max share of account in one trade',
    max_risk_per_trade_pct: 'Max loss per trade if the stop is hit (share of account)',
    max_open_positions: 'Max open positions',
    max_gross_exposure_pct: 'Max total exposure (share of account)',
    var_confidence: 'VaR confidence',
    max_portfolio_var_pct: 'Max 1-day portfolio VaR (share of account)',
    daily_loss_limit_pct: 'Stop new entries after a daily loss of',
  }],
  today: ['Sizing and stops', {
    kelly_fraction: 'Fraction of full Kelly to use',
    stop_sigma_mult: 'Stop distance in GARCH σ',
    holding_days: 'Expected holding days',
    mc_paths: 'Monte Carlo paths',
    garch_window_days: 'GARCH fit window (days)',
  }],
  costs: ['Trading costs (basis points, one-way)', {
    stock_fee_bps: 'Stock/ETF fee', stock_slippage_bps: 'Stock/ETF slippage',
    crypto_fee_bps: 'Crypto fee', crypto_slippage_bps: 'Crypto slippage',
    stress_multiplier: 'Cost stress multiplier (gate 3)',
  }],
  research: ['Research gates', {
    gate_oos_sharpe: 'Gate 1: min out-of-sample Sharpe', gate_fold_hit_ratio: 'Gate 1: min share of positive segments',
    permutations: 'Gate 2: luck-test shuffles', gate_fdr_q: 'Gate 2: false discovery rate', gate_dsr: 'Gate 2: min deflated Sharpe probability',
    gate_net_sharpe: 'Gate 3: min Sharpe after costs', walk_forward_folds: 'Walk-forward segments', min_train_years: 'Min training years',
  }],
}

export default function Settings({ setError, refresh }) {
  const [cfg, setCfg] = useState(null)
  const [saved, setSaved] = useState(false)
  useEffect(() => { api.get('/api/config').then(load) }, [])
  function load(c) {
    setCfg({
      ...c,
      _stocks: (c.universe.stocks_etfs || []).join(', '),
      _crypto: (c.universe.crypto || []).join(', '),
      _pairs: (c.universe.pairs || []).map((p) => p.join(', ')).join('\n'),
    })
  }
  if (!cfg) return <div className="muted">Loading…</div>
  const setNum = (sec, k, v) => { setSaved(false); setCfg({ ...cfg, [sec]: { ...cfg[sec], [k]: v } }) }
  const list = (s) => s.split(/[,\n]/).map((x) => x.trim().toUpperCase()).filter(Boolean)
  const save = async () => {
    try {
      const body = {
        account: { starting_equity: Number(cfg.account.starting_equity) },
        universe: {
          stocks_etfs: list(cfg._stocks), crypto: list(cfg._crypto),
          pairs: cfg._pairs.split('\n').map((l) => list(l)).filter((p) => p.length === 2),
        },
        research: { ...Object.fromEntries(Object.keys(LABELS.research[1]).map((k) => [k, Number(cfg.research[k])])), allow_short: !!cfg.research.allow_short },
      }
      for (const sec of ['limits', 'today', 'costs']) body[sec] = Object.fromEntries(Object.keys(LABELS[sec][1]).map((k) => [k, Number(cfg[sec][k])]))
      load(await api.put('/api/config', body)); setSaved(true); refresh()
    } catch (e) { setError(e.message) }
  }
  const resetAll = async () => { if (confirm('Restore all default settings?')) { load(await api.del('/api/config')); refresh() } }
  return (
    <div className="stack">
      <section className="card">
        <h2>What to trade</h2>
        <p className="muted small">Used with <i>Real market data</i>. Yahoo Finance tickers for stocks and ETFs; OKX pairs like BTC/USDT for crypto. Run research again after changing these.</p>
        <label>Stocks and ETFs<input value={cfg._stocks} onChange={(e) => setCfg({ ...cfg, _stocks: e.target.value })} /></label>
        <label>Crypto<input value={cfg._crypto} onChange={(e) => setCfg({ ...cfg, _crypto: e.target.value })} /></label>
        <label>Pairs to test for cointegration (one pair per line, e.g. KO, PEP)<textarea rows={3} value={cfg._pairs} onChange={(e) => setCfg({ ...cfg, _pairs: e.target.value })} /></label>
        <div className="grid2">
          <label>Starting paper cash (USD)<input type="number" value={cfg.account.starting_equity} onChange={(e) => setNum('account', 'starting_equity', e.target.value)} /></label>
          <label className="check"><input type="checkbox" checked={!!cfg.research.allow_short} onChange={(e) => setNum('research', 'allow_short', e.target.checked)} /> Allow short positions</label>
        </div>
      </section>
      {Object.entries(LABELS).map(([sec, [title, fields]]) => (
        <section className="card" key={sec}>
          <h2>{title}</h2>
          <div className="grid2">
            {Object.entries(fields).map(([k, l]) => (
              <label key={k}>{l}<input type="number" step="any" value={cfg[sec][k]} onChange={(e) => setNum(sec, k, e.target.value)} /></label>
            ))}
          </div>
        </section>
      ))}
      <div className="row gap">
        <button onClick={save}>Save settings</button>
        <button className="ghost" onClick={resetAll}>Restore defaults</button>
        {saved && <span className="good">Saved.</span>}
      </div>
      <p className="muted small">Starting cash applies to a paper account that has no trades yet (or after a reset).</p>
    </div>
  )
}
