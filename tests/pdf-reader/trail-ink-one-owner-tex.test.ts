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

/** a class of our own, each name on a line of its own with what its style sets after it, or what the paper writes after the name:
 *  `under` 6 pt and a rule under the class's word; `thin` 4 pt, a thin rule and the word; `bar` a thin upright bar and the
 *  word, both glued, no gap on either side of it; `stack` 2 pt and a block with a second
 *  block over it, a point of white between the two; `cell` the name in a table's cell, a block after it that hangs under the
 *  line, and the table's rule under the cell after it, a column's gap from the block; `mark` 2 pt and a block, and 40 pt of white under its line (room for
 *  a second line of the name); `\inst{1}` a ground with the letters ID on it,
 *  `\inst{2}` a ground with white letters on it; `cap` 2 pt, a stem and then a cap over it, the cap off the line, 2 pt wider
 *  than the stem on each side and a point into it; `gap` two blocks 76 pt apart and then a rule over the white between them,
 *  off the line; `wide` the same page, the rule painted before the second block; `half` 6 pt, a ground 14 pt wide and a word
 *  longer than it, glued; `tier` 2 pt and a low block with a second block over it, 5 pt of white between the two; `far`
 *  2 pt, a block and then a rule 30 pt under it, within it across, and 40 pt of white under its line; `late` 6 pt, a ground
 *  14 pt wide, two letters of a word, a second ground 8 pt wide and the rest of the word, longer than both; `\inst{3}` a
 *  ground under the letters ID and a raised letter, as wide as the three, and a word glued after them; `early` 6 pt, a
 *  ground 14 pt wide and a second one 8 pt wide after it, both painted before a word longer than the two; `after` a
 *  raised letter, a ground 40 pt wide, a digit on it, a second ground 28 pt wide, a raised digit on both, 4 pt and a
 *  word that begins on both grounds and is longer than either; `badge` 2 pt, a ground 8 pt wide with a digit on it,
 *  6 pt and a word */
const MARKS_CLASS = String.raw`\NeedsTeXFormat{LaTeX2e}
\ProvidesClass{marks}[2027/01/01 a class of our own]
\LoadClass{article}
\RequirePackage{xcolor}
\def\marks@list{}
\def\marks@g{\color{green!60!black}}
\def\marks@none#1{#1}
\def\marks@under#1{#1\kern6pt\rlap{\rule[-1pt]{36pt}{0.5pt}}reviewer}
\def\marks@thin#1{#1\kern4pt\rule[-1pt]{4pt}{0.5pt}reviewer}
\def\marks@bar#1{#1\rule[-2pt]{0.4pt}{10pt}reviewer}
\def\marks@stack#1{#1\kern2pt\rlap{{\marks@g\rule{8pt}{8pt}}}{\color{blue!70!black}\rule[9pt]{8pt}{2pt}}}
\def\marks@cell#1{\begin{tabular}{@{}lp{60pt}@{}}#1\kern2pt\smash{{\marks@g\rule[-6pt]{8pt}{14pt}}}&\\\cline{2-2}\end{tabular}}
\def\marks@mark#1{#1\kern2pt{\marks@g\rule[-1pt]{8pt}{8pt}}\vadjust{\vskip40pt}}
\def\marks@r{\smash{\color{red}\rule[10pt]{14pt}{1.4pt}}}
\def\marks@cap#1{#1\kern2pt\rlap{\kern2pt{\marks@g\rule{4pt}{10pt}}}{\color{blue!70!black}\rule[9pt]{8pt}{2pt}}}
\def\marks@gap#1{#1\kern2pt{\marks@g\rule{8pt}{8pt}}\kern76pt{\marks@g\rule{8pt}{8pt}}\llap{\marks@r\kern43pt}}
\def\marks@wide#1{#1\kern2pt{\marks@g\rule{8pt}{8pt}}\kern27pt\marks@r\kern35pt{\marks@g\rule{8pt}{8pt}}}
\def\marks@half#1{#1\kern6pt\rlap{\color{yellow}\rule[-2pt]{14pt}{13pt}}examiner}
\def\marks@tier#1{#1\kern2pt\rlap{{\marks@g\rule{8pt}{4pt}}}{\color{blue!70!black}\rule[9pt]{8pt}{2pt}}}
\def\marks@far#1{#1\kern2pt{\marks@g\rule{8pt}{8pt}}\llap{\smash{\color{blue!70!black}\rule[-30pt]{6pt}{0.65pt}}\kern1pt}\vadjust{\vskip40pt}}
\def\marks@late#1{#1\kern6pt\rlap{\color{yellow}\rule[-2pt]{14pt}{13pt}}su\rlap{\color{yellow}\rule[-2pt]{8pt}{13pt}}rveyor}
\def\marks@early#1{#1\kern6pt\rlap{{\color{yellow}\rule[-2pt]{14pt}{13pt}}{\color{orange}\rule[-2pt]{8pt}{13pt}}}explorer}
\def\marks@badge#1{#1\kern2pt\rlap{\color{yellow}\rule[-1pt]{8pt}{10.5pt}}\kern0.6pt7\kern6pt narrator}
\def\marks@after#1{#1\textsuperscript{t}\rlap{\color{yellow}\rule[-2pt]{40pt}{13pt}}1\rlap{\color{orange}\rule[-2pt]{28pt}{13pt}}\textsuperscript{1}\kern4pt observer}
\def\inst#1{\ifcase#1\or\rlap{\color{yellow}\rule{18pt}{9pt}}ID\or\rlap{\marks@g\rule{18pt}{9pt}}{\color{white}ID}\or
  \setbox0\hbox{ID\textsuperscript{t}}\rlap{\color{yellow}\rule{\wd0}{11pt}}\unhcopy0 time\fi}
\renewcommand{\author}[2][none]{%
  \g@addto@macro\marks@list{\noindent{\large\bfseries\csname marks@#1\endcsname{#2}}\par\vskip10pt}}
\renewcommand{\maketitle}{{\LARGE\bfseries\noindent\@title\par}\medskip\marks@list\vspace{40pt}}
`
const MARKS_PAPER = String.raw`\documentclass{marks}
\title{A Third Title of Our Own}
\author[under]{Peggy Whitlock}
\author[thin]{Jonas Pyke}
\author{Keiko Arden\inst{1}}
\author{Lionel Marsh\inst{2}}
\author[stack]{Mirela Voss}
\author[cell]{Nils Ekberg}
\author[bar]{Quentin Hale}
\author[mark]{Ottoline Fairweather}
\author[cap]{Rosalind Thackeray}
\author[gap]{Silas Underhill}
\author[wide]{Tamsin Vance}
\author[half]{Ulric Wetherby}
\author[tier]{Winifred Zeller}
\author[far]{Verity Yarrow}
\author[late]{Barnaby Locke}
\author{Xanthe Quill\inst{3}}
\author[early]{Cordelia Finch}
\author[after]{Dorothea Pell}
\author[badge]{Edmund Frost}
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
  els: Map<string, number[]>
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
 *  ends nearest before it on its line, a box over the line's letters its line's too */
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
  const hi = Math.max(...all.map((g) => g.y + g.size))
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
        if (g.y - mid > 0.6 * g.size || mid - g.y > g.size || g.x1 > box[0] + 0.5 || box[0] - g.x1 >= gap) continue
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
    off: x.off,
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
    const on = { line: x.lines.findIndex((l) => l[3] === items), lines: x.lines.length }
    if (!before) return { state: x.state, crop, gap: Number.NaN, ...on }
    const end = before.x + advance(before.size, before.s.trimEnd())
    return { state: x.state, crop, gap: (crop.x + (left - crop.src[1]) * crop.k - end) / crop.k, ...on }
  }
  return { state: x.state, crop: undefined, gap: Number.NaN, line: -1, lines: x.lines.length }
}
/** how far under the baseline of the line it is drawn on the crop's lower edge stands, less how far under the name's baseline
 *  TeX set the marks' lower edge, both at the scale the line is laid at: a crop's margin, whatever the scale (a crop is set with
 *  the baseline it states on its line's, types.ts Item) */
const lowerOff = (c: Crop, mine: readonly Mark[], baseline: number) =>
  (c.src[2] - c.src[5] - (Math.min(...mine.map((b) => b.box[1])) - baseline)) * c.k
/** what holds of a page laid again whatever its marks are: the boxes more than one list holds, or one list twice (none: a box is
 *  one member's, in one role); the groups a member laid on lines of its own turns off that the PDF does not hold (none: the
 *  reader leaves a member the original's where one is missing, and the member after it is laid over it); the members whose ink
 *  meets on a line */
function unsound(m: Made, page: Laid) {
  const twice = Array.from(m.pages[0]!.kinds, (_, i) => i).filter((i) => listings(m, i) > 1)
  const held = new Set([...m.groups[0]!.glyphs, ...m.groups[0]!.boxes])
  const on = page.filter((x) => x.state === 'laid' && x.lines.length)
  const lacking = on.flatMap((x) => ['t', 'e', 'l'].map((c) => `${x.ord}.1.${c}`).filter((g, q) => x.off & (1 << q) && !held.has(g)))
  const ink = on.flatMap((x) =>
    x.lines.flatMap(([y, , , items]) =>
      items
        .filter((it) => 'src' in it || /\S/.test(it.s))
        .map((it) => ({ ord: x.ord, y, x0: it.x, x1: it.x + ('src' in it ? (it.src[3] - it.src[1]) * it.k : advance(it.size, it.s.trimEnd())) })),
    ),
  )
  const met = ink.flatMap((a, i) =>
    ink.slice(i + 1).flatMap((b) => (a.ord !== b.ord && Math.abs(a.y - b.y) < 1 && a.x0 < b.x1 - 0.5 && b.x0 < a.x1 - 0.5 ? [[a.ord, b.ord]] : [])),
  )
  return { twice, lacking, met }
}
/** the name of the i-th line of a paper that sets each name on a line of its own: its marks left to right, the glyphs TeX set
 *  between them, and the small letters on its line from its first mark on (the class's word), each with its group */
function lineOf(made: Made, i: number) {
  const { part, names, marks, end, page, groups } = namesInk(made)
  const name = names[i]!
  const mine = marks.filter((b) => b.after === name.ord).sort((a, b) => a.box[0] - b.box[0])
  const last = end.get(name.ord)!
  const at = (j: number) => ({ u: page.glyphs[j]!.u, group: groups.glyphs[j] ?? null })
  const after = page.glyphs.flatMap((g, j) => (Math.abs(g.y - last.y) < 1 && g.x0 > mine[0]!.box[0] - 0.5 ? [j] : []))
  const from = Math.max(...mine.map((b) => b.box[2])) - 0.5
  const word = after.filter((j) => /[a-z]/.test(page.glyphs[j]!.u)).map(at)
  const between = after.filter((j) => page.glyphs[j]!.x0 > mine[0]!.box[2] - 0.5 && page.glyphs[j]!.x1 < from).map(at)
  /** the capitals a ground has on it */
  const capitals = after.filter((j) => /[A-Z]/.test(page.glyphs[j]!.u)).map(at)
  const member = made.members.find((x) => x.ord === name.ord)!
  return { part, name, mine, last, word, between, capitals, member }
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
      // (and as far under its line's baseline as TeX set it under the name's: the mark hangs 6 pt under it)
      expect(Math.abs(lowerOff(d.crop!, mine, end.get(name.ord)!.y)), `name ${name.ord}`).toBeLessThan(0.5)
    }
    expect(unsound(made, page)).toEqual({ twice: [], lacking: [], met: [] })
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
  const line = (i: number) => lineOf(made, i)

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

describe.skipIf(!docker)('a mark is whole: a box over a box, the letters on a ground; a rule under the next word is one member’s', () => {
  let made: Made
  beforeAll(async () => {
    made = await prepared(MARKS_PAPER, [['marks.cls', MARKS_CLASS]])
  }, 900_000)

  it.each([
    ['a rule under the class’s word', 0],
    ['a thin rule before the class’s word', 1],
    ['a thin bar glued between the name and the class’s word', 6],
  ])('%s is listed once, by the name: the name and the word are both laid again, the word after the name', (_, i) => {
    const { part, name, mine, word, member } = lineOf(made, i)
    expect(mine.map((b) => [b.group, listings(made, b.index)])).toEqual([[`${name.ord}.1.e`, 1]])
    expect([...member.elBoxes.keys()]).toEqual(['~'])
    // (the word is another member's text, every letter of it, and it is said again: no ink unit took the rule with it)
    expect(word.map((g) => g.u).join('')).toBe('reviewer')
    const its = new Set(word.map((g) => g.group))
    expect(its.size).toBe(1)
    expect([...its][0]).toMatch(/^\d+\.1\.t$/)
    expect(Number([...its][0]!.split('.')[0])).not.toBe(name.ord)
    const page = laid(made, part, 1)
    expect(unsound(made, page)).toEqual({ twice: [], lacking: [], met: [] })
    const runs = page.flatMap((x) => (x.state === 'laid' ? x.lines.flatMap(([, , , items]) => items.map((it) => ('src' in it ? '' : it.s.trim()))) : []))
    expect(runs.filter((r) => r === 'REVIEWER').length).toBe(3)
    expect(cropsOver(page, mine[0]!.box)).toEqual([drawn(page, name.ord, mine).crop])
  })

  it('dark letters on a ground the paper writes after the name: the ground and its letters are that piece’s, drawn in one crop', () => {
    const { part, name, mine, capitals, last, member } = lineOf(made, 2)
    const piece = made.units.find((u) => u.id === name.text)!.content.flatMap((p) => (p.t === 'el' ? [p.id] : []))
    expect(piece.length).toBe(1)
    expect(mine.map((b) => [b.group, listings(made, b.index)])).toEqual([[`${name.ord}.1.e`, 1]])
    expect(capitals).toEqual(['I', 'D'].map((u) => ({ u, group: `${name.ord}.1.e` })))
    // (the piece the source writes holds them, the ground and both letters: no trail of the class's, and no unit of the letters)
    expect([[...member.elBoxes.keys()], [...member.els].map(([id, l]) => [id, l.length])]).toEqual([piece, [[piece[0], 2]]])
    const page = laid(made, part, 1)
    const d = drawn(page, name.ord, mine)
    expect({ state: d.state, piece: (d.crop as { piece?: string } | undefined)?.piece }).toEqual({ state: 'laid', piece: piece[0] })
    expect(cropsOver(page, mine[0]!.box)).toEqual([d.crop])
    expect(Math.abs(lowerOff(d.crop!, mine, last.y))).toBeLessThan(0.5)
    expect(unsound(made, page)).toEqual({ twice: [], lacking: [], met: [] })
  })

  it('white letters on a ground: the ground and its letters are that piece’s, and no unit is made of the letters', () => {
    const { name, mine, capitals, member } = lineOf(made, 3)
    const piece = made.units.find((u) => u.id === name.text)!.content.flatMap((p) => (p.t === 'el' ? [p.id] : []))
    expect(mine.map((b) => [b.group, listings(made, b.index)])).toEqual([[`${name.ord}.1.e`, 1]])
    expect(capitals).toEqual(['I', 'D'].map((u) => ({ u, group: `${name.ord}.1.e` })))
    expect([[...member.elBoxes.keys()], [...member.els].map(([id, l]) => [id, l.length])]).toEqual([piece, [[piece[0], 2]]])
    expect(made.units.filter((u) => u.kind !== 'author' && u.content.some((p) => p.t === 'text' && /\bID\b/.test(p.s)))).toEqual([])
  })

  it('a block over a block, a point of white between the two: both are the name’s, drawn once in one crop', () => {
    const { part, name, mine, last } = lineOf(made, 4)
    expect(mine.length).toBe(2)
    // (the upper one stands over the line, off it: within the lower one across)
    expect(Math.min(...mine.map((b) => b.box[3])) < Math.max(...mine.map((b) => b.box[1]))).toBe(true)
    expect(mine.map((b) => [b.group, listings(made, b.index)])).toEqual(mine.map(() => [`${name.ord}.1.e`, 1]))
    const page = laid(made, part, 1)
    const d = drawn(page, name.ord, mine)
    expect({ state: d.state, drawnInACrop: !!d.crop }).toEqual({ state: 'laid', drawnInACrop: true })
    for (const b of mine) expect(cropsOver(page, b.box)).toEqual([d.crop])
    expect(Math.abs(lowerOff(d.crop!, mine, last.y))).toBeLessThan(0.5)
    expect(unsound(made, page)).toEqual({ twice: [], lacking: [], met: [] })
  })

  it('a table’s rule under the cell after the name stays the table’s: the block that hangs past it is the name’s, laid smaller', () => {
    const { part, name, mine, last } = lineOf(made, 5)
    expect(mine.length).toBe(2)
    const [block, rule] = mine as [Mark, Mark]
    // (the rule meets the block up and down, under the name's line, and reaches 60 pt past the block; it begins after the
    // name, a column's gap from the block, as a table sets it: the two do not meet across)
    expect(rule.box[3] < last.y && rule.box[1] > block.box[1] && rule.box[2] - block.box[2] > 50).toBe(true)
    expect([block.group, listings(made, block.index)]).toEqual([`${name.ord}.1.e`, 1])
    expect([rule.group, listings(made, rule.index)]).toEqual([null, 0])
    const page = laid(made, part, 1)
    const d = drawn(page, name.ord, [block])
    expect({ state: d.state, drawnInACrop: !!d.crop }).toEqual({ state: 'laid', drawnInACrop: true })
    expect(cropsOver(page, rule.box).filter((c) => covers(c, rule.box))).toEqual([])
    // (the cell holds no longer a name: laid smaller, and the block as far under the line at that scale)
    expect(d.crop!.k).toBeLessThan(0.9)
    expect(Math.abs(lowerOff(d.crop!, [block], last.y))).toBeLessThan(0.5)
    expect(unsound(made, page)).toEqual({ twice: [], lacking: [], met: [] })
  })

  it('a name laid on two lines draws its mark after its last word, as far under that line’s baseline as TeX set it', () => {
    const { part, name, mine, last } = lineOf(made, 7)
    expect(mine.map((b) => [b.group, listings(made, b.index)])).toEqual([[`${name.ord}.1.e`, 1]])
    const page = laid(made, part, 8)
    const d = drawn(page, name.ord, mine)
    expect({ state: d.state, line: d.line, lines: d.lines }).toEqual({ state: 'laid', line: 1, lines: 2 })
    expect(Math.abs(d.gap - (mine[0]!.box[0] - last.x1)), `laid ${d.gap}`).toBeLessThan(0.5)
    expect(Math.abs(lowerOff(d.crop!, mine, last.y))).toBeLessThan(0.5)
    expect(cropsOver(page, mine[0]!.box)).toEqual([d.crop])
  })

  it('a cap painted after its stem, off the line and wider than the stem: the two meet, both the name’s, drawn in one crop', () => {
    const { part, name, mine, last } = lineOf(made, 8)
    expect(mine.length).toBe(2)
    const [cap, stem] = mine as [Mark, Mark]
    // (the cap stands over the line, a point into the stem, and reaches 2 pt past it on each side: more than a word's gap)
    expect(cap.box[1] - last.y > 8.5 && cap.box[1] < stem.box[3]).toBe(true)
    expect(Math.min(stem.box[0] - cap.box[0], cap.box[2] - stem.box[2])).toBeGreaterThan(1.9)
    expect(mine.map((b) => [b.group, listings(made, b.index)])).toEqual(mine.map(() => [`${name.ord}.1.e`, 1]))
    const page = laid(made, part, 1)
    const d = drawn(page, name.ord, mine)
    expect({ state: d.state, drawnInACrop: !!d.crop }).toEqual({ state: 'laid', drawnInACrop: true })
    for (const b of mine) expect(cropsOver(page, b.box)).toEqual([d.crop])
    expect(Math.abs(lowerOff(d.crop!, mine, last.y))).toBeLessThan(0.5)
    expect(unsound(made, page)).toEqual({ twice: [], lacking: [], met: [] })
  })

  it.each([
    ['painted after both', 9],
    ['painted before the second', 10],
  ])('a rule over the white between two marks of a name, %s, meets neither: the marks are the name’s, the rule stays', (_, i) => {
    const { part, name, mine } = lineOf(made, i)
    expect(mine.length).toBe(3)
    const [a, rule, b] = mine as [Mark, Mark, Mark]
    // (within the two marks' extent across, 27 pt from each, and off the line)
    expect(Math.min(rule.box[0] - a.box[2], b.box[0] - rule.box[2])).toBeGreaterThan(20)
    expect(rule.box[1]).toBeGreaterThan(Math.max(a.box[3], b.box[3]) + 1.5)
    expect([a, b].map((q) => [q.group, listings(made, q.index)])).toEqual([a, b].map(() => [`${name.ord}.1.e`, 1]))
    expect([rule.group, listings(made, rule.index)]).toEqual([null, 0])
    const page = laid(made, part, 1)
    const d = drawn(page, name.ord, [a, b])
    expect({ state: d.state, drawnInACrop: !!d.crop }).toEqual({ state: 'laid', drawnInACrop: true })
    expect(cropsOver(page, rule.box)).toEqual([])
    expect(unsound(made, page)).toEqual({ twice: [], lacking: [], met: [] })
  })

  it.each([
    ['painted whole before the word', 11, 'examiner', 1],
    ['its second part painted between two letters of the word', 14, 'surveyor', 2],
    ['both its parts painted before the word', 16, 'explorer', 2],
  ])('a ground under the first letters alone of the class’s word, %s, stays with its word: no member’s, the word another member’s, whole', (_, i, text, n) => {
    const { part, name, mine, last, word } = lineOf(made, i)
    // (the letter the text goes on with lies on it: the text's ground, every part of it, left where TeX painted it)
    expect(mine.map((b) => [b.group, listings(made, b.index)])).toEqual(Array.from({ length: n }, () => [null, 0]))
    // (the word is glued, its first letter on the ground and its last one past it)
    const letters = made.pages[0]!.glyphs.filter((g) => Math.abs(g.y - last.y) < 1 && g.x0 > mine[0]!.box[0] - 0.5)
    expect(letters.map((g) => g.u).join('')).toBe(text)
    expect(letters[0]!.x1 < mine[0]!.box[2] && letters.at(-1)!.x0 > mine.at(-1)!.box[2]).toBe(true)
    // (no letter of it is the name's: one member's text, every letter, and one unit says it whole)
    const its = new Set(word.map((g) => g.group))
    expect([word.length, its.size]).toEqual([8, 1])
    expect([...its][0]).toMatch(/^\d+\.1\.t$/)
    expect(Number([...its][0]!.split('.')[0])).not.toBe(name.ord)
    const texts = made.units.flatMap((u) => u.content.flatMap((p) => (p.t === 'text' && p.s.includes(text.slice(3)) ? [p.s.trim()] : [])))
    expect(texts).toEqual([text])
    const page = laid(made, part, 1)
    expect(unsound(made, page)).toEqual({ twice: [], lacking: [], met: [] })
    // (no crop draws the ground: it is painted once, where it stood, under the word said again)
    for (const b of mine) expect(cropsOver(page, b.box)).toEqual([])
  })

  it('two grounds after a raised mark, a digit on each, under the start of the class’s word: both go back, and the digits with them; the raised mark alone is the name’s', () => {
    const { part, name, mine, last, word, member } = lineOf(made, 17)
    // (the letter the text goes on with lies on the first ground: it goes back, the ground taken after it too)
    expect(mine.map((b) => [b.group, listings(made, b.index)])).toEqual([[null, 0], [null, 0]])
    expect(word.map((g) => g.u).join('')).toBe('observer')
    // (the trail is cut to its length at the first ground: the raised letter before it stays the name's, the digit on each
    // ground does not, though a digit on a box is kept as a script is while the box is the name's)
    expect([[...member.elBoxes.keys()], [...member.els].map(([id, l]) => [id, l.length])]).toEqual([[], [['~', 1]]])
    const [x0, , x1] = mine[0]!.box
    const near = (u: string, from: number, to: number) =>
      made.pages[0]!.glyphs.flatMap((g, j) =>
        g.u === u && g.x0 > from && g.x1 < to && g.y > last.y - 1 && g.y < last.y + last.size ? [made.groups[0]!.glyphs[j] ?? null] : [],
      )
    expect(near('t', x0 - 8, x0 + 0.5)).toEqual([`${name.ord}.1.e`])
    const digits = near('1', x0 - 0.5, x1)
    expect(digits.length).toBe(2)
    for (const group of [...digits, ...word.map((g) => g.group)]) expect(group).not.toBe(`${name.ord}.1.e`)
    const page = laid(made, part, 1)
    expect(unsound(made, page)).toEqual({ twice: [], lacking: [], met: [] })
    // (no crop of the name's shows a ground: the raised digit is the text's own element, cropped where it stood)
    const names = page.find((x) => x.ord === name.ord)!.lines.flatMap(([, , , its]) => its)
    for (const b of mine) expect(cropsOver(page, b.box).filter((c) => names.includes(c))).toEqual([])
  })

  it('a digit on a ground after the name, a word past a gap after it: the ground and its digit are the name’s, drawn in one crop; the word is not', () => {
    const { part, name, mine, word, member } = lineOf(made, 18)
    expect(mine.map((b) => [b.group, listings(made, b.index)])).toEqual([[`${name.ord}.1.e`, 1]])
    // (a glyph of no letter on a box taken is kept as a script is, whatever follows: the badge's number)
    expect([[...member.elBoxes.keys()], [...member.els].map(([id, l]) => [id, l.length])]).toEqual([['~'], [['~', 1]]])
    const [x0, , x1] = mine[0]!.box
    const digit = made.pages[0]!.glyphs.flatMap((g, j) => (g.u === '7' && g.x0 > x0 - 0.5 && g.x1 < x1 + 0.5 ? [made.groups[0]!.glyphs[j] ?? null] : []))
    expect(digit).toEqual([`${name.ord}.1.e`])
    expect(word.map((g) => g.u).join('')).toBe('narrator')
    const its = new Set(word.map((g) => g.group))
    expect([...its].length).toBe(1)
    expect([...its][0]).toMatch(/^\d+\.1\.t$/)
    expect(Number([...its][0]!.split('.')[0])).not.toBe(name.ord)
    const page = laid(made, part, 1)
    const d = drawn(page, name.ord, mine)
    expect({ state: d.state, drawnInACrop: !!d.crop }).toEqual({ state: 'laid', drawnInACrop: true })
    expect(cropsOver(page, mine[0]!.box)).toEqual([d.crop])
    expect(unsound(made, page)).toEqual({ twice: [], lacking: [], met: [] })
  })

  it('letters on a ground the paper writes after the name, a raised one among them and a word glued after: that piece’s, all of it, drawn once', () => {
    const { part, name, mine, capitals, word, member, last } = lineOf(made, 15)
    const piece = made.units.find((u) => u.id === name.text)!.content.flatMap((p) => (p.t === 'el' ? [p.id] : []))
    expect(piece.length).toBe(1)
    expect(mine.map((b) => [b.group, listings(made, b.index)])).toEqual([[`${name.ord}.1.e`, 1]])
    // (what TeX glued to the name is the name's as the glyph rule says, the ground it stands on with it: the two letters, the
    // raised one on the ground too, and the word after it, no gap before it; no unit is made of any of it)
    expect(`${capitals.map((g) => g.u).join('')} ${word.map((g) => g.u).join('')}`).toBe('ID time')
    const [x0, , x1] = mine[0]!.box
    const raised = made.pages[0]!.glyphs.flatMap((g, j) =>
      g.u === 't' && g.y - last.y > 1 && g.y - last.y < last.size && g.x0 > x0 && g.x1 < x1 + 0.5 ? [made.groups[0]!.glyphs[j] ?? null] : [],
    )
    expect(raised.length).toBe(1)
    expect([...new Set([...capitals, ...word].map((g) => g.group).concat(raised))]).toEqual([`${name.ord}.1.e`])
    expect([[...member.elBoxes.keys()], [...member.els].map(([id, l]) => [id, l.length])]).toEqual([piece, [[piece[0], 7]]])
    expect(made.units.filter((u) => u.kind !== 'author' && u.content.some((p) => p.t === 'text' && /\b(ID|time)\b/.test(p.s)))).toEqual([])
    const page = laid(made, part, 1)
    const d = drawn(page, name.ord, mine)
    expect({ state: d.state, piece: (d.crop as { piece?: string } | undefined)?.piece }).toEqual({ state: 'laid', piece: piece[0] })
    expect(cropsOver(page, mine[0]!.box)).toEqual([d.crop])
    expect(unsound(made, page)).toEqual({ twice: [], lacking: [], met: [] })
  })

  it('a block over a block, 5 pt of white between the two, less than a line: both are the name’s, drawn once in one crop', () => {
    const { part, name, mine, last } = lineOf(made, 12)
    expect(mine.length).toBe(2)
    // (the upper one stands off the line, over the lower one across, more than a word's gap from it)
    const white = Math.max(...mine.map((b) => b.box[1])) - Math.min(...mine.map((b) => b.box[3]))
    expect(white > 4.5 && white < last.size).toBe(true)
    expect(mine.map((b) => [b.group, listings(made, b.index)])).toEqual(mine.map(() => [`${name.ord}.1.e`, 1]))
    const page = laid(made, part, 1)
    const d = drawn(page, name.ord, mine)
    expect({ state: d.state, drawnInACrop: !!d.crop }).toEqual({ state: 'laid', drawnInACrop: true })
    for (const b of mine) expect(cropsOver(page, b.box)).toEqual([d.crop])
    expect(Math.abs(lowerOff(d.crop!, mine, last.y))).toBeLessThan(0.5)
    expect(unsound(made, page)).toEqual({ twice: [], lacking: [], met: [] })
  })

  it('a rule painted right after a mark, 30 pt under it and within it across, meets nothing of the name’s and stays', () => {
    const { part, name, mine, last } = lineOf(made, 13)
    expect(mine.map((b) => [b.group, listings(made, b.index)])).toEqual([[`${name.ord}.1.e`, 1]])
    const pg = made.pages[0]!
    const [x0, , x1] = mine[0]!.box
    const under = Array.from(pg.kinds, (_, i) => i).filter((i) => {
      const [a, b, c, d] = [0, 1, 2, 3].map((k) => pg.boxes[4 * i + k] as number) as Box
      return ((pg.kinds[i] as number) >= 0 || pg.kinds[i] === -3) && a > x0 && c < x1 && d < last.y - 20 && b > last.y - 40
    })
    expect(under.length).toBe(1)
    expect([made.groups[0]!.boxes[under[0]!] ?? null, listings(made, under[0]!)]).toEqual([null, 0])
    const page = laid(made, part, 1)
    const d = drawn(page, name.ord, mine)
    expect({ state: d.state, drawnInACrop: !!d.crop }).toEqual({ state: 'laid', drawnInACrop: true })
    // (the crop is the mark's, not the 38 pt down to the rule)
    expect(d.crop!.src[4] - d.crop!.src[2]).toBeLessThan(10)
    expect(unsound(made, page)).toEqual({ twice: [], lacking: [], met: [] })
  })
})
