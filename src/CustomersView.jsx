import { useEffect, useRef, useState } from 'react'
import { supabase, must } from './supabase.js'
import { searchCustomers } from './customers.js'
import { customerLabel, money, fmtDate } from './util.js'
import CustomerModal from './CustomerModal.jsx'
import CustomerPicker from './CustomerPicker.jsx'
import Modal from './Modal.jsx'
import { PlusIcon, SearchIcon } from './icons.jsx'

function CustomerDetail({ customer, onClose, onEdit, onOpen, onMerged }) {
  const [orders, setOrders] = useState(null)
  const [merging, setMerging] = useState(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    supabase.from('work_orders')
      .select('id,wo_number,received_date,make,model,serial_no,work_done,total_due,status')
      .eq('customer_id', customer.id)
      .order('received_date', { ascending: false })
      .then(({ data, error }) => (error ? setErr(error.message) : setOrders(data)))
  }, [customer.id])

  const merge = async () => {
    try {
      must(await supabase.rpc('merge_customers', { keep_id: customer.id, remove_id: merging.id }))
      setMerging(null)
      onMerged()
    } catch (e) { setErr(e.message) }
  }

  return (
    <Modal title={customerLabel(customer)} onClose={onClose}
      footer={<><button className="btn" onClick={onEdit}>Edit customer</button><button className="btn primary" onClick={onClose}>Done</button></>}>
      {err && <div className="alert error">{err}</div>}
      <div className="small muted">{[customer.phone, customer.email, customer.address].filter(Boolean).join(' · ') || 'No contact details on file'}</div>
      {customer.notes && <div className="small">{customer.notes}</div>}

      <div className="card-title" style={{ marginTop: 6 }}>Service history</div>
      {orders === null ? <div className="muted small">Loading…</div> : !orders.length ? <div className="muted small">No work orders yet.</div> : (
        <table className="list">
          <tbody>
            {orders.map((o) => (
              <tr key={o.id} className="click" onClick={() => onOpen(o.id)}>
                <td className="wo">#{o.wo_number}</td>
                <td>
                  <div>{[o.make, o.model].filter(Boolean).join(' ')}{o.serial_no ? ` · SN ${o.serial_no}` : ''}</div>
                  <div className="small muted">{fmtDate(o.received_date)} — {(o.work_done || '').slice(0, 80)}</div>
                </td>
                <td className="num">{money(o.total_due)}</td>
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
            <button className="btn sm primary" onClick={merge}>Merge</button>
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
  const [rows, setRows] = useState(null)
  const [editing, setEditing] = useState(null)
  const [viewing, setViewing] = useState(null)
  const [reload, setReload] = useState(0)
  const seq = useRef(0)

  useEffect(() => {
    const my = ++seq.current
    const t = setTimeout(async () => {
      try {
        const list = await searchCustomers(term, 300)
        const ids = list.map((c) => c.id)
        const counts = {}
        if (ids.length) {
          const wos = must(await supabase.from('work_orders').select('customer_id,received_date').in('customer_id', ids).limit(10000))
          for (const w of wos) {
            const c = (counts[w.customer_id] ||= { n: 0, last: '' })
            c.n++
            if ((w.received_date || '') > c.last) c.last = w.received_date
          }
        }
        if (my === seq.current) setRows(list.map((c) => ({ ...c, _n: counts[c.id]?.n || 0, _last: counts[c.id]?.last || '' })))
      } catch { if (my === seq.current) setRows([]) }
    }, 200)
    return () => clearTimeout(t)
  }, [term, reload])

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
        {rows === null ? <div className="empty">Loading…</div> : !rows.length ? <div className="empty">No customers found.</div> : (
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
          onMerged={() => { setReload((n) => n + 1) }}
        />
      )}
      {editing && (
        <CustomerModal
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); setReload((n) => n + 1) }}
          onUseExisting={(c) => { setEditing(null); setViewing(c) }}
        />
      )}
    </div>
  )
}
