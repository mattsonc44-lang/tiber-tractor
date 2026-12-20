import { useMemo, useState } from 'react'
import * as store from './store.js'
import { fmtDate, words } from './util.js'
import { SearchIcon } from './icons.jsx'

const MACHINE_FIELDS = ['type_of_machine', 'make', 'model', 'year', 'serial_no', 'motor_no']
const hasMachine = (w) => MACHINE_FIELDS.some((k) => String(w[k] || '').trim())

export const machineName = (m) => {
  const name = [m.year, m.make, m.model].filter(Boolean).join(' ')
  const type = m.type_of_machine && !name.toLowerCase().includes(String(m.type_of_machine).toLowerCase()) ? m.type_of_machine : ''
  return [name, type].filter(Boolean).join(' · ')
}

// Every machine worked on before, one entry each (newest work order first),
// with the hours/mileage and date from its last visit.
function machineList(excludeId) {
  const seen = new Map()
  const all = store.workOrders()
    .filter((w) => w.id !== excludeId && hasMachine(w))
    .sort((a, b) => String(b.received_date || '').localeCompare(String(a.received_date || '')) || (b.wo_number || 1e12) - (a.wo_number || 1e12))
  for (const w of all) {
    const serial = String(w.serial_no || '').trim().toLowerCase()
    const key = (w.customer_id || w.customer_name || '') + '|' +
      (serial || [w.year, w.make, w.model, w.type_of_machine].map((x) => String(x || '').trim().toLowerCase()).join('|'))
    const m = seen.get(key)
    if (m) { m.visits++; continue }
    seen.set(key, {
      key, ...Object.fromEntries(MACHINE_FIELDS.map((k) => [k, w[k] || ''])),
      customer_id: w.customer_id, customer_name: w.customer_name,
      last_hours: w.hours_or_mileage || '', last_date: w.received_date, visits: 1,
      hay: [...MACHINE_FIELDS.map((k) => w[k]), w.customer_name].join(' ').toLowerCase(),
    })
  }
  return [...seen.values()]
}

// Type-ahead over machines worked on before. With a customer chosen it lists
// only that customer's machines; without one it searches every machine and
// picking one fills in the customer too.
export default function MachinePicker({ customerId, excludeId, onPick }) {
  const [term, setTerm] = useState('')
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const ver = store.useStore()

  const machines = useMemo(() => machineList(excludeId), [excludeId, ver])
  const own = useMemo(() => (customerId ? machines.filter((m) => m.customer_id === customerId) : machines), [machines, customerId])

  const ws = words(term)
  const typed = ws.length > 0
  const results = useMemo(
    () => (typed ? own.filter((m) => ws.every((w) => m.hay.includes(w))).slice(0, 12) : []),
    [own, term], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const show = open && typed

  const pick = (m) => { onPick(m); setTerm(''); setOpen(false) }
  const onKey = (e) => {
    if (!show || !results.length) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, results.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); pick(results[hi]) }
    else if (e.key === 'Escape') setOpen(false)
  }

  if (!machines.length) return null
  if (customerId && !own.length) return null

  return (
    <div className="picker">
      <div className="picker-search">
        <span className="picker-glass" aria-hidden="true"><SearchIcon /></span>
        <input
          className="input"
          placeholder={customerId
            ? 'Search this customer’s machines: make, model, serial…'
            : 'Search machines: make, model, serial, owner…'}
          value={term}
          onChange={(e) => { setTerm(e.target.value); setOpen(true); setHi(0) }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 180)}
          onKeyDown={onKey}
          autoComplete="off"
          aria-label="Search machines"
        />
      </div>
      {show && (
        <div className="picker-menu">
          {results.map((m, i) => (
            <button type="button" key={m.key} className={`picker-item ${i === hi ? 'hi' : ''}`}
              onMouseDown={(e) => e.preventDefault()} onClick={() => pick(m)}>
              <div className="pi-main">{machineName(m) || 'Machine'}{m.serial_no ? <span className="pi-serial"> · SN {m.serial_no}</span> : null}</div>
              <div className="pi-sub">
                {[!customerId && m.customer_name,
                  m.last_hours && `Last: ${m.last_hours} hrs/mi`,
                  m.last_date && `on ${fmtDate(m.last_date)}`,
                  m.visits > 1 && `${m.visits} visits`].filter(Boolean).join(' · ')}
              </div>
            </button>
          ))}
          {!results.length && <div className="picker-item pi-sub">No machines match “{term}”. Fill in the fields below for a new one.</div>}
        </div>
      )}
    </div>
  )
}
