// A unit's transfer to A, phase 1's (members.ts placeUnits calls `place` for each placement of an instrument's unit): its B
// glyphs' partners in their roles and pieces, A's own glyphs between two of its partners where the alignment shows they are its
// text, its rules' and images' partners, or the cause it stays the original's. `place` is the only code here that writes the
// ownership (`claims`: the ink its member takes, the glyphs a unit that stays the original's holds); `empty` makes a member of
// nothing, for phases 1, 4 and 5, and writes nothing.
import type { Piece } from '@readarxiv/format'
import { HUNK, hunkName } from '../align/align.ts'
import { isImage, isPath } from '../doc.ts'
import { type PieceClass, ROLE } from '../instrument.ts'
import { SOUL_TEXT } from '../source/latex-front.ts'
import { symbolText } from '../source/text-symbols.ts'
import { cutLines, isInk } from './lines.ts'
import type { Claims, Ink } from './ownership.ts'
import { eachBetweenPaired, INKED_CLASSES, lettersIn, type Member, ON_ROW, piecesOf, type Work } from './work.ts'

export const empty = ({ members }: Work, u: number, kind: string, id: string): Member => ({
  ord: members.length,
  unit: u,
  id,
  kind,
  located: false,
  fixed: false,
  kept: false,
  figure: false,
  text: [],
  label: [],
  els: new Map(),
  textBoxes: [],
  elBoxes: new Map(),
  elBoxesB: new Map(),
  turned: [],
  turnedEls: new Map(),
  turnedLabel: [],
  lines: [],
  elements: [],
  style: { role: 'serif', size: 10 },
  align: 'j',
  lead: 12,
  room: { below: 0 },
  pages: [],
  bFirst: -1,
  bLast: -1,
  read: [],
  lineGlyphs: [],
})

/** the first element of unit u whose ink TeX's points show it set and its unit's ownership gives none of: of a class drawn
 *  from its ink (INKED_CLASSES; a paper's own macro aside, which the typesetter leaves unproven where it has neither ink nor
 *  text), both its points stated with a glyph of B between them, none of its own; a text macro whose glyphs there are its
 *  unit's text is found as that text (its El.text, the reading between its points). `element not found`, null where none is */
function notFound(
  w: Work,
  u: number,
  list: readonly number[],
  boxes: readonly [number, number][],
  turned: Iterable<string> = [],
): string | null {
  const { ins, roleB, pieceB, placeSpan, emptyPiece, gB, unitB } = w.ix
  const unit = ins.units[u]!
  if (!unit.classes?.length) return null
  // (and the pieces whose turned glyphs it gives them, `turned`, by id: a unit TeX set turned)
  const found = new Set<number>([...turned].map(Number))
  for (const b of list) if (roleB[b] === ROLE.element && (pieceB[b] as number) >= 0) found.add(pieceB[b] as number)
  for (const [p, x] of boxes)
    if (ins.boxes[p]!.role[x] === ROLE.element && (ins.boxes[p]!.piece[x] as number) >= 0)
      found.add(ins.boxes[p]!.piece[x] as number)
  const classes = new Map(unit.classes)
  for (const [id, piece] of piecesOf(unit.content)) {
    const c = classes.get(id)
    if (piece.t !== 'el' || !c || !INKED_CLASSES.has(c.cls) || c.unknown || found.has(Number(id))) continue
    const span = placeSpan.get(`${u}|${id}`)
    if (!span || !(span[0] < span[1]) || emptyPiece.has(`${u}|${id}`)) continue
    let set = false
    let text = false
    for (let b = span[0]; b < span[1]; b++) {
      if (!isInk(gB(b))) continue
      set = true
      if (unitB[b] === u && roleB[b] === ROLE.text) text = true
    }
    if (!set || ((c.cls === 'macro' || c.cls === 'umacro') && text)) continue
    return 'element not found'
  }
  return null
}
/** the piece of unit u whose element glyph B's glyph b is, where its class is one the reader draws from the ink A set for it
 *  (INKED_CLASSES: the element's crop or its glyphs' text, El.ink and El.text, read off A); -1 for any other glyph (the unit's
 *  text, its label, an element of no piece, one drawn from its source (a symbol's character) or as nothing (a space, a zero)):
 *  where our compile's rendering of such an element differs from A's, a reader would be shown ours */
function inkedPiece(w: Work, classes: ReadonlyMap<string, PieceClass>, b: number): number {
  const { roleB, pieceB } = w.ix
  const k = pieceB[b] as number
  if (roleB[b] !== ROLE.element || k < 0) return -1
  const cls = classes.get(String(k))?.cls
  return cls !== undefined && INKED_CLASSES.has(cls) ? k : -1
}
/** whether A sets every glyph of a gap (its stream between two consecutive paired glyphs, `pv` and `nx`, those wholly off
 *  their page apart) inline between the two: the two and every glyph on one page and one row (ON_ROW of the first's size, as
 *  flows.ts reads a row), each glyph after the first and before the second along it. The element's ink then lies on the
 *  stretch of one line between two glyphs the unit is paired to. A glyph the stream holds there that the page sets elsewhere
 *  (a margin's line number, a footnote, a float's caption, a running head where a unit crosses a page) is no element's ink:
 *  drawn at the element's place it would leave its own. Partners on two rows are refused, a foreign partner among them (an
 *  A-only caption's letters paired with the element's) (PDF-READER §18.14) */
function inlineGap(w: Work, pv: number, nx: number): boolean {
  const { gA, pageA, m } = w.ix
  const page = pageA[pv] as number
  const p = gA(pv)
  const n = gA(nx)
  const onRow = (g: { y: number }) => Math.abs(g.y - p.y) < ON_ROW * p.size
  if (pageA[nx] !== page || !onRow(n)) return false
  for (let a = pv + 1; a < nx; a++) {
    if (m.offpageA[a]) continue
    const g = gA(a)
    const x = (g.x0 + g.x1) / 2
    if (pageA[a] !== page || !onRow(g) || x <= p.x1 || x >= n.x0) return false
  }
  return true
}
/** the letters unit u's text may hold: those its text pieces write, and those of the pieces whose glyphs its ownership gives
 *  its text, as TeX's facts state them: a text symbol's character; a text macro's, its unit's text glyphs between its two
 *  points on B (the reading El.text takes), else the text the probe showed it sets */
function writtenOf(w: Work, u: number): string[] {
  const { ins, placeSpan, unitB, roleB, gB } = w.ix
  const unit = ins.units[u]!
  const classes = new Map(unit.classes ?? [])
  const out: string[] = []
  // (appended one by one: a piece's letters are as many as its text holds, past any bound on a call's arguments)
  const add = (to: string[], ls: readonly string[]) => {
    for (const l of ls) to.push(l)
  }
  const walk = (ps: readonly Piece[]) => {
    for (const p of ps) {
      if (p.t === 'text') add(out, lettersOf(p.s))
      else if (p.t === 'span') walk(p.content)
      else if (p.t === 'el') {
        const c = classes.get(p.id)
        add(out, lettersOf(symbolText(p.src) ?? c?.sym?.[0] ?? ''))
        if (c?.cls !== 'macro' && c?.cls !== 'umacro') continue
        const span = placeSpan.get(`${u}|${p.id}`)
        const between: string[] = []
        if (span)
          for (let b = span[0]; b < span[1]; b++)
            if (unitB[b] === u && roleB[b] === ROLE.text) add(between, lettersOf(gB(b).u))
        add(out, between.length ? between : lettersOf(c.text ?? ''))
      }
    }
  }
  walk(unit.content)
  return out
}
/** a text's letters as lettersIn counts them, each one character, in a case: what two spellings of one word share */
const lettersOf = (t: string): string[] =>
  (t.normalize('NFKD').match(/[\p{Lu}\p{Ll}\p{Lt}\p{Lo}]/gu) ?? []).map((c) => c.toLowerCase())

/**
 * Whether the letters unit u's text misses are ink TeX set apart from its level text (docs/PDF-READER.md §18.127): its own text
 * glyphs on B (`list`, its text's and its loose elements', as the letters rule counts them) and the glyphs in its range that no
 * unit owns (level ones between its first glyph and its last; turned ones shown there, by the level glyphs before them), taken
 * together in stream order, spell exactly the letters its source writes (`written`), and those no unit owns hold one at least.
 * TeX printed them for the unit (a word set turned inside a paragraph, `\rotatebox{90}{…}`: no level line holds it, and the
 * ownership reads a unit with level text by its level glyphs alone, own.ts TURNED), and nobody's ownership hides them: laid,
 * the unit's translation would stand beside that ink, the text drawn twice. Anything less exact (another word there, a letter
 * the class does not print, a ligature's reading) is no such statement, and the unit is laid as before
 */
function setApart(w: Work, u: number, list: readonly number[], written: readonly string[]): boolean {
  const { ins, B, m, unitB, roleB, pieceB, gB } = w.ix
  if (!list.length) return false
  let lo = Number.POSITIVE_INFINITY,
    hi = -1
  for (const b of list) {
    if (b < lo) lo = b
    if (b > hi) hi = b
  }
  // (each glyph by its place in the stream: a level one at its index, a turned one just before the level glyph after it)
  const seq: [at: number, turned: number, u: string, own: boolean][] = []
  const mine = new Set(list)
  for (let b = lo; b <= hi; b++) {
    if (mine.has(b)) {
      const role = roleB[b] as number
      if (role === ROLE.label || (role === ROLE.element && (pieceB[b] as number) >= 0)) continue
      seq.push([b, 1, gB(b).u ?? '', true])
    } else if ((unitB[b] as number) < 0) seq.push([b, 1, gB(b).u ?? '', false])
  }
  B.pages.forEach((pg, p) => {
    const T = pg.turned,
      O = ins.turned?.[p]
    if (!T?.length || !O) return
    const o = m.offB[p] as number
    if (o > hi || (m.offB[p + 1] as number) <= lo) return
    T.forEach((t, j) => {
      const at = o + t.at
      if (at > lo && at <= hi && (O.unit[j] as number) < 0) seq.push([at, 0, t.u, false])
    })
  })
  seq.sort((x, y) => x[0] - y[0] || x[1] - y[1])
  let apart = 0
  const spelled: string[] = []
  for (const [, , ch, own] of seq) {
    const ls = lettersOf(ch)
    if (!own) apart += ls.length
    for (const l of ls) spelled.push(l)
  }
  return apart > 0 && spelled.length === written.length && spelled.every((c, k) => c === written[k])
}

/** one placement of unit u from its B glyphs `list` and boxes `boxes` */
export function place(
  w: Work,
  claims: Claims,
  u: number,
  list: number[],
  boxes: [number, number][],
  name?: string,
  turnedB: [number, number][] = [],
): Member {
  const { ins, B, m, inkA, roleB, pieceB, unitB, gA, gB, atA, atB, pageA, pageB } = w.ix
  const unit = ins.units[u]!
  const mem = empty(w, u, name !== undefined ? 'name' : unit.kind, unit.id)
  if (name !== undefined) mem.name = name
  mem.fixed = !!unit.fixed
  mem.kept = !!unit.kept
  mem.figure = !!unit.figure
  if (unit.figure?.dir) mem.dir = unit.figure.dir
  if (list.length) {
    mem.bFirst = list[0] as number
    mem.bLast = list.at(-1) as number
  }
  mem.align = unit.align ?? 'j'
  // (no glyph of its own: nothing a translation replaces and no line to lay it on. Where it owns rules or images alone, they
  // stay A's ink, in no group, as a kept element's: `no text`)
  if (!list.length && !turnedB.length) {
    mem.cause = unit.why ?? (boxes.length ? 'no text' : 'no ink')
    return mem
  }
  // (a source unit whose text TeX set turned (own/own.ts TURNED): its turned glyphs by role, each of them the unit's as a level
  // glyph of that role is. Its text's are its own, laid in its frame (turned-frames.ts); an element's (a placeholder's, by its piece)
  // travel with it, cut as its crop from the original's turned ink and drawn through its turn; its label's are its label, drawn
  // anew or as its crop. An element's glyph of no piece is ink no piece of the unit's states: the unit stays the original's,
  // `turned: an element of no piece` (docs/PDF-READER.md §18.113))
  // And a soul group in a unit TeX set turned (round fb10): the ground soul paints under its words is read on the level page's
  // lines alone (geometry.ts groupBoxes reads no turned member), so it would be claimed by nothing and stay where the original
  // painted it, under the unit's translated words: the unit stays the original's, `turned: a soul group`
  if (turnedB.length && (unit.spans ?? []).some(([, c]) => SOUL_TEXT.has(c.cmd ?? ''))) {
    mem.cause = 'turned: a soul group'
    return mem
  }
  const turnedElsB = new Map<string, [number, number][]>()
  let turnedLabelB: [number, number][] = []
  if (turnedB.length && !unit.figure && name === undefined) {
    const T = ins.turned ?? []
    const roleOf = ([p, j]: [number, number]) => T[p]?.role[j]
    const pieceOf = ([p, j]: [number, number]) => T[p]?.piece[j] ?? -1
    if (turnedB.some((x) => roleOf(x) === ROLE.element && pieceOf(x) < 0)) {
      mem.cause = 'turned: an element of no piece'
      return mem
    }
    for (const x of turnedB)
      if (roleOf(x) === ROLE.element) {
        const id = String(pieceOf(x))
        ;(turnedElsB.get(id) ?? turnedElsB.set(id, []).get(id)!).push(x)
      }
    turnedLabelB = turnedB.filter((x) => roleOf(x) === ROLE.label)
    turnedB = turnedB.filter((x) => roleOf(x) === ROLE.text)
    if (!turnedB.length && !list.length) {
      mem.cause = 'no ink'
      return mem
    }
  }
  let bad: string | null = null
  const aIdx: number[] = []
  let classes: Map<string, PieceClass> | undefined
  const inked = (b: number) => {
    classes ??= new Map(unit.classes ?? [])
    return inkedPiece(w, classes, b)
  }
  // (B's glyphs with no partner inside the unit, between two of its own whose partners A sets one right after the other:
  // glyphs our compile set where arXiv's set nothing (1810.04805v2 u325: our tree sets the .bbl's UTF-8 quotes round "Cloze
  // procedure", arXiv's 2016 tree read their bytes as characters its OT1 font has no glyph for, TeX's "Missing character",
  // and set none). They are no ink of A: its ink of the unit is the glyphs A set, whole, nothing between them another's or
  // none's, and the unit is located from them; its translation reads its source, those characters with it. A run at the
  // unit's start or end, or one whose neighbours' partners stand apart on A, is no such statement (a line A set elsewhere
  // that no block move paired): a content difference, the unit the original's)
  // (And a run all of ONE element's glyphs, of a class drawn from its ink (inkedPiece), between two of the unit's whose partners
  // A sets in order with nothing paired between them: that element's rendering, our compile's, where A set its own (a reference
  // our tree names "Section D.1" and arXiv's "Appendix D.1"). What a reader sees of it is A's ink, the glyphs A set between
  // those two partners (the walk on A below gives them the element), and the unit's text agrees glyph for glyph. At the unit's
  // start or end nothing of A bounds the element's ink: a content difference, as is a run of two pieces or of any text)
  const prevPaired = new Int32Array(list.length).fill(-1)
  for (let i = 0, last = -1; i < list.length; i++) {
    prevPaired[i] = last
    if ((m.bToA[list[i] as number] as number) >= 0) last = i
  }
  let nextPaired = -1
  let elRun = -1
  let elRunOk = false
  for (let i = list.length - 1; i >= 0; i--) {
    const b = list[i] as number
    const a = m.bToA[b] as number
    if (a >= 0) {
      aIdx.push(a)
      nextPaired = i
      continue
    }
    if (m.hunkB[b] === HUNK.hyphen || m.offpageB[b]) continue
    const pv = prevPaired[i] as number
    if (pv >= 0 && nextPaired >= 0) {
      const ap = m.bToA[list[pv] as number] as number
      const an = m.bToA[list[nextPaired] as number] as number
      if (an === ap + 1) continue
      // (the run read once: every glyph of B between the two partners one inked piece's of the unit, none another unit's or
      // none's, and A's glyphs between their partners none paired)
      if (elRun !== nextPaired) {
        elRun = nextPaired
        const k = inked(b)
        const b0 = list[pv] as number
        const b1 = list[nextPaired] as number
        elRunOk = k >= 0 && an > ap && b1 > b0
        for (let x = b0 + 1; elRunOk && x < b1; x++)
          if ((m.bToA[x] as number) >= 0 || unitB[x] !== u || inked(x) !== k) elRunOk = false
        for (let x = ap + 1; elRunOk && x < an; x++) if ((m.aToB[x] as number) >= 0) elRunOk = false
      }
      if (elRunOk) continue
    }
    bad = `content difference: ${hunkName(m.hunkB[b] as number) === 'none' ? 'bonly' : hunkName(m.hunkB[b] as number)}`
  }
  aIdx.reverse()
  const boxPartners: [ap: number, ai: number, p: number, x: number][] = []
  for (const [p, x] of boxes) {
    const kind = B.pages[p]!.kinds[x] as number
    const ap = m.boxPage[p]?.[x] ?? 0
    if (!(isPath(kind) || isImage(kind)) || ap === 0) {
      bad ??= 'content difference: a rule or image with no partner'
      continue
    }
    boxPartners.push([ap, m.boxIndex[p]![x] as number, p, x])
  }
  // (B's turned glyphs' partners on A by role, each one with none a content difference)
  const turnedA: [number, number][] = []
  const turnedElsA = new Map<string, [number, number][]>()
  const turnedLabelA: [number, number][] = []
  const turnedAll: [[number, number], [number, number][]][] = turnedB.map((x) => [x, turnedA])
  for (const [id, l] of turnedElsB) {
    const out: [number, number][] = []
    turnedElsA.set(id, out)
    for (const x of l) turnedAll.push([x, out])
  }
  for (const x of turnedLabelB) turnedAll.push([x, turnedLabelA])
  let turnedSame = true
  for (const [[p, j], out] of turnedAll) {
    const ap = m.turnedPage[p]?.[j] ?? 0
    if (ap === 0) {
      bad ??= 'content difference: a turned glyph with no partner'
      continue
    }
    const aj = m.turnedIndex[p]![j] as number
    out.push([ap, aj])
    const tb = B.pages[p]!.turned![j]!
    const ta = inkA.pages[ap - 1]!.turned![aj]!
    if (ap !== p + 1 || Math.abs(ta.ox - tb.ox) > 0.01 || Math.abs(ta.oy - tb.oy) > 0.01) turnedSame = false
  }
  // its A ink by role
  const roleOfB = (b: number): [number, number] => [roleB[b] as number, pieceB[b] as number]
  const roleAt = new Map<number, [number, number]>()
  for (const b of list) {
    const a = m.bToA[b] as number
    if (a >= 0) roleAt.set(a, roleOfB(b))
  }
  // (A's glyphs with no partner inside its span, between two matched glyphs of its own: its ink only where the alignment
  // shows they are its text. That is a hunk align classes `hyphen` (A's glyphs there spell B's once line-end hyphens are out:
  // a word arXiv's page broke at a line end where our compile did not) whose B side holds the unit's glyphs alone, or none.
  // A glyph drawn inside a form XObject between glyphs that are not is an included figure's own text, no glyph of the unit's
  // text: it stays unclaimed (the figure reading's to make a figure text of, or the original's ink). Any other is text A sets
  // inside the unit that our compile
  // does not: a content difference, and the unit stays the original's (as for B's glyphs with no partner; no fuzzy rescue).
  // But where B holds between the two partners nothing but glyphs with no partner of ONE element of a class drawn from its ink
  // (inkedPiece), or nothing at all while both partners are that element's, A's glyphs there are that element's ink: its
  // rendering on arXiv's page, where our compile set another (a reference's name, a number, a citation's label), carried as
  // the original's ink with the element's glyphs A set around them, whole. A unit that stays the original's holds those glyphs
  // as A's ink (HELD): no unit is made of them)
  const unpaired: [number, [number, number]][] = []
  if (aIdx.length) {
    const sorted = [...aIdx].sort((x, y) => x - y)
    const lo = sorted[0] as number
    const hi = sorted.at(-1) as number
    // (one walk, eachBetweenPaired's; the B range between the two partners read once for a run of unpaired glyphs)
    let run = -1
    let between: boolean | undefined
    let piece: number | undefined
    eachBetweenPaired(
      lo,
      hi,
      (a) => (m.aToB[a] as number) >= 0,
      (a, pv, nx) => {
        if (nx !== run) {
          run = nx
          between = undefined
          piece = undefined
        }
        if (m.offpageA[a] || !claims.free(a)) return
        const bp = m.aToB[pv] as number
        const bn = m.aToB[nx] as number
        if (unitB[bp] !== u || unitB[bn] !== u) return
        // (B's glyphs between the two partners: none with no partner of another unit's)
        if (m.hunkA[a] === HUNK.hyphen && between === undefined) {
          between = true
          for (let b = Math.min(bp, bn) + 1; between && b < Math.max(bp, bn); b++)
            if ((m.bToA[b] as number) < 0 && unitB[b] !== u) between = false
        }
        const own = m.hunkA[a] === HUNK.hyphen && between === true
        if (own) {
          const rp = roleOfB(bp)
          const rn = roleOfB(bn)
          unpaired.push([a, rp[0] === rn[0] && rp[1] === rn[1] ? rp : [ROLE.text, -1]])
          return
        }
        if (gA(a).form && !gA(pv).form && !gA(nx).form) return
        // (the one inked element B holds alone between the two partners, -1 none)
        if (piece === undefined) {
          piece = -1
          // (A's glyphs there set elsewhere than inline between the two: no element's ink, the gap a content difference)
          const inline = inlineGap(w, pv, nx)
          if (inline && bn > bp + 1) {
            const k = inked(bp + 1)
            let one = k >= 0
            for (let b = bp + 1; one && b < bn; b++)
              if ((m.bToA[b] as number) >= 0 || unitB[b] !== u || inked(b) !== k) one = false
            if (one) piece = k
          } else if (inline && bn === bp + 1) {
            const k = inked(bp)
            if (k >= 0 && inked(bn) === k) piece = k
          }
        }
        if (piece >= 0) {
          unpaired.push([a, [ROLE.element, piece]])
          return
        }
        unpaired.push([a, [ROLE.none, -1]])
        const h = hunkName(m.hunkA[a] as number)
        bad ??= `content difference: ${h === 'none' || h === 'hyphen' ? 'aonly' : h}`
      },
    )
  }
  // (an element TeX set ink for between its two points that its unit's ownership gives none of, glyph or box: its ink is not
  // found, which is no statement that TeX set none (that needs both its points stated and
  // nothing between them, or TeX's probe said it sets none). Read as none, it is drawn as nothing while its ink is erased with
  // the unit's text or stays under the translation. A text macro whose glyphs there are the unit's text is found as that text.
  // The unit stays the original's)
  if (!bad) bad = notFound(w, u, list, boxes, turnedElsB.keys())
  if (bad || (!aIdx.length && !turnedA.length)) {
    for (const [a] of unpaired) claims.hold(a)
    mem.cause = bad ?? 'no ink'
    return mem
  }
  for (const [a, r] of unpaired) roleAt.set(a, r)
  mem.located = true
  if (!aIdx.length) {
    // (and its elements' boxes, a rule or an image TeX set with a placeholder of its: travelling with it as its glyphs)
    const elBoxes = new Map<string, [number, number][]>(),
      elBoxesB = new Map<string, [number, number][]>()
    for (const [ap, ai, p, x] of boxPartners) {
      const k = ins.boxes[p]!.piece[x] as number
      if (ins.boxes[p]!.role[x] !== ROLE.element || k < 0) continue
      ;(elBoxes.get(String(k)) ?? elBoxes.set(String(k), []).get(String(k))!).push([ap, ai])
      ;(elBoxesB.get(String(k)) ?? elBoxesB.set(String(k), []).get(String(k))!).push([p, x])
    }
    claims.take(mem, { turned: turnedA, turnedEls: turnedElsA, turnedLabel: turnedLabelA, elBoxes, elBoxesB })
    mem.place = turnedSame ? 'same' : 'shifted'
    return mem
  }
  // (an element's glyph of no piece is no glyph of the unit's text: the instrument's u<id>.p glyphs no placeholder's points stand
  // round, which no El states. They stay A's ink where they stand (HELD), and so does a label they cut from the unit's text,
  // the glyphs of no unit TeX set between them: 2610.37818v1 p14, sub-caption (a), which has no unit, given to (b)'s, "(a)" its
  // label and "Dark rim band" an element of no piece; read as (b)'s text its line ran over (a), (a)'s English was erased with
  // nothing drawn there, and "(a)" drawn before "(b)")
  const sortedRoles = [...roleAt].sort((x, y) => x[0] - y[0])
  const loose = sortedRoles.filter(([, [role, k]]) => role === ROLE.element && k < 0).map(([a]) => a)
  if (loose.length) {
    const firstText = sortedRoles.find(([, [role]]) => role === ROLE.text)?.[0] ?? Number.POSITIVE_INFINITY
    const cut = (a: number) => loose.some((x) => x > a && x < firstText)
    for (const [a, [role, k]] of sortedRoles)
      if ((role === ROLE.element && k < 0) || (role === ROLE.label && cut(a))) {
        claims.hold(a)
        roleAt.delete(a)
      }
  }
  // (its text no more letters than its source writes: TeX sets a text's letters as written, and the ownership gives a unit's
  // text the glyphs of its text pieces, its text symbols and its text macros alone. Glyphs past them are another piece's
  // ink read as the text, which its text group would erase and no translation draws again: 2608.25210v2 p7's Algorithm 1,
  // its formulas' and keywords' glyphs claimed as its text (200 letters where its text pieces write 6), erased with its 21
  // lines and one drawn. The unit stays the original's. A count, no threshold: fewer is TeX's (a ligature's one glyph
  // for its letters, a word the class does not print), more is never. The reason states the ownership's verdict first where it
  // gave one: a placeholder it could not delimit ('marks', its ink then left in the text's range) or glyphs that spell no source
  // of the unit ('spell') came first, and this count is what they made. Never the bare verdict: a cause of 'marks' alone says
  // TeX set no point of the unit and it owns no glyph of B (bundle.ts asks no row of it), which this unit's glyphs are not)
  if (name === undefined) {
    let claimed = 0
    for (const [a, [role, k]] of roleAt)
      if (role !== ROLE.label && !(role === ROLE.element && k >= 0)) claimed += lettersIn(gA(a).u)
    const written = writtenOf(w, u)
    if (claimed > written.length) {
      for (const [a] of unpaired) claims.hold(a)
      mem.located = false
      mem.cause = unit.why ? `${unit.why}: text past its source` : 'text past its source'
      return mem
    }
    // (and fewer, where what it misses is ink TeX set apart for it that no unit owns, setApart: drawn again beside the
    // translation; the unit stays the original's)
    if (claimed < written.length && setApart(w, u, list, written)) {
      for (const [a] of unpaired) claims.hold(a)
      mem.located = false
      mem.cause = unit.why ? `${unit.why}: text set apart` : 'text set apart'
      return mem
    }
  }
  // (its ink, each glyph in its role (text, label, an element by piece) and each box's partner, taken whole)
  const ink = {
    text: [] as number[],
    label: [] as number[],
    els: new Map<string, number[]>(),
    textBoxes: [] as [number, number][],
    labelBoxes: [] as [number, number][],
    elBoxes: new Map<string, [number, number][]>(),
    elBoxesB: new Map<string, [number, number][]>(),
    turned: turnedA,
    turnedEls: new Map<string, [number, number][]>(),
    turnedLabel: [] as [number, number][],
  } satisfies Ink
  for (const [a, [role, k]] of [...roleAt].sort((x, y) => x[0] - y[0])) {
    if (role === ROLE.label) ink.label.push(a)
    else if (role === ROLE.element && k >= 0) {
      const id = String(k)
      const l = ink.els.get(id)
      if (l) l.push(a)
      else ink.els.set(id, [a])
    } else ink.text.push(a)
  }
  for (const [ap, ai, p, x] of boxPartners) {
    const role = ins.boxes[p]!.role[x] as number
    const k = ins.boxes[p]!.piece[x] as number
    if (role === ROLE.element && k >= 0) {
      const id = String(k)
      const l = ink.elBoxes.get(id)
      if (l) l.push([ap, ai])
      else ink.elBoxes.set(id, [[ap, ai]])
      const lb = ink.elBoxesB.get(id)
      if (lb) lb.push([p, x])
      else ink.elBoxesB.set(id, [[p, x]])
    } else if (role === ROLE.label) ink.labelBoxes.push([ap, ai])
    else ink.textBoxes.push([ap, ai])
  }
  claims.take(mem, ink)
  // where it stands on A against B
  {
    const own = list.filter((b) => (m.bToA[b] as number) >= 0)
    const linesB = cutLines(own, atB)
    const lineOf = new Map<number, number>()
    linesB.forEach((l, q) => {
      for (const b of l.gs) lineOf.set(b, q)
    })
    let same = true
    let rigid = true
    const off = new Map<number, [number, number, number]>()
    for (const b of own) {
      const a = m.bToA[b] as number
      const g = gB(b)
      const h = gA(a)
      const dx = h.x0 - g.x0
      const dy = h.y - g.y
      const pg = (pageA[a] as number) - (pageB[b] as number)
      if (pg !== 0 || Math.max(Math.abs(dx), Math.abs(dy)) > 0.01) same = false
      const q = lineOf.get(b)
      if (q === undefined) continue
      const o0 = off.get(q)
      if (!o0) off.set(q, [dx, dy, pg])
      else if (o0[2] !== pg || Math.abs(o0[0] - dx) > 0.01 || Math.abs(o0[1] - dy) > 0.01) rigid = false
    }
    const linesA = cutLines(
      own.map((b) => m.bToA[b] as number),
      atA,
    )
    const rebroken = linesA.length !== linesB.length || linesA.some((l, q) => l.gs.length !== linesB[q]?.gs.length)
    mem.place = rebroken ? 'rebroken' : same ? 'same' : rigid ? 'shifted' : 'respaced'
  }
  return mem
}
