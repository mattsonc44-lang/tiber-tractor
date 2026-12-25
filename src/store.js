// On-device copy of customers and work orders, with sync to Supabase.
//
// Everything the screens show is read from this copy, so the app keeps
// working with no internet. Saves go here first and are queued in the
// "outbox"; sync() sends them up whenever there is a connection and pulls
// down whatever other devices saved.
//
// Stored in the browser's IndexedDB, which survives closing the app and
// restarting the phone.

import { useSyncExternalStore } from 'react'
import { supabase } from './supabase.js'

const DB_NAME = 'tiber-work-orders'
const STORES = ['customers', 'work_orders', 'outbox', 'meta']

// Columns the device sends up. Totals, search text and wo_number are worked
// out by the database.
const CUSTOMER_COLS = ['id', 'company_name', 'contact_name', 'phone', 'email', 'address', 'notes']
const WO_COLS = ['id', 'customer_id', 'customer_name', 'address', 'phone', 'type_of_machine',
  'hours_or_mileage', 'received_date', 'make', 'model', 'year', 'serial_no', 'motor_no',
  'work_done', 'parts', 'outside_work', 'labor', 'diagnostic_tool_fee', 'total_service', 'status']

// ── IndexedDB helpers ──────────────────────────────────────
let dbp = null
function openDB() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('customers')) db.createObjectStore('customers', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('work_orders')) db.createObjectStore('work_orders', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'key' })
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' })
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }
  return dbp
}

// Runs fn(stores) in one transaction and resolves when it is written.
async function tx(names, fn) {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const t = db.transaction(names, 'readwrite')
    const stores = Object.fromEntries(names.map((n) => [n, t.objectStore(n)]))
    fn(stores)
    t.oncomplete = () => resolve()
    t.onerror = () => reject(t.error)
    t.onabort = () => reject(t.error)
  })
}

async function readAll(name) {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const req = db.transaction(name).objectStore(name).getAll()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

// ── In-memory copy and change notifications ───────────────
const mem = { customers: new Map(), work_orders: new Map(), outbox: new Map(), meta: {} }
let version = 0
const listeners = new Set()
const notify = () => { version++; listeners.forEach((l) => l()) }
const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l) }

export const status = {
  ready: false,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  syncing: false,
  lastSync: null,
  error: '',
  notices: [], // e.g. "edited on another device" messages
}
const setStatus = (patch) => { Object.assign(status, patch); notify() }

// Re-renders the calling component whenever the data or sync status changes.
export function useStore() {
  return useSyncExternalStore(subscribe, () => version)
}

export const pendingCount = () => mem.outbox.size

// ── Reading ────────────────────────────────────────────────
export const customers = () => [...mem.customers.values()]
export const customer = (id) => (id ? mem.customers.get(id) || null : null)
export const workOrders = () => [...mem.work_orders.values()]
export const workOrder = (id) => (id ? mem.work_orders.get(id) || null : null)
export const isPending = (id) => mem.outbox.has('w:' + id) || mem.outbox.has('c:' + id)

// ── Startup ────────────────────────────────────────────────
let started = null
export function initStore() {
  if (started) return started
  started = (async () => {
    const [c, w, o, m] = await Promise.all(STORES.map(readAll))
    c.forEach((r) => mem.customers.set(r.id, r))
    w.forEach((r) => mem.work_orders.set(r.id, r))
    o.forEach((r) => mem.outbox.set(r.key, r))
    m.forEach((r) => { mem.meta[r.k] = r.v })
    status.lastSync = mem.meta.lastSync || null
    setStatus({ ready: true })

    window.addEventListener('online', () => { setStatus({ online: true }); sync() })
    window.addEventListener('offline', () => setStatus({ online: false }))
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync() })
    setInterval(() => { if (document.visibilityState === 'visible') sync() }, 30000)
    sync()
  })()
  return started
}

const uuid = () =>
  crypto.randomUUID ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
      const r = (Math.random() * 16) | 0
      return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16)
    })

let revSeq = Date.now()

// ── Saving (to the device first, then queued for sync) ─────
export async function saveCustomer(c) {
  const id = c.id || uuid()
  const old = mem.customers.get(id) || {}
  const rec = {
    ...old,
    id,
    company_name: c.company_name?.trim() || null,
    contact_name: c.contact_name?.trim() || null,
    phone: c.phone?.trim() || null,
    email: c.email?.trim() || null,
    address: c.address?.trim() || null,
    notes: c.notes?.trim() || null,
    _rev: ++revSeq,
  }
  const job = { key: 'c:' + id, kind: 'customer', id, rev: rec._rev, at: Date.now() }
  mem.customers.set(id, rec)
  mem.outbox.set(job.key, job)
  await tx(['customers', 'outbox'], (s) => { s.customers.put(rec); s.outbox.put(job) })
  notify()
  soon()
  return rec
}

// base = the updated_at of the copy the user started editing, so a change
// made meanwhile on another device can be noticed.
export async function saveWorkOrder(row, base) {
  const id = row.id || uuid()
  const old = mem.work_orders.get(id) || {}
  const rec = { ...old, ...row, id, _rev: ++revSeq }
  const prevJob = mem.outbox.get('w:' + id)
  const job = {
    key: 'w:' + id, kind: 'work_order', op: 'upsert', id, rev: rec._rev, at: Date.now(),
    base: prevJob?.base ?? base ?? null,
  }
  mem.work_orders.set(id, rec)
  mem.outbox.set(job.key, job)
  await tx(['work_orders', 'outbox'], (s) => { s.work_orders.put(rec); s.outbox.put(job) })
  notify()
  soon()
  return rec
}

export async function deleteWorkOrder(id) {
  const job = { key: 'w:' + id, kind: 'work_order', op: 'delete', id, at: Date.now() }
  mem.work_orders.delete(id)
  mem.outbox.set(job.key, job)
  await tx(['work_orders', 'outbox'], (s) => { s.work_orders.delete(id); s.outbox.put(job) })
  notify()
  soon()
}

// Merging needs the internet: it changes records other devices may hold.
export async function mergeCustomers(keepId, removeId) {
  await sync()
  if (!status.online) throw new Error('Merging customers needs an internet connection.')
  if (mem.outbox.size) throw new Error('Wait until everything has synced, then try again.')
  const { error } = await supabase.rpc('merge_customers', { keep_id: keepId, remove_id: removeId })
  if (error) throw new Error(error.message)
  await sync()
}

export function dismissNotice(i) {
  status.notices = status.notices.filter((_, j) => j !== i)
  notify()
}

// ── Sync ──────────────────────────────────────────────────
const isNetworkError = (e) =>
  /fetch|network|load failed|timed? ?out|offline|ECONN|abort/i.test(String(e?.message || e))

let soonTimer = null
function soon() {
  clearTimeout(soonTimer)
  soonTimer = setTimeout(() => sync(), 250)
}

let running = null
// Sends queued changes up, then pulls changes down. Safe to call any time;
// overlapping calls share one run.
export function sync() {
  if (!running) running = runSync().finally(() => { running = null })
  return running
}

async function runSync() {
  if (!supabase || !status.ready) return
  const { data } = await supabase.auth.getSession()
  if (!data?.session) {
    setStatus({ error: mem.outbox.size ? 'Sign in to send saved work to the cloud.' : '' })
    return
  }
  setStatus({ syncing: true })
  try {
    await push()
    await pull('customers')
    await pull('work_orders')
    mem.meta.lastSync = new Date().toISOString()
    await tx(['meta'], (s) => s.meta.put({ k: 'lastSync', v: mem.meta.lastSync }))
    setStatus({ online: true, syncing: false, lastSync: mem.meta.lastSync, error: '' })
  } catch (e) {
    if (isNetworkError(e)) setStatus({ online: false, syncing: false, error: '' })
    else setStatus({ syncing: false, error: 'Sync problem: ' + (e.message || e) })
  }
}

const pick = (obj, cols) => Object.fromEntries(cols.filter((c) => c in obj).map((c) => [c, obj[c] === '' ? null : obj[c]]))

async function push() {
  // Customers first: a new work order may point at a new customer.
  const jobs = [...mem.outbox.values()].sort((a, b) =>
    (a.kind === 'customer' ? 0 : 1) - (b.kind === 'customer' ? 0 : 1) || a.at - b.at)

  for (const job of jobs) {
    if (job.kind === 'customer') {
      const rec = mem.customers.get(job.id)
      if (!rec) { await finish(job); continue }
      const { data, error } = await supabase.from('customers')
        .upsert(pick(rec, CUSTOMER_COLS), { onConflict: 'id' }).select().single()
      if (error) throw new Error(error.message)
      await storeServer('customers', data, job)
    } else if (job.op === 'delete') {
      const { error } = await supabase.from('work_orders')
        .update({ deleted_at: new Date().toISOString() }).eq('id', job.id)
      if (error) throw new Error(error.message)
      await finish(job)
    } else {
      const rec = mem.work_orders.get(job.id)
      if (!rec) { await finish(job); continue }
      if (job.base) {
        const { data: cur, error: e1 } = await supabase.from('work_orders')
          .select('updated_at,wo_number').eq('id', job.id).maybeSingle()
        if (e1) throw new Error(e1.message)
        if (cur && Date.parse(cur.updated_at) > Date.parse(job.base) + 1000) {
          status.notices = [...status.notices,
            `Work order #${cur.wo_number} was also changed on another device. The last save (this one) was kept.`]
        }
      }
      const row = pick(rec, WO_COLS)
      row.deleted_at = null
      const { data, error } = await supabase.from('work_orders')
        .upsert(row, { onConflict: 'id' }).select().single()
      if (error) throw new Error(error.message)
      await storeServer('work_orders', data, job)
    }
  }
}

// Saves the server's copy (with its number and totals) and clears the job,
// unless the record was edited again while it was being sent.
async function storeServer(table, row, job) {
  const local = mem[table].get(row.id)
  if (local && local._rev !== job.rev) return // newer edit is queued; leave it
  const rec = { ...row }
  mem[table].set(row.id, rec)
  mem.outbox.delete(job.key)
  await tx([table, 'outbox'], (s) => { s[table].put(rec); s.outbox.delete(job.key) })
  notify()
}

async function finish(job) {
  mem.outbox.delete(job.key)
  await tx(['outbox'], (s) => s.outbox.delete(job.key))
  notify()
}

async function pull(table) {
  const metaKey = 'pulled_' + table
  const since = mem.meta[metaKey] || '1970-01-01T00:00:00Z'
  const prefix = table === 'customers' ? 'c:' : 'w:'
  const PAGE = 500
  let newest = since
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from(table).select('*')
      .gte('updated_at', since).order('updated_at').order('id').range(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    if (!data.length) break
    const puts = []
    const dels = []
    for (const row of data) {
      if (Date.parse(row.updated_at) > Date.parse(newest)) newest = row.updated_at
      if (mem.outbox.has(prefix + row.id)) continue // this device's change wins until sent
      if (row.deleted_at) { mem[table].delete(row.id); dels.push(row.id) }
      else { mem[table].set(row.id, row); puts.push(row) }
    }
    await tx([table], (s) => { puts.forEach((r) => s[table].put(r)); dels.forEach((id) => s[table].delete(id)) })
    notify()
    if (data.length < PAGE) break
  }
  mem.meta[metaKey] = newest
  await tx(['meta'], (s) => s.meta.put({ k: metaKey, v: newest }))
}
