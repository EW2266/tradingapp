// Defaults, same as the desktop app's config.yaml. Settings saves overrides on the phone.
export const DEFAULTS = {
  mode: 'paper',
  account: { starting_equity: 100000 },
  data: { years: 10 },
  universe: {
    stocks_etfs: ['SPY', 'QQQ', 'IWM', 'GLD', 'TLT', 'AAPL', 'MSFT', 'NVDA'],
    crypto: ['BTC/USDT', 'ETH/USDT', 'SOL/USDT'],
    pairs: [['KO', 'PEP'], ['GLD', 'GDX'], ['BTC/USDT', 'ETH/USDT']],
  },
  costs: { stock_fee_bps: 1, stock_slippage_bps: 2, crypto_fee_bps: 10, crypto_slippage_bps: 5, stress_multiplier: 2 },
  research: {
    allow_short: false, walk_forward_folds: 5, min_train_years: 3, gate_oos_sharpe: 0.5, gate_fold_hit_ratio: 0.6,
    permutations: 2000, gate_fdr_q: 0.1, gate_dsr: 0.95, gate_net_sharpe: 0.3,
  },
  today: { garch_window_days: 1000, stop_sigma_mult: 2.0, holding_days: 5, mc_paths: 10000, kelly_fraction: 0.25 },
  limits: {
    max_position_pct: 0.1, max_risk_per_trade_pct: 0.01, max_open_positions: 5, max_gross_exposure_pct: 0.6,
    var_confidence: 0.99, max_portfolio_var_pct: 0.02, daily_loss_limit_pct: 0.03,
  },
}

export function deepMerge(base, extra) {
  const out = structuredClone(base)
  for (const [k, v] of Object.entries(extra || {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && typeof out[k] === 'object' ? deepMerge(out[k], v) : v
  }
  return out
}
