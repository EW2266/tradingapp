import { useCallback, useEffect, useState } from 'react'
import { api } from './api.js'
import Dashboard from './pages/Dashboard.jsx'
import Research from './pages/Research.jsx'
import Tickets from './pages/Tickets.jsx'
import Ledger from './pages/Ledger.jsx'
import Learn from './pages/Learn.jsx'
import Settings from './pages/Settings.jsx'
import JobPanel from './JobPanel.jsx'

const PAGES = [
  ['dashboard', 'Dashboard'],
  ['research', 'Research'],
  ['tickets', 'Trade tickets'],
  ['ledger', 'Ledger'],
  ['learn', 'Learn'],
  ['settings', 'Settings'],
]

export default function App() {
  const [page, setPage] = useState(() => location.hash.slice(1) || 'dashboard')
  const [source, setSource] = useState(() => localStorage.getItem('source') || 'demo')
  const [status, setStatus] = useState(null)
  const [job, setJob] = useState(null)
  const [tick, setTick] = useState(0)
  const [error, setError] = useState(null)

  const refresh = useCallback(() => setTick((t) => t + 1), [])
  useEffect(() => { localStorage.setItem('source', source) }, [source])
  useEffect(() => { location.hash = page }, [page])
  useEffect(() => {
    api.get(`/api/status?source=${source}`).then((s) => { setStatus(s); if (s.job && !job) setJob(s.job) }).catch((e) => setError(e.message))
  }, [source, tick])

  const startJob = async (kind) => {
    try {
      setError(null)
      setJob(await api.post(`/api/${kind}?source=${source}`))
    } catch (e) { setError(e.message) }
  }
  const ctx = { source, status, refresh, tick, startJob, job, setPage, setError }

  return (
    <div className="app">
      <header>
        <div className="brand">
          <span className="logo">◆</span> Paper Trader
          <span className="badge paper" title="No real broker is connected. Every trade is simulated.">PAPER ONLY</span>
        </div>
        <nav>
          {PAGES.map(([k, label]) => (
            <button key={k} className={page === k ? 'active' : ''} onClick={() => setPage(k)}>
              {label}
              {k === 'tickets' && status?.pending_tickets > 0 && <span className="count">{status.pending_tickets}</span>}
            </button>
          ))}
        </nav>
        <div className="source" title="Each data source has its own separate paper account.">
          <button className={source === 'demo' ? 'active' : ''} onClick={() => setSource('demo')}>Demo market</button>
          <button className={source === 'market' ? 'active' : ''} onClick={() => setSource('market')}>Real market data</button>
        </div>
      </header>
      {source === 'demo' ? (
        <div className="banner">
          <b>Demo market:</b> made-up prices for four fake tickers, one with a real edge planted in it. Use it to learn the
          workflow and check the tests catch the edge and reject the noise. Switch to <i>Real market data</i> for actual
          stocks, ETFs and crypto.
        </div>
      ) : (
        <div className="banner">
          <b>Real market data</b> from Yahoo Finance and OKX (free, no keys). Trades still only go to a simulated ledger.
          Backtest numbers are history, not promises: simple strategies like these rarely beat the market after costs.
        </div>
      )}
      {error && <div className="error" onClick={() => setError(null)}>{error} <span className="muted">(click to dismiss)</span></div>}
      <main>
        {page === 'dashboard' && <Dashboard {...ctx} />}
        {page === 'research' && <Research {...ctx} />}
        {page === 'tickets' && <Tickets {...ctx} />}
        {page === 'ledger' && <Ledger {...ctx} />}
        {page === 'learn' && <Learn />}
        {page === 'settings' && <Settings {...ctx} />}
      </main>
      {job && <JobPanel job={job} onClose={() => setJob(null)} onDone={refresh} />}
      <footer>
        Educational paper-trading tool. Not investment advice. Core methods adapted from{' '}
        <a href="https://github.com/Allencake/mit-trader-skill" target="_blank" rel="noreferrer">mit-trader-skill</a>{' '}
        (MIT License), based on MIT OCW 18.S096; not affiliated with MIT.
      </footer>
    </div>
  )
}
