import React from 'react'
import ReactDOM from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App.jsx'
import './styles.css'

// A new version waits for the user to click Update, so a deploy never
// reloads the page while a work order is half typed.
const updateSW = registerSW({
  onNeedRefresh() {
    if (document.getElementById('update-banner')) return
    const bar = document.createElement('div')
    bar.id = 'update-banner'
    bar.className = 'no-print'
    bar.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9999;display:flex;gap:12px;align-items:center;background:#2e2a6b;color:#fff;padding:10px 14px;border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,.25);font:14px system-ui,sans-serif'
    bar.innerHTML = '<span>A new version is ready. Save your work, then update.</span>'
    const b = document.createElement('button')
    b.textContent = 'Update'
    b.style.cssText = 'background:#fff;color:#2e2a6b;border:0;border-radius:5px;padding:6px 12px;font-weight:700;cursor:pointer'
    b.onclick = () => updateSW(true)
    bar.appendChild(b)
    document.body.appendChild(bar)
  },
})

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode><App /></React.StrictMode>
)
