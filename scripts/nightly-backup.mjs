// Nightly Tiber Tractor backup: Supabase -> Google Drive.
//
// Each night it makes a dated folder inside the "Tiber Tractor" Drive folder
// (e.g. Tiber Tractor/2026-12-21) holding:
//   tiber-backup-full.json  everything, for restoring (scripts/restore-backup.mjs)
//   work_orders.csv         one row per work order, opens in Excel
//   customers.csv
//   price_book.csv          the full price list as it stands, changes applied
// Keeps every night for 30 days, then only the 1st-of-the-month folders.
// Reading the database every night also keeps the free Supabase project
// from pausing during a quiet week.
//
// Runs from GitHub Actions (.github/workflows/nightly-backup.yml). Node 20+.

import { readFileSync } from 'node:fs'

const {
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY,
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  GOOGLE_REFRESH_TOKEN,
  DRIVE_FOLDER_ID, // optional: use this folder instead of finding/creating "Tiber Tractor"
  DRIVE_FOLDER_NAME = 'Tiber Tractor',
  DRY_RUN, // "1": build the files in ./backup-out and skip Google Drive
} = process.env

const KEEP_DAYS = 30
const TABLES = ['customers', 'work_orders', 'pricebook_docs']

function requireEnv(names) {
  const missing = names.filter((n) => !process.env[n])
  if (missing.length) throw new Error(`Missing GitHub secrets: ${missing.join(', ')}`)
}

// ── Supabase ───────────────────────────────────────────────
async function fetchTable(table) {
  const rows = []
  const PAGE = 1000
  for (let from = 0; ; from += PAGE) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?select=*&order=updated_at.asc`, {
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        Range: `${from}-${from + PAGE - 1}`,
        'Range-Unit': 'items',
      },
    })
    if (!res.ok && res.status !== 206) throw new Error(`Reading ${table} failed: ${res.status} ${await res.text()}`)
    const page = await res.json()
    rows.push(...page)
    if (page.length < PAGE) break
  }
  return rows
}

// ── CSV ────────────────────────────────────────────────────
const cell = (v) => {
  if (v === null || v === undefined) return ''
  const s = String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const toCsv = (header, rows) =>
  '\uFEFF' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n' // BOM so Excel reads it as UTF-8

const money = (n) => (n === null || n === undefined || n === '' ? '' : Number(n).toFixed(2))

function workOrdersCsv(rows) {
  const live = rows.filter((w) => !w.deleted_at)
    .sort((a, b) => (a.wo_number || 0) - (b.wo_number || 0))
  return toCsv(
    ['WO #', 'Received', 'Status', 'Customer', 'Phone', 'Address', 'Type of machine', 'Year', 'Make', 'Model',
      'Serial no.', 'Motor no.', 'Hours/mileage', 'Work done', 'Parts', 'Outside work', 'Labor',
      'Diagnostic fee', 'Total service', 'Total parts', 'Total outside work', 'Total labor', 'Total due'],
    live.map((w) => [
      w.wo_number, w.received_date, w.status, w.customer_name, w.phone, w.address, w.type_of_machine, w.year, w.make, w.model,
      w.serial_no, w.motor_no, w.hours_or_mileage, w.work_done,
      (w.parts || []).map((p) => `${p.qty || ''} x ${[p.part_no, p.description].filter(Boolean).join(' ')} @ ${money(p.price)}`).join('; '),
      (w.outside_work || []).map((o) => `${o.description || ''} ${money(o.amount)}`.trim()).join('; '),
      (w.labor || []).map((o) => `${o.description || ''} ${money(o.amount)}`.trim()).join('; '),
      money(w.diagnostic_tool_fee), money(w.total_service), money(w.total_parts), money(w.total_outside_work), money(w.total_labor), money(w.total_due),
    ]),
  )
}

function customersCsv(rows) {
  const live = rows.filter((c) => !c.deleted_at)
    .sort((a, b) => String(a.company_name || a.contact_name || '').localeCompare(String(b.company_name || b.contact_name || '')))
  return toCsv(['Company', 'Contact', 'Phone', 'Email', 'Address', 'Notes'],
    live.map((c) => [c.company_name, c.contact_name, c.phone, c.email, c.address, c.notes]))
}

// The price book's starting list is built into public/tiber-pricebook.html;
// the database holds the changes. Put them together for a readable list.
function priceBookCsv(docs) {
  let base = []
  try {
    const html = readFileSync(new URL('../public/tiber-pricebook.html', import.meta.url), 'utf8')
    const m = html.match(/const PARTS_RAW = (\[[\s\S]*?\]);\s*\n/)
    if (m) base = JSON.parse(m[1])
  } catch (e) {
    console.warn('Could not read the built-in price list:', e.message)
  }
  const live = docs.filter((d) => !d.deleted && d.data)
  const overrides = Object.fromEntries(live.filter((d) => d.collection === 'overrides').map((d) => [d.id, d.data]))
  const hidden = new Set(live.find((d) => d.collection === '__doc' && d.id === 'meta/hidden_categories')?.data?.names || [])
  const out = []
  // PARTS_RAW row: [id, category, part_number, description, unit, price, source_ref, confidence]
  for (const r of base) {
    const o = overrides[String(r[0])] || {}
    if (o.deleted || hidden.has(r[1])) continue
    const pick = (k, v) => (o[k] !== undefined ? o[k] : v)
    out.push([r[1], pick('part_number', r[2]), pick('description', r[3]), pick('unit', r[4]), money(pick('price', r[5])),
      o.price !== undefined ? 'Changed' : ''])
  }
  for (const d of live.filter((x) => x.collection === 'custom_parts')) {
    const c = d.data
    if (hidden.has(c.category)) continue
    out.push([c.category, c.part_number, c.description, c.unit, money(c.price), 'Added'])
  }
  out.sort((a, b) => String(a[0]).localeCompare(String(b[0]), undefined, { numeric: true }) ||
    String(a[1]).localeCompare(String(b[1]), undefined, { numeric: true }))
  return toCsv(['Drawer', 'Part #', 'Description', 'Unit', 'Price', 'Note'], out)
}

// ── Google Drive ───────────────────────────────────────────
async function getAccessToken() {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      refresh_token: GOOGLE_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
  })
  const data = await res.json()
  if (!res.ok) {
    throw new Error(`Google sign-in failed (${data.error || res.status}). If it says invalid_grant, the Google ` +
      `login has expired: make a new refresh token and update the GOOGLE_REFRESH_TOKEN secret.`)
  }
  return data.access_token
}

async function drive(token, path, init = {}) {
  const res = await fetch(`https://www.googleapis.com/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) },
  })
  if (!res.ok && !(init.method === 'DELETE' && res.status === 404)) {
    throw new Error(`Google Drive ${init.method || 'GET'} ${path.split('?')[0]} failed: ${res.status} ${await res.text()}`)
  }
  return res.status === 204 ? null : res.json().catch(() => null)
}

const FOLDER = 'application/vnd.google-apps.folder'
const q = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")

async function findFolder(token, name, parent) {
  const query = `name = '${q(name)}' and mimeType = '${FOLDER}' and trashed = false` +
    (parent ? ` and '${parent}' in parents` : ` and 'root' in parents`)
  const data = await drive(token, `drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name)&pageSize=10`)
  return data.files?.[0]?.id || null
}
async function makeFolder(token, name, parent) {
  const data = await drive(token, 'drive/v3/files?fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: FOLDER, ...(parent ? { parents: [parent] } : {}) }),
  })
  return data.id
}

async function upload(token, parent, name, mime, text) {
  const boundary = 'tiber_backup_' + Date.now()
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify({ name, parents: [parent] })}\r\n` +
    `--${boundary}\r\nContent-Type: ${mime}\r\n\r\n${text}\r\n--${boundary}--`
  return drive(token, 'upload/drive/v3/files?uploadType=multipart&fields=id,name', {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  })
}

// Keep every nightly folder for KEEP_DAYS days, then only the 1st of each month.
async function applyRetention(token, root) {
  const query = `'${root}' in parents and mimeType = '${FOLDER}' and trashed = false`
  const data = await drive(token, `drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name)&pageSize=1000`)
  const cutoff = new Date()
  cutoff.setUTCDate(cutoff.getUTCDate() - KEEP_DAYS)
  for (const f of data.files || []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.name)) continue // only folders this job made
    if (new Date(f.name + 'T00:00:00Z') >= cutoff || f.name.endsWith('-01')) continue
    console.log(`Retention: moving ${f.name} to the Drive trash`)
    await drive(token, `drive/v3/files/${f.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }),
    })
  }
}

// ── Main ───────────────────────────────────────────────────
async function main() {
  requireEnv(['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'])
  // Montana date, so the folder name matches the shop's calendar.
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver' }).format(new Date())

  console.log('Reading the database…')
  const data = {}
  for (const t of TABLES) {
    data[t] = await fetchTable(t)
    console.log(`  ${t}: ${data[t].length} rows`)
  }
  const files = [
    ['tiber-backup-full.json', 'application/json',
      JSON.stringify({ app: 'tiber-tractor', made_at: new Date().toISOString(), tables: data })],
    ['work_orders.csv', 'text/csv', workOrdersCsv(data.work_orders)],
    ['customers.csv', 'text/csv', customersCsv(data.customers)],
    ['price_book.csv', 'text/csv', priceBookCsv(data.pricebook_docs)],
  ]

  if (DRY_RUN === '1') {
    const { mkdirSync, writeFileSync } = await import('node:fs')
    mkdirSync('backup-out', { recursive: true })
    for (const [name, , text] of files) writeFileSync(`backup-out/${name}`, text)
    console.log('Dry run: files written to backup-out/')
    return
  }

  requireEnv(['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN'])
  const token = await getAccessToken()
  const root = DRIVE_FOLDER_ID ||
    (await findFolder(token, DRIVE_FOLDER_NAME)) ||
    (await makeFolder(token, DRIVE_FOLDER_NAME))

  // Re-running on the same day replaces that day's folder.
  const old = await findFolder(token, day, root)
  if (old) {
    await drive(token, `drive/v3/files/${old}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }),
    })
  }
  const dayFolder = await makeFolder(token, day, root)
  for (const [name, mime, text] of files) {
    await upload(token, dayFolder, name, mime, text)
    console.log(`  uploaded ${DRIVE_FOLDER_NAME}/${day}/${name}`)
  }
  await applyRetention(token, root)
  console.log('Backup complete.')
}

main().catch((e) => {
  console.error('BACKUP FAILED:', e.message)
  process.exit(1)
})
