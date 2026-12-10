import { api, money, pct, signed, num } from '../api.js'
import LineChart from '../Chart.jsx'

export default function Dashboard({ status, source, startJob, job, refresh, setPage, setError, askAI }) {
  if (!status) return <div className="muted">Loading…</div>
  const pnl = status.equity - status.starting_equity
  const marks = Object.entries(status.equity_marks || {})
  const busy = job?.status === 'running' || !!status.job
  const close = async (sym) => {
    if (!confirm(`Close your paper position in ${sym} at the last price?`)) return
    try { await api.post(`/api/positions/close?source=${source}`, { symbol: sym }); refresh() } catch (e) { setError(e.message) }
  }
  return (
    <div className="stack">
      <div className="tiles">
        <Tile label="Paper equity" value={money(status.equity)} />
        <Tile label="Since start" value={signed(pnl)} sub={pct(pnl / status.starting_equity, 2)} tone={pnl > 0 ? 'good' : pnl < 0 ? 'bad' : ''} />
        <Tile label="Cash" value={money(status.cash)} />
        <Tile label="Open positions" value={status.positions.length} />
        <Tile label="Approved strategies" value={status.approved_count} sub={status.last_research ? `research ${status.last_research.slice(0, 10)}` : 'no research yet'} />
      </div>

      <section className="card">
        <h2>Your daily routine</h2>
        <ol className="steps">
          <li>
            <div><b>Research</b> <span className="muted">— weekly is plenty.</span> Backtests 4 strategy types on every symbol and keeps only those that pass three honest tests.</div>
            <button disabled={busy} onClick={() => startJob('research')}>Run research</button>
          </li>
          <li>
            <div><b>Check today's signals</b> <span className="muted">— once a day, after the close.</span> For approved strategies, sizes a trade with a stop-loss and risk checks, and proposes exits.</div>
            <button disabled={busy || !status.last_research} onClick={() => startJob('today')}>Check today</button>
          </li>
          <li>
            <div><b>Approve or reject</b> each ticket. Nothing happens without your “yes”, and fills go only to the paper ledger.</div>
            <button className="secondary" onClick={() => setPage('tickets')}>
              Review tickets{status.pending_tickets ? ` (${status.pending_tickets})` : ''}
            </button>
          </li>
        </ol>
      </section>

      <section className="card">
        <div className="row between"><h2>Paper equity by day</h2>
          <button className="ghost small" onClick={() => askAI('paper account status', { ...status, job: undefined }, 'Explain where my paper account stands, in plain English.')}>✦ Ask AI</button></div>
        <p className="muted small">One point each time you check today's signals.</p>
        <LineChart points={marks} format={(v) => money(v).replace(/\.\d+$/, '')} baseline={status.starting_equity} />
      </section>

      <section className="card">
        <div className="row between"><h2>Open positions</h2><button className="ghost small" onClick={() => setPage('ledger')}>Fill history</button></div>
        {status.positions.length === 0 ? <p className="muted">No open positions.</p> : (
          <table>
            <thead><tr><th>Symbol</th><th>Strategy</th><th className="r">Qty</th><th className="r">Avg price</th><th className="r">Last</th><th className="r">Stop</th><th className="r">Value</th><th className="r">P&amp;L</th><th></th></tr></thead>
            <tbody>
              {status.positions.map((p) => (
                <tr key={p.symbol}>
                  <td><b>{p.symbol}</b></td><td className="muted">{p.strategy || '–'}</td>
                  <td className="r">{num(p.qty, 4)}</td><td className="r">{num(p.avg_price, 2)}</td><td className="r">{num(p.last_price, 2)}</td>
                  <td className="r">{p.stop ? num(p.stop, 2) : '–'}</td><td className="r">{money(p.value)}</td>
                  <td className={`r ${p.pnl >= 0 ? 'good' : 'bad'}`}>{signed(p.pnl)}</td>
                  <td className="r"><button className="ghost small" onClick={() => close(p.symbol)}>Close</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {source === 'market' && status.positions.length > 0 && <p className="muted small">Prices update when you run “Check today”.</p>}
      </section>
    </div>
  )
}

function Tile({ label, value, sub, tone = '' }) {
  return (
    <div className="tile">
      <div className="muted small">{label}</div>
      <div className={`big ${tone}`}>{value}</div>
      {sub && <div className="muted small">{sub}</div>}
    </div>
  )
}
