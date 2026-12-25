import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { supabase } from './supabase.js'
import * as store from './store.js'
import { useDictation, speechSupported } from './speech.js'
import { parsePartSpeech, splitSpokenParts } from './partParser.js'
import { startWork, addWork, endWork } from './workDictation.js'
import { money, num, todayISO, customerLabel, fmtDate } from './util.js'
import CustomerPicker from './CustomerPicker.jsx'
import MachinePicker from './MachinePicker.jsx'
import CustomerModal from './CustomerModal.jsx'
import MicButton from './MicButton.jsx'
import PrintSheet from './PrintSheet.jsx'
import { PlusIcon, PrintIcon, TrashIcon, XIcon } from './icons.jsx'

let keySeq = 0
const newPart = (p = {}) => ({ _k: ++keySeq, qty: '', part_no: '', description: '', price: '', ...p })
const newOutside = (o = {}) => ({ _k: ++keySeq, description: '', amount: '', ...o })
const newLabor = (o = {}) => ({ _k: ++keySeq, description: '', amount: '', ...o })
const partIsEmpty = (p) => !String(p.qty).trim() && !p.part_no.trim() && !p.description.trim() && !String(p.price).trim()

const blank = () => ({
  id: null, wo_number: null, customer_id: null,
  customer_name: '', address: '', phone: '',
  type_of_machine: '', hours_or_mileage: '', received_date: todayISO(),
  make: '', model: '', year: '', serial_no: '', motor_no: '',
  work_done: '',
  parts: [newPart(), newPart(), newPart()],
  outside_work: [newOutside()],
  labor: [newLabor()],
  diagnostic_tool_fee: '', total_service: '',
  status: 'open',
})

const MACHINE_FIELDS = ['type_of_machine', 'make', 'model', 'year', 'serial_no', 'motor_no']

// A saved work order (from the device copy) in the shape the form edits.
const fromRecord = (row) => ({
  ...blank(),
  ...Object.fromEntries(Object.entries(row).filter(([k]) => !k.startsWith('_')).map(([k, v]) => [k, v ?? ''])),
  id: row.id, customer_id: row.customer_id, wo_number: row.wo_number || null,
  parts: [...(row.parts || []).map((p) => newPart({ ...p, qty: String(p.qty ?? ''), price: String(p.price ?? '') })), newPart()],
  outside_work: (row.outside_work || []).length ? row.outside_work.map((o) => newOutside({ ...o, amount: String(o.amount ?? '') })) : [newOutside()],
  labor: (row.labor || []).length ? row.labor.map((o) => newLabor({ ...o, amount: String(o.amount ?? '') })) : [newLabor()],
  diagnostic_tool_fee: row.diagnostic_tool_fee ? String(row.diagnostic_tool_fee) : '',
  total_service: row.total_service ? String(row.total_service) : '',
})

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

// What gets saved, so "unsaved changes" ignores empty rows and key numbers.
const snapshot = (w) => JSON.stringify({
  ...w,
  parts: w.parts.filter((p) => !partIsEmpty(p)).map(({ _k, ...p }) => p),
  outside_work: w.outside_work.filter((o) => o.description.trim() || String(o.amount).trim()).map(({ _k, ...o }) => o),
  labor: w.labor.filter((o) => o.description.trim() || String(o.amount).trim()).map(({ _k, ...o }) => o),
})

export default function WorkOrderForm({ id, active, onNew, onSaved, notice, onOpen, onDirty }) {
  // Opened from the copy on this device, so it works offline.
  const [opened] = useState(() => (id ? store.workOrder(id) : null))
  const [wo, setWo] = useState(() => (opened ? fromRecord(opened) : blank()))
  const ver = store.useStore()
  const customer = useMemo(() => store.customer(wo.customer_id), [wo.customer_id, ver])
  const loading = false
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState(() => (id && !opened
    ? { type: 'error', text: 'That work order is not on this device (it may have been deleted on another device).' } : null))
  const [editCustomer, setEditCustomer] = useState(false)
  const [flashKey, setFlashKey] = useState(null)
  const [heardPart, setHeardPart] = useState([])
  const savedSnap = useRef(null)
  if (savedSnap.current === null) savedSnap.current = snapshot(wo)
  // The number this work order will get when saved (new work orders only).
  const [nextNumber, setNextNumber] = useState(null)
  useEffect(() => {
    if (id || !navigator.onLine) return
    supabase.rpc('next_wo_number').then(({ data }) => { if (data) setNextNumber(data) }, () => {})
  }, [id])

  const set = (k) => (e) => setWo((w) => ({ ...w, [k]: e.target.value }))

  // ── This customer's machines from earlier work orders ───
  const machines = useMemo(() => {
    if (!wo.customer_id) return []
    const seen = new Set()
    const list = []
    const mine = store.workOrders().filter((m) => m.customer_id === wo.customer_id && m.id !== wo.id)
      .sort((x, y) => String(y.received_date || '').localeCompare(String(x.received_date || '')))
    for (const m of mine) {
      if (!m.make && !m.model && !m.serial_no && !m.type_of_machine) continue
      const k = (m.serial_no || '').trim().toLowerCase() || [m.make, m.model, m.year].join('|').toLowerCase()
      if (seen.has(k)) continue
      seen.add(k); list.push(m)
    }
    return list
  }, [wo.customer_id, wo.id, ver])

  // An open work order saved offline gets its number once it syncs.
  const syncedNumber = wo.id && !wo.wo_number ? store.workOrder(wo.id)?.wo_number : null
  useEffect(() => {
    if (!syncedNumber) return
    setWo((w) => ({ ...w, wo_number: syncedNumber }))
    savedSnap.current = JSON.stringify({ ...JSON.parse(savedSnap.current), wo_number: syncedNumber })
  }, [syncedNumber])

  const dirty = snapshot(wo) !== savedSnap.current
  // Lets the app ask before another work order replaces unsaved typing.
  useEffect(() => { onDirty?.(dirty) }, [dirty]) // eslint-disable-line react-hooks/exhaustive-deps

  // Warn before closing the tab with unsaved work.
  useEffect(() => {
    if (!dirty) return
    const h = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  // ── Customer ────────────────────────────────────────────
  const pickCustomer = (c) => {
    setWo((w) => ({
      ...w,
      customer_id: c.id,
      customer_name: customerLabel(c),
      address: c.address || '',
      phone: c.phone || '',
    }))
  }
  const clearCustomer = () => {
    setWo((w) => ({ ...w, customer_id: null, customer_name: '', address: '', phone: '' }))
  }
  const fillMachine = (m) => setWo((w) => ({ ...w, ...Object.fromEntries(MACHINE_FIELDS.map((k) => [k, m[k] || ''])) }))

  // Picked from the machine search: fill in the machine (and the customer,
  // if none was chosen yet), then go to hours/mileage, the one thing that
  // changes between visits.
  const hoursRef = useRef(null)
  const [lastHours, setLastHours] = useState(null) // { hours, date } from the machine's last visit
  const pickMachine = (m) => {
    fillMachine(m)
    if (!wo.customer_id && m.customer_id) {
      const c = store.customer(m.customer_id)
      if (c) pickCustomer(c)
    }
    setWo((w) => ({ ...w, hours_or_mileage: '' }))
    setLastHours(m.last_hours ? { hours: m.last_hours, date: m.last_date } : null)
    setTimeout(() => { hoursRef.current?.focus(); hoursRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }, 50)
  }

  // ── Parts ───────────────────────────────────────────────
  const setPart = (k, field) => (e) =>
    setWo((w) => ({ ...w, parts: w.parts.map((p) => (p._k === k ? { ...p, [field]: e.target.value } : p)) }))
  const removePart = (k) =>
    setWo((w) => {
      const parts = w.parts.filter((p) => p._k !== k)
      return { ...w, parts: parts.length ? parts : [newPart()] }
    })
  const addPart = (p) => {
    const row = newPart(p)
    setWo((w) => {
      // Fill the first empty line if there is one, otherwise add a line.
      const i = w.parts.findIndex(partIsEmpty)
      const parts = [...w.parts]
      if (i >= 0) parts[i] = { ...row, _k: parts[i]._k } ; else parts.push(row)
      if (!parts.some(partIsEmpty)) parts.push(newPart())
      setFlashKey(i >= 0 ? w.parts[i]._k : row._k)
      return { ...w, parts }
    })
  }

  // Parts by voice: tap once and read off as many parts as you like.
  // Saying "new line" (or "quantity") starts the next line, e.g.
  //   "2 part number AR 12345 hydraulic filter at 24.50 new line
  //    1 oil filter at 18.99"
  const spokenBuf = useRef('')
  const addSpokenPart = (text) => {
    const p = parsePartSpeech(text)
    if (!p || (!p.description && !p.part_no && p.price === '')) return
    addPart({ ...p, qty: String(p.qty), price: p.price === '' ? '' : String(p.price) })
    setHeardPart((h) => [...h, text])
  }
  const partDict = useDictation(
    () => {
      // Listening stopped: whatever came after the last "quantity" is a line too.
      const last = spokenBuf.current.trim()
      spokenBuf.current = ''
      if (last) addSpokenPart(last)
    },
    {
      continuous: true,
      // This phone refuses the speech service: open the keyboard-mic box.
      onBlocked: () => openKbParts(),
      onChunk: (chunk) => {
        const { complete, rest } = splitSpokenParts(spokenBuf.current + ' ' + chunk)
        complete.forEach(addSpokenPart)
        spokenBuf.current = rest
      },
    },
  )
  const startParts = () => { spokenBuf.current = ''; setHeardPart([]); setKbParts(null); partDict.start() }

  // Backup that works on any phone: dictate into a box with the keyboard's
  // own microphone (saying "new line" between parts), then add the lines.
  const [kbParts, setKbParts] = useState(null) // null = box closed
  const kbRef = useRef(null)
  // Opened and focused inside the tap itself, so the iPhone brings up the keyboard.
  const openKbParts = () => {
    flushSync(() => setKbParts((t) => (t === null ? '' : t)))
    kbRef.current?.focus()
  }
  useEffect(() => { if (partDict.error && kbParts === null) setKbParts('') }, [partDict.error])
  const addKeyboardParts = () => {
    const { complete, rest } = splitSpokenParts(kbParts || '')
    const lines = [...complete, rest].map((t) => t.trim()).filter(Boolean)
    setHeardPart([])
    lines.forEach(addSpokenPart)
    setKbParts(null)
    partDict.clearError()
  }

  // ── Work done dictation ────────────────────────────────
  // Tap Dictate once and keep talking; "new line" starts a new line and
  // "skip a line" leaves a blank line (see workDictation.js).
  const workSpeech = useRef(null) // { text, st } while dictating
  const workRef = useRef(null)
  const [workTip, setWorkTip] = useState(false)
  const workDict = useDictation(
    () => {
      const ws = workSpeech.current
      if (!ws) return
      const text = endWork(ws.text, ws.st)
      workSpeech.current = null
      setWo((w) => ({ ...w, work_done: text }))
    },
    {
      continuous: true,
      onBlocked: () => {
        flushSync(() => setWorkTip(true))
        const el = workRef.current
        if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length) }
      },
      onChunk: (chunk) => {
        const ws = workSpeech.current
        if (!ws) return
        const r = addWork(ws.text, chunk, ws.st)
        workSpeech.current = r
        setWo((w) => ({ ...w, work_done: r.text }))
      },
    },
  )
  const startWorkDictation = () => {
    workSpeech.current = { text: wo.work_done, st: startWork(wo.work_done) }
    workDict.start()
  }

  // ── Labor (same as outside work: a description and an amount per line) ──
  const setLabor = (k, field) => (e) =>
    setWo((w) => ({ ...w, labor: w.labor.map((o) => (o._k === k ? { ...o, [field]: e.target.value } : o)) }))
  const addLabor = () => setWo((w) => ({ ...w, labor: [...w.labor, newLabor()] }))
  const removeLabor = (k) =>
    setWo((w) => {
      const list = w.labor.filter((o) => o._k !== k)
      return { ...w, labor: list.length ? list : [newLabor()] }
    })

  // ── Outside work ────────────────────────────────────────
  const setOutside = (k, field) => (e) =>
    setWo((w) => ({ ...w, outside_work: w.outside_work.map((o) => (o._k === k ? { ...o, [field]: e.target.value } : o)) }))
  const addOutside = () => setWo((w) => ({ ...w, outside_work: [...w.outside_work, newOutside()] }))
  const removeOutside = (k) =>
    setWo((w) => {
      const list = w.outside_work.filter((o) => o._k !== k)
      return { ...w, outside_work: list.length ? list : [newOutside()] }
    })

  // ── Totals ──────────────────────────────────────────────
  const totals = useMemo(() => {
    const parts = wo.parts.reduce((s, p) => s + num(p.qty) * num(p.price), 0)
    const outside = wo.outside_work.reduce((s, o) => s + num(o.amount), 0)
    const labor = wo.labor.reduce((s, o) => s + num(o.amount), 0)
    const diag = num(wo.diagnostic_tool_fee)
    const service = num(wo.total_service)
    return { parts, outside, labor, diag, service, due: parts + outside + labor + diag + service }
  }, [wo])

  // ── Save / delete / new ─────────────────────────────────
  const save = async () => {
    if (!wo.customer_id) { setMsg({ type: 'error', text: 'Pick a customer from the list, or add a new one, before saving.' }); return }
    setSaving(true); setMsg(null)
    const row = {
      customer_id: wo.customer_id,
      customer_name: wo.customer_name.trim(),
      address: wo.address.trim() || null,
      phone: wo.phone.trim() || null,
      type_of_machine: wo.type_of_machine.trim() || null,
      hours_or_mileage: String(wo.hours_or_mileage).trim() || null,
      received_date: wo.received_date || null,
      make: wo.make.trim() || null,
      model: wo.model.trim() || null,
      year: String(wo.year).trim() || null,
      serial_no: wo.serial_no.trim() || null,
      motor_no: wo.motor_no.trim() || null,
      work_done: wo.work_done.trim() || null,
      parts: wo.parts.filter((p) => !partIsEmpty(p)).map((p) => ({
        qty: num(p.qty) || (p.qty === '' ? 1 : num(p.qty)),
        part_no: p.part_no.trim(),
        description: p.description.trim(),
        price: num(p.price),
      })),
      outside_work: wo.outside_work
        .filter((o) => o.description.trim() || String(o.amount).trim())
        .map((o) => ({ description: o.description.trim(), amount: num(o.amount) })),
      labor: wo.labor
        .filter((o) => o.description.trim() || String(o.amount).trim())
        .map((o) => ({ description: o.description.trim(), amount: num(o.amount) })),
      diagnostic_tool_fee: num(wo.diagnostic_tool_fee),
      total_service: num(wo.total_service),
      status: wo.status,
    }
    try {
      // Saved on this device first; then, if there's a connection, give the
      // sync a few seconds so the note can show the real number.
      const rec = await store.saveWorkOrder({ ...row, id: wo.id || undefined }, opened?.updated_at)
      if (navigator.onLine) await Promise.race([store.sync(), wait(6000)])
      const now = store.workOrder(rec.id)
      savedSnap.current = snapshot(wo)
      onSaved({ id: rec.id, wo_number: now && !store.isPending(rec.id) ? now.wo_number : null })
      return
    } catch (e) {
      setMsg({ type: 'error', text: 'Not saved: ' + e.message })
    }
    setSaving(false)
  }

  const del = async () => {
    if (!wo.id || !confirm(`Delete work order ${wo.wo_number ? '#' + wo.wo_number : ''}? This cannot be undone.`)) return
    try {
      await store.deleteWorkOrder(wo.id)
      savedSnap.current = snapshot(blank())
      onNew()
    } catch (e) { setMsg({ type: 'error', text: 'Not deleted: ' + e.message }) }
  }

  // Cancel: throw away what's on screen (after asking, if anything was
  // entered) and start a blank work order. Saved work orders are not touched.
  const cancel = () => {
    if (dirty && !confirm(wo.id
      ? `Discard your changes to this work order? The saved copy stays as it was.`
      : 'Clear this work order? Everything entered will be lost.')) return
    onNew()
  }

  const startNew = () => {
    if (dirty && !confirm('This work order has unsaved changes. Start a new one anyway?')) return
    onNew()
  }

  if (loading) return <div className="empty">Loading work order…</div>

  return (
    <>
      <div className="screen-only">
        <div className="page-head">
          <div>
            <h1 className="page-title">
              {wo.wo_number ? `Work Order #${wo.wo_number}` : wo.id ? 'Work Order (number when synced)' : nextNumber ? `Work Order #${nextNumber}` : 'New Work Order'}
              {!wo.id && <span className="badge open" style={{ marginLeft: 10, verticalAlign: 'middle' }}>New</span>}
            </h1>
            <div className="page-sub">{dirty ? 'Unsaved changes' : wo.id ? 'All changes saved' : 'Fill in the work order below'}</div>
          </div>
          <div className="row">
            {wo.id && <button className="btn" onClick={startNew}><PlusIcon /> New work order</button>}
          </div>
        </div>

        {notice && !wo.customer_id && !wo.id && (
          <div className="alert ok row" style={{ marginBottom: 16, justifyContent: 'space-between' }}>
            <span>{notice.wo_number
              ? <>Work order <b>#{notice.wo_number}</b> saved. Ready for the next one.</>
              : <>Work order saved on this device. It gets its number when it syncs. Ready for the next one.</>}</span>
            <button className="btn sm" onClick={() => onOpen(notice.id)}>Open {notice.wo_number ? `#${notice.wo_number}` : 'it'} to print or edit</button>
          </div>
        )}

        <div className="stack">
          {/* ── Customer ───────────────────────────── */}
          <section className="card">
            <div className="card-head"><h2 className="card-title">Customer</h2></div>
            <div className="card-pad stack" style={{ gap: 12 }}>
              {wo.customer_id ? (
                <div className="selected-customer">
                  <div>
                    <div className="sc-name">{wo.customer_name}</div>
                    <div className="small muted">{[wo.phone, wo.address].filter(Boolean).join(' · ') || 'No phone or address on file'}</div>
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    {customer && <button className="btn sm" onClick={() => setEditCustomer(true)}>Edit</button>}
                    <button className="btn sm" onClick={clearCustomer}>Change</button>
                  </div>
                </div>
              ) : (
                <CustomerPicker onPick={pickCustomer} autoFocus={active && !wo.id && window.matchMedia('(pointer: fine)').matches} />
              )}
              {wo.customer_id && (
                <div className="grid g2 collapse">
                  <label className="field">Address (this work order)
                    <input className="input" value={wo.address} onChange={set('address')} />
                  </label>
                  <label className="field">Phone no.
                    <input className="input" type="tel" value={wo.phone} onChange={set('phone')} />
                  </label>
                </div>
              )}
            </div>
          </section>

          {/* ── Machine ────────────────────────────── */}
          <section className="card">
            <div className="card-head"><h2 className="card-title">Machine</h2></div>
            <div className="card-pad stack" style={{ gap: 12 }}>
              <MachinePicker customerId={wo.customer_id} excludeId={wo.id} onPick={pickMachine} />
              {machines.length > 0 && (
                <div>
                  <div className="small muted" style={{ marginBottom: 6 }}>This customer's machines — tap to fill in:</div>
                  <div className="chips">
                    {machines.map((m, i) => (
                      <button key={i} type="button" className="chip" onClick={() => pickMachine({ ...m, last_hours: m.hours_or_mileage, last_date: m.received_date })}>
                        {[m.year, m.make, m.model].filter(Boolean).join(' ') || m.type_of_machine}
                        {m.serial_no ? ` · SN ${m.serial_no}` : ''}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="grid g3">
                <label className="field">Type of machine
                  <input className="input" value={wo.type_of_machine} onChange={set('type_of_machine')} placeholder="Tractor, combine, swather…" />
                </label>
                <label className="field">Hours or mileage
                  <input ref={hoursRef} className="input" value={wo.hours_or_mileage} onChange={set('hours_or_mileage')} inputMode="decimal"
                    placeholder={lastHours ? `Last: ${lastHours.hours}` : ''} />
                  {lastHours && <span className="field-hint">Last visit: {lastHours.hours}{lastHours.date ? ` on ${fmtDate(lastHours.date)}` : ''}</span>}
                </label>
                <label className="field">Received
                  <input className="input" type="date" value={wo.received_date || ''} onChange={set('received_date')} />
                </label>
                <label className="field">Make
                  <input className="input" value={wo.make} onChange={set('make')} />
                </label>
                <label className="field">Model
                  <input className="input" value={wo.model} onChange={set('model')} />
                </label>
                <label className="field">Year
                  <input className="input" value={wo.year} onChange={set('year')} inputMode="numeric" />
                </label>
                <label className="field">Serial no.
                  <input className="input" value={wo.serial_no} onChange={set('serial_no')} autoCapitalize="characters" />
                </label>
                <label className="field">Motor no.
                  <input className="input" value={wo.motor_no} onChange={set('motor_no')} autoCapitalize="characters" />
                </label>
                <label className="field">Status
                  <select className="input" value={wo.status} onChange={set('status')}>
                    <option value="open">Open</option>
                    <option value="completed">Completed</option>
                    <option value="paid">Paid</option>
                  </select>
                </label>
              </div>
            </div>
          </section>

          <div className="wo-layout">
            {/* ── Parts ──────────────────────────────── */}
            <section className="card">
              <div className="card-head">
                <h2 className="card-title">Parts</h2>
                <div className="row" style={{ gap: 6 }}>
                  {speechSupported && <MicButton dict={{ ...partDict, start: startParts }} label="Speak parts" small />}
                  {kbParts === null && !partDict.blocked && <button className="btn sm" onClick={openKbParts} title="Type or use the keyboard's microphone">Keyboard mic</button>}
                  <button className="btn sm" onClick={() => setWo((w) => ({ ...w, parts: [...w.parts, newPart()] }))}><PlusIcon /> Line</button>
                </div>
              </div>
              <div className="card-pad stack" style={{ gap: 10, paddingTop: 8 }}>
                {partDict.error && <div className="alert error">{partDict.error}</div>}
                {kbParts !== null && (
                  <div className="kb-parts">
                    <div className="small">
                      Tap the box, then the <b>microphone key on your keyboard</b>, and read off the parts.
                      Say <b>“new line”</b> between parts, e.g. “2, part number AR 12345, hydraulic filter, at 24.50 <b>new line</b> 1 oil filter at 18.99”.
                    </div>
                    <textarea className="input" rows={4} value={kbParts} onChange={(e) => setKbParts(e.target.value)}
                      placeholder="One part per line" ref={kbRef} />
                    <div className="row" style={{ justifyContent: 'flex-end' }}>
                      {partDict.blocked && <button className="btn sm ghost" style={{ marginRight: 'auto' }} onClick={() => { setKbParts(null); partDict.retry() }}>Try phone voice again</button>}
                      <button className="btn sm" onClick={() => setKbParts(null)}>Close</button>
                      <button className="btn sm primary" onClick={addKeyboardParts} disabled={!kbParts.trim()}>Add these parts</button>
                    </div>
                  </div>
                )}
                {(partDict.listening || heardPart.length > 0) && (
                  <div className="heard">
                    {partDict.listening
                      ? (partDict.interim || <>Listening… say <b>“new line”</b> between parts, e.g. “2, part number AR 12345, hydraulic filter, at 24.50 — <b>new line</b> — 1 oil filter at 18.99”. Tap stop when done.</>)
                      : <>Added {heardPart.length} line{heardPart.length === 1 ? '' : 's'}: {heardPart.map((h) => `“${h}”`).join(', ')}. Check them below.</>}
                  </div>
                )}
                <table className="parts-table">
                  <thead>
                    <tr>
                      <th className="col-qty">Qty</th>
                      <th className="col-pn">Part no.</th>
                      <th>Description</th>
                      <th className="col-price" style={{ textAlign: 'right' }}>Price</th>
                      <th className="col-amt" style={{ textAlign: 'right' }}>Amount</th>
                      <th className="col-x" />
                    </tr>
                  </thead>
                  <tbody>
                    {wo.parts.map((p) => (
                      <tr key={p._k} className={p._k === flashKey ? 'flash' : ''} onAnimationEnd={() => setFlashKey(null)}>
                        <td className="c-qty"><input className="input num" value={p.qty} onChange={setPart(p._k, 'qty')} inputMode="decimal" placeholder="Qty" aria-label="Quantity" /></td>
                        <td className="c-pn"><input className="input" value={p.part_no} onChange={setPart(p._k, 'part_no')} placeholder="Part no." aria-label="Part number" autoCapitalize="characters" /></td>
                        <td className="c-desc"><input className="input" value={p.description} onChange={setPart(p._k, 'description')} placeholder="Description" aria-label="Description" /></td>
                        <td className="c-price"><input className="input num" value={p.price} onChange={setPart(p._k, 'price')} inputMode="decimal" placeholder="0.00" aria-label="Price" /></td>
                        <td className="c-amt amount">{num(p.qty) * num(p.price) ? money(num(p.qty) * num(p.price)) : ''}</td>
                        <td className="c-x"><button className="btn ghost icon" onClick={() => removePart(p._k)} aria-label="Remove line" title="Remove line"><XIcon /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="row" style={{ justifyContent: 'flex-end' }}>
                  <span className="t-label small" style={{ fontWeight: 700, letterSpacing: '.05em' }}>TOTAL PARTS</span>
                  <strong style={{ minWidth: 100, textAlign: 'right' }}>{money(totals.parts)}</strong>
                </div>
              </div>
            </section>

            {/* ── Work done ──────────────────────────── */}
            <section className="card">
              <div className="card-head">
                <h2 className="card-title">Work Done</h2>
                {speechSupported && <MicButton dict={{ ...workDict, start: startWorkDictation }} label="Dictate" small />}
              </div>
              <div className="card-pad stack" style={{ gap: 10, paddingTop: 12 }}>
                {workDict.error && <div className="alert error">{workDict.error} In this box, saying “new line” with the keyboard microphone starts a new line.</div>}
                {workTip && !workDict.error && (
                  <div className="heard">
                    Tap the <b>microphone key on your keyboard</b> and talk. Saying <b>“new line”</b> starts a new line.
                    <button className="btn sm ghost" style={{ marginLeft: 8 }} onClick={() => { setWorkTip(false); workDict.retry() }}>Try phone voice again</button>
                  </div>
                )}
                {workDict.listening && <div className="heard">{workDict.interim || <>Listening… say <b>“new line”</b> to start a new line, or <b>“skip a line”</b> for a blank line between. Tap stop when done.</>}</div>}
                <textarea ref={workRef} className="input" rows={14} value={wo.work_done} onChange={set('work_done')} onBlur={() => setWorkTip(false)}
                  placeholder="Describe the work done. Tap Dictate to speak it." />
              </div>
            </section>
          </div>

          <div className="wo-layout">
            <div className="stack" style={{ gap: 16 }}>
            {/* ── Outside work ───────────────────────── */}
            <section className="card">
              <div className="card-head">
                <h2 className="card-title">Outside Work</h2>
                <button className="btn sm" onClick={addOutside}><PlusIcon /> Line</button>
              </div>
              <div className="card-pad stack" style={{ gap: 8 }}>
                {wo.outside_work.map((o) => (
                  <div key={o._k} className="row" style={{ flexWrap: 'nowrap', gap: 6 }}>
                    <input className="input" value={o.description} onChange={setOutside(o._k, 'description')} placeholder="Description (e.g. machine shop, towing)" />
                    <input className="input num" style={{ width: 110, flex: 'none' }} value={o.amount} onChange={setOutside(o._k, 'amount')} inputMode="decimal" placeholder="0.00" />
                    <button className="btn ghost icon" onClick={() => removeOutside(o._k)} aria-label="Remove line"><XIcon /></button>
                  </div>
                ))}
              </div>
            </section>

            {/* ── Labor ──────────────────────────────── */}
            <section className="card">
              <div className="card-head">
                <h2 className="card-title">Labor</h2>
                <button className="btn sm" onClick={addLabor}><PlusIcon /> Line</button>
              </div>
              <div className="card-pad stack" style={{ gap: 8 }}>
                {wo.labor.map((o) => (
                  <div key={o._k} className="row" style={{ flexWrap: 'nowrap', gap: 6 }}>
                    <input className="input" value={o.description} onChange={setLabor(o._k, 'description')} placeholder="Description (e.g. replace hydraulic pump, 4 hrs)" aria-label="Labor description" />
                    <input className="input num" style={{ width: 110, flex: 'none' }} value={o.amount} onChange={setLabor(o._k, 'amount')} inputMode="decimal" placeholder="0.00" aria-label="Labor amount" />
                    <button className="btn ghost icon" onClick={() => removeLabor(o._k)} aria-label="Remove line"><XIcon /></button>
                  </div>
                ))}
              </div>
            </section>
            </div>

            {/* ── Totals ─────────────────────────────── */}
            <section className="card">
              <div className="card-head"><h2 className="card-title">Totals</h2></div>
              <div className="card-pad totals">
                <div className="t-row">
                  <span className="t-label">Diagnostic tool fee</span>
                  <input className="input num t-input" value={wo.diagnostic_tool_fee} onChange={set('diagnostic_tool_fee')} inputMode="decimal" placeholder="0.00" />
                </div>
                <div className="t-row">
                  <span className="t-label">Total service</span>
                  <input className="input num t-input" value={wo.total_service} onChange={set('total_service')} inputMode="decimal" placeholder="0.00" />
                </div>
                <div className="t-row"><span className="t-label">Total parts</span><span className="t-val">{money(totals.parts)}</span></div>
                <div className="t-row"><span className="t-label">Outside work</span><span className="t-val">{money(totals.outside)}</span></div>
                <div className="t-row"><span className="t-label">Labor</span><span className="t-val">{money(totals.labor)}</span></div>
                <div className="total-due"><span className="t-label">Total due</span><span className="t-val">{money(totals.due)}</span></div>
              </div>
            </section>
          </div>
        </div>

        <div className="savebar">
          {msg && <div className={`alert ${msg.type}`} style={{ padding: '7px 12px' }}>{msg.text}</div>}
          <div className="spacer" />
          {wo.id && <button className="btn danger" onClick={del}><TrashIcon /> Delete</button>}
          <button className="btn" onClick={cancel} disabled={!dirty && !wo.id}><XIcon /> Cancel</button>
          <button className="btn" onClick={() => window.print()}><PrintIcon /> Print</button>
          <button className="btn primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : wo.id ? 'Save changes' : 'Save work order'}</button>
        </div>
      </div>

      {active && <PrintSheet wo={wo} totals={totals} nextNumber={nextNumber} />}

      {editCustomer && customer && (
        <CustomerModal
          initial={customer}
          onClose={() => setEditCustomer(false)}
          onSaved={(c) => { setEditCustomer(false); pickCustomer(c) }}
          onUseExisting={(c) => { setEditCustomer(false); pickCustomer(c) }}
        />
      )}
    </>
  )
}
