import { useEffect, useRef, useState } from 'react'
import { api } from './api.js'

const TITLES = { research: 'Running research', today: "Checking today's signals" }

export default function JobPanel({ job: initial, onClose, onDone }) {
  const [job, setJob] = useState(initial)
  const logRef = useRef(null)
  useEffect(() => {
    if (job.status !== 'running') return
    const t = setTimeout(() => api.get(`/api/jobs/${job.id}`).then((j) => {
      setJob(j)
      if (j.status !== 'running') onDone()
    }), 800)
    return () => clearTimeout(t)
  }, [job])
  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight }, [job.log.length])
  return (
    <div className="jobpanel">
      <div className="row between">
        <b>
          {job.status === 'running' && <span className="spinner" />}
          {TITLES[job.kind]}{job.status === 'done' ? ': finished' : job.status === 'error' ? ': failed' : '…'}
        </b>
        {job.status !== 'running' && <button className="ghost" onClick={onClose}>Close</button>}
      </div>
      <pre ref={logRef}>{job.log.join('\n') || 'Starting…'}</pre>
    </div>
  )
}
