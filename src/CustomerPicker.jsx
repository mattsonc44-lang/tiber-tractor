import { useEffect, useRef, useState } from 'react'
import { searchCustomers } from './customers.js'
import { customerLabel } from './util.js'
import CustomerModal from './CustomerModal.jsx'
import { PlusIcon } from './icons.jsx'

// Type-ahead over the customer list, with "Add new customer" at the bottom.
export default function CustomerPicker({ onPick, autoFocus }) {
  const [term, setTerm] = useState('')
  const [open, setOpen] = useState(false)
  const [results, setResults] = useState([])
  const [hi, setHi] = useState(0)
  const [adding, setAdding] = useState(null)
  const seq = useRef(0)

  useEffect(() => {
    if (!open) return
    const my = ++seq.current
    const t = setTimeout(async () => {
      try {
        const r = await searchCustomers(term)
        if (my === seq.current) { setResults(r); setHi(0) }
      } catch { /* network hiccup: keep the old list */ }
    }, 160)
    return () => clearTimeout(t)
  }, [term, open])

  const pick = (c) => { onPick(c); setTerm(''); setOpen(false) }

  const startAdd = () => {
    // Guess whether what was typed is a company or a person.
    const t = term.trim()
    const looksCompany = /\b(farm|farms|ranch|ranches|inc|llc|co|company|grain|ag|land|cattle|bros|brothers|partnership|trust)\b/i.test(t)
    setAdding(looksCompany ? { company_name: t } : { contact_name: t })
    setOpen(false)
  }

  const items = [...results, { _add: true }]

  const onKey = (e) => {
    if (!open && e.key === 'ArrowDown') { setOpen(true); return }
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, items.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)) }
    else if (e.key === 'Enter' && open) {
      e.preventDefault()
      const it = items[hi]
      it?._add ? startAdd() : it && pick(it)
    } else if (e.key === 'Escape') setOpen(false)
  }

  return (
    <div className="picker">
      <input
        className="input"
        placeholder="Start typing a customer, company or phone…"
        value={term}
        autoFocus={autoFocus}
        onChange={(e) => { setTerm(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 180)}
        onKeyDown={onKey}
        autoComplete="off"
      />
      {open && (
        <div className="picker-menu">
          {results.map((c, i) => (
            <button type="button" key={c.id} className={`picker-item ${i === hi ? 'hi' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)}>
              <div className="pi-main">{customerLabel(c)}</div>
              <div className="pi-sub">{[c.phone, c.address?.split('\n')[0]].filter(Boolean).join(' · ') || '\u00a0'}</div>
            </button>
          ))}
          {term && !results.length && <div className="picker-item pi-sub">No customers match “{term}”.</div>}
          <button type="button" className={`picker-item add ${hi === items.length - 1 ? 'hi' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={startAdd}>
            <span className="row" style={{ gap: 6 }}><PlusIcon style={{ width: 16 }} /> Add new customer{term ? ` “${term}”` : ''}</span>
          </button>
        </div>
      )}
      {adding && (
        <CustomerModal
          initial={adding}
          onClose={() => setAdding(null)}
          onSaved={(c) => { setAdding(null); pick(c) }}
          onUseExisting={(c) => { setAdding(null); pick(c) }}
        />
      )}
    </div>
  )
}
