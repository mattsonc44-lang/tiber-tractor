import { useMemo, useState } from 'react'
import * as store from './store.js'
import { money, fmtDate, woTotals, todayISO } from './util.js'
import { machineName } from './MachinePicker.jsx'

export const daysSince = (iso) => {
  if (!iso) return null
  const d = Math.round((Date.parse(todayISO()) - Date.parse(String(iso).slice(0, 10))) / 86400000)
  return d < 0 ? 0 : d
}
export const ageText = (d) => (d == null ? '' : d === 0 ? 'today' : d === 1 ? '1 day' : `${d} days`)

export const COLUMNS = [
  { status: 'open', title: 'Open', sub: 'In the shop or being worked on', next: 'completed', action: 'Mark completed' },
  { status: 'completed', title: 'Completed, not paid', sub: 'Done and waiting on payment', next: 'paid', action: 'Mark paid' },
]

// Open jobs and finished jobs still waiting on payment, oldest first, with
// totals. Works from the copy on this device, so offline too.
export function useJobs() {
  const ver = store.useStore()
  return useMemo(() => {
    const all = store.workOrders()
    return Object.fromEntries(COLUMNS.map((c) => {
      const list = all.filter((w) => (w.status || 'open') === c.status)
        .map((w) => ({ w, total: woTotals(w).due, age: daysSince(w.received_date) }))
        .sort((a, b) => (b.age ?? -1) - (a.age ?? -1) || (a.w.wo_number || 1e12) - (b.w.wo_number || 1e12))
      return [c.status, { list, sum: list.reduce((s, x) => s + x.total, 0) }]
    }))
  }, [ver])
}

export default function JobsView({ onOpen }) {
  const [phoneCol, setPhoneCol] = useState('open')
  const [busy, setBusy] = useState(null)
  const cols = useJobs()

  const move = async (w, next) => {
    if (next === 'paid' && !confirm(`Mark work order ${w.wo_number ? '#' + w.wo_number : ''} (${money(woTotals(w).due)}) as paid?`)) return
    setBusy(w.id)
    try {
      await store.saveWorkOrder({ ...w, status: next }, w.updated_at || null)
    } finally {
      setBusy(null)
    }
  }

  const owed = cols.completed.sum
  const inShop = cols.open.sum

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1 className="page-title">Open Jobs</h1>
          <div className="page-sub">Oldest first. Tap a job to open the work order.</div>
        </div>
      </div>

      <div className="jobs-summary">
        <div className="js-tile">
          <div className="js-num">{cols.open.list.length}</div>
          <div className="js-label">open job{cols.open.list.length === 1 ? '' : 's'}</div>
          <div className="js-sub">{money(inShop)} so far</div>
        </div>
        <div className="js-tile owed">
          <div className="js-num">{money(owed)}</div>
          <div className="js-label">owed on {cols.completed.list.length} completed job{cols.completed.list.length === 1 ? '' : 's'}</div>
          <div className="js-sub">{money(owed + inShop)} including open jobs</div>
        </div>
      </div>

      <div className="seg jobs-switch" role="tablist">
        {COLUMNS.map((c) => (
          <button key={c.status} className={phoneCol === c.status ? 'on' : ''} onClick={() => setPhoneCol(c.status)}>
            {c.title} ({cols[c.status].list.length})
          </button>
        ))}
      </div>

      <div className="jobs-board">
        {COLUMNS.map((c) => (
          <section key={c.status} className={`card jobs-col ${phoneCol === c.status ? 'show' : ''}`}>
            <div className="card-head">
              <div>
                <h2 className="card-title">{c.title}</h2>
                <div className="small muted">{c.sub}</div>
              </div>
              <div className="jobs-col-total">{money(cols[c.status].sum)}</div>
            </div>
            <div className="card-pad stack" style={{ gap: 10 }}>
              {!cols[c.status].list.length && <div className="muted small">Nothing here.</div>}
              {cols[c.status].list.map(({ w, total, age }) => (
                <div key={w.id} className={`job-card ${age >= 30 ? 'old' : age >= 14 ? 'aging' : ''}`}>
                  <button type="button" className="job-main" onClick={() => onOpen(w.id)}>
                    <div className="job-top">
                      <span className="job-wo">{w.wo_number ? `#${w.wo_number}` : <span className="badge open">Pending</span>}</span>
                      <span className="job-name">{w.customer_name || 'No customer'}</span>
                      <span className="job-total">{money(total)}</span>
                    </div>
                    <div className="job-machine">{machineName(w) || <span className="muted">Machine not entered</span>}</div>
                    <div className="small muted">
                      {[w.received_date && `Received ${fmtDate(w.received_date)}`, age != null && ageText(age)].filter(Boolean).join(' · ')}
                    </div>
                  </button>
                  <div className="job-actions">
                    <button className="btn sm" disabled={busy === w.id} onClick={() => move(w, c.next)}>{c.action}</button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
