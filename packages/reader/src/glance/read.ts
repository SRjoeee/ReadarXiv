// The glance's page read (prototype, behind Host.glance; docs/route notes in the PR): arXiv's page as PDF.js gives its text
// (each item's place, size and font, in the page's own order), cut into lines and blocks, each block a unit of the page's own
// (its formulas' runs its elements, their ink cut from the page), placed as a part states a member, so that the reader's own
// typesetter lays it. No TeX, no layer: what a cold open can show before its prepare ends. Each rule is measured on the third
// sample's 57 pages against their final pages; a block the rules doubt stays the original's.
import { type Part, type Placed, type Unit, unitId } from '@readarxiv/format'
import { bareFontName, readFontName } from '@readarxiv/text'
import type { PDFPageProxy } from 'pdfjs-dist'

/** a run: one item of the page's text as PDF.js gives it, its place, size and face; `math` a formula's (a math face's, or a
 *  script's: set smaller than its line) */
type Run = { s: string; x0: number; x1: number; base: number; size: number; font: string; bold: boolean; math: boolean }
export type L = { runs: Run[]; x0: number; x1: number; base: number; size: number }
type Ink = [page: number, x0: number, y0: number, x1: number, y1: number, base: number]
type El = [string, { kind: 'other'; ink: Ink[]; copy?: string }]
export type Block = { unit: Unit; lines: L[]; els: El[] }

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

/** the page's lines, in the order PDF.js reads them off the page (TeX's own: a column after the one before it, a script
 *  beside its base), upright text alone (a turned run stays the original's). An item goes on with the line before it while
 *  it stands within that line's height of its first item's baseline and no further right of its ink than a word's gap;
 *  nothing is sorted and no item is cut, so what the page keeps apart stays apart. A line's size and baseline are those
 *  most of its text is set at */
async function linesOf(page: PDFPageProxy): Promise<L[]> {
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
    if (Math.abs(b) > 1e-3 || Math.abs(c) > 1e-3 || a <= 0) continue
    const font = bareFontName(page.commonObjs.has(it.fontName) ? (page.commonObjs.get(it.fontName).name ?? '') : '')
    const face = readFontName(font)
    const r: Run = {
      s: it.str,
      x0,
      x1: x0 + it.width,
      base,
      size: Math.abs(d) || a,
      font,
      bold: face.bold,
      math: face.fam === 'math',
    }
    if (inked(r)) {
      const first = cur.find(inked)
      const em = Math.max(top, r.size)
      // (a new line: a line's height off the baseline, a column's gap to the right, or back to the left and under it)
      if (
        first &&
        (Math.abs(base - first.base) > 0.9 * em ||
          x0 - end > Math.max(1.4 * top, 9) ||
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

const boldOf = (l: L) => {
  const text = l.runs.filter((r) => !r.math)
  return count(text.filter((r) => r.bold)) > 0.6 * count(text)
}
/** blocks: lines that follow one another on the page, each under the one before it at a pitch near their size, of one size
 *  and weight, over half the narrower's width */
function blocksOf(lines: L[]): L[][] {
  const blocks: L[][] = []
  for (const l of lines) {
    const b = blocks[blocks.length - 1]
    const last = b?.[b.length - 1]
    const pitch = last ? last.base - l.base : 0
    if (
      b &&
      last &&
      pitch > 0.7 * l.size &&
      pitch < 1.55 * Math.max(l.size, last.size) &&
      Math.abs(last.size - l.size) < 0.13 * l.size &&
      boldOf(last) === boldOf(l) &&
      Math.min(last.x1, l.x1) - Math.max(last.x0, l.x0) > 0.5 * Math.min(last.x1 - last.x0, l.x1 - l.x0)
    )
      b.push(l)
    else blocks.push([l])
  }
  return blocks
}

// ---- what a block is: a heading, the front matter's, a name, an address (kept the original's)
const HEAD_WORD =
  /^(abstract|references|bibliography|acknowledge?ments?|appendix|introduction|conclusions?|related work|discussion|methods?|results?|summary|keywords|index terms)\b/i
const HEAD_NUM = /^\s*((\d+(\.\d+)*\.?)|([IVX]+\.)|([A-H]\.))\s+\p{Lu}/u
const CAPTION = /^(fig(ure)?|table|algorithm)\s*\.?\s*\d/i
const STOP = new Set(
  'the of a an in for with to is are we this that on by from as be which our it can has have'.split(' '),
)
/** a formula's run goes on through what stands between two of its parts: digits, operators, brackets, blanks */
const BETWEEN = /^[\s0-9()[\]=+\-−,.<>|/^_]*$/
type Ctx = { body: number; page: number; frontTop: number; frontBottom: number; top: number }
const letters = (t: string) => t.match(/\p{L}/gu)?.length ?? 0

function headingOf(b: L[], t: string, c: Ctx): boolean {
  if (letters(t) < 3 || b.length > 2 || t.includes('@') || CAPTION.test(t.trim())) return false
  const s = t.trim()
  const strong = (b[0] as L).size >= 1.1 * c.body || boldShare(b) > 0.6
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
  const c: Ctx = { body, page, frontTop: -1, frontBottom: -1, top }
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
    !/^(fig(ure)?|table)\s*\.?\s*\d/i.test(s) &&
    at.size >= 0.8 * c.body
  )
}

/** the ink of a formula's runs on line l: one box, no higher than the line's own band (a large operator is set from its top) */
const inkOf = (page: number, l: L, rs: Run[]): Ink => [
  page,
  Math.min(...rs.map((r) => r.x0)),
  Math.min(...rs.map((r) => r.base - 0.24 * r.size)),
  Math.max(...rs.map((r) => r.x1)),
  Math.min(l.base + 0.9 * l.size, Math.max(...rs.map((r) => r.base + 0.76 * r.size))),
  l.base,
]

/** the page's blocks as units: each block's text, its formula runs (with what stands between two of them) its elements,
 *  numbered within the block (a unit's id is of its kind and content: two blocks of the same words share an answer, and its
 *  elements); a number, a formula's line, a figure's word (under 12 letters, no heading), a display and the first page's
 *  front matter stay the original's */
export async function blocksOfPage(page: PDFPageProxy): Promise<{ blocks: Block[]; lines: L[] }> {
  const n = page.pageNumber
  const lines = await linesOf(page)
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
    const content: Unit['content'][number][] = []
    const els: El[] = []
    let s = ''
    b.forEach((l, li) => {
      for (let i = 0; i < l.runs.length; ) {
        const r = l.runs[i] as Run
        if (!r.math) {
          s += r.s
          i++
          continue
        }
        let last = i
        for (let j = i + 1; j < l.runs.length && j - last <= 3; j++) {
          const h = l.runs[j] as Run
          if (h.math) last = j
          else if (!BETWEEN.test(h.s)) break
        }
        const run = l.runs.slice(i, last + 1)
        i = last + 1
        const src = run
          .map((x) => x.s)
          .join('')
          .trim()
        // (a run of no ink: a blank of the text's, never an element the typesetter cannot prove)
        if (!src) {
          s += ' '
          continue
        }
        if (s) content.push({ t: 'text', s })
        s = ''
        const id = String(els.length + 1)
        content.push({ t: 'el', id, kind: 'math', src } as Unit['content'][number])
        els.push([id, { kind: 'other', ink: [inkOf(n, l, run.filter(inked))], copy: src }])
      }
      if (li < b.length - 1) s = /\p{L}[-‐]$/u.test(s) ? s.slice(0, -1) : `${s} `
    })
    if (s) content.push({ t: 'text', s })
    const kind = heading || ((b[0] as L).size > 11.5 && b.length <= 3) ? 'heading' : 'para'
    out.push({ unit: { id: unitId(kind, content), kind, content } as Unit, lines: b, els })
  }
  return { blocks: out, lines }
}

/** the blocks as a part: each a member of its own flow, its style read off its runs, its room to the next ink under it */
export function partOf(page: number, blocks: Block[], all: L[]): Part {
  const fonts = new Map<string, number>()
  for (const l of all) for (const r of l.runs) if (r.font) fonts.set(r.font, (fonts.get(r.font) ?? 0) + count([r]))
  const flows = blocks.map(({ unit, lines, els }, ord): Placed[] => {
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
      lines.some((l) => l.x0 - m0 > 5)
    const last = lines[lines.length - 1] as L
    let below = 24
    for (const l of all)
      if (!lines.includes(l) && l.base < last.base && Math.min(l.x1, m1) - Math.max(l.x0, m0) > 0)
        below = Math.min(below, last.base - 0.2 * last.size - (l.base + 0.75 * l.size))
    const style: Placed['style'] = {
      role: face.fam === 'math' ? 'serif' : face.fam,
      size,
      ...(face.bold ? { bold: 1 as const } : {}),
      ...(face.italic ? { slant: 1 as const } : {}),
      ...(design ? { design } : {}),
    }
    return [
      {
        ord,
        kind: unit.kind,
        text: unit.id,
        lead,
        style,
        align: lines.length === 1 ? (unit.kind === 'heading' && centred ? 'c' : 'l') : centred ? 'c' : 'j',
        lines: lines.map((l) => [
          page,
          0,
          l.x0,
          l.x1,
          l.base,
          l.base + 0.72 * l.size,
          l.base - 0.22 * l.size,
          m0,
          m1,
          0,
          l.size,
        ]),
        ...(els.length ? { els } : {}),
        room: { below: Math.max(0, below), side: [m0, m1] },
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
