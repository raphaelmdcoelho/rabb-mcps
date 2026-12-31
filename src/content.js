// Turns a canvas page (the JSON EShelf stores) into text an agent can read.
const ARROWS = { end: '->', start: '<-', both: '<->', none: '--' }

export function pageText(page = {}) {
  const { texts = [], nodes = [], shapes = [], stickers = [], links = [], strokes = [], paths = [] } = page
  const lines = []
  const names = new Map() // item id -> how a link refers to it
  // `nodes` are mind-map boxes from older pages that were not saved again since.
  for (const [kind, list] of [['text', [...texts, ...nodes]], ['shape', shapes], ['sticker', stickers]]) {
    for (const it of list) {
      const text = it.src ? '[image]' : (it.text ?? '').trim()
      names.set(it.id, text ? JSON.stringify(text.split('\n')[0].slice(0, 60)) : `[${it.kind ?? kind}]`)
      if (text) lines.push(kind === 'text' ? text : `[${kind}] ${text}`)
    }
  }
  const joined = links.filter((l) => names.has(l.from) && names.has(l.to))
  if (joined.length) lines.push('Links:', ...joined.map((l) => `  ${names.get(l.from)} ${ARROWS[l.arrow] ?? '--'} ${names.get(l.to)}`))
  const drawn = strokes.length + paths.length
  if (drawn) lines.push(`(${drawn} hand-drawn line(s), not readable as text)`)
  return lines.join('\n')
}
