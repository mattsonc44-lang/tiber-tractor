import { money, num, fmtDate } from './util.js'

// Printable copy laid out like the paper Tiber Tractor work order.
export default function PrintSheet({ wo, totals, nextNumber }) {
  const parts = wo.parts.filter((p) => p.part_no || p.description || num(p.price))
  const outside = wo.outside_work.filter((o) => o.description || num(o.amount))
  const labor = (wo.labor || []).filter((o) => o.description || num(o.amount))
  const rows = Math.max(parts.length, 22)
  const cell = (k, v) => (<div className="ps-cell"><span className="k">{k}</span>{v || '\u00a0'}</div>)

  return (
    <div className="print-sheet">
      <div className="ps-head">
        <div className="ps-co">TIBER TRACTOR CO.</div>
        <div>315 WASHINGTON AVENUE · P.O. BOX 629</div>
        <div>CHESTER, MT 59522 · PHONE 406.759.5188</div>
      </div>
      <div className="ps-wo">
        <span style={{ fontSize: 14, fontWeight: 700 }}>Work Order {wo.wo_number ? `#${wo.wo_number}` : nextNumber ? `#${nextNumber} (not yet saved)` : '(not saved)'}</span>
        <span>{fmtDate(wo.received_date)}</span>
      </div>
      <div className="ps-grid">
        <div className="ps-left">
          <table className="ps-table">
            <thead>
              <tr><th style={{ width: 36 }}>QTY</th><th>PART NO. &amp; DESCRIPTION</th><th className="r" style={{ width: 62 }}>PRICE</th><th className="r" style={{ width: 70 }}>AMOUNT</th></tr>
            </thead>
            <tbody>
              {Array.from({ length: rows }).map((_, i) => {
                const p = parts[i]
                return (
                  <tr key={i}>
                    <td>{p ? p.qty || 1 : '\u00a0'}</td>
                    <td>{p ? [p.part_no, p.description].filter(Boolean).join(' — ') : ''}</td>
                    <td className="r">{p && num(p.price) ? num(p.price).toFixed(2) : ''}</td>
                    <td className="r">{p && num(p.price) ? (num(p.qty || 1) * num(p.price)).toFixed(2) : ''}</td>
                  </tr>
                )
              })}
              <tr><td colSpan={3} className="r"><b>TOTAL PARTS</b></td><td className="r"><b>{money(totals.parts)}</b></td></tr>
            </tbody>
          </table>
        </div>
        <div>
          {cell('NAME', wo.customer_name)}
          {cell('ADDRESS', wo.address)}
          <div className="ps-cells">
            {cell('TYPE OF MACHINE', wo.type_of_machine)}
            {cell('HOURS OR MILEAGE / RECEIVED', [wo.hours_or_mileage, fmtDate(wo.received_date)].filter(Boolean).join('  ·  '))}
            {cell('MAKE', wo.make)}
            {cell('SERIAL NO.', wo.serial_no)}
            {cell('MODEL', wo.model)}
            {cell('MOTOR NO.', wo.motor_no)}
            {cell('YEAR', wo.year)}
            {cell('PHONE NO.', wo.phone)}
          </div>
          <div className="ps-band">WORK DONE</div>
          <div className="ps-work">{wo.work_done}</div>
          <div className="ps-totals">
            <div><span>DIAGNOSTIC TOOL FEE</span><span>{money(totals.diag)}</span></div>
            <div><span>TOTAL SERVICE</span><span>{money(totals.service)}</span></div>
            <div><span>TOTAL PARTS</span><span>{money(totals.parts)}</span></div>
            <div><span>OUTSIDE WORK</span><span>{money(totals.outside)}</span></div>
            <div><span>LABOR</span><span>{money(totals.labor)}</span></div>
            <div className="due"><span>TOTAL DUE</span><span>{money(totals.due)}</span></div>
          </div>
        </div>
      </div>
      <div className="ps-outside">
        <div className="ps-band">OUTSIDE WORK</div>
        {(outside.length ? outside : [{}, {}]).map((o, i) => (
          <div key={i} className="ps-cell" style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>{o.description || '\u00a0'}</span><span>{o.amount !== undefined && num(o.amount) ? money(num(o.amount)) : ''}</span>
          </div>
        ))}
      </div>
      {labor.length > 0 && (
        <div className="ps-outside">
          <div className="ps-band">LABOR</div>
          {labor.map((o, i) => (
            <div key={i} className="ps-cell" style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>{o.description || '\u00a0'}</span><span>{num(o.amount) ? money(num(o.amount)) : ''}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
