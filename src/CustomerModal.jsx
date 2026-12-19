import { useState } from 'react'
import Modal from './Modal.jsx'
import { findSimilar, saveCustomer } from './customers.js'
import { customerLabel } from './util.js'

// Add or edit a customer. Before adding, it checks for customers that look
// the same and offers to use one of them instead.
export default function CustomerModal({ initial, onClose, onSaved, onUseExisting }) {
  const [c, setC] = useState({ company_name: '', contact_name: '', phone: '', email: '', address: '', notes: '', ...initial })
  const [similar, setSimilar] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = (k) => (e) => { setC({ ...c, [k]: e.target.value }); setSimilar(null) }

  const save = async (skipCheck) => {
    if (!c.company_name?.trim() && !c.contact_name?.trim()) { setErr('Enter a company name or a contact name.'); return }
    setBusy(true); setErr('')
    try {
      if (!c.id && !skipCheck) {
        const found = await findSimilar(c)
        if (found.length) { setSimilar(found); setBusy(false); return }
      }
      onSaved(await saveCustomer(c))
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }

  return (
    <Modal
      title={c.id ? 'Edit customer' : 'New customer'}
      onClose={onClose}
      footer={similar ? (
        <>
          <button className="btn" onClick={() => setSimilar(null)}>Back</button>
          <button className="btn" disabled={busy} onClick={() => save(true)}>No, add as a new customer</button>
        </>
      ) : (
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy} onClick={() => save(false)}>{busy ? 'Saving…' : 'Save customer'}</button>
        </>
      )}
    >
      {err && <div className="alert error">{err}</div>}
      {similar ? (
        <>
          <div className="alert warn">This customer may already be on file. Use the existing one to keep the list clean:</div>
          {similar.map((s) => (
            <div key={s.id} className="selected-customer">
              <div>
                <div className="sc-name">{customerLabel(s)}</div>
                <div className="small muted">{[s.phone, s.address].filter(Boolean).join(' · ')}{s._samePhone ? ' — same phone number' : ''}</div>
              </div>
              <button className="btn sm primary" onClick={() => onUseExisting(s)}>Use this one</button>
            </div>
          ))}
        </>
      ) : (
        <>
          <div className="grid g2 collapse">
            <label className="field">Company / farm name
              <input className="input" value={c.company_name || ''} onChange={set('company_name')} placeholder="e.g. Hansen Farms" autoFocus />
            </label>
            <label className="field">Contact person
              <input className="input" value={c.contact_name || ''} onChange={set('contact_name')} placeholder="e.g. Dave Hansen" />
            </label>
            <label className="field">Phone
              <input className="input" type="tel" value={c.phone || ''} onChange={set('phone')} />
            </label>
            <label className="field">Email
              <input className="input" type="email" value={c.email || ''} onChange={set('email')} />
            </label>
          </div>
          <label className="field">Address
            <textarea className="input" rows={2} value={c.address || ''} onChange={set('address')} />
          </label>
          <label className="field">Notes
            <textarea className="input" rows={2} value={c.notes || ''} onChange={set('notes')} />
          </label>
        </>
      )}
    </Modal>
  )
}
