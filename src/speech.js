import { useEffect, useRef, useState } from 'react'

const Recognition =
  typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)

export const speechSupported = !!Recognition

// One dictation session at a time. onFinal(text) gets the finished phrase;
// `interim` shows what is being heard while the user talks.
// Options: continuous (keep listening across pauses until stopped) and
// onChunk(text), called with each finished piece as it arrives.
export function useDictation(onFinal, { continuous = false, onChunk } = {}) {
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const [error, setError] = useState('')
  const recRef = useRef(null)
  const cbRef = useRef(onFinal)
  cbRef.current = onFinal
  const chunkRef = useRef(onChunk)
  chunkRef.current = onChunk

  useEffect(() => () => recRef.current?.abort(), [])

  const start = () => {
    if (!Recognition) {
      setError('Voice entry is not available in this browser. Use Chrome, Edge or Safari, or the microphone key on your phone keyboard.')
      return
    }
    recRef.current?.abort()
    const rec = new Recognition()
    rec.lang = 'en-US'
    rec.interimResults = true
    rec.continuous = continuous
    rec.maxAlternatives = 1
    let finalText = ''
    rec.onresult = (e) => {
      let live = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]
        if (r.isFinal) {
          finalText += ' ' + r[0].transcript
          chunkRef.current?.(r[0].transcript)
        }
        else live += r[0].transcript
      }
      setInterim(live)
    }
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed')
        setError('Microphone permission was denied. Allow the microphone for this site and try again.')
      else if (e.error === 'network')
        setError('Voice entry needs an internet connection on this device. Type instead, or use the microphone key on your phone keyboard.')
      else if (e.error !== 'aborted' && e.error !== 'no-speech')
        setError('Voice entry stopped: ' + e.error)
    }
    rec.onend = () => {
      setListening(false)
      setInterim('')
      const t = finalText.trim()
      if (t) cbRef.current(t)
    }
    setError('')
    setListening(true)
    recRef.current = rec
    rec.start()
  }

  const stop = () => recRef.current?.stop()

  return { listening, interim, error, start, stop, clearError: () => setError('') }
}
