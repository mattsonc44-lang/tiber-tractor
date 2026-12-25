import { useMemo, useRef, useState } from 'react'
import * as store from './store.js'
import { useDictation, speechSupported } from './speech.js'
import { money, fmtDate, words, woTotals } from './util.js'
import MicButton from './MicButton.jsx'
import { SearchIcon } from './icons.jsx'

const FIELDS = [
  { id: 'all', label: 'Everything', col: 'search_text' },
  { id: 'name', label: 'Customer', col: 'name_text' },
  { id: 'part', label: 'Part', col: 'parts_text' },
  { id: 'work', label: 'Work done', col: 'work_done' },
  { id: 'machine', label: 'Machine / serial' },
]

const MACHINE = ['type_of_machine', 'make', 'model', 'year', 'serial_no', 'motor_no']

// The text each search field looks through, for one work order.
function haystack(w, field) {
  const c = store.customer(w.customer_id)
  const names = [w.customer_name, c?.company_name, c?.contact_name].join(' ')
  const parts = (w.parts || []).map((p) => `${p.part_no || ''} ${p.description || ''}`).join(' ')
  const machine = MACHINE.map((k) => w[k] || '').join(' ')
  let t
  if (field === 'name') t = names
  else if (field === 'part') t = parts
  else if (field === 'work') t = w.work_done || ''
  else if (field === 'machine') t = machine
  else t = [w.wo_number, names, w.address, w.phone, machine, w.work_done, parts,
    (w.outside_work || []).map((o) => o.description).join(' '), (w.labor || []).map((o) => o.description).join(' ')].join(' ')
  return t.toLowerCase()
}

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
  const inputRef = useRef(null)
  const [kbTip, setKbTip] = useState(false)
  const dict = useDictation((t) => setTerm(t.replace(/[.?!]$/, '')), {
    // This phone refuses the speech service: use the keyboard's microphone.
    onBlocked: () => { setKbTip(true); inputRef.current?.focus() },
  })
  const ver = store.useStore()

  // Searches the work orders kept on this device, so it works offline.
  // Every word must match, in any order.
  const rows = useMemo(() => {
    const ws = words(term)
    return store.workOrders()
      .filter((w) => !status || w.status === status)
      .filter((w) => { if (!ws.length) return true; const h = haystack(w, field); return ws.every((x) => h.includes(x)) })
      .sort((a, b) => String(b.received_date || '').localeCompare(String(a.received_date || '')) || (b.wo_number || 1e12) - (a.wo_number || 1e12))
      .slice(0, 150)
  }, [term, field, status, ver])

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
              placeholder={dict.listening ? (dict.interim || 'Listening…') : 'e.g. hydraulic pump, Hansen, RE504836, 1042'} autoFocus
              ref={inputRef} onBlur={() => setKbTip(false)} />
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
        {kbTip && !dict.error && <div className="heard">Tap the <b>microphone key on your keyboard</b> and say what to search for.</div>}
      </div>


      <div className="card" style={{ overflow: 'hidden' }}>
        {!rows.length ? (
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
                      <td className="wo">{r.wo_number ? `#${r.wo_number}` : <span className="badge open">Pending</span>}</td>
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
                      <td className="num">{money(woTotals(r).due)}</td>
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
