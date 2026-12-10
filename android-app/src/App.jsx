import { useCallback, useEffect, useState } from 'react'
import { api } from './api.js'
import Dashboard from './pages/Dashboard.jsx'
import Research from './pages/Research.jsx'
import Tickets from './pages/Tickets.jsx'
import Ledger from './pages/Ledger.jsx'
import Learn from './pages/Learn.jsx'
import Settings from './pages/Settings.jsx'
import Assistant from './pages/Assistant.jsx'
import JobPanel from './JobPanel.jsx'

const PAGES = [
  ['dashboard', 'Home', '⌂'],
  ['research', 'Research', '⚗'],
  ['tickets', 'Tickets', '✎'],
  ['assistant', 'Ask AI', '✦'],
  ['ledger', 'Ledger', '☰'],
  ['learn', 'Learn', '?'],
  ['settings', 'Settings', '⚙'],
]

export default function App() {
  const [page, setPage] = useState(() => location.hash.slice(1) || 'dashboard')
  const [source, setSource] = useState(() => localStorage.getItem('source') || 'demo')
  const [status, setStatus] = useState(null)
  const [job, setJob] = useState(null)
  const [tick, setTick] = useState(0)
  const [error, setError] = useState(null)
  const [aiSeed, setAiSeed] = useState(null)

  const refresh = useCallback(() => setTick((t) => t + 1), [])
  useEffect(() => { localStorage.setItem('source', source) }, [source])
  useEffect(() => { location.hash = page; window.scrollTo(0, 0) }, [page])
  useEffect(() => {
    api.get(`/api/status?source=${source}`).then((s) => { setStatus(s); if (s.job && !job) setJob(s.job) }).catch((e) => setError(e.message))
  }, [source, tick])

  const startJob = async (kind) => {
    try { setError(null); setJob(await api.post(`/api/${kind}?source=${source}`)) } catch (e) { setError(e.message) }
  }
  // Open the assistant with something from the app attached (a ticket, a research result, the account)
  const askAI = (kind, obj, question) => { setAiSeed({ kind, obj, question, at: Date.now() }); setPage('assistant') }
  const ctx = { source, status, refresh, tick, startJob, job, setPage, setError, askAI }

  return (
    <div className="app">
      <header>
        <div className="brand">
          <span className="logo">◆</span> Paper Trader
          <span className="badge paper" title="No real broker is connected. Every trade is simulated.">PAPER</span>
        </div>
        <div className="source" title="Each data source has its own separate paper account.">
          <button className={source === 'demo' ? 'active' : ''} onClick={() => setSource('demo')}>Demo</button>
          <button className={source === 'market' ? 'active' : ''} onClick={() => setSource('market')}>Real data</button>
        </div>
        <nav className="topnav">
          {PAGES.map(([k, label]) => (
            <button key={k} className={page === k ? 'active' : ''} onClick={() => setPage(k)}>
              {label}{k === 'tickets' && status?.pending_tickets > 0 && <span className="count">{status.pending_tickets}</span>}
            </button>
          ))}
        </nav>
      </header>
      {source === 'demo' ? (
        <div className="banner">
          <b>Demo market:</b> made-up prices for four fake tickers, one with a real edge planted in it. Learn the workflow
          here, then switch to <i>Real data</i>.
        </div>
      ) : (
        <div className="banner">
          <b>Real data</b> from Yahoo Finance and OKX (free, no keys). Trades are still simulated. Backtests are history,
          not promises.
        </div>
      )}
      {error && <div className="error" onClick={() => setError(null)}>{error} <span className="muted">(tap to dismiss)</span></div>}
      <main>
        {page === 'dashboard' && <Dashboard {...ctx} />}
        {page === 'research' && <Research {...ctx} />}
        {page === 'tickets' && <Tickets {...ctx} />}
        {page === 'assistant' && <Assistant {...ctx} seed={aiSeed} clearSeed={() => setAiSeed(null)} />}
        {page === 'ledger' && <Ledger {...ctx} />}
        {page === 'learn' && <Learn />}
        {page === 'settings' && <Settings {...ctx} />}
        <footer>
          Educational paper-trading tool, not investment advice. Core methods adapted from mit-trader-skill (MIT
          License), based on MIT OCW 18.S096; not affiliated with MIT.
        </footer>
      </main>
      {job && <JobPanel job={job} onClose={() => setJob(null)} onDone={refresh} />}
      <nav className="tabbar">
        {PAGES.filter(([k]) => k !== 'ledger').map(([k, label, icon]) => (
          <button key={k} className={page === k ? 'active' : ''} onClick={() => setPage(k)}>
            <span className="ic">{icon}</span>{label}
            {k === 'tickets' && status?.pending_tickets > 0 && <span className="dot" />}
          </button>
        ))}
      </nav>
    </div>
  )
}
