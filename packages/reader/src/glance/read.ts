// The glance's page read (prototype, behind Host.glance; docs/route notes in the PR): arXiv's page as PDF.js gives its text
// (each item's place, size and font, in the page's own order), cut into lines and blocks, each block a unit of the page's own
// (its formulas' runs its elements, their ink cut from the page), placed as a part states a member, so that the reader's own
// typesetter lays it. No TeX, no layer: what a cold open can show before its prepare ends. Each rule is measured on the third
// sample's 57 pages against their final pages; a block the rules doubt stays the original's.
import { type Part, type Placed, type Unit, unitId } from '@readarxiv/format'
import { bareFontName, NAME_ENGLISH, type NameKey, readFontName } from '@readarxiv/text'
import type { OPS, PDFPageProxy } from 'pdfjs-dist'
import { type Glyph, glyphsOf } from './glyphs.ts'

/** a run: one item of the page's text as PDF.js gives it, its place, size and face; `math` a formula's (a math face's, or a
 *  script's: set smaller than its line); `at` the glyph of each of its characters, none where they are not found */
type Run = {
  s: string
  x0: number
  x1: number
  base: number
  size: number
  font: string
  bold: boolean
  math: boolean
  at?: Glyph[]
}
export type L = { runs: Run[]; x0: number; x1: number; base: number; size: number }
type Ink = [page: number, x0: number, y0: number, x1: number, y1: number, base: number]
type El = [string, { kind: 'other'; ink: Ink[]; copy?: string }]
/** a block of the page: a unit of its own, asked of the host; or a name (a heading that is one of babel's names: set in the
 *  target's own word for it by the typesetter, as the final page sets it, and never asked) */
export type Block = { lines: L[]; els: El[] } & ({ unit: Unit } | { name: NameKey })

const inked = (r: Run) => r.s.trim() !== ''
/** the characters of the runs' ink */
const count = (rs: Run[]) => rs.reduce((n, r) => n + r.s.trim().length, 0)
/** the value the most characters of the runs are set in */
function most<T>(rs: Run[], of: (r: Run) => T): T | undefined {
  const n = new Map<T, number>()
  for (const r of rs) n.set(of(r), (n.get(of(r)) ?? 0) + count([r]))
  return [...n].sort((p, q) => q[1] - p[1])[0]?.[0]
}
const median = (v: number[], d: number) =>
  v.length ? (v.sort((a, b) => a - b)[Math.floor(v.length / 2)] as number) : d
const textOf = (b: L[]) => b.map((l) => l.runs.map((r) => r.s).join('')).join(' ')

/** the page's glyphs, and those of each baseline by its whole number; `said`, those its text items say */
type Glyphs = { all: Glyph[]; rows: Map<number, number[]>; said: Set<Glyph> }
function indexed(all: Glyph[]): Glyphs {
  const rows = new Map<number, number[]>()
  for (const [i, g] of all.entries()) {
    const row = rows.get(Math.round(g.y))
    if (row) row.push(i)
    else rows.set(Math.round(g.y), [i])
  }
  return { all, rows, said: new Set() }
}
/** the glyphs whose baseline is between two heights, by their place in the page's order */
const between = ({ rows }: Glyphs, y0: number, y1: number) =>
  Array.from({ length: Math.round(y1) - Math.round(y0) + 1 }, (_, i) => rows.get(Math.round(y0) + i) ?? []).flat()
/** the glyph of each character of a run, drawn from where the run begins: they say what the run says, blanks aside (PDF.js
 *  puts them in and leaves them out), or there is none */
function placesOf(r: Run, glyphs: Glyphs): Glyph[] | undefined {
  const { all } = glyphs
  for (const first of between(glyphs, r.base - 0.5, r.base + 0.5)) {
    const { x0, y } = all[first] as Glyph
    if (Math.abs(x0 - r.x0) > 0.5 || Math.abs(y - r.base) > 0.5) continue
    const at: Glyph[] = []
    let k = r.s.search(/\S/)
    for (let i = first; i < all.length; i++) {
      const g = all[i] as Glyph
      if (!g.s.trim()) continue
      // (a ligature is its letters in the run)
      const s = r.s.startsWith(g.s, k) ? g.s : g.s.normalize('NFKC')
      if (!r.s.startsWith(s, k)) break
      for (const end = k + s.length; k < end; k++) at[k] = g
      while (r.s[k]?.trim() === '') k++
      if (k === r.s.length) return at
    }
  }
  return undefined
}

/** whether a line has a large sign that PDF.js's text gives as a blank: TeX's large bars, angles and braces have the codes of a
 *  tab and a return, and hang from over the line */
const mute = (l: L, glyphs: Glyphs) =>
  between(glyphs, l.base + 0.5 * l.size, l.base + l.size)
    .map((i) => glyphs.all[i] as Glyph)
    .some((g) => /^[\t-\r]$/.test(g.s) && g.x1 > l.x0 - l.size && g.x0 < l.x1 + l.size)

/** the page's lines, in the order PDF.js reads them off the page (TeX's own: a column after the one before it, a script
 *  beside its base), upright text alone (a turned run stays the original's). An item goes on with the line before it while
 *  it stands within that line's height of the baseline of one of its items (a line may begin with a large bracket, a sum or a
 *  root, set from its top) and no further right of its ink than a word's gap; nothing is sorted and no item is cut, so what the page keeps apart stays apart. A line's size and baseline are those
 *  most of its text is set at */
async function linesOf(page: PDFPageProxy, glyphs: Glyphs): Promise<L[]> {
  const tc = await page.getTextContent()
  const lines: L[] = []
  const seen = new Set<string>()
  let cur: Run[] = []
  let top = 0
  let end = 0
  const flush = () => {
    const k = cur.filter(inked)
    const text = k.filter((r) => !r.math)
    const size = most(text.length ? text : k, (r) => r.size) ?? 0
    const base =
      most(
        (text.length ? text : k).filter((r) => r.size === size),
        (r) => r.base,
      ) ?? 0
    for (const r of cur) r.math ||= r.size < 0.8 * size
    const l: L = { runs: cur, x0: Math.min(...k.map((r) => r.x0)), x1: end, base, size }
    // (a line printed again where it stands, a figure drawn twice for its weight: read once)
    const at = `${l.x0.toFixed(1)} ${base.toFixed(1)} ${textOf([l])}`
    if (k.length && !seen.has(at)) lines.push(l)
    seen.add(at)
    cur = []
    top = 0
  }
  for (const it of tc.items) {
    if (!('str' in it) || !it.str) continue
    const [a = 0, b = 0, c = 0, d = 0, x0 = 0, base = 0] = it.transform as number[]
    if (Math.abs(b) > 1e-3 || Math.abs(c) >= 0.5 * d || a <= 0) continue
    const known = page.commonObjs.has(it.fontName)
    const font = bareFontName(known ? (page.commonObjs.get(it.fontName).name ?? '') : '')
    const face = readFontName(font)
    const r: Run = {
      s: it.str,
      x0,
      x1: x0 + it.width,
      base,
      size: Math.abs(d) || a,
      font,
      bold: face.bold,
      // (a face not in yet may be mathematics)
      math: !known || face.fam === 'math',
    }
    if (inked(r)) {
      r.at = placesOf(r, glyphs)
      for (const g of r.at ?? []) if (g) glyphs.said.add(g)
      const first = cur.find(inked)
      const em = Math.max(top, r.size)
      // (a new line: a line's height off the baseline, a column's gap to the right, back to the left and under it, or back
      // further than a fraction is wide: a line's large bracket at its start is hardly under the line before)
      if (
        first &&
        (cur.every((c) => !inked(c) || Math.abs(base - c.base) > 0.9 * em) ||
          x0 - end > Math.max(1.4 * top, 9) ||
          x0 < end - 8 * r.size ||
          (x0 < end - em && first.base - base > 0.5 * em))
      )
        flush()
      top = Math.max(top, r.size)
      end = cur.some(inked) ? Math.max(end, r.x1) : r.x1
    }
    cur.push(r)
  }
  flush()
  return lines
}

/** whether a line has a word of prose: a display's has none, nor a piece of one (a sum, a level of a fraction) */
const worded = (l: L) => l.runs.some((r) => !r.math && /\p{L}{2}/u.test(r.s))
/** the lines in blocks: a line begins one, or goes on with the block before it */
const cut = (lines: L[], goesOn: (b: L[], l: L, i: number) => boolean) =>
  lines.reduce<L[][]>((blocks, l, i) => {
    const b = blocks[blocks.length - 1]
    if (b && goesOn(b, l, i)) b.push(l)
    else blocks.push([l])
    return blocks
  }, [])
/** blocks: a paragraph's lines each. Lines that follow one another on the page, one under the other at a pitch near their size
 *  and of one size, are a stretch, whose right edge is its longest line's; in it a paragraph begins where the line before had
 *  room for this one's first word, or where the left edge is not the paragraph's own, the second line's (the first is set in, or
 *  hangs): so a list's items and a bibliography's part with no look at their marks, and a paragraph's end in bold does not. A
 *  line with no word of prose is a paragraph's on its left edge alone */
const blocksOf = (lines: L[]): L[][] =>
  cut(lines, (b, l) => {
    const last = b[b.length - 1] as L
    const pitch = last.base - l.base
    return (
      pitch > 0.7 * l.size &&
      pitch < 1.55 * Math.max(l.size, last.size) &&
      Math.abs(last.size - l.size) < 0.13 * l.size &&
      Math.min(last.x1, l.x1) > Math.max(last.x0, l.x0)
    )
  }).flatMap((stretch) => {
    const right = Math.max(...stretch.map((l) => l.x1))
    return cut(stretch, (b, l, i) => {
      const [first, last] = [b[0] as L, stretch[i - 1] as L]
      const [next, after] = stretch.slice(i + 1, i + 3)
      const at = (m: L, n: L) => Math.abs(m.x0 - n.x0) < 0.3 * l.size
      const text = textOf([l]).trim()
      const word = ((l.x1 - l.x0) * text.search(/\s|$/)) / text.length
      // (a line as long as the one before it or after it is full, beside a figure it is set round)
      const full = [stretch[i - 2], l].some((m) => m && Math.abs(m.x1 - last.x1) < 0.2 * l.size)
      // (after a line alone, a full line that the next hangs from is an item's first: hangs, no paragraph's indent, where that
      // one is the item's last or has another on its edge)
      const item =
        b.length === 1 &&
        at(last, l) &&
        right - l.x1 < l.size &&
        next &&
        next.x0 - l.x0 > 0.3 * l.size &&
        (right - next.x1 > l.size || (after && at(next, after)))
      if (!worded(first) || (!full && right - last.x1 > word) || item) return false
      // (centred lines are on one edge by their middles; beside a dropped capital a line is on none)
      const middle = Math.abs(l.x0 + l.x1 - last.x0 - last.x1) < 2
      const free = b.length === 1 || middle || first.runs.some((r) => r.size > 2 * l.size)
      return at(last, l) || (free && (worded(l) || !l.runs.some((r) => r.math)))
    })
  })

// ---- what a block is: a heading, the front matter's, a name, an address (kept the original's)
const HEAD_WORD =
  /^(abstract|references|bibliography|acknowledge?ments?|appendix|introduction|conclusions?|related work|discussion|methods?|results?|summary|keywords|index terms)\b/i
/** a heading's number: digits with their stops (2, 2.1, 2.1.), a Roman numeral or a letter from A to H with its stop,
 *  then a blank and a capital letter ("3 ablation" has no heading's number) */
const HEAD_NUM = /^\s*((\d+(\.\d+)*\.?)|([IVX]+\.)|([A-H]\.))\s+\p{Lu}/u
const CAPTION = /^(fig(ure)?|table|algorithm)\s*\.?\s*\d/i
const STOP = new Set(
  'the of a an in for with to is are we this that on by from as be which our it can has have'.split(' '),
)
// ---- a formula, whole. PDF.js tells a formula by its faces, and a formula's digits, brackets, signs and upright names are
// often set in the text's own: what is left of it among the words is translated with them, and the rest moves away from it (a
// reader sees M for M̄, "Tr" in one sentence and its index in another). So a formula takes what beside it is its own, and a
// block with one that is still not whole stays the original's
/** the signs that stand between two parts of a formula, and those that may open one (−1, √x, ≥ 4) */
const JOINING = '=·/∈←↔⇒⊂⊆∪∩≈≃≅≡≺≻∝∘⊗⊕:×'
const OPENING = '+<>≤≥≪≫≲≳→±∓−∑∫∏√∇∂∼~'
/** a formula with a sign at either end, whose other part may be beside it; and one that is cut there for certain */
const SIGNED = new RegExp(`^[${JOINING}${OPENING}]|[${JOINING}${OPENING}]$`, 'u')
const CUT = new RegExp(`^[${JOINING}]|[${JOINING}${OPENING}]$`, 'u')
/** a sign or a letter of mathematics no text face sets, a bar or a dot set apart from its letter: a formula's wherever it is */
const SIGN = /[^\P{Sm}+<=>|~]|[\u0370-\u03ff\u{1d400}-\u{1d7ff}¯˙\p{Co}]/u
/** a formula goes on through what stands between two of its parts: digits, operators, brackets, blanks */
const BETWEEN = /^[\s0-9()[\]=+\-−,.<>|/^_]*$/
/** an upright name of a formula's: a function's, or one letter that is no word */
const NAME =
  /^([b-zB-HJ-Z]|ln|[Tt]r|Re|Im|Pr|log|exp|max|min|sup|inf|lim|sin|cos|tanh?|det|dim|ker|deg|arg|diag|mod|Var|Cov)$/
const WORD = /^\p{L}{2}/u
/** a name's letter after its accent, which a text face sets apart (Poincar´e, Mu˜noz): one letter alone under a hat or a tilde
 *  is a formula's */
const ACCENTED = /^([´`¨ˇ˝¸˛˘˚]|[ˆ˜¯˙]\p{L})\p{L}/u

const join = (rs: Run[]) => rs.map((r) => r.s).join('')
/** a text's brackets that have no other of their pair, the closing ones before the opening ones */
function lone(t: string): string {
  const less = t.replace(/[^()[\]{}]|[([{][)\]}]/g, '')
  return less === t ? t : lone(less)
}
const whole = (src: string) => !lone(src) && (src.length === 1 || !CUT.test(src) || /\d[×+]$/.test(src))
/** whether run r is set back over the run before it: a letter under its hat, the lower of two indices, a fraction's lower level */
const setBack = (p: Run, r: Run) =>
  p.x1 - r.x0 > 0.25 * r.size && /[\p{L}\d(]/u.test(r.s) && !ACCENTED.test(p.s.slice(-1) + r.s)
/** a line with its words, its numbers and its signs apart, each where its glyphs stand; what is set back and what it is set
 *  over are a formula's. None where the line has a formula and the glyphs of one of its runs are not found */
function apart(l: L): L | undefined {
  const runs = l.runs.flatMap((r) => {
    const { at } = r
    if (!at) return { ...r, math: inked(r) && (r.math || SIGN.test(r.s)) }
    let end = 0
    return (r.math ? [r.s] : (r.s.match(/\s+|\p{L}[\p{L}\p{M}'’-]*|\d+([.,]\d+)*%?|./gu) ?? [])).map((s) => {
      // (a word's glyphs stand from left to right, and a blank has none)
      const of = at.slice(end, end + s.length)
      end += s.length
      const [first, last] = [of.find((g) => g), of.findLast((g) => g)]
      return { ...r, s, x0: first?.x0 ?? 0, x1: last?.x1 ?? 0, at: of, math: !!first && (r.math || SIGN.test(s)) }
    })
  })
  const ink = runs.filter(inked)
  ink.forEach((r, i) => {
    const p = ink[i - 1]
    if (p && setBack(p, r)) p.math = r.math = true
  })
  return ink.every((r) => r.at) || !ink.some((r) => r.math) ? { ...l, runs } : undefined
}
/** the formula run i of a line is of, by its first run and its last: it goes on to the next run
 *  of mathematics through what may stand between, then takes the run at either side while that is its own */
function formulaAt({ runs, size }: L, i: number): [from: number, to: number] {
  let [from, to] = [i, i]
  const touch = (p?: Run, q?: Run) => p && q && q.x0 - p.x1 < 0.12 * size
  for (;;) {
    const src = join(runs.slice(from, to + 1)).trim()
    const far = runs.findIndex((r, j) => j > to && r.math)
    const next = runs.findIndex((r, j) => j > to && inked(r))
    const prev = runs.findLastIndex((r, j) => j < from && inked(r))
    const [p, q] = [runs[prev], runs[next]]
    // (a sign; what closes its bracket; a digit, a bracket or a name that touches it or stands at its sign; a function's name)
    const own = (r: Run, bracket: RegExp, part: RegExp, near?: boolean) =>
      /^[=<>+]$/.test(r.s) ||
      (bracket.test(lone(src)) && !WORD.test(r.s)) ||
      ((near || SIGNED.test(src) || WORD.test(r.s)) && (part.test(r.s) || NAME.test(r.s)))
    if (far > 0 && far - to <= 6 && BETWEEN.test(join(runs.slice(to + 1, far)))) to = far
    else if (q && own(q, /[([{]$/, /^[\d([{|]/, touch(runs[to], q))) to = next
    else if (p && own(p, /^[)\]}]/, /^[\d)\]]/, touch(p, runs[from]))) from = prev
    else return [from, to]
  }
}
/** whether two lines are the levels of one formula, a fraction's: within a line's height of one another, and side by side or
 *  one over the other; on one baseline only where they are printed over one another */
const levels = (l: L, m: L) => {
  const off = Math.abs(m.base - l.base) / Math.max(l.size, m.size)
  return l !== m && off < 0.6 && Math.max(l.x0, m.x0) - Math.min(l.x1, m.x1) < (off > 0.05 ? 0.3 : -1) * l.size
}

type Ctx = { body: number; page: number; frontTop: number; frontBottom: number }
/** the names a heading may be, by their English value's letters in lower case: babel's (@readarxiv/text NAME_ENGLISH) but
 *  the three a class sets as a label or a paragraph's lead and never as a heading of its own (Figure, Table, Proof) */
const NAMES = new Map(
  (Object.entries(NAME_ENGLISH) as [NameKey, string][])
    .filter(([k]) => k !== 'figure' && k !== 'table' && k !== 'proof')
    .map(([k, v]) => [v.replace(/\s/g, '').toLowerCase(), k]),
)
/** the name a heading is: alone on its line, its letters a name's and nothing else (a stop or a colon after them aside) */
const nameOf = (b: L[], t: string) =>
  b.length === 1 ? NAMES.get(t.replace(/\s/g, '').replace(/[.:]$/, '').toLowerCase()) : undefined
const letters = (t: string) => t.match(/\p{L}/gu)?.length ?? 0

function headingOf(b: L[], t: string, c: Ctx): boolean {
  if (letters(t) < 3 || b.length > 2 || t.includes('@') || CAPTION.test(t.trim())) return false
  const s = t.trim()
  // (by its weight alone only where it is set no smaller than 95 % of the body's size: a figure's bold label or a table's is
  // set smaller, and was asked and drawn as a heading the final page then left the original's. The bound is off the third
  // sample's 57 pages: of the 220 blocks that were headings by their weight alone 171 stand under it, the highest at 0.906,
  // none of them a heading of the final page; 49 stand from 0.98 to 1.02, the final page's bold headings at 0.992; none in
  // between. The other three ask for no weight, each under its own terms: by its word, one of HEAD_WORD at its start in
  // under 60 characters; by its number, HEAD_NUM (a capital letter after the number, the line's first letter a capital)
  // in under 70; by its size, a tenth over the body's or more, with a number or in under 70. A paper's own bold heading
  // set under the bound with none of the three stays the original's until its final page)
  const strong = (b[0] as L).size >= 1.1 * c.body || ((b[0] as L).size >= 0.95 * c.body && boldShare(b) > 0.6)
  return (
    (HEAD_WORD.test(s) && s.length < 60) ||
    (strong && (HEAD_NUM.test(s) || s.length < 70)) ||
    (HEAD_NUM.test(s) && s.length < 70 && /\p{Lu}/u.test(s[s.search(/\p{L}/u)] ?? ''))
  )
}
function boldShare(b: L[]) {
  const text = b.flatMap((l) => l.runs).filter((r) => !r.math)
  const n = (rs: Run[]) => rs.reduce((k, r) => k + letters(r.s), 0)
  return n(text.filter((r) => r.bold)) / Math.max(1, n(text))
}
const smallWords = (t: string) => (t.match(/\p{L}[\p{L}'’-]*/gu) ?? []).filter((w) => STOP.has(w.toLowerCase())).length

/** the page's body size, and on page 1 its front matter: under the title, over the abstract's heading, the introduction's or
 *  the first paragraph of prose (a list of names or affiliations has few of a sentence's small words) */
function contextOf(blocks: L[][], page: number): Ctx {
  const lines = blocks.flat()
  const body =
    most(
      lines.flatMap((l) => l.runs).filter((r) => !r.math),
      (r) => Math.round(r.size * 2) / 2,
    ) ?? 10
  const top = Math.max(0, ...lines.map((l) => l.base))
  const c: Ctx = { body, page, frontTop: -1, frontBottom: -1 }
  if (page !== 1) return c
  const upper = blocks.filter((b) => (b[0] as L).base > 0.55 * top && letters(textOf(b)) >= 8)
  const title = upper.sort((p, q) => (q[0] as L).size - (p[0] as L).size || (q[0] as L).base - (p[0] as L).base)[0]
  if (!title || (title[0] as L).size < 1.15 * body) return c
  c.frontTop = (title[title.length - 1] as L).base - 0.3 * (title[0] as L).size
  const anchors = blocks.filter((b) => {
    if ((b[0] as L).base >= c.frontTop) return false
    const t = textOf(b).trim()
    if (/^abstract\b/i.test(t) || /^(\d\.?|I\.)?\s*introduction\b/i.test(t)) return true
    const wide = b.filter((l) => Math.abs(l.size - body) < 0.12 * body).length
    return b.length >= 4 && wide >= 3 && !t.includes('@') && smallWords(t) >= 6
  })
  c.frontBottom = anchors.length ? Math.max(...anchors.map((b) => (b[0] as L).base)) + 0.1 : -1
  return c
}

/** whether a block stays the original's: the first page's front matter (between the title and the abstract) */
function kept(at: L, t: string, c: Ctx): boolean {
  const s = t.trim()
  return (
    c.page === 1 &&
    c.frontTop > 0 &&
    at.base < c.frontTop &&
    at.base > c.frontBottom &&
    !HEAD_WORD.test(s) &&
    !CAPTION.test(s) &&
    at.size >= 0.8 * c.body
  )
}

/** how far a glyph's ink goes under its baseline and over it, near enough in any face: PDF.js tells no glyph's own height.
 *  Measured on 3.9 million glyphs of papers: a letter with no tail 0.02 of its size under and one with a tail 0.22, a bracket
 *  0.25; a small letter 0.46 over and a tall one 0.69, 0.05 more in the largest faces. A root hangs from its baseline */
const under = (g: Glyph) =>
  (/^[\p{Lu}\dabcdehiklmnorstuvwxz.∑\u2212=]$/u.test(g.s) && !/[QJ]/.test(g.s) ? 0.03 : 0.25) * g.size
const over = (g: Glyph) =>
  (g.s === '√' ? 0.05 : /^[acegm-su-z.,·=\u2212∗⋆◦∼α-γεη-κμνπ-τωχ]$/u.test(g.s) ? 0.55 : 0.72) * g.size
/** the ink of a formula of line l, its runs from one to another: one box, by the places of its glyphs, from under its lowest to
 *  over its highest; to its sides a letter leans out of its own width, into the blank beside it. None where a glyph of another's
 *  stands in the box or one of its own out of it: they are set over one another, and no box is the formula's alone */
function inkOf(page: number, l: L, from: number, to: number, glyphs: Glyphs): Ink | undefined {
  const own = l.runs.slice(from, to + 1).flatMap((r) => r.at ?? [])
  const x0 = Math.min(...own.map((g) => g.x0))
  const x1 = Math.max(...own.map((g) => g.x1 + g.lean * over(g)))
  // (a root, a sum or a large bracket is set from its top and hangs, as far under the line's middle as its top is over it)
  const hangs = (g: Glyph) => g.size > 0.8 * l.size && g.y - l.base > 0.5 * l.size && !/^[\p{Ll}\d.,]/u.test(g.s)
  const low = Math.min(...own.map((g) => (hangs(g) ? 2 * l.base + 0.5 * l.size - g.y : g.y - under(g))))
  const high = Math.max(...own.map((g) => (hangs(g) ? g.y : g.y + over(g))))
  // (a line's own glyphs lean over one another a little; another line's in the blank beside the formula is in its box)
  const line = new Set(l.runs.flatMap((r) => r.at ?? []))
  const others = between(glyphs, low - l.size, high + l.size)
    .map((i) => glyphs.all[i] as Glyph)
    .filter((g) => glyphs.said.has(g) && !own.includes(g))
    .filter((g) => Math.min(g.x1, x1) - Math.max(g.x0, x0) > (line.has(g) ? 0.05 : -0.08) * l.size)
  const above = (g: Glyph) => g.y > l.base + 0.5 * l.size
  const roof = Math.min(...others.filter(above).map((g) => g.y - under(g)))
  const floor = Math.max(...others.filter((g) => !above(g)).map((g) => g.y + over(g)))
  // (two that touch, by the most their signs may have, are parted in the middle)
  if (
    high - roof > 0.06 * l.size ||
    floor - low > 0.06 * l.size ||
    others.some((g) => above(g) && g.y < l.base + 0.85 * l.size)
  )
    return undefined
  // (where there is room, a tail's under a letter, and a bar's or a hat's over it)
  const tail = Math.min(...own.map((g) => (hangs(g) ? low - 0.12 * g.size : g.y - 0.28 * g.size)))
  const tip = Math.max(high, ...own.map((g) => g.y + (hangs(g) ? 0.05 : 0.95) * g.size))
  const y0 = Math.max(tail, Math.min((floor + low) / 2, floor + 0.05 * l.size))
  const y1 = Math.min(tip, Math.max((roof + high) / 2, roof - 0.05 * l.size))
  const lean = (blank: number) => Math.max(0, Math.min(0.08 * l.size, blank / 2))
  return [
    page,
    x0 - lean(x0 - (l.runs.slice(0, from).findLast(inked)?.x1 ?? 0)),
    y0,
    x1 + lean((l.runs.slice(to + 1).find(inked)?.x0 ?? Number.POSITIVE_INFINITY) - x1),
    y1,
    l.base,
  ]
}

/** the page's blocks as units: each block's text, its formula runs (with what stands between two of them) its elements,
 *  numbered within the block (a unit's id is of its kind and content: two blocks of the same words share an answer, and its
 *  elements); a number, a formula's line, a figure's word (under 12 letters, no heading), a display, a block with a formula
 *  not read whole and the first page's front matter stay the original's. A heading that is a name alone ("Abstract",
 *  "References") is no unit: a translator given the one word answers with any sense of it (zh: the adjective, "not concrete",
 *  on 29 of the third sample's 57 pages), where the final page sets the target's name for it; so does the glance (partOf). A
 *  heading with its number ("1 Introduction") is a unit, as on the final page */
export async function blocksOfPage(
  page: PDFPageProxy,
  ops: typeof OPS,
): Promise<{ blocks: Block[]; lines: L[]; lacks: 'list' | 'face' | undefined }> {
  // (at once: the page is drawn as it is asked, and may be let go while its text comes)
  const drawn = glyphsOf(page, ops)
  const lacks = typeof drawn === 'string' ? drawn : undefined
  const glyphs = indexed(typeof drawn === 'string' ? [] : drawn)
  const n = page.pageNumber
  const lines = await linesOf(page, glyphs)
  const blocks = blocksOf(lines)
  const c = contextOf(blocks, n)
  const out: Block[] = []
  for (const b of blocks) {
    const text = textOf(b)
    const heading = headingOf(b, text, c)
    const all = b.flatMap((l) => l.runs)
    if (
      kept(b[0] as L, text, c) ||
      (letters(text) < 12 && !heading) ||
      count(all.filter((r) => r.math)) > 0.45 * count(all)
    )
      continue
    const name = heading ? nameOf(b, text) : undefined
    if (name) {
      out.push({ name, lines: b, els: [] })
      continue
    }
    if (b.some((l) => mute(l, glyphs))) continue
    const own = b.map(apart)
    if (!own.every((l) => l !== undefined)) continue
    const content: Unit['content'][number][] = []
    const els: El[] = []
    let s = ''
    let boxed = true
    own.forEach((l, li) => {
      // (a formula that has taken one before it, for its bracket's pair, stands for both)
      const at = new Map<number, number>()
      let end = -1
      l.runs.forEach((r, i) => {
        if (!r.math || i <= end) return
        const [from, to] = formulaAt(l, i)
        at.set(from, to)
        end = to
      })
      for (let i = 0; i < l.runs.length; i++) {
        const last = at.get(i)
        if (last === undefined) {
          s += (l.runs[i] as Run).s
          continue
        }
        const src = join(l.runs.slice(i, last + 1)).trim()
        if (s) content.push({ t: 'text', s })
        s = ''
        const ink = inkOf(n, l, i, last, glyphs)
        boxed &&= ink !== undefined
        const id = String(els.length + 1)
        content.push({ t: 'el', id, kind: 'math', src } as Unit['content'][number])
        els.push([id, { kind: 'other', ink: ink ? [ink] : [], copy: src }])
        i = last
      }
      if (li < b.length - 1) s = /\p{L}[-‐]$/u.test(s) ? s.slice(0, -1) : `${s} `
    })
    const words = content.map((c) => (c.t === 'text' ? c.s : '')).join('') + s
    if (
      !boxed ||
      letters(words) < (heading ? 3 : 12) ||
      els.some(([, el]) => !whole(el.copy ?? '')) ||
      b.some((l) => lines.some((m) => levels(l, m)))
    )
      continue
    if (s) content.push({ t: 'text', s })
    const kind = heading || ((b[0] as L).size > 11.5 && b.length <= 3) ? 'heading' : 'para'
    out.push({ unit: { id: unitId(kind, content), kind, content } as Unit, lines: b, els })
  }
  return { blocks: out, lines, lacks }
}

/** the blocks as a part: each a member of its own flow, its style read off its runs, no room but its own lines' */
export function partOf(page: number, blocks: Block[], all: L[]): Part {
  const fonts = new Map<string, number>()
  for (const l of all) for (const r of l.runs) if (r.font) fonts.set(r.font, (fonts.get(r.font) ?? 0) + count([r]))
  // (the middle of the page's text: a line alone is centred where it stands about it)
  const middle = (Math.min(...all.map((l) => l.x0)) + Math.max(...all.map((l) => l.x1))) / 2
  const flows = blocks.map((b, ord): Placed[] => {
    const { lines, els } = b
    const size = median(
      lines.map((l) => l.size),
      10,
    )
    const lead = median(
      lines
        .slice(1)
        .map((l, i) => (lines[i] as L).base - l.base)
        .filter((p) => p > 0.7 * size && p < 1.6 * size),
      1.2 * size,
    )
    const m0 = Math.min(...lines.map((l) => l.x0)),
      m1 = Math.max(...lines.map((l) => l.x1))
    const design =
      most(
        lines.flatMap((l) => l.runs).filter((r) => !r.math),
        (r) => r.font,
      ) ?? ''
    const face = readFontName(design)
    const centred =
      lines.length <= 3 &&
      lines.every((l) => Math.abs((l.x0 + l.x1) / 2 - (m0 + m1) / 2) < 3) &&
      (lines.length === 1 ? Math.abs((m0 + m1) / 2 - middle) < 3 : lines.some((l) => l.x0 - m0 > 5))
    const style: Placed['style'] = {
      role: face.fam === 'math' ? 'serif' : face.fam,
      size,
      ...(face.bold ? { bold: 1 as const } : {}),
      ...(face.italic ? { slant: 1 as const } : {}),
      ...(design ? { design } : {}),
    }
    // (a name's room is its column's: the lines right under it that it stands over, the text it heads)
    const head = lines[0] as L
    const under =
      'name' in b
        ? all.filter((l) => l.base < head.base && head.base - l.base < 4 * size && l.x0 < m1 && l.x1 > m0)
        : []
    const c0 = Math.min(m0, ...under.map((l) => l.x0)),
      c1 = Math.max(m1, ...under.map((l) => l.x1))
    const plain = textOf(lines).trim()
    return [
      {
        ord,
        ...('name' in b
          ? {
              kind: 'name' as const,
              text: { name: b.name, ...(/\p{Ll}/u.test(plain) ? {} : { caps: 1 as const }) },
              plain,
              align: centred ? ('c' as const) : ('l' as const),
            }
          : {
              kind: b.unit.kind,
              text: b.unit.id,
              align:
                lines.length === 1
                  ? b.unit.kind === 'heading' && centred
                    ? ('c' as const)
                    : ('l' as const)
                  : centred
                    ? ('c' as const)
                    : ('j' as const),
            }),
        lead,
        style,
        lines: lines.map((l) => [
          page,
          0,
          l.x0,
          l.x1,
          l.base,
          l.base + 0.72 * l.size,
          l.base - 0.22 * l.size,
          c0,
          c1,
          0,
          l.size,
        ]),
        ...(els.length ? { els } : {}),
        room: { below: 0, side: [c0, c1] },
        read: ['style', 'lead', 'measure', 'align'],
      },
    ]
  })
  return {
    format: 1,
    page,
    paper: { faces: { fonts: [...fonts].sort((a, b) => b[1] - a[1]) }, bases: 1 },
    flows,
  }
}
