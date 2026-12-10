import { useEffect, useState } from 'react'
import { api, money, num, pct } from '../api.js'

const STATUS = { pending_approval: 'Waiting for you', filled_paper: 'Filled (paper)', rejected_by_user: 'Rejected' }

export default function Tickets({ source, tick, refresh, startJob, job, status, setError, askAI }) {
  const [tickets, setTickets] = useState(null)
  useEffect(() => { api.get(`/api/tickets?source=${source}`).then((d) => setTickets(d.tickets)) }, [source, tick])
  const busy = job?.status === 'running' || !!status?.job
  if (!tickets) return <div className="muted">Loading…</div>
  const pending = tickets.filter((t) => t.status === 'pending_approval')
  const past = tickets.filter((t) => t.status !== 'pending_approval')
  const act = async (t, kind, body) => {
    try { await api.post(`/api/tickets/${t.id}/${kind}?source=${source}`, body); refresh() } catch (e) { setError(e.message) }
  }
  return (
    <div className="stack">
      <section className="card">
        <div className="row between">
          <div>
            <h2>Trade tickets</h2>
            <p className="muted">Run this once a day after the market closes. Each ticket shows what it would buy or sell, where the stop is, and why it is that size.</p>
          </div>
          <button disabled={busy || !status?.last_research} onClick={() => startJob('today')}>Check today's signals</button>
        </div>
        {!status?.last_research && <p className="muted small">Run research first, so there are approved strategies to check.</p>}
      </section>
      {pending.length === 0 && <p className="muted">No tickets are waiting for you.</p>}
      {pending.map((t) => <Ticket key={t.id} t={t} onAsk={() => askAI('trade ticket', t, 'Explain this ticket in plain English: what it would do, why it is this size, where the stop is, and the main risks.')} onApprove={() => act(t, 'approve', { confirm: 'yes' })} onReject={() => act(t, 'reject')} />)}
      {past.length > 0 && (
        <section className="card">
          <h2>History</h2>
          <table>
            <thead><tr><th>Ticket</th><th>Type</th><th>Strategy</th><th>Legs</th><th>Status</th></tr></thead>
            <tbody>
              {past.map((t) => (
                <tr key={t.id}>
                  <td>{t.id}</td><td>{t.kind === 'exit' ? 'Exit' : 'Entry'}</td><td>{t.strategy}</td>
                  <td>{t.legs.map((l) => `${l.side} ${num(Math.abs(l.qty), 4)} ${l.symbol}`).join(', ')}</td>
                  <td className={t.status === 'filled_paper' ? 'good' : 'muted'}>{STATUS[t.status] || t.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  )
}

function Ticket({ t, onApprove, onReject, onAsk }) {
  const [confirming, setConfirming] = useState(false)
  const [text, setText] = useState('')
  const g = t.garch, m = t.monte_carlo, v = t.var_1d
  return (
    <section className="card ticket">
      <div className="row between">
        <div>
          <span className={`badge ${t.kind === 'exit' ? 'exit' : 'entry'}`}>{t.kind === 'exit' ? 'EXIT' : 'ENTRY'}</span>
          <b> {t.id}</b> · {t.family_name || t.strategy} <span className="muted">· signal as of {t.signal_asof}</span>
        </div>
        <span className="badge paper">PAPER</span>
      </div>
      <table className="compact legs">
        <thead><tr><th>Side</th><th>Symbol</th><th className="r">Qty</th><th className="r">Ref. price</th><th className="r">Amount</th><th className="r">Stop-loss</th></tr></thead>
        <tbody>
          {t.legs.map((l) => (
            <tr key={l.symbol}>
              <td><b className={l.side === 'BUY' ? 'good' : 'bad'}>{l.side}</b></td><td><b>{l.symbol}</b></td>
              <td className="r">{num(Math.abs(l.qty), 4)}</td><td className="r">{num(l.ref_price, 2)}</td><td className="r">{money(l.notional)}</td>
              <td className="r">{l.stop ? num(l.stop, 2) : t.kind === 'exit' ? '–' : 'on the spread'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {t.kind === 'exit' ? <p>{t.reason}</p> : (
        <div className="why">
          <div><h4>Stop-loss</h4><p>GARCH predicts a {pct(g.sigma_1d, 2)} daily move. Stop is {pct(g.stop_pct, 2)} away (2σ over {t.holding_days} days), outside normal noise.</p></div>
          <div><h4>Rehearsal</h4><p>{(t.mc_paths || 10000).toLocaleString()} simulated trades from past out-of-sample days: {pct(m.p_win)} win, avg win {pct(m.avg_win, 2)}, avg loss {pct(m.avg_loss, 2)}, worst 5% {pct(m.p5, 2)}.</p></div>
          <div><h4>Size</h4><p>Full Kelly says {pct(m.kelly_full, 0)} of the account. Using ¼ of that, capped by your limits: <b>{pct(t.account_fraction, 2)}</b>.</p></div>
          <div><h4>Worst-day risk</h4><p>Portfolio 1-day VaR ({pct(v.confidence ?? 0.99, 0)}) with this trade: {money(Math.max(v.historical, v.parametric))}, limit {money(v.limit)}.</p></div>
        </div>
      )}
      {!confirming ? (
        <div className="row gap">
          <button onClick={() => setConfirming(true)}>Approve…</button>
          <button className="ghost" onClick={onReject}>Reject</button>
          <button className="ghost" onClick={onAsk}>✦ Ask AI</button>
        </div>
      ) : (
        <div className="row gap">
          <span>Type <b>yes</b> to fill this on the paper ledger:</span>
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && text.trim().toLowerCase() === 'yes' && onApprove()} style={{ width: 80 }} />
          <button disabled={text.trim().toLowerCase() !== 'yes'} onClick={onApprove}>Confirm</button>
          <button className="ghost" onClick={() => { setConfirming(false); setText('') }}>Cancel</button>
        </div>
      )}
    </section>
  )
}
