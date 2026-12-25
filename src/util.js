export const money = (n) =>
  (Number(n) || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' })

export const num = (v) => {
  const n = parseFloat(String(v ?? '').replace(/[$,\s]/g, ''))
  return Number.isFinite(n) ? n : 0
}

export const todayISO = () => {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

export const fmtDate = (iso) => {
  if (!iso) return ''
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${Number(m)}/${Number(d)}/${y}`
}

// "Company (Contact)" or just whichever one exists.
export const customerLabel = (c) => {
  if (!c) return ''
  const co = (c.company_name || '').trim()
  const ct = (c.contact_name || '').trim()
  if (co && ct) return `${co} (${ct})`
  return co || ct
}

export const digits = (s) => String(s || '').replace(/\D/g, '')

// Safe for supabase-js ilike / or() filters.
export const cleanTerm = (s) =>
  String(s || '').replace(/[,()*%_\\":#]/g, ' ').replace(/\s+/g, ' ').trim()

export const words = (s) => cleanTerm(s).toLowerCase().split(' ').filter(Boolean)

// Totals worked out from the lines, so they're right even before a work
// order has synced (the database works out the same numbers).
export const woTotals = (w) => {
  const parts = (w.parts || []).reduce((s, p) => s + (num(p.qty) || (p.qty === '' || p.qty == null ? 1 : 0)) * num(p.price), 0)
  const outside = (w.outside_work || []).reduce((s, o) => s + num(o.amount), 0)
  const labor = (w.labor || []).reduce((s, o) => s + num(o.amount), 0)
  const diag = num(w.diagnostic_tool_fee)
  const service = num(w.total_service)
  return { parts, outside, labor, diag, service, due: parts + outside + labor + diag + service }
}
