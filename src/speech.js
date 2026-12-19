import { useEffect, useRef, useState } from 'react'

const Recognition =
  typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)

export const speechSupported = !!Recognition

const isIOS = typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
// On iPhone only Safari is allowed to listen. Chrome, Firefox, Edge and the
// built-in browsers of apps like Messages, Gmail or Facebook always refuse.
const iosOtherBrowser = isIOS && typeof navigator !== 'undefined' &&
  /CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|FBAN|FBAV|Instagram|Line\/|Twitter|LinkedInApp|Snapchat/.test(navigator.userAgent)
const isHomeScreenApp = typeof window !== 'undefined' &&
  (window.navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches)

// Once a phone refuses the speech service, remember it on this device so the
// mic buttons go straight to the keyboard-microphone way of entering.
const BLOCK_KEY = 'tiber_voice_blocked'
export const voiceBlocked = () => { try { return localStorage.getItem(BLOCK_KEY) === '1' } catch { return false } }
const setVoiceBlocked = (on) => { try { on ? localStorage.setItem(BLOCK_KEY, '1') : localStorage.removeItem(BLOCK_KEY) } catch { /* private mode */ } }

const KEYBOARD_TIP = 'Or use the keyboard’s microphone key instead (it works everywhere).'

// Plain-English reasons for the errors browsers report, with the raw code
// at the end so a screenshot says exactly what the phone answered.
function explain(code) {
  return explainText(code) + ' [' + code + ']'
}
function explainText(code) {
  if ((code === 'not-allowed' || code === 'service-not-allowed') && iosOtherBrowser)
    return 'On iPhone, voice entry only works in Safari, and this page is open in another browser or app. Open it in Safari. ' + KEYBOARD_TIP
  if (code === 'not-allowed') {
    if (isIOS && isHomeScreenApp) return 'iPhone blocked voice entry in the home-screen app. Open the site in Safari instead, and allow the microphone when asked. ' + KEYBOARD_TIP
    if (isIOS) return 'iPhone blocked the microphone for this site. In Safari, tap the aA (or page menu) button in the address bar → Website Settings → Microphone → Allow. Also check Settings → Apps → Safari → Microphone is Ask or Allow. Then reload the page. ' + KEYBOARD_TIP
    return 'The microphone is blocked for this site. Allow it in the browser’s site settings, then reload the page. ' + KEYBOARD_TIP
  }
  if (code === 'service-not-allowed') {
    if (isIOS && isHomeScreenApp) return 'iPhone doesn’t allow voice entry in the home-screen app. Open the site in Safari instead. ' + KEYBOARD_TIP
    if (isIOS) return 'This iPhone won’t let Safari listen. The mic buttons will use the keyboard’s microphone instead from now on. (If you change a setting later, use “Try phone voice again”.) Things that can cause this: Siri turned off in Settings → Siri, or Siri limited in Settings → Screen Time → Content & Privacy Restrictions.'
    return 'The microphone is allowed, but this browser’s speech service is turned off or not available. Try Chrome. ' + KEYBOARD_TIP
  }
  if (code === 'audio-capture') return 'No microphone was found, or another app is using it. Close other apps using the microphone and try again.'
  if (code === 'network') return 'Voice entry needs an internet connection on this device. ' + KEYBOARD_TIP
  if (code === 'language-not-supported') return 'Voice entry does not support English (US) on this device.'
  return 'Voice entry stopped. Tap the microphone to try again.'
}

// One dictation session at a time. onFinal(text) gets the finished phrase;
// `interim` shows what is being heard while the user talks.
// Options: continuous (keep listening across pauses until stopped) and
// onChunk(text), called with each finished piece as it arrives.
export function useDictation(onFinal, { continuous = false, onChunk, onBlocked } = {}) {
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const [error, setError] = useState('')
  const recRef = useRef(null)
  const sessionRef = useRef(null)
  const cbRef = useRef(onFinal)
  cbRef.current = onFinal
  const chunkRef = useRef(onChunk)
  chunkRef.current = onChunk
  const blockedRef = useRef(onBlocked)
  blockedRef.current = onBlocked
  const [blocked, setBlocked] = useState(voiceBlocked)

  useEffect(() => () => { try { recRef.current?.abort() } catch { /* already gone */ } }, [])

  const start = () => {
    if (voiceBlocked() && blockedRef.current) {
      setError('')
      blockedRef.current()
      return
    }
    if (!Recognition) {
      setError('Voice entry is not available in this browser. Use Chrome, Edge or Safari, or the microphone key on your phone keyboard.')
      return
    }
    try { recRef.current?.abort() } catch { /* already gone */ }

    const rec = new Recognition()
    rec.lang = 'en-US'
    rec.interimResults = true
    rec.continuous = continuous
    rec.maxAlternatives = 1

    // Ends the session exactly once, whichever comes first: the browser's
    // own end signal, an error, or the stop button. Some phones never send
    // the end signal after an error, which used to leave the button stuck.
    const session = { finalText: '', done: false }
    const finish = () => {
      if (session.done) return
      session.done = true
      if (sessionRef.current === session) {
        setListening(false)
        setInterim('')
      }
      const t = session.finalText.trim()
      if (t) cbRef.current(t)
    }
    session.finish = finish

    rec.onresult = (e) => {
      if (session.done) return
      let live = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]
        if (r.isFinal) {
          session.finalText += ' ' + r[0].transcript
          chunkRef.current?.(r[0].transcript)
        } else live += r[0].transcript
      }
      setInterim(live)
    }
    rec.onerror = (e) => {
      if (e.error === 'aborted' || e.error === 'no-speech') return
      if (e.error === 'service-not-allowed' && isIOS && !iosOtherBrowser) { setVoiceBlocked(true); setBlocked(true) }
      setError(explain(e.error))
      try { rec.abort() } catch { /* already gone */ }
      finish()
    }
    rec.onend = finish

    setError('')
    setListening(true)
    recRef.current = rec
    sessionRef.current = session
    try {
      rec.start()
    } catch (err) {
      setError(explain(err?.name === 'NotAllowedError' ? 'not-allowed' : (err?.message || 'could not start')))
      finish()
    }
  }

  // Always ends listening right away, even if the phone never answers.
  const stop = () => {
    const rec = recRef.current
    const session = sessionRef.current
    try { rec?.stop() } catch { /* already gone */ }
    setListening(false)
    setInterim('')
    // Give the phone a moment to hand over the last words, then close up.
    setTimeout(() => {
      if (session && !session.done) {
        try { rec?.abort() } catch { /* already gone */ }
        session.finish()
      }
    }, 1200)
  }

  // Forget the refusal and try the phone's own voice entry again.
  const retry = () => { setVoiceBlocked(false); setBlocked(false); start() }

  return { listening, interim, error, blocked, start, stop, retry, clearError: () => setError('') }
}
