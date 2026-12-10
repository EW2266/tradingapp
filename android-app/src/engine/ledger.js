// Paper ledger. Nothing here talks to a real broker.
import { costRate } from './research.js'

export const newLedger = (cfg) => ({ cash: Number(cfg.account.starting_equity), positions: {}, history: [], equity_marks: {} })

export function markToMarket(led, prices) {
  let eq = led.cash
  for (const [s, p] of Object.entries(led.positions)) eq += p.qty * (prices[s] ?? p.avg_price)
  return eq
}

// Paper fill at refPrice plus fee and slippage. qty > 0 buys, qty < 0 sells.
export function fill(cfg, led, symbol, qty, refPrice, note, ticketId = null, stop = null) {
  const side = qty > 0 ? 1 : -1, px = refPrice * (1 + side * costRate(cfg, symbol))
  led.cash -= qty * px
  const pos = led.positions[symbol] || { qty: 0, avg_price: px }
  const newQty = pos.qty + qty
  if (Math.abs(newQty) < 1e-12) delete led.positions[symbol]
  else {
    if (pos.qty === 0 || (pos.qty > 0) === (qty > 0)) pos.avg_price = (pos.qty * pos.avg_price + qty * px) / newQty
    pos.qty = newQty
    if (stop != null) pos.stop = stop
    if (ticketId) pos.ticket = ticketId
    led.positions[symbol] = pos
  }
  led.history.push({ time: new Date().toISOString().slice(0, 19), symbol, qty, price: Math.round(px * 1e6) / 1e6, ticket: ticketId, note })
  return px
}

// Broker interface: only PaperBroker exists. A real broker would implement execute() the same way.
export const PaperBroker = {
  name: 'Paper (simulated ledger)', live: false,
  execute(cfg, led, legs, note, ticketId = null, strategy = null) {
    return legs.map((lg) => {
      const px = fill(cfg, led, lg.symbol, lg.qty, lg.ref_price, note, ticketId, lg.stop ?? null)
      if (strategy && led.positions[lg.symbol]) led.positions[lg.symbol].strategy = strategy
      return { symbol: lg.symbol, qty: lg.qty, price: Math.round(px * 1e6) / 1e6 }
    })
  },
}
