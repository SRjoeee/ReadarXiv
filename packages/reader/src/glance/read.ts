// The glance's page read (prototype, behind Host.glance; docs/route notes in the PR): arXiv's page as PDF.js gives its text
// (each glyph's place, size and font), cut into lines and blocks, each block a unit of the page's own (its formulas' glyph runs
// its elements, their ink cut from the page), placed as a part states a member, so that the reader's own typesetter lays it.
// No TeX, no layer: what a cold open can show before its prepare ends. Each rule is measured on the third sample's 57 pages
// against their final pages; a block the rules doubt stays the original's.
import type { Part, Placed, Unit } from '@readarxiv/format'
import type { PDFPageProxy } from 'pdfjs-dist'

type G = { ch: string; x0: number; x1: number; base: number; size: number; font: string; math: boolean; bold: boolean }
export type L = { gs: G[]; x0: number; x1: number; base: number; size: number; col: number; id: number }
type Ink = [page: number, x0: number, y0: number, x1: number, y1: number, base: number]
type El = [string, { kind: 'other'; ink: Ink[]; copy?: string }]
export type Block = { unit: Unit; lines: L[]; els: El[] }

const MATH =
  /^(cmmi|cmsy|cmex|cmbsy|cmmib|msam|msbm|lmmathitalic|lmmathsymbols|lmmathextension|rsfs|eufm|eusm|esint|stmary|wasy|txsy|txmi|txex|pxsy|pxmi|pxex|ntxmi|ntxsy|newtxmi|zxmi|stixmath|mnsymbol|symbol|cmr[0-9]+.*math|latinmodernmath|xitsmath|cambriamath|mathpazo|fplmr|mtmi|mtsy|rmtmi|ptmmath|bbm|dsrom|lasy|mdbch|eurm|eusb|mathdesign|txmia|pxmia|stix-math|stixtwomath)/i
const BOLD = /bold|medi|black|semibold|cmbx|heavy|-bd|demi/i
const ink = (g: G) => g.ch.trim() !== ''
const median = (v: number[], d: number) =>
  v.length ? (v.sort((a, b) => a - b)[Math.floor(v.length / 2)] as number) : d
const textOf = (b: L[]) => b.flatMap((l) => l.gs.map((g) => g.ch)).join('')

/** the page's glyphs, upright text alone (a turned run stays the original's), each its run's advance shared out evenly */
async function glyphsOf(page: PDFPageProxy): Promise<G[]> {
  const tc = await page.getTextContent({ includeMarkedContent: false, disableNormalization: false })
  const out: G[] = []
  for (const it of tc.items) {
    if (!('str' in it) || !it.str) continue
    const [a, b, c, d, e, f] = it.transform as number[]
    if (Math.abs(b as number) > 1e-3 || Math.abs(c as number) > 1e-3 || (a as number) <= 0) continue
    let font = ''
    try {
      const fo = page.commonObjs.has(it.fontName) ? (page.commonObjs.get(it.fontName) as { name?: string }) : null
      font = (fo?.name ?? tc.styles[it.fontName]?.fontFamily ?? '').replace(/^[A-Z]{6}\+/, '')
    } catch {}
    const chars = [...it.str]
    const adv = it.width / Math.max(1, chars.length)
    const size = Math.abs(d as number) || (a as number)
    chars.forEach((ch, k) => {
      const x0 = (e as number) + k * adv
      out.push({ ch, x0, x1: x0 + adv, base: f as number, size, font, math: MATH.test(font), bold: BOLD.test(font) })
    })
  }
  return out
}

/** lines: rows by baseline, cut at a column's gutter and at wide gaps a formula's scripts do not fill; a word space the text
 *  does not state made where the gap is one; a line of scripts alone folded into the line it stands beside */
function linesOf(all: G[]): L[] {
  const rows: { base: number; size: number; gs: G[] }[] = []
  for (const g of [...all].sort((p, q) => q.base - p.base || p.x0 - q.x0)) {
    if (!ink(g)) {
      const r = rows.find(
        (r) => Math.abs(r.base - g.base) < 0.45 * r.size && g.x0 >= Math.min(...r.gs.map((x) => x.x0)) - 5,
      )
      r?.gs.push(g)
      continue
    }
    let best: (typeof rows)[number] | null = null
    for (const r of rows)
      if (
        Math.abs(r.base - g.base) < 0.5 * Math.max(r.size, g.size) &&
        (!best || Math.abs(r.base - g.base) < Math.abs(best.base - g.base))
      )
        best = r
    if (!best) rows.push({ base: g.base, size: g.size, gs: [g] })
    else {
      best.gs.push(g)
      if (g.size > best.size * 1.05 && !g.math) Object.assign(best, { size: g.size, base: g.base })
    }
  }
  const inked = all.filter(ink)
  const mid = inked.length ? (Math.min(...inked.map((g) => g.x0)) + Math.max(...inked.map((g) => g.x1))) / 2 : 0
  const lines: L[] = []
  for (const r of rows) {
    let cur: G[] = []
    const flush = () => {
      const k = cur.filter(ink)
      if (k.length) {
        const size = median(
          k.filter((g) => !g.math).map((g) => g.size),
          r.size,
        )
        // (the line's own baseline: its main glyphs', not the row's, which a larger line across the gutter may have set)
        const base = median(
          k.filter((g) => !g.math && g.size >= 0.85 * size).map((g) => g.base),
          r.base,
        )
        lines.push({ gs: cur, x0: (k[0] as G).x0, x1: Math.max(...k.map((g) => g.x1)), base, size, col: 0, id: 0 })
      }
      cur = []
    }
    let lastX = -1e9
    for (const g of r.gs.sort((p, q) => p.x0 - q.x0)) {
      const gap = g.x0 - lastX
      const gutter = gap > Math.max(0.8 * r.size, 5) && lastX < mid + 12 && g.x0 > mid - 12
      if (cur.length && ink(g) && (gap > Math.max(1.4 * r.size, 9) || gutter)) flush()
      const prev = cur[cur.length - 1]
      if (prev && ink(prev) && ink(g) && !prev.math && !g.math && gap > 0.18 * Math.min(prev.size, g.size))
        cur.push({ ...prev, ch: ' ', x0: prev.x1, x1: g.x0 })
      cur.push(g)
      if (ink(g)) lastX = Math.max(lastX, g.x1)
    }
    flush()
  }
  const wordy = (l: L) => l.gs.filter((g) => !g.math && /\p{L}/u.test(g.ch)).length >= 3
  const main = lines.filter(wordy)
  const out: L[] = []
  for (const l of lines) {
    const host = wordy(l)
      ? null
      : main
          .filter(
            (m) =>
              Math.abs(m.base - l.base) < 0.8 * m.size && Math.min(m.x1, l.x1) - Math.max(m.x0, l.x0) > -0.5 * m.size,
          )
          .sort((p, q) => Math.abs(p.base - l.base) - Math.abs(q.base - l.base))[0]
    if (!host) out.push(l)
    else
      Object.assign(host, {
        gs: [...host.gs, ...l.gs].sort((p, q) => p.x0 - q.x0),
        x0: Math.min(host.x0, l.x0),
        x1: Math.max(host.x1, l.x1),
      })
  }
  out.forEach((l, i) => {
    l.id = i
  })
  return out
}

const boldOf = (l: L) => {
  const gs = l.gs.filter((g) => ink(g) && !g.math)
  return gs.filter((g) => g.bold).length > 0.6 * gs.length
}
/** blocks: lines of one column, a pitch near their size, one size and weight; in reading order (the full width and the
 *  columns by each block's top, a column's after the full width above it) */
function blocksOf(lines: L[], pageW: number): L[][] {
  const mid = pageW / 2
  const two = lines.filter((l) => l.x1 < mid + 5).length > 8 && lines.filter((l) => l.x0 > mid - 5).length > 8
  for (const l of lines) l.col = !two ? 0 : l.x1 < mid + 8 ? 1 : l.x0 > mid - 8 ? 2 : 0
  const blocks: L[][] = []
  for (const l of [...lines].sort((p, q) => q.base - p.base || p.x0 - q.x0)) {
    const b = blocks.find((b) => {
      const last = b[b.length - 1] as L
      const pitch = last.base - l.base
      return (
        last.col === l.col &&
        pitch > 0.7 * l.size &&
        pitch < 1.55 * Math.max(l.size, last.size) &&
        Math.abs(last.size - l.size) < 0.13 * l.size &&
        boldOf(last) === boldOf(l) &&
        Math.min(last.x1, l.x1) - Math.max(last.x0, l.x0) > 0.5 * Math.min(last.x1 - last.x0, l.x1 - l.x0)
      )
    })
    if (b) b.push(l)
    else blocks.push([l])
  }
  return blocks.sort((p, q) => {
    const [a, b] = [p[0] as L, q[0] as L]
    return a.col === b.col || a.col === 0 || b.col === 0 ? b.base - a.base : a.col - b.col
  })
}

// ---- what a block is: a heading, the front matter's, a name, an address (kept the original's)
const HEAD_WORD =
  /^(abstract|references|bibliography|acknowledge?ments?|appendix|introduction|conclusions?|related work|discussion|methods?|results?|summary|keywords|index terms)\b/i
const HEAD_NUM = /^\s*((\d+(\.\d+)*\.?)|([IVX]+\.)|([A-H]\.))\s+\p{Lu}/u
const CAPTION = /^(fig(ure)?|table|algorithm)\s*\.?\s*\d/i
const STOP = new Set(
  'the of a an in for with to is are we this that on by from as be which our it can has have'.split(' '),
)
type Ctx = { body: number; page: number; frontTop: number; frontBottom: number; top: number }

function headingOf(b: L[], t: string, c: Ctx): boolean {
  if ([...t].filter((ch) => /\p{L}/u.test(ch)).length < 3 || b.length > 2 || t.includes('@') || CAPTION.test(t.trim()))
    return false
  const s = t.trim()
  const strong = (b[0] as L).size >= 1.1 * c.body || boldShare(b) > 0.6
  return (
    (HEAD_WORD.test(s) && s.length < 60) ||
    (strong && (HEAD_NUM.test(s) || s.length < 70)) ||
    (HEAD_NUM.test(s) && s.length < 70 && /\p{Lu}/u.test(s[s.search(/\p{L}/u)] ?? ''))
  )
}
function boldShare(b: L[]) {
  const gs = b.flatMap((l) => l.gs).filter((g) => ink(g) && !g.math && /\p{L}/u.test(g.ch))
  return gs.filter((g) => g.bold).length / Math.max(1, gs.length)
}
const smallWords = (t: string) => (t.match(/\p{L}[\p{L}'’-]*/gu) ?? []).filter((w) => STOP.has(w.toLowerCase())).length

/** the page's body size, and on page 1 its front matter: under the title, over the abstract's heading, the introduction's or
 *  the first paragraph of prose (a list of names or affiliations has few of a sentence's small words) */
function contextOf(blocks: L[][], page: number): Ctx {
  const sizes = new Map<number, number>()
  let top = 0
  for (const b of blocks)
    for (const l of b) {
      top = Math.max(top, l.base)
      for (const g of l.gs)
        if (ink(g) && !g.math) sizes.set(Math.round(g.size * 2) / 2, (sizes.get(Math.round(g.size * 2) / 2) ?? 0) + 1)
    }
  const body = [...sizes].sort((p, q) => q[1] - p[1])[0]?.[0] ?? 10
  const c: Ctx = { body, page, frontTop: -1, frontBottom: -1, top }
  if (page !== 1) return c
  const upper = blocks.filter(
    (b) => (b[0] as L).base > 0.55 * top && [...textOf(b)].filter((ch) => /\p{L}/u.test(ch)).length >= 8,
  )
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

/** a run of glyphs' ink: one box per line, [page, x0, y0, x1, y1, base] */
const inkOf = (page: number, l: L, gs: G[]): Ink[] => {
  const k = gs.filter(ink)
  if (!k.length) return []
  const lo = (g: G) => g.base - 0.24 * g.size,
    hi = (g: G) => g.base + 0.76 * g.size
  return [
    [
      page,
      Math.min(...k.map((g) => g.x0)),
      Math.min(...k.map(lo)),
      Math.max(...k.map((g) => g.x1)),
      Math.max(...k.map(hi)),
      l.base,
    ],
  ]
}
async function idOf(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** the page's blocks as units: each block's text, its formula runs (with the digits, operators and brackets between two of
 *  them) its elements; a number, a formula's line, a figure's word (under 12 letters, no heading) and a display stay the
 *  original's. The lines no block took that hold no word (a formula's scripts) made part of the ink of the element beside them */
export async function blocksOfPage(page: PDFPageProxy): Promise<{ blocks: Block[]; lines: L[] }> {
  const n = page.pageNumber
  const [vx0 = 0, , vx1 = 0] = page.view
  const lines = linesOf(await glyphsOf(page))
  const blocks = blocksOf(lines, vx1 - vx0)
  const c = contextOf(blocks, n)
  const out: Block[] = []
  let k = 0
  const claimed = new Set<number>()
  for (const b of blocks) {
    const text = textOf(b)
    const letters = [...text].filter((ch) => /\p{L}/u.test(ch)).length
    const heading = headingOf(b, text, c)
    if (kept(b[0] as L, text, c)) {
      for (const l of b) claimed.add(l.id)
      continue
    }
    const all = b.flatMap((l) => l.gs).filter(ink)
    if ((letters < 12 && !heading) || all.filter((g) => g.math).length > 0.45 * all.length) continue
    const content: Unit['content'][number][] = []
    const els: El[] = []
    let s = ''
    b.forEach((l, li) => {
      const gs = l.gs
      for (let i = 0; i < gs.length; ) {
        const g = gs[i] as G
        if (!g.math) {
          s += g.ch
          i++
          continue
        }
        let last = i
        for (let j = i; j < gs.length; j++) {
          const h = gs[j] as G
          if (h.math) last = j
          else if (!(!ink(h) || /[0-9()[\]=+\-−,.<>|/^_]/.test(h.ch)) || j - last > 3) break
        }
        const run = gs.slice(i, last + 1)
        i = last + 1
        // (a run of no ink: its characters the text's, never an element the typesetter cannot prove)
        if (!run.some(ink)) {
          s += run.map((x) => x.ch).join('')
          continue
        }
        if (s) content.push({ t: 'text', s })
        s = ''
        // (an element's id a number: the typesetter reads a piece's element by its index)
        const id = String(++k)
        const src = run
          .map((x) => x.ch)
          .join('')
          .trim()
        content.push({ t: 'el', id, kind: 'math', src } as Unit['content'][number])
        els.push([id, { kind: 'other', ink: inkOf(n, l, run), copy: src }])
      }
      if (li < b.length - 1) s = /[-‐]$/.test(s) && /\p{L}$/u.test(s.slice(0, -1)) ? s.slice(0, -1) : `${s} `
    })
    if (s) content.push({ t: 'text', s })
    for (const l of b) claimed.add(l.id)
    const kind = heading || ((b[0] as L).size > 11.5 && b.length <= 3) ? 'heading' : 'para'
    // (its id of its content, its elements' ids with it: two blocks of the same words share an answer only where it fits both)
    out.push({ unit: { id: await idOf(`r2|${n}|${JSON.stringify(content)}`), kind, content } as Unit, lines: b, els })
  }
  return { blocks: out, lines }
}

/** the blocks as a part: each a member of its own flow, its style read off its glyphs, its room to the next ink under it */
export function partOf(page: number, blocks: Block[], all: L[]): Part {
  const fonts = new Map<string, number>()
  for (const l of all) for (const g of l.gs) if (ink(g) && g.font) fonts.set(g.font, (fonts.get(g.font) ?? 0) + 1)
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
    const f = new Map<string, number>()
    for (const l of lines) for (const g of l.gs) if (!g.math && ink(g)) f.set(g.font, (f.get(g.font) ?? 0) + 1)
    const design = [...f].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
    const role: Placed['style']['role'] = /sans|helvet|arial|vera.?sans|cmss|lmsans|nimbussan|dejavusans/i.test(design)
      ? 'sans'
      : /mono|cmtt|courier|lmmono/i.test(design)
        ? 'mono'
        : 'serif'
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
      role,
      size,
      ...(/bold|medi|black|cmbx|semibold|demi/i.test(design) ? { bold: 1 as const } : {}),
      ...(/ital|cmti|oblique|slant|cmsl/i.test(design) ? { slant: 1 as const } : {}),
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
          l.col,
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
