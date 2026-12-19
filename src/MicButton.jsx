import { MicIcon, StopIcon } from './icons.jsx'

export default function MicButton({ dict, label = 'Speak', small }) {
  return (
    <button
      type="button"
      className={`btn mic ${dict.listening ? 'live' : ''} ${small ? 'sm' : ''}`}
      onClick={() => (dict.listening ? dict.stop() : dict.start())}
      title={dict.listening ? 'Stop listening' : label}
    >
      {dict.listening ? <StopIcon /> : <MicIcon />}
      {dict.listening ? 'Listening… tap to stop' : label}
    </button>
  )
}
