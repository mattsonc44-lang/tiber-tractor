import * as store from './store.js'
import { customerLabel, digits, words } from './util.js'

const FILLER = new Set(['inc', 'llc', 'co', 'company', 'corp', 'the', 'and', 'of', 'ltd', 'lp'])

const nameWords = (s) => words(String(s || '').replace(/[^\w\s]/g, ' ')).filter((w) => w.length > 1 && !FILLER.has(w))

const byName = (a, b) => customerLabel(a).localeCompare(customerLabel(b), undefined, { sensitivity: 'base' })

// Customers matching what was typed: every word must appear in the
// company, contact or phone number. Searches the copy on this device.
export function searchCustomers(term, limit = 8) {
  const ws = words(term)
  const list = store.customers().filter((c) => {
    if (!ws.length) return true
    const hay = `${c.company_name || ''} ${c.contact_name || ''}`.toLowerCase()
    const ph = digits(c.phone)
    return ws.every((w) => hay.includes(w) || (digits(w).length >= 3 && ph.includes(digits(w))))
  })
  return list.sort(byName).slice(0, limit)
}

// Existing customers that look like the one about to be saved: same phone,
// or sharing name words. Used to warn before creating a duplicate.
export function findSimilar({ company_name, contact_name, phone }, excludeId) {
  const want = new Set([...nameWords(company_name), ...nameWords(contact_name)])
  const ph = digits(phone)
  if (!want.size && ph.length < 7) return []
  return store.customers()
    .filter((c) => c.id !== excludeId)
    .map((c) => {
      const have = new Set([...nameWords(c.company_name), ...nameWords(c.contact_name)])
      const shared = [...want].filter((w) => have.has(w)).length
      const samePhone = ph.length >= 7 && digits(c.phone).slice(-7) === ph.slice(-7)
      return { c, shared, samePhone }
    })
    .filter(({ shared, samePhone }) => samePhone || (want.size && shared >= Math.min(2, want.size)))
    .sort((a, b) => (b.samePhone - a.samePhone) || (b.shared - a.shared))
    .slice(0, 5)
    .map(({ c, samePhone }) => ({ ...c, _samePhone: samePhone }))
}

export const saveCustomer = (c) => store.saveCustomer(c)
