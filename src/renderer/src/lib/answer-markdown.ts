/**
 * The small part of Markdown AI answers use, turned into plain data the screen renders as React
 * elements. Nothing here becomes HTML, so an answer can never inject markup.
 */

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'strong'; children: Inline[] }
  | { kind: 'em'; children: Inline[] }
  | { kind: 'code'; text: string }
  | { kind: 'cite'; number: number }

export type Block =
  | { kind: 'paragraph'; lines: Inline[][] }
  | { kind: 'heading'; content: Inline[] }
  | { kind: 'list'; ordered: boolean; items: Inline[][] }
  | { kind: 'quote'; lines: Inline[][] }
  | { kind: 'code'; text: string }

// Longest first: `**` before `*`. Citations are "[1]" or "[1, 2]".
const INLINE =
  /(`[^`\n]+`)|(\*\*(?=\S)[^\n]*?\S\*\*)|(\*(?=[^\s*])[^*\n]*?[^\s*]\*|\*[^\s*]\*)|\[(\d+(?:\s*,\s*\d+)*)\]/g

export function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  let last = 0
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0
    if (index > last) out.push({ kind: 'text', text: text.slice(last, index) })
    const [whole, code, strong, em, cites] = match
    if (code) out.push({ kind: 'code', text: code.slice(1, -1) })
    else if (strong) out.push({ kind: 'strong', children: parseInline(strong.slice(2, -2)) })
    else if (em) out.push({ kind: 'em', children: parseInline(em.slice(1, -1)) })
    else if (cites) {
      cites.split(',').forEach((number, i) => {
        if (i > 0) out.push({ kind: 'text', text: ' ' })
        out.push({ kind: 'cite', number: Number(number.trim()) })
      })
    } else out.push({ kind: 'text', text: whole })
    last = index + whole.length
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) })
  return out
}

const BULLET = /^\s*[-*•]\s+(.*)$/
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/
const HEADING = /^\s*#{1,6}\s+(.*?)\s*#*\s*$/
const QUOTE = /^\s*>\s?(.*)$/
const FENCE = /^\s*```/

export function parseAnswer(text: string): Block[] {
  const blocks: Block[] = []
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let i = 0
  while (i < lines.length) {
    const line = lines[i] ?? ''
    if (line.trim() === '') {
      i += 1
      continue
    }
    if (FENCE.test(line)) {
      const body: string[] = []
      i += 1
      while (i < lines.length && !FENCE.test(lines[i] ?? '')) body.push(lines[i++] ?? '')
      i += 1
      blocks.push({ kind: 'code', text: body.join('\n') })
      continue
    }
    const heading = HEADING.exec(line)
    if (heading) {
      blocks.push({ kind: 'heading', content: parseInline(heading[1] ?? '') })
      i += 1
      continue
    }
    const ordered = NUMBERED.test(line)
    if (ordered || BULLET.test(line)) {
      const pattern = ordered ? NUMBERED : BULLET
      const items: Inline[][] = []
      while (i < lines.length && pattern.test(lines[i] ?? '')) {
        items.push(parseInline(pattern.exec(lines[i] ?? '')?.[1] ?? ''))
        i += 1
      }
      blocks.push({ kind: 'list', ordered, items })
      continue
    }
    if (QUOTE.test(line)) {
      const quoted: Inline[][] = []
      while (i < lines.length && QUOTE.test(lines[i] ?? '')) {
        quoted.push(parseInline(QUOTE.exec(lines[i] ?? '')?.[1] ?? ''))
        i += 1
      }
      blocks.push({ kind: 'quote', lines: quoted })
      continue
    }
    const paragraph: Inline[][] = []
    while (i < lines.length) {
      const next = lines[i] ?? ''
      if (
        next.trim() === '' ||
        FENCE.test(next) ||
        HEADING.test(next) ||
        BULLET.test(next) ||
        NUMBERED.test(next) ||
        QUOTE.test(next)
      )
        break
      paragraph.push(parseInline(next))
      i += 1
    }
    blocks.push({ kind: 'paragraph', lines: paragraph })
  }
  return blocks
}
