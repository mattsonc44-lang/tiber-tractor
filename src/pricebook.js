// Price Book storage: kept on this device (so it works with no internet) and
// synced to the shop database, table pricebook_docs.
//
// The price book page (public/tiber-pricebook.html) was written against a
// small collection/document API. This module provides that same API, so the
// page itself barely changes. Each saved item is one row on the server:
// (collection, id, data). Single documents such as "meta/hidden_categories"
// are stored in the collection "__doc" with the path as the id.
//
// Data on this device lives in localStorage under the same keys the page used
// when it saved locally, so whatever a browser already had is picked up and
// uploaded the first time it syncs.

import { supabase } from './supabase.js'

const P = 'tiberPriceBook.v1.'
const DOCS = '__doc'
const TABLE = 'pricebook_docs'

const ls = {
  get(k) { try { return localStorage.getItem(k) } catch { return null } },
  set(k, v) { try { localStorage.setItem(k, v); return true } catch { return false } },
  keys() { try { return Object.keys(localStorage) } catch { return [] } },
}
const parse = (raw, fallback) => { try { return raw ? JSON.parse(raw) ?? fallback : fallback } catch { return fallback } }

// ── Local copy ─────────────────────────────────────────────
const cols = new Map() // collection name -> { id: data }
function col(name) {
  if (!cols.has(name)) cols.set(name, parse(ls.get(P + 'col.' + name), {}))
  return cols.get(name)
}
const readDoc = (path) => parse(ls.get(P + 'doc.' + path), null)
const writeDoc = (path, data) => {
  if (data === null) { try { localStorage.removeItem(P + 'doc.' + path) } catch { /* ignore */ } }
  else ls.set(P + 'doc.' + path, JSON.stringify(data))
}

// Big collections are written to storage a moment later, in one go, so a
// bulk price change doesn't rewrite the whole list thousands of times.
const dirty = new Set()
let persistTimer = null
function persistSoon(name) {
  if (name) dirty.add(name)
  clearTimeout(persistTimer)
  persistTimer = setTimeout(persist, 300)
}
function persist() {
  clearTimeout(persistTimer)
  let ok = true
  for (const name of dirty) ok = ls.set(P + 'col.' + name, JSON.stringify(col(name))) && ok
  dirty.clear()
  ok = ls.set(P + 'outbox', JSON.stringify([...outbox.values()])) && ok
  if (!ok) setStatus({ error: 'This device’s storage is full. Changes are kept until the page closes, and sync while online.' })
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', persist)

// ── Changes waiting to go up ──────────────────────────────
const outbox = new Map(parse(ls.get(P + 'outbox'), []).map((j) => [j.k, j]))
let rev = 0
function queue(c, i, data) {
  const k = c + '\u0001' + i
  outbox.set(k, { k, c, i, data: data ?? null, deleted: data == null, rev: ++rev + '-' + Date.now() })
  persistSoon()
  setStatus({})
  syncSoon()
}

// ── Status, for the badge on the price book page ──────────
const status = { online: typeof navigator === 'undefined' ? true : navigator.onLine, syncing: false, error: '', lastSync: ls.get(P + 'lastSync') }
const statusSubs = new Set()
function setStatus(patch) {
  Object.assign(status, patch)
  const s = { ...status, pending: outbox.size }
  statusSubs.forEach((f) => { try { f(s) } catch { /* page closed */ } })
}
export const pendingCount = () => outbox.size

// ── Listeners ─────────────────────────────────────────────
const colSubs = {} // collection -> Set of fire()
const docSubs = {} // path -> Set of onNext
const fireCol = (name) => (colSubs[name] || new Set()).forEach((s) => s.fire())
const fireDoc = (path) => {
  const data = readDoc(path)
  ;(docSubs[path] || new Set()).forEach((f) => { try { f({ exists: !!data, data: () => data }) } catch { /* page closed */ } })
}

// ── The API the price book page calls ─────────────────────
function applyQuery(items, q) {
  let out = items
  if (q.where) {
    const { field, op, value } = q.where
    out = out.filter((it) => {
      const v = it.data[field]
      switch (op) {
        case '==': return v === value
        case '!=': return v !== value
        case '>=': return v >= value
        case '<=': return v <= value
        case '>': return v > value
        case '<': return v < value
        default: return true
      }
    })
  }
  if (q.orderBy) {
    const { field, dir = 'asc' } = q.orderBy
    out = out.slice().sort((a, b) => {
      const av = a.data[field], bv = b.data[field]
      if (av < bv) return dir === 'desc' ? 1 : -1
      if (av > bv) return dir === 'desc' ? -1 : 1
      return 0
    })
  }
  if (q.limit != null) out = out.slice(0, q.limit)
  return out
}
const snapshot = (items) => ({ docs: items.map((it) => ({ id: it.id, data: () => it.data })), empty: items.length === 0 })
const run = (name, q) => applyQuery(Object.entries(col(name)).map(([id, data]) => ({ id, data })), q)

function query(name, q = {}) {
  return {
    where: (field, op, value) => query(name, { ...q, where: { field, op, value } }),
    orderBy: (field, dir) => query(name, { ...q, orderBy: { field, dir } }),
    limit: (n) => query(name, { ...q, limit: n }),
    get: () => Promise.resolve(snapshot(run(name, q))),
    onSnapshot(onNext, onError) {
      const sub = { fire() { try { onNext(snapshot(run(name, q))) } catch (e) { onError?.(e) } } }
      ;(colSubs[name] ||= new Set()).add(sub)
      sub.fire()
      return () => colSubs[name].delete(sub)
    },
  }
}

let addCount = 0
function collection(name) {
  const q = query(name)
  q.doc = (id) => {
    id = String(id)
    const put = (data) => {
      const all = col(name)
      if (data == null) delete all[id]
      else all[id] = data
      persistSoon(name)
      queue(name, id, data)
      fireCol(name)
      return Promise.resolve()
    }
    return {
      set: (data) => put(data),
      update: (patch) => put({ ...(col(name)[id] || {}), ...patch }),
      delete: () => put(null),
      get: () => { const data = col(name)[id]; return Promise.resolve({ exists: !!data, id, data: () => data }) },
    }
  }
  q.add = (data) => {
    const id = 'local_' + Date.now().toString(36) + '_' + (++addCount) + Math.random().toString(36).slice(2, 7)
    return q.doc(id).set(data).then(() => ({ id }))
  }
  return q
}

function doc(path) {
  return {
    set(data) {
      writeDoc(path, data)
      queue(DOCS, path, data)
      fireDoc(path)
      return Promise.resolve()
    },
    onSnapshot(onNext, onError) {
      ;(docSubs[path] ||= new Set()).add(onNext)
      try { const data = readDoc(path); onNext({ exists: !!data, data: () => data }) } catch (e) { onError?.(e) }
      return () => docSubs[path].delete(onNext)
    },
  }
}

export const db = {
  collection,
  doc,
  _synced: true,
  _status: () => ({ ...status, pending: outbox.size }),
  _onStatus(f) { statusSubs.add(f); return () => statusSubs.delete(f) },
  _syncNow: () => sync(),
}

// ── Sync ──────────────────────────────────────────────────
const isNetworkError = (e) => /fetch|network|load failed|timed? ?out|offline|ECONN|abort/i.test(String(e?.message || e))

let soonTimer = null
function syncSoon() { clearTimeout(soonTimer); soonTimer = setTimeout(() => sync(), 400) }

let running = null
export function sync() {
  if (!running) running = runSync().finally(() => { running = null })
  return running
}

async function runSync() {
  if (!supabase) return
  if (typeof navigator !== 'undefined' && !navigator.onLine) { setStatus({ online: false }); return }
  const { data } = await supabase.auth.getSession()
  if (!data?.session) return
  setStatus({ syncing: true })
  try {
    const firstTime = !ls.get(P + 'uploaded')
    // Before the first sync on this device, note what this browser already had.
    const localKeys = firstTime ? localItems() : null
    await push()
    const serverKeys = await pull(firstTime)
    if (firstTime) {
      // Anything this browser had that the database doesn't: send it up.
      for (const [c, i, value] of localKeys) {
        if (!serverKeys.has(c + '\u0001' + i) && !outbox.has(c + '\u0001' + i)) {
          outbox.set(c + '\u0001' + i, { k: c + '\u0001' + i, c, i, data: value, deleted: false, rev: ++rev + '-' + Date.now() })
        }
      }
      persist()
      await push()
      ls.set(P + 'uploaded', new Date().toISOString())
    }
    const now = new Date().toISOString()
    ls.set(P + 'lastSync', now)
    setStatus({ online: true, syncing: false, error: '', lastSync: now })
  } catch (e) {
    if (isNetworkError(e)) setStatus({ online: false, syncing: false, error: '' })
    else setStatus({ syncing: false, error: 'Sync problem: ' + (e.message || e) })
  }
}

function localItems() {
  const out = []
  for (const key of ls.keys()) {
    if (key.startsWith(P + 'col.')) {
      const name = key.slice((P + 'col.').length)
      for (const [id, value] of Object.entries(col(name))) out.push([name, id, value])
    } else if (key.startsWith(P + 'doc.')) {
      const path = key.slice((P + 'doc.').length)
      const value = readDoc(path)
      if (value != null) out.push([DOCS, path, value])
    }
  }
  return out
}

async function push() {
  const jobs = [...outbox.values()]
  const BATCH = 500
  for (let n = 0; n < jobs.length; n += BATCH) {
    const batch = jobs.slice(n, n + BATCH)
    const rows = batch.map((j) => ({ collection: j.c, id: j.i, data: j.deleted ? null : j.data, deleted: !!j.deleted }))
    const { error } = await supabase.from(TABLE).upsert(rows, { onConflict: 'collection,id' })
    if (error) throw new Error(error.message)
    for (const j of batch) if (outbox.get(j.k)?.rev === j.rev) outbox.delete(j.k)
    persistSoon()
    setStatus({})
  }
}

// Brings down everything changed since the last pull (everything, the first
// time). Returns the keys seen, for the first-time upload.
async function pull(fromStart) {
  const since = (!fromStart && ls.get(P + 'pulled')) || '1970-01-01T00:00:00Z'
  const seen = new Set()
  const PAGE = 1000
  let newest = since
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from(TABLE).select('collection,id,data,deleted,updated_at')
      .gte('updated_at', since).order('updated_at').order('collection').order('id').range(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    const touchedCols = new Set()
    const touchedDocs = new Set()
    for (const row of data) {
      const k = row.collection + '\u0001' + row.id
      seen.add(k)
      if (Date.parse(row.updated_at) > Date.parse(newest)) newest = row.updated_at
      if (outbox.has(k)) continue // this device's change wins until it is sent
      const value = row.deleted ? null : row.data
      if (row.collection === DOCS) {
        if (JSON.stringify(readDoc(row.id)) !== JSON.stringify(value)) { writeDoc(row.id, value); touchedDocs.add(row.id) }
      } else {
        const all = col(row.collection)
        if (JSON.stringify(all[row.id] ?? null) !== JSON.stringify(value)) {
          if (value == null) delete all[row.id]
          else all[row.id] = value
          touchedCols.add(row.collection)
        }
      }
    }
    touchedCols.forEach((c) => { persistSoon(c); fireCol(c) })
    touchedDocs.forEach(fireDoc)
    if (data.length < PAGE) break
  }
  ls.set(P + 'pulled', newest)
  return seen
}

// Starts syncing in the background once someone is signed in.
let started = false
export function initPriceBook() {
  if (typeof window === 'undefined') return
  window.tiberPriceBookDb = db
  if (started) { sync(); return }
  started = true
  window.addEventListener('online', () => { setStatus({ online: true }); sync() })
  window.addEventListener('offline', () => setStatus({ online: false }))
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync() })
  setInterval(() => { if (document.visibilityState === 'visible') sync() }, 30000)
  sync()
}
