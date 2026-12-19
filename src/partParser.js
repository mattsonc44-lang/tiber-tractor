// Turns a spoken phrase into a parts line, e.g.
//   "2 part number AR 12345 hydraulic filter at 24.50"
//   → { qty: 2, part_no: 'AR12345', description: 'hydraulic filter', price: 24.5 }
// Anything it can't place ends up in the description, so nothing is lost.

const SMALL = {
  zero: 0, one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
}
const DIGIT_WORDS = { zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' }

function leadingQty(tokens) {
  // "2", "two", "qty 2", "quantity two"
  let i = 0
  if (/^(qty|quantity)$/i.test(tokens[0] || '')) i = 1
  const t = (tokens[i] || '').toLowerCase()
  if (/^\d+(\.\d+)?$/.test(t)) return { qty: Number(t), used: i + 1 }
  if (t in SMALL && !['zero'].includes(t) && tokens.length > i + 1) {
    return { qty: SMALL[t], used: i + 1 }
  }
  return { qty: null, used: 0 }
}

// "twenty four fifty" → "24 50", "eighteen ninety nine" → "18 99",
// "one hundred twenty" → "120". Used only on the words after the price
// keyword, so descriptions like "four wheel drive" are left alone.
const TEENS_TENS = { ...SMALL }
delete TEENS_TENS.a; delete TEENS_TENS.an
function wordsToNumbers(text) {
  const out = []
  let cur = null
  const push = () => { if (cur !== null) { out.push(String(cur)); cur = null } }
  for (const raw of text.split(' ')) {
    const w = raw.toLowerCase().replace(/-/g, ' ')
    if (w.includes(' ')) { // "twenty-four"
      const [x, y] = w.split(' ')
      if (x in TEENS_TENS && y in TEENS_TENS) { push(); cur = TEENS_TENS[x] + TEENS_TENS[y]; continue }
    }
    if (w === 'hundred' && cur !== null) { cur *= 100; continue }
    if (w === 'thousand' && cur !== null) { cur *= 1000; continue }
    if (w in TEENS_TENS) {
      const n = TEENS_TENS[w]
      // "twenty" + "four" joins; "twenty four" + "fifty" starts a new number.
      if (cur !== null && n < 10 && cur % 10 === 0 && cur % 100 !== 0 && cur >= 20) { cur += n; continue }
      if (cur !== null && cur >= 100 && cur % 100 === 0 && n < 100) { cur += n; continue }
      push(); cur = n; continue
    }
    if (w === 'and' && cur !== null && cur >= 100) continue
    push(); out.push(raw)
  }
  push()
  return out.join(' ')
}

// Reads a price from the words after "at" / "for" / "price" etc.
// Accepts: "$24.50", "24.50", "24:50", "24 50", "24 point 50",
// "24 dollars 50 cents", "24 dollars", "24", plus "each" / "apiece".
function readMoney(tail) {
  let t = wordsToNumbers(tail.trim())
    .replace(/\b(?:each|apiece|a piece|per|ea)\b\.?/gi, ' ')
    .replace(/\$/g, ' ').replace(/\s+/g, ' ').trim()
  let m
  if ((m = t.match(/^(\d[\d,]*)\s*dollars?\s*(?:and\s*)?(\d{1,2})\s*cents?$/i))) return Number(m[1].replace(/,/g, '')) + Number(m[2]) / 100
  if ((m = t.match(/^(\d[\d,]*)\s*(?:\.|:|point)\s*(\d{1,2})\s*(?:dollars?)?$/i))) return Number(m[1].replace(/,/g, '')) + Number(m[2].padEnd(2, '0')) / 100
  if ((m = t.match(/^(\d[\d,]*)\s+(\d{2})$/))) return Number(m[1].replace(/,/g, '')) + Number(m[2]) / 100
  if ((m = t.match(/^(\d[\d,]*(?:\.\d{1,2})?)\s*(?:dollars?|bucks?)?$/i))) return Number(m[1].replace(/,/g, ''))
  if ((m = t.match(/^(\d+)\s*cents?$/i))) return Number(m[1]) / 100
  return null
}

const PRICE_WORD = /(?:^|\s)(?:at|for|price|priced at|priced|cost|costs|add|@)(?=\s|\$|\d)/gi

function extractPrice(text) {
  // Use the last price word that is followed by something that reads as money.
  const hits = [...text.matchAll(PRICE_WORD)].reverse()
  for (const h of hits) {
    const price = readMoney(text.slice(h.index + h[0].length))
    if (price !== null) return { price, rest: text.slice(0, h.index).trim() }
  }
  // No price word: a "$" amount, a "dollars" amount or a number with cents
  // at the very end still counts ("oil filter $18.99", "belt 32 dollars").
  const m = text.match(/\s(\$\s?\d[\d,]*(?:[.:]\d{1,2})?|\d[\d,]*[.:]\d{2}|\d[\d,]*(?:\.\d{1,2})?\s*dollars?(?:\s*(?:and\s*)?\d{1,2}\s*cents?)?)(?:\s*(?:each|apiece|a piece|ea))?$/i)
  if (m) {
    const price = readMoney(m[1])
    if (price !== null) return { price, rest: text.slice(0, m.index).trim() }
  }
  return { price: null, rest: text }
}

const isPartToken = (t) =>
  /\d/.test(t) || /^[a-z]{1,2}$/i.test(t) || t.toLowerCase() in DIGIT_WORDS || /^[-./]$/.test(t)

// What starts a new parts line when several parts are spoken in a row:
// "new line" (or "next line" / "next part", or a line break the phone
// typed), and also the word "quantity" / "qty".
const LINE_WORD = /\bnew\s?line\b\.?|\bnext\s(?:line|part|item)\b\.?|\n+|\b(?:quantity|quantities|qty|q\.? ?t\.? ?y)\b\.?:?/i

// Splits running speech into finished parts lines. Everything up to the
// last line word is complete; what follows it may still be being spoken,
// so it comes back as `rest`.
export function splitSpokenParts(text) {
  const pieces = String(text || '').split(new RegExp(LINE_WORD.source, 'ig'))
  const rest = pieces.pop() || ''
  return { complete: pieces.map((p) => p.trim()).filter(Boolean), rest }
}

export function parsePartSpeech(raw) {
  let text = String(raw || '').trim().replace(/\s+/g, ' ')
    .replace(/(\d):(\d{2})\b/g, '$1.$2')
    .replace(/(?<!\d),|,(?!\d{3}\b)/g, ' ').replace(/[:;]/g, ' ').replace(/\s+/g, ' ')
    .replace(/^[\s.-]+/, '').replace(/[\s!?]+$/, '').replace(/\.$/, '').trim()
  if (!text) return null

  const { price, rest } = extractPrice(text)
  text = rest

  let tokens = text.split(' ')
  const { qty, used } = leadingQty(tokens)
  tokens = tokens.slice(used)
  if (/^(of|x|times)$/i.test(tokens[0] || '')) tokens = tokens.slice(1)

  let part_no = ''
  const joined = tokens.join(' ')
  const pm = joined.match(/\b(?:part\s*(?:number|no\.?|num|#)|part#|p\/n|pn)\s*/i)
  let description = joined
  if (pm) {
    const before = joined.slice(0, pm.index).trim()
    const after = joined.slice(pm.index + pm[0].length).trim().split(' ').filter(Boolean)
    const pn = []
    while (after.length && isPartToken(after[0])) {
      const t = after.shift()
      pn.push(DIGIT_WORDS[t.toLowerCase()] ?? t)
    }
    part_no = pn.join('').toUpperCase()
    let desc = after.join(' ').replace(/^(?:description|desc|is|is a|for|for a|for an)\s+/i, '')
    description = [before, desc].filter(Boolean).join(' ')
  }

  description = description.replace(/^(?:of\s+)/i, '').trim()
  if (description) description = description[0].toUpperCase() + description.slice(1)

  return {
    qty: qty ?? 1,
    part_no,
    description,
    price: price ?? '',
  }
}
