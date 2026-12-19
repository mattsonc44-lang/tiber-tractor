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
