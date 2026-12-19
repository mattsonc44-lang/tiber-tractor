import { useEffect, useRef, useState } from 'react'
import { supabase, must } from './supabase.js'
import { useDictation, speechSupported } from './speech.js'
import { money, fmtDate, words } from './util.js'
import MicButton from './MicButton.jsx'
import { SearchIcon } from './icons.jsx'

const FIELDS = [
  { id: 'all', label: 'Everything', col: 'search_text' },
  { id: 'name', label: 'Customer', col: 'name_text' },
  { id: 'part', label: 'Part', col: 'parts_text' },
  { id: 'work', label: 'Work done', col: 'work_done' },
  { id: 'machine', label: 'Machine / serial' },
]

const COLS = 'id,wo_number,received_date,customer_name,type_of_machine,make,model,year,serial_no,work_done,parts,total_due,status'

// Wraps each search word in <mark>.
function Highlight({ text, terms }) {
  if (!text || !terms.length) return text || null
  const re = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'ig')
  return text.split(re).map((s, i) => (i % 2 ? <mark key={i}>{s}</mark> : s))
}

function snippet(text, terms, len = 140) {
  if (!text) return ''
  const lower = text.toLowerCase()
  const at = terms.map((t) => lower.indexOf(t)).filter((i) => i >= 0).sort((a, b) => a - b)[0]
  if (at === undefined) return text.length > len ? text.slice(0, len) + '…' : text
  const start = Math.max(0, at - 50)
  return (start ? '…' : '') + text.slice(start, start + len).replace(/\s+/g, ' ') + (start + len < text.length ? '…' : '')
}

export default function SearchView({ onOpen }) {
  const [term, setTerm] = useState('')
  const [field, setField] = useState('all')
  const [status, setStatus] = useState('')
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const seq = useRef(0)
  const dict = useDictation((t) => setTerm(t.replace(/[.?!]$/, '')))

  useEffect(() => {
    const my = ++seq.current
    const t = setTimeout(async () => {
      try {
        let q = supabase.from('work_orders').select(COLS)
          .order('received_date', { ascending: false, nullsFirst: false })
          .order('wo_number', { ascending: false })
          .limit(150)
        if (status) q = q.eq('status', status)
        const ws = words(term)
        if (ws.length) {
          // Every word must match (in any order).
          if (field === 'machine') {
            for (const w of ws) q = q.or(['type_of_machine', 'make', 'model', 'year', 'serial_no', 'motor_no'].map((c) => `${c}.ilike.%${w}%`).join(','))
          } else {
            const col = FIELDS.find((f) => f.id === field).col
            for (const w of ws) q = q.ilike(col, `%${w}%`)
          }
        }
        const data = must(await q)
        if (my === seq.current) { setRows(data); setErr('') }
      } catch (e) { if (my === seq.current) setErr(e.message) }
    }, 220)
    return () => clearTimeout(t)
  }, [term, field, status])

  const terms = words(term)

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1 className="page-title">Service Records</h1>
          <div className="page-sub">Search by customer, part, work done, machine or any keyword</div>
        </div>
      </div>

      <div className="card card-pad stack" style={{ gap: 12 }}>
        <div className="searchbar">
          <div className="grow" style={{ position: 'relative' }}>
            <span style={{ position: 'absolute', left: 11, top: 11, color: 'var(--ink-3)', width: 18, height: 18 }}><SearchIcon /></span>
            <input className="input" style={{ paddingLeft: 36 }} value={term} onChange={(e) => setTerm(e.target.value)}
              placeholder={dict.listening ? (dict.interim || 'Listening…') : 'e.g. hydraulic pump, Hansen, RE504836, 1042'} autoFocus />
          </div>
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} style={{ width: 'auto' }}>
            <option value="">Any status</option>
            <option value="open">Open</option>
            <option value="completed">Completed</option>
            <option value="paid">Paid</option>
          </select>
          {speechSupported && <MicButton dict={dict} label="Say it" />}
        </div>
        <div className="seg-wrap">
          <div className="seg" role="tablist">
            {FIELDS.map((f) => (
              <button key={f.id} className={field === f.id ? 'on' : ''} onClick={() => setField(f.id)}>{f.label}</button>
            ))}
          </div>
        </div>
        {dict.error && <div className="alert error">{dict.error}</div>}
      </div>

      {err && <div className="alert error">Search failed: {err}</div>}

      <div className="card" style={{ overflow: 'hidden' }}>
        {rows === null ? <div className="empty">Loading…</div> : !rows.length ? (
          <div className="empty">{term ? `No work orders match “${term}”.` : 'No work orders yet.'}</div>
        ) : (
          <>
            <div className="small muted" style={{ padding: '10px 14px' }}>
              {term ? `${rows.length}${rows.length === 150 ? '+' : ''} matching work order${rows.length === 1 ? '' : 's'}` : 'Most recent work orders'}
            </div>
            <table className="list">
              <thead>
                <tr>
                  <th>WO #</th><th>Date</th><th>Customer / work</th>
                  <th className="hide-sm">Machine</th><th className="num">Total</th><th className="hide-sm">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const matchParts = terms.length && (field === 'all' || field === 'part')
                    ? (r.parts || []).filter((p) => terms.some((t) => `${p.part_no} ${p.description}`.toLowerCase().includes(t)))
                    : []
                  const showWork = field === 'work' || (terms.length && field === 'all' && terms.some((t) => (r.work_done || '').toLowerCase().includes(t)))
                  return (
                    <tr key={r.id} className="click" onClick={() => onOpen(r.id)}>
                      <td className="wo">#{r.wo_number}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(r.received_date)}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}><Highlight text={r.customer_name} terms={field === 'all' || field === 'name' ? terms : []} /></div>
                        {matchParts.length > 0 && (
                          <div className="match">Parts: {matchParts.slice(0, 3).map((p, i) => (
                            <span key={i}>{i ? '; ' : ''}<Highlight text={[p.part_no, p.description].filter(Boolean).join(' ')} terms={terms} /></span>
                          ))}</div>
                        )}
                        {(showWork || !terms.length) && r.work_done && (
                          <div className="match"><Highlight text={snippet(r.work_done, terms)} terms={terms} /></div>
                        )}
                      </td>
                      <td className="hide-sm">
                        <Highlight text={[r.year, r.make, r.model].filter(Boolean).join(' ') || r.type_of_machine} terms={field === 'all' || field === 'machine' ? terms : []} />
                        {r.serial_no && <div className="small muted">SN <Highlight text={r.serial_no} terms={terms} /></div>}
                      </td>
                      <td className="num">{money(r.total_due)}</td>
                      <td className="hide-sm"><span className={`badge ${r.status}`}>{r.status}</span></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </>
        )}
      </div>
    </div>
  )
}
