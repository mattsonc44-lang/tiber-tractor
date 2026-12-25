import { money } from './util.js'
import { machineName } from './MachinePicker.jsx'
import { useJobs, COLUMNS, ageText } from './JobsView.jsx'
import { PlusIcon } from './icons.jsx'

// The open-jobs list down the left side on wider screens. Tap a job to open
// its work order; the one being edited is highlighted.
export default function JobsSidebar({ activeId, onOpen, onNew, onBoard }) {
  const cols = useJobs()
  return (
    <aside className="jobs-side no-print" aria-label="Open jobs">
      <button className="btn primary jobs-side-new" onClick={onNew}><PlusIcon /> New work order</button>
      {COLUMNS.map((c) => (
        <div key={c.status} className="js-group">
          <div className="js-group-head">
            <span>{c.title}</span>
            <span className="js-count">{cols[c.status].list.length}</span>
          </div>
          {c.status === 'completed' && cols.completed.list.length > 0 && (
            <div className="js-owed">{money(cols.completed.sum)} owed</div>
          )}
          {!cols[c.status].list.length && <div className="js-empty">None</div>}
          {cols[c.status].list.map(({ w, total, age }) => (
            <button key={w.id} type="button"
              className={`js-item ${w.id === activeId ? 'active' : ''} ${age >= 30 ? 'old' : age >= 14 ? 'aging' : ''}`}
              onClick={() => onOpen(w.id)}>
              <div className="js-line1">
                <span className="js-wo">{w.wo_number ? `#${w.wo_number}` : 'Pending'}</span>
                <span className="js-cust">{w.customer_name || 'No customer'}</span>
              </div>
              <div className="js-line2">{machineName(w) || 'Machine not entered'}</div>
              <div className="js-line3"><span>{ageText(age)}</span><span>{money(total)}</span></div>
            </button>
          ))}
        </div>
      ))}
      <button className="btn ghost sm jobs-side-board" onClick={onBoard}>Open the jobs board</button>
    </aside>
  )
}
