import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import { aiReady, aiSettings, chat, contextFor, PROVIDERS } from '../ai/ai.js'
import { api } from '../api.js'

const QUICK = [
  ['Explain my account', 'account'],
  ['Summarize my latest research', 'research'],
  ['Explain the tickets waiting for me', 'tickets'],
]

export default function Assistant({ source, seed, clearSeed, setPage }) {
  const [msgs, setMsgs] = useState(() => JSON.parse(sessionStorage.getItem('chat') || '[]'))
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const end = useRef(null)
  useEffect(() => { sessionStorage.setItem('chat', JSON.stringify(msgs)); end.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs, busy])

  async function send(text, attachment) {
    if (!text.trim() || busy) return
    const display = text
    const content = attachment ? `${attachment}\n\n${text}` : text
    const next = [...msgs, { role: 'user', content, display }]
    setMsgs(next); setInput(''); setBusy(true); setErr(null)
    try {
      const reply = await chat(next.map(({ role, content }) => ({ role, content })))
      setMsgs([...next, { role: 'assistant', content: reply }])
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }

  async function quick(kind) {
    if (kind === 'account') {
      const s = await api.get(`/api/status?source=${source}`)
      send('Explain where my paper account stands, in plain English.', contextFor('paper account status', { ...s, job: undefined }))
    } else if (kind === 'research') {
      const { run } = await api.get(`/api/research/latest?source=${source}`)
      if (!run) return setErr('Run research first.')
      const brief = { run_at: run.run_at, gates: run.gates_config, skipped: run.skipped, results: run.results.map(({ folds, oos_curve, ...r }) => r) }
      send('Summarize this research run. What passed, what failed, and why does it matter?', contextFor('latest research run', brief))
    } else {
      const { tickets } = await api.get(`/api/tickets?source=${source}`)
      const pending = tickets.filter((t) => t.status === 'pending_approval')
      if (!pending.length) return setErr('No tickets are waiting right now.')
      send('Explain these tickets: what each would do, the risk, and what I should think about before approving.', contextFor('pending trade tickets', pending))
    }
  }

  useEffect(() => {
    if (seed && aiReady()) { send(seed.question, contextFor(seed.kind, seed.obj)); clearSeed() }
  }, [seed])

  if (!aiReady()) {
    return (
      <section className="card">
        <h2>Ask AI</h2>
        <p>Connect an AI provider to get plain-English explanations of your tickets, research results and account.
          You use your own API key from Gemini, DeepSeek, OpenAI, Claude or any OpenAI-compatible service.</p>
        <button onClick={() => setPage('settings')}>Set up in Settings</button>
      </section>
    )
  }
  const s = aiSettings()
  return (
    <div className="chat">
      <div className="row between">
        <span className="muted small">Using {PROVIDERS[s.provider]?.label} · {s.model}</span>
        {msgs.length > 0 && <button className="ghost small" onClick={() => setMsgs([])}>New chat</button>}
      </div>
      {msgs.length === 0 && (
        <div className="quick">
          {QUICK.map(([label, k]) => <button key={k} className="secondary" onClick={() => quick(k)}>{label}</button>)}
          <p className="muted small">Or tap “Ask AI” on any ticket or research result.</p>
        </div>
      )}
      {msgs.map((m, i) => (
        <div key={i} className={`bubble ${m.role}`}>
          {m.role === 'assistant' ? <Markdown>{m.content}</Markdown> : <p>{m.display || m.content}{m.display && m.display !== m.content && <span className="muted small"> · data attached</span>}</p>}
        </div>
      ))}
      {busy && <div className="bubble assistant"><span className="spinner" /> Thinking…</div>}
      {err && <div className="error inline">{err}</div>}
      <div ref={end} />
      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(input) }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about Sharpe, a ticket, your risk…" />
        <button disabled={busy || !input.trim()}>Send</button>
      </form>
      <p className="muted small">AI answers can be wrong. They explain; they don't decide for you.</p>
    </div>
  )
}
