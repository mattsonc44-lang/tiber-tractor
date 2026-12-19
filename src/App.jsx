import { useEffect, useState } from 'react'
import { supabase, isConfigured } from './supabase.js'
import WorkOrderForm from './WorkOrderForm.jsx'
import SearchView from './SearchView.jsx'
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

export default function App() {
  const [session, setSession] = useState(undefined)
  const [tab, setTab] = useState('new')
  // Which work order is open in the editor (null = new) and a key to reset it.
  const [editing, setEditing] = useState({ id: null, key: 0 })

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  if (!isConfigured) return <NotConfigured />
  if (session === undefined) return null
  if (!session) return <Login />

  const openWorkOrder = (id) => { setEditing({ id, key: Date.now() }); setTab('new') }
  const newWorkOrder = () => { setEditing({ id: null, key: Date.now() }); setTab('new') }

  return (
    <>
      <header className="topbar no-print">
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
              <span className="hide-sm">{session.user.email}</span>
              <button onClick={() => supabase.auth.signOut()}>Sign out</button>
            </div>
          </div>
          <nav className="tabs">
            <button className={`tab ${tab === 'new' ? 'active' : ''}`} onClick={() => (tab === 'new' ? null : setTab('new'))}>
              {editing.id ? 'Work Order' : 'New Work Order'}
            </button>
            <button className={`tab ${tab === 'search' ? 'active' : ''}`} onClick={() => setTab('search')}>Search Records</button>
            <button className={`tab ${tab === 'customers' ? 'active' : ''}`} onClick={() => setTab('customers')}>Customers</button>
            <a className="tab" href="/tiber-pricebook.html" target="_blank" rel="noopener">Price Book</a>
          </nav>
        </div>
      </header>
      <main>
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
          />
        </div>
        {tab === 'search' && <SearchView onOpen={openWorkOrder} />}
        {tab === 'customers' && <CustomersView onOpen={openWorkOrder} />}
      </main>
    </>
  )
}
