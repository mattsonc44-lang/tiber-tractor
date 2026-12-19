import { supabase, must } from './supabase.js'
import { cleanTerm, digits, words } from './util.js'

const FILLER = new Set(['inc', 'llc', 'co', 'company', 'corp', 'the', 'and', 'of', 'ltd', 'lp'])

const nameWords = (s) => words(String(s || '').replace(/[^\w\s]/g, ' ')).filter((w) => w.length > 1 && !FILLER.has(w))

// Customers matching what was typed: company, contact or phone.
export async function searchCustomers(term, limit = 8) {
  const t = cleanTerm(term)
  let q = supabase.from('customers').select('*').order('company_name', { nullsFirst: false }).order('contact_name').limit(limit)
  if (t) {
    const ws = words(t)
    for (const w of ws) {
      const d = digits(w)
      const ors = [`company_name.ilike.%${w}%`, `contact_name.ilike.%${w}%`]
      if (d.length >= 3) ors.push(`phone.ilike.%${d}%`)
      q = q.or(ors.join(','))
    }
  }
  return must(await q)
}

// Existing customers that look like the one about to be saved: same phone,
// or sharing name words. Used to warn before creating a duplicate.
export async function findSimilar({ company_name, contact_name, phone }, excludeId) {
  const want = new Set([...nameWords(company_name), ...nameWords(contact_name)])
  const ph = digits(phone)
  const ors = []
  for (const w of want) if (w.length >= 3) ors.push(`company_name.ilike.%${w}%`, `contact_name.ilike.%${w}%`)
  if (ph.length >= 4) ors.push(`phone.ilike.%${ph.slice(-4)}%`)
  if (!ors.length) return []
  const rows = must(await supabase.from('customers').select('*').or(ors.slice(0, 30).join(',')).limit(50))
  const scored = rows
    .filter((c) => c.id !== excludeId)
    .map((c) => {
      const have = new Set([...nameWords(c.company_name), ...nameWords(c.contact_name)])
      const shared = [...want].filter((w) => have.has(w)).length
      const samePhone = ph.length >= 7 && digits(c.phone).slice(-7) === ph.slice(-7)
      return { c, shared, samePhone }
    })
    .filter(({ shared, samePhone }) => samePhone || shared >= Math.min(2, want.size))
    .sort((a, b) => (b.samePhone - a.samePhone) || (b.shared - a.shared))
  return scored.slice(0, 5).map(({ c, samePhone }) => ({ ...c, _samePhone: samePhone }))
}

export async function saveCustomer(c) {
  const row = {
    company_name: c.company_name?.trim() || null,
    contact_name: c.contact_name?.trim() || null,
    phone: c.phone?.trim() || null,
    email: c.email?.trim() || null,
    address: c.address?.trim() || null,
    notes: c.notes?.trim() || null,
  }
  if (c.id) return must(await supabase.from('customers').update(row).eq('id', c.id).select().single())
  return must(await supabase.from('customers').insert(row).select().single())
}
