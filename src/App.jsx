import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, isConfigured } from './supabase.js'
import * as store from './store.js'
import { initPriceBook, pendingCount as priceBookPending } from './pricebook.js'
import WorkOrderForm from './WorkOrderForm.jsx'
import SearchView from './SearchView.jsx'
import JobsView from './JobsView.jsx'
import JobsSidebar from './JobsSidebar.jsx'
import CustomersView from './CustomersView.jsx'

function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true); setErr('')
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error) setErr(error.message === 'Invalid login credentials' ? 'Email or password is not right.' : error.message)
    setBusy(false)
  }

  return (
    <div className="login-wrap">
      <form className="login" onSubmit={submit}>
        <div className="brand-mark">TT</div>
        <div>
          <h1>Tiber Tractor Co.</h1>
          <div className="muted small">Service work orders — sign in</div>
        </div>
        {err && <div className="alert error">{err}</div>}
        <label className="field">Email
          <input className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label className="field">Password
          <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        <button className="btn primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div>
  )
}

function NotConfigured() {
  return (
    <div className="login-wrap">
      <div className="login">
        <h1>Almost ready</h1>
        <p className="muted">
          Open <b>public/config.js</b> and fill in the Supabase project URL and
          anon key, then rebuild. The README has the steps.
        </p>
      </div>
    </div>
  )
}

// Header badge: Synced / Syncing / Offline / "3 waiting to sync".
function SyncBadge() {
  store.useStore()
  const st = store.status
  const n = store.pendingCount()
  if (!st.ready) return null
  let text, tone
  if (st.syncing) { text = 'Syncing…'; tone = 'busy' }
  else if (!st.online) { text = n ? `Offline · ${n} waiting to sync` : 'Offline · working on this device'; tone = 'off' }
  else if (st.error) { text = n ? `${n} waiting to sync` : 'Sync problem'; tone = 'err' }
  else if (n) { text = `${n} waiting to sync`; tone = 'busy' }
  else { text = 'Synced'; tone = 'ok' }
  const title = (st.error ? st.error + '\n' : '') +
    (st.lastSync ? 'Last synced ' + new Date(st.lastSync).toLocaleString() : 'Not synced yet') + '. Tap to sync now.'
  return (
    <button className={`sync-badge ${tone}`} onClick={() => store.sync()} title={title}>
      <span className="dot" />{text}
    </button>
  )
}

function Notices() {
  store.useStore()
  return store.status.notices.map((t, i) => (
    <div key={i} className="alert warn row no-print" style={{ marginBottom: 12, justifyContent: 'space-between' }}>
      <span>{t}</span>
      <button className="btn sm" onClick={() => store.dismissNotice(i)}>OK</button>
    </div>
  ))
}

const LAST_USER = 'tiber_last_user'

export default function App() {
  const [session, setSession] = useState(undefined)
  // A link to /#pricebook (or the old price book address) opens the Price Book tab.
  const [tab, setTab] = useState(() => (location.hash === '#pricebook' ? 'prices' : 'new'))
  // The price book is its own page, shown inside this tab. It loads the first
  // time the tab is opened and then stays loaded, so nothing typed is lost.
  const [priceBookOpened, setPriceBookOpened] = useState(() => location.hash === '#pricebook')
  const [headerH, setHeaderH] = useState(0)
  const headerObs = useRef(null)
  const headerRef = useCallback((el) => {
    headerObs.current?.disconnect()
    headerObs.current = null
    if (!el) return
    headerObs.current = new ResizeObserver(() => setHeaderH(el.offsetHeight))
    headerObs.current.observe(el)
  }, [])
  // Which work order is open in the editor (null = new) and a key to reset it.
  const editorDirty = useRef(false)
  const [editing, setEditing] = useState({ id: null, key: 0 })

  // With no internet the sign-in can't be checked, so the last person who
  // signed in on this device keeps working offline; sync waits for a real
  // sign-in once the connection is back.
  const offlineSession = () => {
    const email = localStorage.getItem(LAST_USER)
    return email && !navigator.onLine ? { user: { email }, offline: true } : null
  }
  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(
      ({ data }) => setSession(data.session || offlineSession()),
      () => setSession(offlineSession()),
    )
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s || offlineSession()))
    const back = () => supabase.auth.getSession().then(({ data }) => { if (data.session) setSession(data.session) })
    window.addEventListener('online', back)
    return () => { sub.subscription.unsubscribe(); window.removeEventListener('online', back) }
  }, [])
  useEffect(() => {
    if (!session) return
    if (session.user?.email) localStorage.setItem(LAST_USER, session.user.email)
    store.initStore()
    initPriceBook()
  }, [session])
  store.useStore()

  if (!isConfigured) return <NotConfigured />
  if (session === undefined) return null
  if (!session) return <Login />
  if (!store.status.ready) return <div className="empty">Loading…</div>

  const signOut = () => {
    const n = store.pendingCount() + priceBookPending()
    if (n && !confirm(`${n} change${n === 1 ? ' has' : 's have'} not synced yet. They stay saved on this device and sync after the next sign-in. Sign out anyway?`)) return
    localStorage.removeItem(LAST_USER)
    supabase.auth.signOut()
  }

  // Unsaved typing in the editor is never thrown away without asking.
  const leaveEditor = () => !editorDirty.current ||
    confirm('The work order you are editing has unsaved changes. Discard them?')
  const openWorkOrder = (id) => {
    if (id === editing.id) { setTab('new'); return }
    if (!leaveEditor()) return
    editorDirty.current = false
    setEditing({ id, key: Date.now() }); setTab('new')
  }
  const newWorkOrder = () => { setEditing({ id: null, key: Date.now() }); setTab('new') }

  return (
    <>
      <header className="topbar no-print" ref={headerRef}>
        <div className="topbar-inner">
          <div className="brand-row">
            <div className="brand">
              <div className="brand-mark">TT</div>
              <div>
                <div className="brand-name">Tiber Tractor Co.</div>
                <div className="brand-sub">Service Work Orders</div>
              </div>
            </div>
            <div className="user-chip">
              <SyncBadge />
              <span className="hide-sm">{session.user.email}</span>
              <button onClick={signOut}>Sign out</button>
            </div>
          </div>
          <nav className="tabs">
            <button className={`tab ${tab === 'new' ? 'active' : ''}`} onClick={() => (tab === 'new' ? null : setTab('new'))}>
              {editing.id ? 'Work Order' : 'New Work Order'}
            </button>
            <button className={`tab ${tab === 'jobs' ? 'active' : ''}`} onClick={() => setTab('jobs')}>Open Jobs</button>
            <button className={`tab ${tab === 'search' ? 'active' : ''}`} onClick={() => setTab('search')}>Search Records</button>
            <button className={`tab ${tab === 'customers' ? 'active' : ''}`} onClick={() => setTab('customers')}>Customers</button>
            <button className={`tab ${tab === 'prices' ? 'active' : ''}`} onClick={() => { setPriceBookOpened(true); setTab('prices') }}>Price Book</button>
          </nav>
        </div>
      </header>
      {priceBookOpened && (
        <iframe
          className="pricebook-frame screen-only"
          src="/tiber-pricebook.html"
          title="Price Book"
          style={{ display: tab === 'prices' ? 'block' : 'none', height: `calc(100dvh - ${headerH}px)` }}
        />
      )}
      <div className={`app-body ${tab !== 'prices' ? 'with-side' : ''}`} style={{ '--header-h': headerH + 'px' }}>
      {tab !== 'prices' && (
        <JobsSidebar
          activeId={tab === 'new' ? editing.id : null}
          onOpen={openWorkOrder}
          onNew={() => { if (!editing.id && tab === 'new') return; if (leaveEditor()) { editorDirty.current = false; newWorkOrder() } }}
          onBoard={() => setTab('jobs')}
        />
      )}
      <main style={{ display: tab === 'prices' ? 'none' : undefined }}>
        <Notices />
        {/* The editor stays mounted while other tabs are open, so switching
            tabs never loses what was typed. */}
        <div style={{ display: tab === 'new' ? 'block' : 'none' }}>
          <WorkOrderForm
            key={editing.key}
            id={editing.id}
            active={tab === 'new'}
            notice={editing.notice}
            onNew={newWorkOrder}
            onOpen={openWorkOrder}
            onSaved={(saved) => { setEditing({ id: null, key: Date.now(), notice: saved }); window.scrollTo(0, 0) }}
            onDirty={(d) => { editorDirty.current = d }}
          />
        </div>
        {tab === 'jobs' && <JobsView onOpen={openWorkOrder} />}
        {tab === 'search' && <SearchView onOpen={openWorkOrder} />}
        {tab === 'customers' && <CustomersView onOpen={openWorkOrder} />}
      </main>
      </div>
    </>
  )
}
