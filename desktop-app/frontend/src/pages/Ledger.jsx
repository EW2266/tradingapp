import { useEffect, useState } from 'react'
import { api, money, num } from '../api.js'

export default function Ledger({ source, tick, refresh, setError }) {
  const [led, setLed] = useState(null)
  useEffect(() => { api.get(`/api/ledger?source=${source}`).then(setLed) }, [source, tick])
  if (!led) return <div className="muted">Loading…</div>
  const reset = async () => {
    const t = prompt('This wipes this paper account and its tickets (a backup file is kept). Type reset to confirm.')
    if (t !== 'reset') return
    try { await api.post(`/api/ledger/reset?source=${source}`, { confirm: 'reset' }); refresh() } catch (e) { setError(e.message) }
  }
  return (
    <section className="card">
      <div className="row between">
        <h2>Paper ledger</h2>
        <button className="ghost" onClick={reset}>Reset paper account</button>
      </div>
      <p className="muted small">Every simulated fill, newest first. Fill prices include the configured fees and slippage.</p>
      {led.history.length === 0 ? <p className="muted">No fills yet.</p> : (
        <table>
          <thead><tr><th>Time</th><th>Symbol</th><th>Side</th><th className="r">Qty</th><th className="r">Fill price</th><th className="r">Amount</th><th>Ticket</th><th>Note</th></tr></thead>
          <tbody>
            {led.history.map((h, i) => (
              <tr key={i}>
                <td>{h.time.replace('T', ' ')}</td><td><b>{h.symbol}</b></td>
                <td className={h.qty > 0 ? 'good' : 'bad'}>{h.qty > 0 ? 'BUY' : 'SELL'}</td>
                <td className="r">{num(Math.abs(h.qty), 4)}</td><td className="r">{num(h.price, 4)}</td>
                <td className="r">{money(Math.abs(h.qty * h.price))}</td><td>{h.ticket || '–'}</td><td className="muted">{h.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
