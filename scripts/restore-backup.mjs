// Puts a nightly backup back into the database.
//
//   SUPABASE_URL=https://pbfkuhkmpoboipbzgvbw.supabase.co \
//   SUPABASE_SERVICE_ROLE_KEY=... \
//   node scripts/restore-backup.mjs path/to/tiber-backup-full.json          (shows what it would do)
//   node scripts/restore-backup.mjs path/to/tiber-backup-full.json --yes    (does it)
//
// Every row in the backup is written back (same ids), so records changed or
// deleted since the backup return to how they were then. Records created
// after the backup are left alone. Work order numbers are kept.

import { readFileSync } from 'node:fs'

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env
const [file, flag] = process.argv.slice(2)
if (!file || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Usage: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/restore-backup.mjs <backup.json> [--yes]')
  process.exit(1)
}
const backup = JSON.parse(readFileSync(file, 'utf8'))
if (backup.app !== 'tiber-tractor' || !backup.tables) throw new Error('This is not a Tiber Tractor backup file.')

// Columns the database works out itself are left out.
const COMPUTED = {
  work_orders: ['total_parts', 'total_outside_work', 'total_labor', 'total_due', 'name_text', 'parts_text', 'search_text'],
}
const KEYS = { customers: 'id', work_orders: 'id', pricebook_docs: 'collection,id' }
const ORDER = ['customers', 'work_orders', 'pricebook_docs'] // customers first: work orders point at them

console.log(`Backup made ${backup.made_at}`)
for (const t of ORDER) console.log(`  ${t}: ${(backup.tables[t] || []).length} rows`)
if (flag !== '--yes') { console.log('\nNothing written. Add --yes to restore these rows.'); process.exit(0) }

for (const t of ORDER) {
  const rows = (backup.tables[t] || []).map((r) => {
    const x = { ...r }
    for (const c of COMPUTED[t] || []) delete x[c]
    return x
  })
  for (let i = 0; i < rows.length; i += 500) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${t}?on_conflict=${KEYS[t]}`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(rows.slice(i, i + 500)),
    })
    if (!res.ok) throw new Error(`Restoring ${t} failed: ${res.status} ${await res.text()}`)
  }
  console.log(`Restored ${t}: ${rows.length} rows`)
}
console.log('Done. Devices pick up the restored records on their next sync.')
