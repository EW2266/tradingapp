import { useEffect, useState } from 'react'
import Markdown from 'react-markdown'
import { api } from '../api.js'

export default function Learn() {
  const [items, setItems] = useState([])
  const [sel, setSel] = useState('sharpe')
  useEffect(() => { api.get('/api/concepts').then(setItems) }, [])
  const cur = items.find((c) => c.key === sel)
  return (
    <div className="learn">
      <aside>
        {items.map((c) => <button key={c.key} className={sel === c.key ? 'active' : ''} onClick={() => setSel(c.key)}>{c.title}</button>)}
      </aside>
      <section className="card prose">{cur ? <Markdown>{cur.body}</Markdown> : 'Loading…'}</section>
    </div>
  )
}
