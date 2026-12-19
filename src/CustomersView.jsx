import { useMemo, useState } from 'react'
import * as store from './store.js'
import { searchCustomers } from './customers.js'
import { customerLabel, money, fmtDate, woTotals } from './util.js'

// "2015 John Deere 8320R · Tractor": what was worked on, for the history list.
const machineName = (o) => {
  const name = [o.year, o.make, o.model].filter(Boolean).join(' ')
  const type = o.type_of_machine && !name.toLowerCase().includes(String(o.type_of_machine).toLowerCase()) ? o.type_of_machine : ''
  return [name, type].filter(Boolean).join(' · ')
}
import CustomerModal from './CustomerModal.jsx'
import CustomerPicker from './CustomerPicker.jsx'
import Modal from './Modal.jsx'
import { PlusIcon, SearchIcon } from './icons.jsx'

function CustomerDetail({ customer, onClose, onEdit, onOpen, onMerged }) {
  const ver = store.useStore()
  const [merging, setMerging] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const orders = useMemo(() => store.workOrders()
    .filter((o) => o.customer_id === customer.id)
    .sort((a, b) => String(b.received_date || '').localeCompare(String(a.received_date || '')) || (b.wo_number || 0) - (a.wo_number || 0)),
  [customer.id, ver])

  const merge = async () => {
    setBusy(true); setErr('')
    try {
      await store.mergeCustomers(customer.id, merging.id)
      setMerging(null)
      onMerged()
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }

  return (
    <Modal title={customerLabel(customer)} onClose={onClose}
      footer={<><button className="btn" onClick={onEdit}>Edit customer</button><button className="btn primary" onClick={onClose}>Done</button></>}>
      {err && <div className="alert error">{err}</div>}
      <div className="small muted">{[customer.phone, customer.email, customer.address].filter(Boolean).join(' · ') || 'No contact details on file'}</div>
      {customer.notes && <div className="small">{customer.notes}</div>}

      <div className="card-title" style={{ marginTop: 6 }}>Service history</div>
      {!orders.length ? <div className="muted small">No work orders yet.</div> : (
        <table className="list">
          <tbody>
            {orders.map((o) => (
              <tr key={o.id} className="click" onClick={() => onOpen(o.id)}>
                <td className="wo">{o.wo_number ? `#${o.wo_number}` : <span className="badge open">Pending</span>}</td>
                <td>
                  <div className="hist-machine">{machineName(o) || <span className="muted">Machine not entered</span>}</div>
                  <div className="small muted">
                    {[fmtDate(o.received_date), o.serial_no && `SN ${o.serial_no}`, o.hours_or_mileage && `${o.hours_or_mileage} hrs/mi`].filter(Boolean).join(' · ')}
                  </div>
                  {o.work_done && <div className="small hist-work">{o.work_done.replace(/\s+/g, ' ').slice(0, 110)}{o.work_done.length > 110 ? '…' : ''}</div>}
                </td>
                <td className="num">{money(woTotals(o).due)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="card-title" style={{ marginTop: 6 }}>Merge a duplicate into this customer</div>
      {merging ? (
        <div className="alert warn">
          Move all of <b>{customerLabel(merging)}</b>'s work orders to <b>{customerLabel(customer)}</b> and delete <b>{customerLabel(merging)}</b>?
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn sm" onClick={() => setMerging(null)}>Cancel</button>
            <button className="btn sm primary" onClick={merge} disabled={busy || !store.status.online}>{busy ? 'Merging…' : 'Merge'}</button>
          </div>
          {!store.status.online && <div className="small" style={{ marginTop: 6 }}>Merging needs an internet connection.</div>}
          <div>
          </div>
        </div>
      ) : (
        <>
          <div className="small muted">If the same customer was entered twice, pick the duplicate here. Its work orders move to this customer.</div>
          <CustomerPicker allowAdd={false} onPick={(c) => (c.id === customer.id ? setErr('That is this same customer.') : setMerging(c))} />
        </>
      )}
    </Modal>
  )
}

export default function CustomersView({ onOpen }) {
  const [term, setTerm] = useState('')
  const [editing, setEditing] = useState(null)
  const [viewing, setViewing] = useState(null)
  const ver = store.useStore()

  // Customers and their work order counts, from the copy on this device.
  const rows = useMemo(() => {
    const counts = {}
    for (const w of store.workOrders()) {
      const c = (counts[w.customer_id] ||= { n: 0, last: '' })
      c.n++
      if ((w.received_date || '') > c.last) c.last = w.received_date
    }
    return searchCustomers(term, 500).map((c) => ({ ...c, _n: counts[c.id]?.n || 0, _last: counts[c.id]?.last || '' }))
  }, [term, ver])

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1 className="page-title">Customers</h1>
          <div className="page-sub">One record per customer keeps the service history together</div>
        </div>
        <button className="btn primary" onClick={() => setEditing({})}><PlusIcon /> New customer</button>
      </div>

      <div className="card card-pad">
        <div style={{ position: 'relative' }}>
          <span style={{ position: 'absolute', left: 11, top: 11, color: 'var(--ink-3)', width: 18, height: 18 }}><SearchIcon /></span>
          <input className="input" style={{ paddingLeft: 36 }} value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search by company, contact or phone" />
        </div>
      </div>

      <div className="card" style={{ overflow: 'hidden' }}>
        {!rows.length ? <div className="empty">No customers found.</div> : (
          <table className="list">
            <thead><tr><th>Company</th><th>Contact</th><th className="hide-sm">Phone</th><th className="num">Work orders</th><th className="hide-sm">Last service</th></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="click" onClick={() => setViewing(c)}>
                  <td style={{ fontWeight: 600 }}>{c.company_name || <span className="muted">—</span>}</td>
                  <td>{c.contact_name || <span className="muted">—</span>}</td>
                  <td className="hide-sm">{c.phone}</td>
                  <td className="num">{c._n}</td>
                  <td className="hide-sm">{fmtDate(c._last)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {viewing && (
        <CustomerDetail
          customer={viewing}
          onClose={() => setViewing(null)}
          onEdit={() => { setEditing(viewing); setViewing(null) }}
          onOpen={(id) => { setViewing(null); onOpen(id) }}
          onMerged={() => setViewing(store.customer(viewing.id))}
        />
      )}
      {editing && (
        <CustomerModal
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={() => setEditing(null)}
          onUseExisting={(c) => { setEditing(null); setViewing(c) }}
        />
      )}
    </div>
  )
}
