// @vitest-environment node
// One owner per ink, for what a class sets after a name that no piece of the source writes (PDF-READER §18.108). A class of our
// own keeps each `\author[…]{Name}` in a list and sets, at the title, the name and after it ink of its own: a mark it draws
// (paths, no glyph), raised marks, a comma. The source's unit is the name alone, and everything after it is ink TeX set past the
// unit's end mark. That ink is the name's trail (locate/trails.ts): its glyphs and its painted boxes, one sequence in TeX's
// order, taken whole up to where the text goes on, the gap TeX set before it read once, from the name's end to where the kept
// ink begins. With the glyphs taken and the boxes left no one's, the drawn mark stays on the page where the original had it
// while the name and its raised marks are laid again, a gap of the mark's width kept between them, and the names after it are
// laid over the marks that stayed.
// The prepare (packages/engine's one entry) runs here in the pinned TeX Live image, offline, over two papers of our own, its own
// compile standing for arXiv's PDF; the names are then laid (the typesetter's layPage) with a translation of our own of another
// length, so that a name laid again reaches past where the original's ended.
// Docker and the image are needed: without them the cases are skipped.
import { deflateSync, inflateSync } from 'node:zlib'
import * as PL from '@cantoo/pdf-lib'
import type { OutPiece, Part, Piece, Placed, Row, Unit } from '@readarxiv/format'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { beforeAll, describe, expect, it } from 'vitest'
import type { BundleObject } from '../../packages/engine/src/bundle/bundle.ts'
import type { CompileRequest } from '../../packages/engine/src/compile/live.ts'
import { prepare } from '../../packages/engine/src/prepare.ts'
import { layPage } from '../../packages/typeset/src/lay/entry.ts'
import { rulesFor } from '../../packages/typeset/src/rules-for.ts'
import type { Metrics, Rows } from '../../packages/typeset/src/types.ts'
import { docker, runLatexmk } from './helpers/tex'

const enc = (s: string) => new TextEncoder().encode(s)

/** a class of our own, the names on one row: each \author[marks]{Name} kept in a list; at the title the name, 2 pt, a drawn
 *  mark, the raised marks, a comma between two names. The mark is three paths, the right one painted first, then the left one,
 *  which hangs 6 pt under the baseline, lower than any glyph of the row, then a dot inside it, under the row's glyphs whole.
 *  The last name has no raised mark and no comma: its mark is all its trail */
const ROW_CLASS = String.raw`\NeedsTeXFormat{LaTeX2e}
\ProvidesClass{ours}[2027/01/01 a class of our own]
\LoadClass{article}
\RequirePackage{tikz}
\def\ours@list{}
\def\ours@sep{}
\newcommand{\ours@mark}{\raisebox{-6pt}{\tikz{\fill[blue!70!black] (5pt,2pt) rectangle (9pt,8pt);\fill[green!60!black] (0,5pt) circle (5pt);
  \fill[white] (-0.4pt,0.5pt) rectangle (0.4pt,1.2pt);}}}
\renewcommand{\author}[2][]{%
  \g@addto@macro\ours@list{\ours@sep\mbox{#2\hskip2pt\ours@mark}\textsuperscript{#1}\gdef\ours@sep{, }}}
\renewcommand{\maketitle}{\begingroup\raggedright{\LARGE\bfseries\@title\par}\medskip
  {\large\bfseries\ours@list\par}\endgroup\bigskip}
`
const ROW_PAPER = String.raw`\documentclass{ours}
\title{A Title of Our Own}
\author[1]{Annabel Longname}
\author[2]{Bartholomew Ray}
\author[1]{Cyprian Daylight}
\author{Dee Fox}
\begin{document}
\maketitle
Our own words of a first paragraph stand here, written for this case and for nothing else, long enough to fill two lines
of the page so that the block under the names is a paragraph of text.\footnote{A note of our own, under its rule.}
\end{document}
`

/** a class of our own, each name on a line of its own, and after it what its style sets: `two` a raised mark, a square, a comma,
 *  a second square, 5 pt and a word of the class's; `cut` 5 pt, a square, a comma, a second square, 3 pt and the word; `glue` a
 *  raised mark, a square and the word glued to it; `badge` a square pushed to the line's end */
const LINES_CLASS = String.raw`\NeedsTeXFormat{LaTeX2e}
\ProvidesClass{lines}[2027/01/01 a class of our own]
\LoadClass{article}
\RequirePackage{xcolor}
\def\lines@list{}
\def\lines@a{{\color{green!60!black}\rule[-1pt]{8pt}{8pt}}}
\def\lines@b{{\color{blue!70!black}\rule[-1pt]{8pt}{8pt}}}
\def\lines@two{\textsuperscript{1}\lines@a,\lines@b\kern5pt reviewer}
\def\lines@cut{\kern5pt\lines@a,\lines@b\kern3pt reviewer}
\def\lines@glue{\textsuperscript{1}\lines@a reviewer}
\def\lines@badge{\hfill\lines@b}
\renewcommand{\author}[2][two]{%
  \g@addto@macro\lines@list{\noindent{\large\bfseries #2\csname lines@#1\endcsname}\par}}
\renewcommand{\maketitle}{{\LARGE\bfseries\noindent\@title\par}\medskip\lines@list\bigskip}
`
const LINES_PAPER = String.raw`\documentclass{lines}
\title{A Second Title of Our Own}
\author[two]{Edith Marlowe}
\author[cut]{Florian Oakes}
\author[glue]{Greta Lindqvist}
\author[badge]{Hugo Bell}
\begin{document}
\maketitle
Our own words of a first paragraph stand here, written for this case and for nothing else, long enough to fill two lines
of the page so that the block under the names is a paragraph of text.
\end{document}
`

type Glyph = { x0: number; x1: number; y: number; size: number; u: string; blank?: boolean }
type PageA = { kinds: ArrayLike<number>; boxes: ArrayLike<number>; glyphs: Glyph[] }
type Groups = { glyphs: (string | null)[]; boxes: (string | null)[] }
type Lists = {
  ord: number
  textBoxes: [number, number][]
  labelBoxes?: [number, number][]
  elBoxes: Map<string, [number, number][]>
}
type Made = { units: Unit[]; parts: Part[]; pages: PageA[]; groups: Groups[]; members: Lists[] }
/** the prepare over the paper: arXiv's PDF its own compile; every object it makes read back, and what it keeps for a proof (A's
 *  pages as read, each glyph's and each painted box's group, the members' lists) */
async function prepared(tex: string, more: readonly [string, string][] = []): Promise<Made> {
  const files = new Map([['main.tex', enc(tex)], ...more.map(([f, t]): [string, Uint8Array] => [f, enc(t)])])
  const A = (await runLatexmk(files, { rerun: true })).pdf!
  const made: Made = { units: [], parts: [], pages: [], groups: [], members: [] }
  const end = await prepare(() => ({ files, original: A, stored: null }), {
    paper: { id: '2612.99993', version: 1 },
    made: 'trail-ink-one-owner',
    keep: true,
    tree: { year: '2025', served: ['2025'], fallback: '2025' },
    engines: ['pdflatex'],
    pdfjs: { getDocument, OPS } as never,
    documentOptions: { verbosity: 0 },
    PL: PL as never,
    deflate: (b) => new Uint8Array(deflateSync(b)),
    inflate: (b, limit) => new Uint8Array(inflateSync(b, { maxOutputLength: limit + 1 })),
    compile: (q: CompileRequest) => runLatexmk(new Map([...files, ...q.overrides]), q),
    stage: () => {},
    units: async () => {},
    instrument: async () => {},
    object: async (x: BundleObject) => {
      if (x.kind === 'units') made.units.push(...JSON.parse(new TextDecoder().decode(x.bytes)).units)
      if (x.kind === 'part') made.parts.push(JSON.parse(new TextDecoder().decode(x.bytes)))
    },
    note: () => {},
    now: () => performance.now(),
  })
  if (!('ok' in end) || !end.ok) throw new Error(`the prepare refused the paper: ${JSON.stringify(end).slice(0, 300)}`)
  const tally = (
    end as unknown as { tally: { pagesA: { page: PageA }[]; locatedAll: { groups: Groups[]; members: Lists[] } } }
  ).tally
  made.pages = tally.pagesA.map((p) => p.page)
  made.groups = tally.locatedAll.groups
  made.members = tally.locatedAll.members
  return made
}

type Box = [x0: number, y0: number, x1: number, y1: number]
type Mark = { index: number; box: Box; group: string | null; after: number }
/** the names' members on page 1 in the source's order, the last glyph of each one's text, and every box TeX painted on their
 *  lines (a path's or an image's: the class's drawn marks), each with its group and the name it follows: the member whose text
 *  ends nearest before it on its line */
function namesInk(m: Made) {
  const authors = new Set(m.units.filter((u) => u.kind === 'author').map((u) => u.id))
  const part = m.parts.find((p) => p.page === 1)!
  const names = part.flows.flat().filter((x: Placed) => authors.has(x.text as string))
  const ords = new Set(names.map((x) => x.ord))
  const pg = m.pages[0]!
  const G = m.groups[0]!
  const text = new Map<number, Glyph[]>()
  pg.glyphs.forEach((g, i) => {
    const n = G.glyphs[i]
    const ord = Number(n?.split('.')[0])
    if (!n?.endsWith('.t') || !ords.has(ord) || g.blank) return
    text.set(ord, [...(text.get(ord) ?? []), g])
  })
  const all = [...text.values()].flat()
  const lo = Math.min(...all.map((g) => g.y - 0.5 * g.size))
  const hi = Math.max(...all.map((g) => g.y + 0.8 * g.size))
  const marks: Mark[] = []
  for (let i = 0; i < pg.kinds.length; i++) {
    const kind = pg.kinds[i] as number
    if (kind < 0 && kind !== -3) continue
    const box = [0, 1, 2, 3].map((k) => pg.boxes[4 * i + k] as number) as Box
    const mid = (box[1] + box[3]) / 2
    if (mid < lo || mid > hi) continue
    let after = -1
    let gap = Number.POSITIVE_INFINITY
    for (const [ord, gs] of text)
      for (const g of gs) {
        if (Math.abs(g.y - mid) > 0.6 * g.size || g.x1 > box[0] + 0.5 || box[0] - g.x1 >= gap) continue
        gap = box[0] - g.x1
        after = ord
      }
    marks.push({ index: i, box, group: G.boxes[i] ?? null, after })
  }
  const end = new Map([...text].map(([ord, gs]) => [ord, gs.reduce((a, g) => (g.x1 > a.x1 ? g : a))]))
  return { part, names, marks, end, page: pg, groups: G }
}

/** how many members list box `index` of page 1, each role counted: its text's, its label's, each element's */
const listings = (m: Made, index: number) =>
  m.members
    .flatMap((x) => [x.textBoxes, x.labelBoxes ?? [], ...x.elBoxes.values()])
    .reduce((n, l) => n + l.filter(([p, i]) => p === 1 && i === index).length, 0)

/** a translation of our own of a unit: a name's words each `grow` times its first three letters longer (another length, as a
 *  translated name's is), any other unit's words in capitals; its elements and groups where they stand */
const said = (ps: readonly Piece[], grow: number): OutPiece[] =>
  ps.map((p) =>
    p.t === 'text'
      ? { t: 'text', s: grow ? p.s.replace(/[A-Za-z]+/g, (w) => w + w.slice(0, 3).toLowerCase().repeat(grow)) : p.s.toUpperCase() }
      : p.t === 'span'
        ? { t: 'span', id: p.id, content: said(p.content, grow) }
        : { t: 'el', id: p.id },
  )
const advance = (size: number, t: string) => (size * [...t].length) / 2
/** (an ink as a face answers it: its right edge the text's advance, which a member laid after another on its row starts from) */
const metrics = (): Metrics => ({
  ready: () => true,
  advance: (_f, size, t) => advance(size, t),
  ink: (_f, size, t) => [0.7 * size, 0.2 * size, advance(size, t.trimEnd())],
})

type Run = { s: string; x: number; size: number }
/** (a crop carries its ink's copy text in `s` as a run does: a run is an item with no `src`) */
type Crop = { src: [number, number, number, number, number, number]; x: number; k: number; s?: string }
type Item = Run | Crop
/** page 1 laid with the translation of ours: each member's state and its lines' items, a run of text or a crop of A's ink */
function laid(m: Made, part: Part, grow: number) {
  const rows = new Map(
    m.units.map((u): [string, Row] => [
      u.id,
      { id: u.id, ok: true, by: 'test', content: said(u.content, u.kind === 'author' ? grow : 0) },
    ]),
  )
  const given: Rows = { get: (k) => rows.get(k), done: true }
  return layPage(part, given, rulesFor('zh'), metrics()).members.map((x) => ({
    ord: x.ord,
    state: x.state,
    lines: (x.lines ?? []) as unknown as [number, number, number, Item[]][],
  }))
}
type Laid = ReturnType<typeof laid>
/** every crop the page draws that shows any of the box, whoever lays it */
const cropsOver = (page: Laid, b: Box) =>
  page
    .flatMap((x) => (x.state === 'laid' ? x.lines.flatMap(([, , , its]) => its) : []))
    .filter((it): it is Crop => 'src' in it && it.src[1] < b[2] && it.src[3] > b[0] && it.src[2] < b[3] && it.src[4] > b[1])
const covers = (c: Crop, b: Box) =>
  c.src[1] <= b[0] + 0.01 && c.src[2] <= b[1] + 0.01 && c.src[3] >= b[2] - 0.01 && c.src[4] >= b[3] - 0.01
/** the name laid again and its marks: the one crop its lines draw them in, and how far after the name's last text, on that
 *  text's line, the leftmost mark is drawn, at the page's scale (the crop's `k` is the line's) */
function drawn(page: Laid, ord: number, mine: readonly Mark[]) {
  const x = page.find((l) => l.ord === ord)!
  const left = Math.min(...mine.map((b) => b.box[0]))
  for (const [, , , items] of x.lines) {
    const at = items.findIndex((it) => 'src' in it && mine.every((b) => covers(it, b.box)))
    if (at < 0) continue
    const crop = items[at] as Crop
    const before = items.slice(0, at).findLast((it): it is Run => 's' in it && !('src' in it) && /\S/.test(it.s))
    if (!before) return { state: x.state, crop, gap: Number.NaN }
    const end = before.x + advance(before.size, before.s.trimEnd())
    return { state: x.state, crop, gap: (crop.x + (left - crop.src[1]) * crop.k - end) / crop.k }
  }
  return { state: x.state, crop: undefined, gap: Number.NaN }
}

describe.skipIf(!docker)('ink a class sets after a name, its drawn mark and its raised marks: the name’s, one owner', () => {
  let made: Made
  beforeAll(async () => {
    made = await prepared(ROW_PAPER, [['ours.cls', ROW_CLASS]])
  }, 900_000)

  it('every mark the class draws after a name is that name’s ink: none is left no one’s', () => {
    const { names, marks } = namesInk(made)
    expect(names.length).toBe(4)
    // (four drawn marks, each of three paths: the i-th the i-th name's, the last name's too, which has no glyph after it)
    expect(marks.length).toBe(12)
    for (const [i, name] of names.entries()) expect(marks.filter((b) => b.after === name.ord).length, `name ${i}`).toBe(3)
    expect(marks.map((b) => b.group)).toEqual(marks.map((b) => `${b.after}.1.e`))
  })

  it('every box of the page is listed by one member at most, in one role; a mark by its name, and no other box by a name', () => {
    const { names, marks, page, groups } = namesInk(made)
    const isMark = new Set(marks.map((b) => b.index))
    const ords = new Set(names.map((x) => x.ord))
    for (let i = 0; i < page.kinds.length; i++) {
      const n = listings(made, i)
      expect({ box: i, listed: n }).toEqual({ box: i, listed: isMark.has(i) ? 1 : Math.min(n, 1) })
      // (the note's rule, the page's other paths: none in a name's group)
      if (!isMark.has(i)) expect(ords.has(Number(groups.boxes[i]?.split('.')[0]))).toBe(false)
    }
    for (const b of marks) {
      const by = made.members.filter((x) => [...x.elBoxes.values()].flat().some(([p, i]) => p === 1 && i === b.index))
      expect(by.map((x) => x.ord)).toEqual([b.after])
    }
  })

  it.each([
    ['a few letters longer', 1],
    ['twice as much longer', 2],
  ])('laid again with its name %s, each mark is drawn once, whole, as far after its name as TeX set it', (_, grow) => {
    const { part, names, marks, end } = namesInk(made)
    const page = laid(made, part, grow)
    for (const name of names) {
      const mine = marks.filter((q) => q.after === name.ord)
      const d = drawn(page, name.ord, mine)
      expect({ ord: name.ord, state: d.state, drawnInACrop: !!d.crop }).toEqual({ ord: name.ord, state: 'laid', drawnInACrop: true })
      // (one crop shows each path, and that crop holds it on its four sides: the mark hangs under every glyph of the row)
      for (const b of mine) expect(cropsOver(page, b.box)).toEqual([d.crop])
      // (TeX's own gap, 2 pt from the name's last glyph to the mark's left edge, its second path's: no less, no more)
      const tex = Math.min(...mine.map((b) => b.box[0])) - end.get(name.ord)!.x1
      expect(tex).toBeGreaterThan(1.5)
      expect(tex).toBeLessThan(2.5)
      expect(Math.abs(d.gap - tex), `name ${name.ord}: laid ${d.gap}, TeX ${tex}`).toBeLessThan(0.5)
    }
  })

  it('no text laid again meets a painted mark that stays on the page', () => {
    const { part, marks } = namesInk(made)
    const stays = marks.filter((b) => b.group === null)
    const met: { mark: Box; text: string }[] = []
    for (const x of laid(made, part, 1)) {
      if (x.state !== 'laid') continue
      for (const [y, , , items] of x.lines)
        for (const it of items) {
          if ('src' in it || !/\S/.test(it.s)) continue
          const [x0, x1, y0, y1] = [it.x, it.x + advance(it.size, it.s.trimEnd()), y - 0.2 * it.size, y + 0.7 * it.size]
          for (const b of stays) if (x0 < b.box[2] && x1 > b.box[0] && y0 < b.box[3] && y1 > b.box[1]) met.push({ mark: b.box, text: it.s })
        }
    }
    expect(met).toEqual([])
  })
})

describe.skipIf(!docker)('a name’s trail is one sequence, glyphs and painted boxes in TeX’s order, taken whole to where the text goes on', () => {
  let made: Made
  beforeAll(async () => {
    made = await prepared(LINES_PAPER, [['lines.cls', LINES_CLASS]])
  }, 900_000)
  /** the name of the i-th line, its marks left to right, and the glyphs of the class's word after them on its line */
  const line = (i: number) => {
    const { part, names, marks, end, page, groups } = namesInk(made)
    const name = names[i]!
    const mine = marks.filter((b) => b.after === name.ord).sort((a, b) => a.box[0] - b.box[0])
    const last = end.get(name.ord)!
    const from = Math.max(...mine.map((b) => b.box[2])) - 0.5
    const word = page.glyphs.flatMap((g, j) =>
      Math.abs(g.y - last.y) < 1 && g.x0 > from && /[a-z]/.test(g.u) ? [{ u: g.u, group: groups.glyphs[j] ?? null }] : [],
    )
    /** the glyphs TeX set between the marks, the comma between two squares */
    const between = page.glyphs.flatMap((g, j) =>
      Math.abs(g.y - last.y) < 1 && g.x0 > mine[0]!.box[2] - 0.5 && g.x1 < from ? [{ u: g.u, group: groups.glyphs[j] ?? null }] : [],
    )
    return { part, name, mine, last, word, between }
  }

  it.each([
    ['a raised mark, a square, a comma, a second square, then a word', 0, 0],
    ['a gap, a square, a comma, a second square, then a word', 1, 5],
  ])('%s: both squares are the name’s, drawn once in one crop; the word is not', (_, i, tex) => {
    const { part, name, mine, last, word, between } = line(i)
    expect(mine.length).toBe(2)
    expect(mine.map((b) => [b.group, listings(made, b.index)])).toEqual(mine.map(() => [`${name.ord}.1.e`, 1]))
    // (the comma between the squares ends nothing: it is the name's with the square after it)
    expect(between).toEqual([{ u: ',', group: `${name.ord}.1.e` }])
    expect(word.map((g) => g.u).join('')).toBe('reviewer')
    for (const g of word) expect(Number(g.group?.split('.')[0])).not.toBe(name.ord)
    const page = laid(made, part, 1)
    const d = drawn(page, name.ord, mine)
    expect({ state: d.state, drawnInACrop: !!d.crop }).toEqual({ state: 'laid', drawnInACrop: true })
    for (const b of mine) expect(cropsOver(page, b.box)).toEqual([d.crop])
    // (the gap TeX set before the first square, read at the square: 5 pt where the class set a kern, and the raised mark glued
    // to the name where it set one, the crop beginning at the mark)
    if (tex) expect(Math.abs(mine[0]!.box[0] - last.x1 - tex)).toBeLessThan(0.5)
    if (tex) expect(Math.abs(d.gap - tex), `laid ${d.gap}, TeX ${tex}`).toBeLessThan(0.5)
  })

  it('a raised mark, a square and a word glued to it: the mark and the square are the name’s, the word the text going on', () => {
    const { part, name, mine, word } = line(2)
    expect(mine.map((b) => [b.group, listings(made, b.index)])).toEqual([[`${name.ord}.1.e`, 1]])
    expect(word.map((g) => g.u).join('')).toBe('reviewer')
    for (const g of word) expect(Number(g.group?.split('.')[0])).not.toBe(name.ord)
    const page = laid(made, part, 1)
    expect(cropsOver(page, mine[0]!.box)).toEqual([drawn(page, name.ord, mine).crop])
  })

  it('a square pushed to the line’s end has one owner and one role, and is drawn once', () => {
    const { part, mine } = line(3)
    expect(mine.length).toBe(1)
    expect(listings(made, mine[0]!.index)).toBe(1)
    const over = cropsOver(laid(made, part, 1), mine[0]!.box)
    expect(over.length).toBe(1)
    expect(covers(over[0]!, mine[0]!.box)).toBe(true)
  })
})
