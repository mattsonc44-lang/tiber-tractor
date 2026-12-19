// Adds dictated speech to the Work Done text.
//   "new line" / "next line"            → the next words start a new line
//   "skip a line" / "new paragraph"     → leave a blank line, then continue
// Each line starts with a capital letter and ends with a period.

const BREAK = /(\bnew\s?paragraph\b\.?|\bskip\s(?:a\s)?line\b\.?|\bnew\s?line\b\.?|\bnext\s?line\b\.?|\n+)/i

const endSentence = (t) => (/[.!?:]$/.test(t) || !t ? t : t + '.')

// A dictation session starts with startWork(currentText); each finished
// piece of speech goes through addWork; endWork closes the last line.
export function startWork(text) {
  return { pending: text.trim() ? '\n' : '', lineStart: true }
}

export function addWork(text, chunk, st) {
  let out = text
  const s = { ...st }
  // split() with a capture group puts the breaks at the odd positions.
  String(chunk).split(BREAK).forEach((piece, i) => {
    if (!piece) return
    if (i % 2 === 1) {
      // A spoken break.
      const blank = /paragraph|skip/i.test(piece) || /\n\n/.test(piece)
      if (!s.lineStart) { out = endSentence(out.replace(/\s+$/, '')); s.lineStart = true; s.pending = '' }
      const want = blank ? '\n\n' : '\n'
      if (want.length > s.pending.length) s.pending = want
      return
    }
    const words = piece.replace(/^[\s,.;:]+/, '').replace(/\s+/g, ' ').trim()
    if (!words) return
    if (s.lineStart) {
      out = out.replace(/\s+$/, '')
      out += out ? (s.pending || '\n') : ''
      out += words[0].toUpperCase() + words.slice(1)
      s.lineStart = false
      s.pending = ''
    } else {
      out = out.replace(/\s+$/, '') + ' ' + words
    }
  })
  return { text: out, st: s }
}

export function endWork(text, st) {
  return st.lineStart ? text : endSentence(text.replace(/\s+$/, ''))
}
