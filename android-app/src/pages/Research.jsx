import { Fragment, useEffect, useState } from 'react'
import { api, num, pct } from '../api.js'
import LineChart from '../Chart.jsx'

const GATES = [['oos', 'Out-of-sample'], ['luck', 'Luck test'], ['costs', 'Costs']]

export default function Research({ source, tick, startJob, job, status, askAI }) {
  const [run, setRun] = useState(undefined)
  const [open, setOpen] = useState(null)
  const [filter, setFilter] = useState('all')
  useEffect(() => { api.get(`/api/research/latest?source=${source}`).then((d) => setRun(d.run)) }, [source, tick])
  const busy = job?.status === 'running' || !!status?.job
  if (run === undefined) return <div className="muted">Loading…</div>
  const results = (run?.results || [])
    .filter((r) => filter === 'all' || r.status === 'APPROVED')
    .sort((a, b) => (a.status !== b.status ? (a.status === 'APPROVED' ? -1 : 1) : b.oos_net_sharpe - a.oos_net_sharpe))
  const approved = run?.results.filter((r) => r.status === 'APPROVED').length ?? 0
  return (
    <div className="stack">
      <section className="card">
        <div className="row between">
          <div>
            <h2>Strategy research</h2>
            <p className="muted">
              Every symbol × strategy is tested on years it never saw (walk-forward), against luck (2,000 shuffles,
              corrected for testing many at once), and after trading costs (also at double costs). Only strategies
              that pass all three can create trade tickets.
            </p>
          </div>
          <button disabled={busy} onClick={() => startJob('research')}>{run ? 'Run again' : 'Run research'}</button>
        </div>
        {source === 'market' && !run && <p className="muted small">The first run downloads about 10 years of daily prices per symbol and can take a few minutes.</p>}
      </section>

      {run && (
        <>
          <div className="tiles">
            <div className="tile"><div className="muted small">Last run</div><div className="big">{run.run_at.replace('T', ' ').slice(0, 16)}</div></div>
            <div className="tile"><div className="muted small">Candidates tested</div><div className="big">{run.n_candidates}</div><div className="muted small">{run.n_param_trials} parameter sets</div></div>
            <div className="tile"><div className="muted small">Passed all three tests</div><div className={`big ${approved ? 'good' : ''}`}>{approved}</div></div>
            <div className="tile"><div className="muted small">Skipped</div><div className="big">{run.skipped.length}</div></div>
          </div>
          {approved === 0 && (
            <div className="note">
              Nothing passed. That's a normal and honest result: most simple strategies don't hold up out of sample
              after costs. It means the app is doing its job of not handing you trades built on luck.
            </div>
          )}
          <section className="card">
            <div className="row between">
              <h2>Results</h2>
              <div className="seg">
                <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>All</button>
                <button className={filter === 'ok' ? 'active' : ''} onClick={() => setFilter('ok')}>Approved only</button>
              </div>
            </div>
            <p className="muted small">Historical test statistics, not promised returns. Click a row for details.</p>
            <table className="clickable">
              <thead>
                <tr><th>Candidate</th><th>Strategy</th>{GATES.map(([k, l]) => <th key={k} className="c">{l}</th>)}
                  <th className="r" title="Out-of-sample Sharpe before costs">OOS Sharpe</th>
                  <th className="r" title="Out-of-sample Sharpe after costs">Net Sharpe</th>
                  <th className="r" title="Out-of-sample annual return after costs">Net CAGR</th>
                  <th className="r">Max drawdown</th></tr>
              </thead>
              <tbody>
                {results.map((r) => (
                  <Fragment key={r.id}>
                    <tr onClick={() => setOpen(open === r.id ? null : r.id)} className={r.status === 'APPROVED' ? 'approved' : ''}>
                      <td><b>{r.symbols.join(' / ')}</b></td>
                      <td>{r.family_name}</td>
                      {GATES.map(([k]) => <td key={k} className="c">{r.gates[k] ? <span className="pass">✓ pass</span> : <span className="fail">✕ fail</span>}</td>)}
                      <td className="r">{num(r.oos_gross_sharpe)}</td><td className="r">{num(r.oos_net_sharpe)}</td>
                      <td className="r">{pct(r.oos_net_cagr)}</td><td className="r">{pct(r.oos_max_drawdown)}</td>
                    </tr>
                    {open === r.id && <tr className="detail"><td colSpan={9}><Detail r={r} cfg={run.gates_config} onAsk={() => askAI('research result', { ...r, gates_config: run.gates_config }, 'Explain this research result in plain English: what the strategy does, which tests it passed or failed and why, and what that means for me.')} /></td></tr>}
                  </Fragment>
                ))}
              </tbody>
            </table>
            {run.skipped.length > 0 && (
              <details><summary className="muted small">{run.skipped.length} skipped</summary>
                <ul className="small">{run.skipped.map((s) => <li key={s.id}>{s.id}: {s.reason}</li>)}</ul>
              </details>
            )}
          </section>
        </>
      )}
    </div>
  )
}

function Detail({ r, cfg, onAsk }) {
  const rows = [
    ['Out-of-sample Sharpe (before costs)', num(r.oos_gross_sharpe), `≥ ${cfg?.gate_oos_sharpe}`],
    ['Share of test segments that were positive', pct(r.fold_hit_ratio, 0), `≥ ${pct(cfg?.gate_fold_hit_ratio, 0)}`],
    ['Permutation p-value (chance it’s luck)', num(r.perm_p, 4), `BH-corrected at ${cfg?.gate_fdr_q}`],
    ['Deflated Sharpe probability', pct(r.deflated_sharpe_prob, 1), `≥ ${pct(cfg?.gate_dsr, 0)}`],
    ['Sharpe after costs', num(r.oos_net_sharpe), `≥ ${cfg?.gate_net_sharpe}`],
    [`Sharpe with costs ×${cfg?.stress_multiplier}`, num(r.stress_cost_sharpe), '> 0'],
    ['Time in the market', pct(r.time_in_market, 0), ''],
  ]
  return (
    <div className="detailgrid">
      <div>
        <p className="small">{r.source}</p>
        <button className="ghost small" onClick={onAsk}>✦ Ask AI about this</button>
        <table className="compact">
          <tbody>{rows.map(([a, b, c]) => <tr key={a}><td>{a}</td><td className="r"><b>{b}</b></td><td className="muted small">{c}</td></tr>)}</tbody>
        </table>
        <p className="small muted">Parameters used now: {JSON.stringify(r.params)}{r.beta != null && ` · hedge ratio β ${num(r.beta, 3)} · ADF p ${num(r.adf_p, 3)}`}</p>
        <table className="compact">
          <thead><tr><th>Unseen test segment</th><th>Params picked on prior data</th><th className="r">Sharpe</th></tr></thead>
          <tbody>{r.folds.map((f) => <tr key={f.test_from}><td>{f.test_from} → {f.test_to}</td><td className="muted">{JSON.stringify(f.params)}</td><td className="r">{num(f.oos_gross_sharpe)}</td></tr>)}</tbody>
        </table>
      </div>
      <div>
        <h3>Out-of-sample growth after costs</h3>
        <p className="muted small">{r.oos_from} → {r.oos_to}. Stitched from the unseen test segments only.</p>
        <LineChart points={r.oos_curve} format={(v) => pct(v, 0)} baseline={0} height={200} />
      </div>
    </div>
  )
}
