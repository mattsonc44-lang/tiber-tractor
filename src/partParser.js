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

function extractPrice(text) {
  const patterns = [
    // "... at $24.50 each", "for 24.50", "price 24", "$24.50"
    /\s*(?:\b(?:at|for|price|priced at|cost|costs)\b\s*)?\$\s?(\d[\d,]*(?:\.\d{1,2})?)\s*(?:dollars?)?\s*(?:each|apiece|a piece)?\s*$/i,
    /\s*\b(?:at|price|priced at|cost|costs)\b\s*(\d[\d,]*(?:\.\d{1,2})?)\s*(?:dollars?)?\s*(?:each|apiece|a piece)?\s*$/i,
    /\s*\b(?:at|for|price|priced at)\b\s*(\d[\d,]*)\s*dollars?\s*(?:and\s*)?(\d{1,2})\s*cents?\s*(?:each|apiece)?\s*$/i,
    /\s*(?:\b(?:at|for|price|priced at)\b\s*)?(\d[\d,]*(?:\.\d{1,2})?)\s*dollars?\s*(?:and\s*(\d{1,2})\s*cents?)?\s*(?:each|apiece)?\s*$/i,
  ]
  for (const re of patterns) {
    const m = text.match(re)
    if (m) {
      let price = Number(m[1].replace(/,/g, ''))
      if (m[2]) price += Number(m[2]) / 100
      return { price, rest: text.slice(0, m.index).trim() }
    }
  }
  return { price: null, rest: text }
}

const isPartToken = (t) =>
  /\d/.test(t) || /^[a-z]{1,2}$/i.test(t) || t.toLowerCase() in DIGIT_WORDS || /^[-./]$/.test(t)

// The word that starts a new parts line when several parts are spoken in a
// row: "quantity" (also "qty" / "Q T Y").
const LINE_WORD = /\b(?:quantity|quantities|qty|q\.? ?t\.? ?y)\b\.?:?/i

// Splits running speech into finished parts lines. Everything up to the
// last "quantity" is complete; what follows it may still be being spoken,
// so it comes back as `rest`.
export function splitSpokenParts(text) {
  const pieces = String(text || '').split(new RegExp(LINE_WORD.source, 'ig'))
  const rest = pieces.pop() || ''
  return { complete: pieces.map((p) => p.trim()).filter(Boolean), rest }
}

export function parsePartSpeech(raw) {
  let text = String(raw || '').trim().replace(/\s+/g, ' ')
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
