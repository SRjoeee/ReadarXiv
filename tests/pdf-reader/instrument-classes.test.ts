// The instrument adapter states each element's class as today's reader reads its source (layer2.mjs phClass2, texToText2,
// resolvePlaceholders' symbol and footnote mark), so that the part carries it and no rule of the typesetter reads a source.
import { describe, expect, it } from 'vitest'
import { displayStop, isInkless } from '../../packages/engine/src/instrument/mt.ts'
import {
  boundedEmpty,
  classesOf,
  contentOf,
  elementKindOf,
  FORCED_BREAK,
  glueOf,
  glyphPiecesOf,
  inklessPieces,
  outsidePieces,
  placesOf,
  spansOf,
  splitInkOf,
  statedInkOf,
  tailInkOf,
  textsOf,
} from '../../packages/engine/src/instrument/instrument.ts'
import { classOf as marksClassOf } from '../../packages/engine/src/marks/marks.ts'
import { BACKREF_LIST, phPiece, type SourcePiece } from '../../packages/engine/src/source/latex-front.ts'
import { todayAnswers } from './helpers/today-answers.ts'

/** today's answers on this test's own sources (src/pdf-reader/engine/layer-proto/layer2.mjs phClassProven, texToText2 and
 *  glueOf, layer-proto/tex.mjs FORCED_BREAK, translate/mt.mjs serialize), recorded before the cut-over deleted them
 *  (tests/fixtures/today/instrument-classes.json): the adapter's copies are held equal to them */
const todayAnswer = todayAnswers('instrument-classes')

/** a placeholder as the source reader makes it: whether it is a forced break stated on it (phPiece, §18.75), which the adapter
 *  reads (its kind, `brk`) where it once read the source */
const ph = (src: string) => phPiece(src)
/** a piece's class alone, the source's other facts aside */
const classOnly = ([k, c]: [string, Record<string, unknown>]) => {
  const { glue, cmd, bare, brk, note, same, colour, nested, ...rest } = c
  void [glue, cmd, bare, brk, note, same, colour, nested]
  return [k, rest] as const
}
describe('the instrument adapter’s element classes', () => {
  it('states the class, the copy text, a symbol’s drawing and a footnote’s mark, by piece id', () => {
    const got = new Map(
      (classesOf as unknown as (p: unknown[]) => [string, Record<string, unknown>][])([
        { t: 'text', s: 'see ' },
        ph('\\cite{a,b}'),
        ph('\\ref{fig:1}'),
        ph('$x^2$'),
        ph('$\\times$'),
        ph('$^\\dagger$'),
        ph('\\footnotemark[3]'),
        ph('\\quad'),
        ph('\\ie'),
        ph('$\\dmodel$'),
        ph('\\%'),
      ]).map(classOnly),
    )
    expect(got.get('0')).toBeUndefined()
    expect(got.get('1')).toEqual({ cls: 'cite', copy: '[·]' })
    expect(got.get('2')).toEqual({ cls: 'num', copy: '?' })
    expect(got.get('3')).toEqual({ cls: 'other', copy: 'x²' })
    expect(got.get('4')).toEqual({ cls: 'symbol', copy: '×', sym: ['×'] })
    expect(got.get('5')).toEqual({ cls: 'symbol', copy: '^†', sym: ['†', true] })
    expect(got.get('6')).toEqual({ cls: 'num', copy: '³', mark: true })
    expect(got.get('7')).toEqual({ cls: 'space', copy: ' ' })
    expect(got.get('8')).toEqual({ cls: 'macro', copy: 'i.e.' })
    expect(got.get('9')).toEqual({ cls: 'other', unknown: true })
    expect(got.get('10')).toEqual({ cls: 'symbol', copy: '%', sym: ['%'] })
    expect(new Map((classesOf([ph('\\url{http://a.b/c}')]) as unknown as [string, Record<string, unknown>][]).map(classOnly)).get('0')).toEqual({ cls: 'other', copy: 'http://a.b/c', literal: true })
  })
  it('reads a character TeX sets as written as itself, never as a script’s mark: `\\_` an underscore, a verbatim argument’s `_`', () => {
    // (texToText2 reads `_x` as the subscript "ₓ", after reading `\_` as "_": an identifier's copy text, what a reader selects on
    // its crop, was "conv3ₓ" for `conv3\_x` (1512.03385v1), "verify_boundaryₗaw" for `verify\_boundary\_law`, and a path's
    // "data/currentₛodaₚrotocol.json" (2610.20808v1's `\path{…}`, which TeX sets character by character). LaTeX's `\_` and
    // `\textunderscore` set the underscore, in text and in math (`\nfss@text`), and a verbatim argument (\url, \path, \verb,
    // \lstinline: textPieceOf's) sets its `_` and `^` as written; a bare `_` in a formula stays TeX's subscript)
    const copies = (srcs: string[]) =>
      (classesOf(srcs.map(ph)) as unknown as [string, Record<string, unknown>][]).map(([, c]) => c.copy)
    expect(
      copies([
        'conv3\\_x',
        'verify\\_boundary\\_law',
        '\\texttt{"video\\_ids"}',
        '\\{retained\\_evidence\\}',
        '$warmup\\_steps=4000$',
        'run\\textunderscore id',
        '\\path{data/current_soda_protocol.json}',
        '\\url{http://a.b/x_1^2}',
        '$s_i$',
      ]),
    ).toEqual([
      'conv3_x',
      'verify_boundary_law',
      '"video_ids"',
      '{retained_evidence}',
      'warmup_steps=4000',
      'run_id',
      'data/current_soda_protocol.json',
      'http://a.b/x_1^2',
      'sᵢ',
    ])
  })
  it('reads each source as layer2.mjs does (its copy held equal to phClassProven and texToText2)', () => {
    const srcs = ['\\cite{a,b}', '\\citep[p.~3]{a}', '\\ref{x}', '\\eqref{e}', '$x$', '$\\sqrt{\\dmodel}$', '$\\frac{a}{b}$', '$\\sum_{\\alpha}^{\\beta}$', '$\\Sigma$', '\\~{n}', '\\"u', '$\\downarrow$', '\\[ a = b \\]', '\\begin{equation}y=F(x)\\label{eq:1}\\end{equation}', '\\bert{}', '$\\cla$', '\\textbf{x}', '\\hspace{1em}', '\\vspace{-2mm}', '\\&', '\\\\', '$$', '$^{1}$', '\\url{http://a.b}']
    for (const [k, c] of classesOf(srcs.map(ph))) {
      const src = srcs[Number(k)]!
      const want = todayAnswer<{ cls: string; unknown?: boolean }>('phClassProven', src)
      expect([c.cls, c.unknown ?? false, c.copy ?? '']).toEqual([want.cls, want.unknown ?? false, todayAnswer<string>('texToText2', src) || ''])
    }
  })
  it('states what the other rules read of a source: its glue, command, a forced break, a citation’s note, its identity, its colour', () => {
    const pieces = [
      ph('\\,'),
      ph('\\hspace{2em}'),
      ph('\\bfseries'),
      ph('\\\\'),
      ph('\\citep[see][p.~3]{a}'),
      ph('\\cref*{fig:1}'),
      ph('\\citep[see][p.~3]{a}'),
      { t: 'open', src: '\\href{http://a.b}{' },
      { t: 'text', s: 'x' },
      { t: 'close', src: '}' },
      ph('\\color{red}'),
    ]
    const got = new Map(classesOf(pieces, new Map([[10, 0xff0000]])))
    expect(got.get('0')).toMatchObject({ glue: [1 / 6, 'em'] })
    expect(got.get('1')).toMatchObject({ glue: [2, 'em', 1], cmd: 'hspace' })
    expect(got.get('2')).toMatchObject({ cmd: 'bfseries', bare: true })
    expect(got.get('3')).toMatchObject({ brk: true })
    expect(got.get('4')).toMatchObject({ cmd: 'citep', note: 'p. 3' })
    expect(got.get('4')!.same).toBeUndefined()
    expect(got.get('5')).toMatchObject({ cmd: 'cref*' })
    expect(got.get('6')).toMatchObject({ same: '4' })
    expect(got.get('10')).toMatchObject({ cmd: 'color', colour: 0xff0000 })
    expect(spansOf(pieces as never, new Map([[7, 0x0000ff]]))).toEqual([
      ['7', { cmd: 'href', colour: 0x0000ff, to: { url: 'http://a.b/' } }],
    ])
  })
  it('states a link group’s target where its source names it, as today’s link match reads it (linkKindOf, urlOf)', () => {
    const open = (src: string) => ({ t: 'open', src })
    const close = { t: 'close', src: '}' }
    const x = { t: 'text', s: 'x' }
    const pieces = [
      // (an \href's address, TeX's escapes undone, in the WHATWG parser's form; with hyperref's options)
      open('\\href{https://Example.org/a\\_b\\#c}{'),
      x,
      close,
      open('\\href[pdfnewwindow]{mailto:a@b.org}{'),
      x,
      close,
      // (a \hyperlink's destination by its name, as the part states a named one: JSON)
      open('\\hyperlink{intro}{'),
      x,
      close,
      // (a \url group's text)
      open('\\url{'),
      { t: 'text', s: 'https://example.org/x' },
      close,
      // (none: a \hyperref, whose destination is its label's anchor; an address written with a command, which only TeX expands;
      // one that is no absolute URL; a style group)
      open('\\hyperref[sec:a]{'),
      x,
      close,
      open('\\href{\\myurl/x}{'),
      x,
      close,
      open('\\href{paper.pdf}{'),
      x,
      close,
      open('\\textbf{'),
      x,
      close,
    ]
    expect(spansOf(pieces as never).map(([k, c]) => [k, c.to ?? null])).toEqual([
      ['0', { url: 'https://example.org/a_b#c' }],
      ['3', { url: 'mailto:a@b.org' }],
      ['6', { dest: '"intro"' }],
      ['9', { url: 'https://example.org/x' }],
      ['12', null],
      ['15', null],
      ['18', null],
      ['21', null],
    ])
  })
  it('reads glue and forced breaks as today’s functions do (its copies held equal to layer2.mjs glueOf and tex.mjs FORCED_BREAK)', () => {
    const srcs = ['\\,', '\\:', '\\;', '\\enspace', '\\thinspace', '\\quad', '\\qquad', '\\hspace{1em}', '\\hspace*{0.5cm}', '\\hskip 3pt plus 1pt', '\\kern-2pt', '\\kern 2bp', '\\hspace{\\fill}', '\\\\', '\\\\[2pt]', '\\\\*', '\\newline', '\\linebreak', '$x$']
    for (const s of srcs) {
      expect(glueOf(s)).toEqual(todayAnswer('glueOf', s))
      expect(FORCED_BREAK.test(s)).toBe(todayAnswer<boolean>('FORCED_BREAK.test', s))
    }
  })
})

// (the kind a bundle's element states, which a translator's sentence cutter reads it by: today's cutter read a tie and a
// forced break as a space, the package's read them, kind `other`, as a word, and cut `R.~S.~Sutton` after its initials; lane
// fig-cut 2026-11-10)
describe('the kind the adapter states of an element', () => {
  it('a tie is a space and a forced line break a break, as TeX sets them; any other today’s classOf’s, `other` for none', () => {
    expect(elementKindOf(ph('~'))).toBe('space')
    // (and states it a tie, TeX's \penalty10000 and interword glue, which no line breaks at; a control space `\ ` is a space a
    // line may break at, no tie: El.tie, the typesetter's no-break)
    const ties = new Map(classesOf([ph('~'), ph('\\ '), ph('\\,')]))
    expect(ties.get('0')).toMatchObject({ cls: 'space', tie: true })
    expect(ties.get('1')?.tie).toBeUndefined()
    expect(ties.get('2')?.tie).toBeUndefined()
    for (const s of ['\\\\', '\\\\*', '\\\\[2pt]', '\\newline']) expect(elementKindOf(ph(s))).toBe('break')
    expect(elementKindOf(ph('\\ref{fig:std}'))).toBe('ref')
    expect(elementKindOf(ph('\\cite{x}'))).toBe('cite')
    for (const s of ['\\vspace{6pt}', '\\noindent', '\\label{x}']) expect(elementKindOf(ph(s))).toBe('other')
    for (const s of ['\\item', '\\ ', '\\quad', '\\linebreak', '$x$', '\\textsc{Blip}', '\\url{a.b}', '\\footnote{x}', '~~'])
      expect(elementKindOf(ph(s))).toBe(marksClassOf(ph(s)) ?? 'other')
  })
})

describe('a control sequence \\urldef defines, shown by a later piece of its unit (url.sty)', () => {
  // (ACM-Reference-Format's `\urldef\tempurl%\n\url{https://doi.org/…}` then `\showDOI{\tempurl}`: \urldef stores the URL as \url
  // sets it, robust, and the macro sets that; read by its command, a paper's own macro, the piece was a text macro drawn as text,
  // the DOI flat over one line and its link annotations not paired with it: 2610.22065v1 p7 t126, 2402.10294v1's references)
  const pieces = [
    { t: 'text', s: 'A. Author. 2021. A title.\n' },
    ph('\\newblock'),
    ph('\\urldef'),
    ph('\\tempurl'),
    ph('\\url{https://doi.org/10.1145/3411764.3445131}'),
    { t: 'text', s: '\n' },
    ph('\\showDOI{\\tempurl}'),
    ph('\\showURL{%\n\\tempurl}'),
    ph('\\other{\\tempurlx}'),
  ]
  it('states the piece that sets it a URL, the URL its copy, as a \\url piece is', () => {
    const got = new Map((classesOf as unknown as (p: unknown[]) => [string, Record<string, unknown>][])(pieces))
    const url = got.get('4')!
    for (const k of ['6', '7']) {
      expect(got.get(k), k).toMatchObject({ cls: url.cls, literal: true, url: true, copy: 'https://doi.org/10.1145/3411764.3445131' })
      expect(got.get(k)!.unknown, k).toBeUndefined()
    }
    expect(got.get('6')!.cmd).toBe('showDOI')
    expect(got.get('8')).toMatchObject({ cls: 'umacro', unknown: true })
    expect(got.get('8')!.url).toBeUndefined()
  })
})

describe('the instrument adapter’s places', () => {
  it('closes a head macro’s span at its unit’s start point, opens a trailing one’s at its unit’s end point', () => {
    // (a head macro's point \\axthpk's, p3.0a, closed by 3s; two head pieces, p4.0a and p4.1a, each to the next; a trailing
    // macro's point after its group, p5.2g, its span from 5e; a placeholder's own two points as before; an opening alone after the
    // start no head piece's)
    const pt = (name: string, glyph: number) => ({ name, glyph })
    const pages = [
      { points: [pt('p3.0a', 0), pt('3s', 5), pt('p3.2a', 8), pt('3e', 12), pt('p4.0a', 12), pt('p4.1a', 16), pt('4s', 20)] },
      { points: [pt('5s', 0), pt('p5.1a', 3), pt('p5.1b', 4), pt('5e', 9), pt('p5.2g', 9)] },
    ]
    const by = (u: number, k: string) => placesOf(pages as never, 6).filter(x => x.unit === u && x.piece === k).map(x => [x.page, x.glyph, x.end])
    expect(by(3, '0')).toEqual([[1, 0, false], [1, 5, true]])
    expect(by(3, '2')).toEqual([[1, 8, false]])
    expect(by(4, '0')).toEqual([[1, 12, false], [1, 16, true]])
    expect(by(4, '1')).toEqual([[1, 16, false], [1, 20, true]])
    expect(by(5, '1')).toEqual([[2, 3, false], [2, 4, true]])
    expect(by(5, '2')).toEqual([[2, 9, false], [2, 9, true]])
    // (no glyph but a painted box between: an icon the macro set, so no span is stated; 2610.19159v1's github logo)
    const icon = [{ points: [{ name: 'p6.0a', glyph: 4, box: 2 }, { name: '6s', glyph: 4, box: 3 }, { name: '6e', glyph: 9, box: 3 }, { name: 'p6.3g', glyph: 9, box: 4 }] }]
    const got = placesOf(icon, 7)
    expect(got.map(x => [x.piece, x.end])).toEqual([['0', false]])
  })
})

describe('the texts the marking’s probe showed, as the adapter reads them', () => {
  // (the box and the lab hand the adapter markedOfPaper's options, whose texts are readInkTexts' [source, text] pairs; the marks
  // file holds them flat. Read as flat, the pairs were an empty map: no macro's text reached the ownership, and a cell that opens
  // with a paper's macro (1810.04805v2's `\bertbase (Single)`, MR 5b) kept its macro's ink in no group, its table the original's)
  it('takes markedOfPaper’s pairs, the marks file’s flat list and a Map alike', () => {
    const want = new Map([
      ['\\bertbase', 'BERTBASE'],
      ['\\natexlab{a}', 'a'],
    ])
    expect(textsOf([...want])).toEqual(want)
    expect(textsOf([...want].flat())).toEqual(want)
    expect(textsOf(want)).toBe(want)
    expect(textsOf(undefined)).toBeNull()
    expect(textsOf([])).toEqual(new Map())
  })
})

describe('the piece of a cell’s lead macro’s glyphs (own.mjs MR 5b’s `.p`, before the start point, no point of its own)', () => {
  // (a cell that opens with a paper's macro: no mark goes before it (a mark before \multicolumn's \omit is refused), so its ink
  // stands before the cell's start point with no point of its unit open; own.mjs claims it `.p` by the text the probe showed the
  // macro sets, and its piece is the lead piece that text spells: 1810.04805v2 p7 `\bertbase (Single)`, whose element had no ink)
  const glyphs = (s: string) => [...s].map((u) => ({ u }))
  const at = (n: number, end: number) => ({ points: [{ name: 't5s', glyph: n }, { name: 't5e', glyph: end }] })
  const cell = (...pieces: SourcePiece[]) => {
    const units: { kind: string; pieces: SourcePiece[] }[] = []
    units[5] = { kind: 'cell', pieces }
    return units
  }
  const texts = new Map([
    ['\\bertbase', 'BERTBASE'],
    ['\\cmark', 'OK'],
  ])
  it('gives the lead piece the glyphs its text spells, nearest the start first', () => {
    const units = cell(ph('\\bertbase'), { t: 'text', s: ' (Single)' })
    const row = [...Array(8).fill('u5.p'), ...Array(8).fill('u5')]
    const got = glyphPiecesOf({ ...at(8, 16), glyphs: glyphs('BERTBASE(Single)') } as never, row, { units, texts, names: new Set(['t5s', 't5e']) })
    expect([...got]).toEqual([...Array(8).fill(0), ...Array(8).fill(-1)])
  })
  it('splits a lead of two macros by their texts, a text symbol between them the text’s', () => {
    const units = cell(ph('\\cmark'), ph('\\#'), ph('\\bertbase'), { t: 'text', s: ' x' })
    const row = ['u5.p', 'u5.p', 'u5', ...Array(8).fill('u5.p'), 'u5']
    const got = glyphPiecesOf({ ...at(11, 12), glyphs: glyphs('OK#BERTBASEx') } as never, row, { units, texts, names: new Set(['t5s', 't5e']) })
    expect([...got]).toEqual([0, 0, -1, ...Array(8).fill(2), -1])
  })
  it('reads a head piece’s glyphs against its text case aside, as today’s maker finds it (small capitals)', () => {
    // (2608.06701v1 p2: a paragraph that opens with `\\approach`, \\textsc{LivePlan}: the probe shows "LivePlan", the page's
    // small capitals read "LIVEPLAN"; make.mjs besideMarks compares both in lower case (charsOf), so its piece's ink was found
    // and drawn as the page reads it, where the probe's letters stood in for it with none)
    const para: { kind: string; pieces: SourcePiece[] }[] = []
    para[5] = { kind: 'para', pieces: [ph('\\approach'), { t: 'text', s: ' has three parts.' }] }
    const row = [...Array(8).fill('u5.p'), ...Array(4).fill('u5')]
    const got = glyphPiecesOf({ ...at(8, 12), glyphs: glyphs('LIVEPLANhas.') } as never, row, {
      units: para,
      texts: new Map([['\\approach', 'LivePlan']]),
      names: new Set(['t5s', 't5e']),
    })
    expect([...got]).toEqual([...Array(8).fill(0), ...Array(4).fill(-1)])
  })
  it('gives none where the text does not spell the run, or the piece has a point of its own', () => {
    const units = cell(ph('\\bertbase'), { t: 'text', s: ' (Single)' })
    const row = [...Array(9).fill('u5.p'), 'u5']
    const pg = { ...at(9, 10), glyphs: glyphs('BERTLARGEx') }
    expect([...glyphPiecesOf(pg as never, row, { units, texts, names: new Set() })]).toEqual(Array(10).fill(-1))
    const own = { points: [{ name: 'p5.0a', glyph: 0 }, ...at(8, 16).points], glyphs: glyphs('BERTBASE(Single)') }
    const row2 = [...Array(8).fill('u5.p'), ...Array(8).fill('u5')]
    expect([...glyphPiecesOf(own as never, row2, { units, texts, names: new Set(['p5.0a']) })]).toEqual([...Array(8).fill(0), ...Array(8).fill(-1)])
  })
})

describe('the piece of a footnote call’s mark TeX gave no point after the unit’s last word (own.mjs MR 4b’s `.p`)', () => {
  // (2610.35877v1's abstract ends `…deployment law\footnotemark`: no mark around the call (TeX's answer), its raised "1" right after
  // the end point claimed `.p` with no point of its unit open, so no piece: the element had no ink, and with an element of no ink
  // and none stated set the abstract was left English. Its glyphs are the one tail piece's)
  const glyphs = (s: string) => [...s].map((u) => ({ u }))
  const unitsOf = (pieces: SourcePiece[]) => {
    const units: { kind: string; pieces: SourcePiece[] }[] = []
    units[5] = { kind: 'abstract', pieces }
    return units
  }
  const pg = { points: [{ name: '5s', glyph: 0 }, { name: '5e', glyph: 5 }], glyphs: glyphs('step.1') }
  const row = [...Array(5).fill('u5'), 'u5.p']
  it('gives them to the unit’s one tail piece, a footnote’s call of no point', () => {
    const got = glyphPiecesOf(pg as never, row, { units: unitsOf([{ t: 'text', s: 'step.' }, ph('\\footnotemark'), { t: 'text', s: '\n' }]), names: new Set(['5s', '5e']) })
    expect([...got]).toEqual([-1, -1, -1, -1, -1, 1])
  })
  it('gives them the call where an earlier piece of the unit closed on the page (S1’s last opened piece is no owner past the end)', () => {
    // (2610.35877v1 p1: the "1" went to the abstract's piece 15, closed long before, its last opened point on the page)
    const units = unitsOf([{ t: 'text', s: 'a ' }, ph('$x$'), { t: 'text', s: '.' }, ph('\\footnotemark')])
    const page = { points: [{ name: '5s', glyph: 0 }, { name: 'p5.1a', glyph: 1 }, { name: 'p5.1b', glyph: 2 }, { name: '5e', glyph: 3 }], glyphs: glyphs('ax.1') }
    const got = glyphPiecesOf(page as never, ['u5', 'u5.p', 'u5', 'u5.p'], { units, names: new Set(['5s', 'p5.1a', 'p5.1b', '5e']) })
    expect([...got]).toEqual([-1, 1, -1, 3])
  })
  it('gives none where the tail holds two calls, or the call has a point of its own', () => {
    const two = unitsOf([{ t: 'text', s: 'step.' }, ph('\\footnotemark'), ph('\\footnotemark')])
    expect([...glyphPiecesOf(pg as never, row, { units: two, names: new Set(['5s', '5e']) })]).toEqual(Array(6).fill(-1))
    const marked = unitsOf([{ t: 'text', s: 'step.' }, ph('\\footnotemark')])
    expect([...glyphPiecesOf(pg as never, row, { units: marked, names: new Set(['5s', '5e', 'n5.1a']) })]).toEqual(Array(6).fill(-1))
  })
})

describe('the piece of a glyph a page after its opening point (TeX’s stream runs on across a page break)', () => {
  // (marks.mjs puts a placeholder's opening point before the glue in front of it, so where TeX breaks the line there and the
  // break is a page's, the point `p<u>.<k>a` stands at the previous page's end and the piece's glyphs on the next: read one page
  // at a time, no point of the unit was open there and every glyph got no piece, held as A's ink in no group, the translation
  // drawn over it (2608.16117v1 p11's 𝒫ᵢ(1) = (α₁, β₁), 2609.36054v2 p13, 2610.20967v1 p4); and a piece TeX broke over the
  // break, its glyphs on both pages (2610.10069v1 p10's citation), lost the next page's)
  const glyphs = (s: string) => [...s].map((u) => ({ u }))
  it('keeps a point opened on one page open on the next, until it closes', () => {
    const open = new Map()
    const p1 = { points: [{ name: 'p5.3a', glyph: 4 }], glyphs: glyphs('With') }
    const p2 = { points: [{ name: 'p5.3b', glyph: 3 }], glyphs: glyphs('x=1 is') }
    expect([...glyphPiecesOf(p1 as never, Array(4).fill('u5'), { open })]).toEqual(Array(4).fill(-1))
    const got = glyphPiecesOf(p2 as never, [...Array(3).fill('u5.p'), ...Array(3).fill('u5')], { open })
    expect([...got]).toEqual([3, 3, 3, -1, -1, -1])
  })
  it('gives a piece broken over the break its glyphs on both pages', () => {
    const open = new Map()
    const p1 = { points: [{ name: 'p5.1a', glyph: 2 }], glyphs: glyphs('a (Mc') }
    const p2 = { points: [{ name: 'p5.1b', glyph: 7 }], glyphs: glyphs('Fadden) is') }
    expect([...glyphPiecesOf(p1 as never, ['u5', 'u5', 'u5.p', 'u5.p', 'u5.p'], { open })]).toEqual([-1, -1, 1, 1, 1])
    const got = glyphPiecesOf(p2 as never, [...Array(7).fill('u5.p'), ...Array(3).fill('u5')], { open })
    expect([...got]).toEqual([...Array(7).fill(1), -1, -1, -1])
  })
})

describe('a piece with no point of its own, between the nearest points TeX shipped around it (Instrument `empty`)', () => {
  // (TeX's points bound what TeX set: every piece of a unit lies between the nearest two in its unit's source order, a piece's
  // own, the unit's start and end, else the page's stream's; nothing of the unit's or of no unit's between them, the pieces
  // between set nothing. 2402.10294v1's ACM references: `\urldef\tempurl` after `\showISBNx`, a macro that may read ahead, have
  // no point; the end point and `\showDOI`'s opening one hold nothing between them, wherever TeX broke the line before the DOI,
  // which a reading of the line beside the end mark took for the entry's ink: 19 of its 86 references English)
  type G = { u: string }
  const glyphs = (s: string): G[] => [...s].map((u) => ({ u }))
  const pt = (name: string, glyph: number, box = 0) => ({ name, glyph, box })
  const owners = (row: (string | null)[]) => {
    const O = { unit: new Int32Array(row.length).fill(-1), role: new Uint8Array(row.length), piece: new Int32Array(row.length).fill(-1) }
    row.forEach((g, j) => {
      const m = /^u(\d+)(?:\.(\d+))?$/.exec(g ?? '')
      if (!m) return
      O.unit[j] = Number(m[1])
      O.role[j] = m[2] === undefined ? 1 : 2
      if (m[2] !== undefined) O.piece[j] = Number(m[2])
    })
    return O
  }
  const unitsOf = (pieces: unknown[], at = 5) => {
    const units: unknown[] = []
    units[at] = { kind: 'reference', pieces }
    return units
  }
  const run = (pages: { glyphs: G[]; boxes?: number[]; points: unknown[] }[], rows: (string | null)[][], units: unknown[]) =>
    boundedEmpty(
      pages.map((pg) => ({ boxes: [], ...pg })) as never,
      units as never,
      { glyphs: rows.map(owners), boxes: pages.map(() => owners([])) } as never,
    )
  // (the entry's last text, then its tail: \newblock, \showISBNx, \urldef, \tempurl and \url with no point, \showDOI's opening point)
  const entry = [
    { t: 'text', s: 'A. Author. 2021. A title. ACM, 14 pages.\n' },
    ph('\\newblock'),
    { t: 'text', s: '\n' },
    ph('\\showISBNx{9781450380966}'),
    { t: 'text', s: '\n' },
    ph('\\urldef'),
    ph('\\tempurl'),
    ph('\\url{https://doi.org/10.1145/1}'),
    { t: 'text', s: '\n' },
    ph('\\showDOI{\\tempurl}'),
  ]
  it('states every piece between the end point and the next piece’s opening point empty where nothing stands between them', () => {
    // (the DOI starts on the line of the entry's last words: its glyphs the unit's, after the opening point)
    const pages = [{ glyphs: glyphs('pages.https://doi.org'), points: [pt('5s', 0), pt('5e', 6), pt('p5.9a', 6), pt('6s', 21)] }]
    const rows = [[...Array(6).fill('u5'), ...Array(15).fill('u5.9')]]
    expect(run(pages, rows, unitsOf(entry))).toEqual(['1', '3', '5', '6', '7'].map((piece) => ({ unit: 5, piece })))
  })
  it('bounds a piece with its opening point alone by that point and the next one', () => {
    // (`\urldef` after `\newblock`, which reads nothing ahead: its opening point, no closing one, nothing between it and
    // `\showURL`'s opening point; one with its own glyphs there has ink, not stated, and what the pieces after it set is in it)
    const pages = [{ glyphs: glyphs('pages.https://x.org'), points: [pt('5s', 0), pt('5e', 6), pt('p5.5a', 6), pt('p5.9a', 6)] }]
    const rows = [[...Array(6).fill('u5'), ...Array(13).fill('u5.9')]]
    expect(run(pages, rows, unitsOf(entry))).toEqual(['1', '3', '5', '6', '7'].map((piece) => ({ unit: 5, piece })))
    const inked = [{ glyphs: glyphs('pages.Xhttps://x.org'), points: [pt('5s', 0), pt('5e', 6), pt('p5.5a', 6), pt('p5.9a', 7)] }]
    const rows2 = [[...Array(6).fill('u5'), 'u5.5', ...Array(13).fill('u5.9')]]
    expect(run(inked, rows2, unitsOf(entry))).toEqual(['1', '3', '6', '7'].map((piece) => ({ unit: 5, piece })))
  })
  it('states none where a glyph of the unit’s or of no unit’s stands between the two, or the unit’s text does', () => {
    const pages = [{ glyphs: glyphs('pages.ISBNhttps://doi.org'), points: [pt('5s', 0), pt('5e', 6), pt('p5.9a', 10), pt('6s', 25)] }]
    expect(run(pages, [[...Array(6).fill('u5'), ...Array(4).fill(null), ...Array(15).fill('u5.9')]], unitsOf(entry))).toEqual([])
    expect(run(pages, [[...Array(10).fill('u5'), ...Array(15).fill('u5.9')]], unitsOf(entry))).toEqual([])
    // (a paper's macro inside the unit's text, its glyphs the text's: between its two nearest points stands text, unknown)
    const sys = unitsOf([{ t: 'text', s: 'We use ' }, ph('\\sys'), { t: 'text', s: ' here.' }])
    const p2 = [{ glyphs: glyphs('WeuseTensorCasthere.'), points: [pt('5s', 0), pt('5e', 20)] }]
    expect(run(p2, [Array(20).fill('u5')], sys)).toEqual([])
    // (a painted box of no unit's between them: TeX set something, an icon)
    const p3 = [{ glyphs: glyphs('pages.https://doi.org'), boxes: [0, 0, 1, 1], points: [pt('5s', 0, 0), pt('5e', 6, 0), pt('p5.9a', 6, 1), pt('6s', 21, 1)] }]
    expect(run(p3, [[...Array(6).fill('u5'), ...Array(15).fill('u5.9')]], unitsOf(entry))).toEqual([])
  })
  it('bounds a tail piece after the unit’s last point by the stream’s next point, of whatever it is, over a page break', () => {
    const tail = unitsOf([{ t: 'text', s: 'a word.' }, ph('\\endgroup')])
    // (the next unit's start point next: nothing between)
    expect(run([{ glyphs: glyphs('aword.Next'), points: [pt('5s', 0), pt('5e', 6), pt('6s', 6)] }], [[...Array(6).fill('u5'), ...Array(4).fill('u6')]], tail)).toEqual([{ unit: 5, piece: '1' }])
    // (a glyph of another unit's between: the ownership may have given it the piece's ink, as 2608.06701v1 p6's run-in heading
    // `Comparison Against \sage` lost its "SAGE" to the next paragraph's label: unknown)
    expect(run([{ glyphs: glyphs('aword.3Next'), points: [pt('5s', 0), pt('5e', 6), pt('h6s', 7)] }], [[...Array(6).fill('u5'), ...Array(5).fill('u6')]], tail)).toEqual([])
    // (a glyph of no unit's there: unknown)
    expect(run([{ glyphs: glyphs('aword.*Next'), points: [pt('5s', 0), pt('5e', 6), pt('6s', 7)] }], [[...Array(6).fill('u5'), null, ...Array(4).fill('u6')]], tail)).toEqual([])
    // (the end point a page's last, the next point the next page's first, its running head's glyph between)
    const two = [{ glyphs: glyphs('aword.'), points: [pt('5s', 0), pt('5e', 6)] }, { glyphs: glyphs('7Next'), points: [pt('6s', 1)] }]
    expect(run(two, [Array(6).fill('u5'), [null, ...Array(4).fill('u6')]], tail)).toEqual([])
    two[1]!.points = [pt('6s', 0)]
    two[1]!.glyphs = glyphs('Next')
    expect(run(two, [Array(6).fill('u5'), Array(4).fill('u6')], tail)).toEqual([{ unit: 5, piece: '1' }])
  })
  it('bounds a head piece before the unit’s start point by the stream’s point before it', () => {
    // (\begingroup and \sloppy before the start, the unit before's end point the stream's last before it)
    const head = unitsOf([ph('\\begingroup'), ph('\\sloppy'), { t: 'text', s: ' We thank.' }])
    expect(run([{ glyphs: glyphs('end.Wethank.'), points: [pt('4s', 0), pt('4e', 4), pt('5s', 4), pt('5e', 12)] }], [[...Array(4).fill('u4'), ...Array(8).fill('u5')]], head)).toEqual([{ unit: 5, piece: '0' }, { unit: 5, piece: '1' }])
    // (\acknowledgments's heading of no unit's between: unknown)
    const ack = unitsOf([ph('\\acknowledgments'), { t: 'text', s: ' We thank.' }])
    const pages = [{ glyphs: glyphs('end.AcknowledgmentsWethank.'), points: [pt('4e', 4), pt('5s', 19), pt('5e', 27)] }]
    expect(run(pages, [[...Array(4).fill('u4'), ...Array(15).fill(null), ...Array(8).fill('u5')]], ack)).toEqual([])
  })
  it('puts what the pieces after an opening point TeX gave no closing one set in that piece’s ink', () => {
    // (`\cite{a}~\cite{b}`: the first citation's opening point alone (a macro that may read ahead follows it), its glyphs and the
    // tie's between it and the next one's opening point, all the citation's by the ownership)
    const cites = unitsOf([{ t: 'text', s: 'see ' }, ph('\\cite{a}'), ph('\\foo'), ph('\\cite{b}'), { t: 'text', s: ' too.' }])
    const pages = [{ glyphs: glyphs('see[1][2]too.'), points: [pt('5s', 0), pt('p5.1a', 3), pt('p5.3a', 6), pt('p5.3b', 9), pt('5e', 13)] }]
    const rows = [[...Array(3).fill('u5'), ...Array(3).fill('u5.1'), ...Array(3).fill('u5.3'), ...Array(4).fill('u5')]]
    expect(run(pages, rows, cites)).toEqual([{ unit: 5, piece: '2' }])
    // (one of them the unit's text: what \\foo set may be it, unknown)
    rows[0]![5] = 'u5'
    expect(run(pages, rows, cites)).toEqual([])
  })
  it('bounds a piece after an opening point alone by the first glyph of the text after it, where the ownership ends that ink', () => {
    // (2610.20848v1's `\DOIprefix\doi{10.1086/304041}.`: the prefix's opening point alone (a macro that may read ahead), `\doi` no
    // point, the end point after the stop; the prefix's ink to the stop (the maker's reading by what follows), the DOI's in it.
    // With the stop the unit's text between, its references were unproven, 48 of the corpus's English)
    const doi = unitsOf([{ t: 'text', s: 'A. Author. 1997. ApJ 1, 386.\n' }, ph('\\DOIprefix'), ph('\\doi{10.1086/304041}'), { t: 'text', s: '.\n' }])
    const pages = [{ glyphs: glyphs('ApJ1,386.doi:10.1086/1.'), points: [pt('5s', 0), pt('p5.1a', 9), pt('5e', 23)] }]
    const rows = [[...Array(9).fill('u5'), ...Array(13).fill('u5.1'), 'u5']]
    expect(run(pages, rows, doi)).toEqual([{ unit: 5, piece: '2' }])
    // (a glyph of the text's that does not begin the next text: the piece's own, which the ownership read as text, unknown)
    rows[0]![21] = 'u5'
    expect(run(pages, rows, doi)).toEqual([])
  })
  it('reads no unit whose points TeX set more than once', () => {
    const pages = [{ glyphs: glyphs('pages.https://doi.org'), points: [pt('5s', 0), pt('5e', 6), pt('p5.9a', 6), pt('5e', 21)] }]
    expect(run(pages, [[...Array(6).fill('u5'), ...Array(15).fill('u5.9')]], unitsOf(entry))).toEqual([])
  })
  it('bounds a piece by its own opening point alone and the first glyph of the text after it: nothing between, TeX set none', () => {
    // (a paper's macro that sets nothing for its argument, `\gone{…}`: its opening point alone (a paper's macro has no closing
    // mark), the text after it next in its unit's source, and no glyph or painted box between the point and that text's first
    // glyph. 2608.29558v2's and 2608.29782v1's `\delete{…}`: no statement made, their paragraphs unproven, the original's)
    const gone = unitsOf([{ t: 'text', s: 'We set ' }, ph('\\gone{a display and more}'), { t: 'text', s: ' and go on.' }])
    const pages = [{ glyphs: glyphs('Wesetandgoon.'), points: [pt('5s', 0), pt('p5.1a', 5), pt('5e', 13)] }]
    expect(run(pages, [Array(13).fill('u5')], gone)).toEqual([{ unit: 5, piece: '1' }])
    // (a glyph of its own after the point: TeX set ink for it, no statement)
    const inked = [{ glyphs: glyphs('WesetXandgoon.'), points: [pt('5s', 0), pt('p5.1a', 5), pt('5e', 14)] }]
    expect(run(inked, [[...Array(5).fill('u5'), 'u5.1', ...Array(8).fill('u5')]], gone)).toEqual([])
    // (a glyph the ownership read as the unit's text that does not begin the text after it: what TeX set for it, unknown)
    expect(run(inked, [Array(14).fill('u5')], gone)).toEqual([])
    // (a glyph of another unit's first: unknown)
    expect(run(inked, [[...Array(5).fill('u5'), 'u6', ...Array(8).fill('u5')]], gone)).toEqual([])
    // (a painted box between the point and the text: TeX set something, an icon)
    const boxed = [
      {
        glyphs: glyphs('Wesetandgoon.'),
        boxes: [0, 0, 1, 1],
        boxAt: [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1],
        points: [pt('5s', 0, 0), pt('p5.1a', 5, 0), pt('5e', 13, 1)],
      },
    ]
    expect(run(boxed, [Array(13).fill('u5')], gone)).toEqual([])
    // (a display's opening point alone, its rows its own glyphs, then the text: it set ink, no statement)
    const shown = unitsOf([{ t: 'text', s: 'so ' }, ph('\\[x=1\\]'), { t: 'text', s: ' holds.' }])
    const rows = [[...Array(2).fill('u5'), ...Array(3).fill('u5.1'), ...Array(6).fill('u5')]]
    expect(run([{ glyphs: glyphs('sox=1holds.'), points: [pt('5s', 0), pt('p5.1a', 2), pt('5e', 11)] }], rows, shown)).toEqual([])
  })
  it('reads a glyph TeX painted between the bounds as ink whatever its Unicode: a mark of blank or absent Unicode states nothing', () => {
    // (pageInk flags a glyph `blank` by its Unicode alone: a symbol font's mark mapped to a space, a Type 3 glyph of no Unicode
    // paint ink all the same, its outline a box. Read as no ink, the piece would be stated empty, drawn as nothing, and its
    // unit's own mark erased: the review's case on #668)
    const painted = (u: string) => ({ u, blank: true, x0: 30, x1: 34, ix0: 30, ix1: 34, top: 7, bottom: 0 })
    const withMark = (before: string, after: string, u = '') => [...glyphs(before), painted(u), ...glyphs(after)]
    // (a paper's macro of its own opening point alone, the text after it next: its one glyph a mark of blank Unicode)
    const gone = unitsOf([{ t: 'text', s: 'We set ' }, ph('\\mark{}'), { t: 'text', s: ' and go on.' }])
    const p1 = [{ glyphs: withMark('Weset', 'andgoon.'), points: [pt('5s', 0), pt('p5.1a', 5), pt('5e', 14)] }]
    expect(run(p1, [Array(14).fill('u5')], gone)).toEqual([])
    expect(run([{ ...p1[0]!, glyphs: withMark('Weset', 'andgoon.', '\u0000') }], [Array(14).fill('u5')], gone)).toEqual([])
    // (a nested unit's mark after a heading's last text, its one glyph of blank Unicode between the end point and the next start)
    const note = { t: 'nested', pre: '\\thanks{', unit: { kind: 'footnote', pieces: [{ t: 'text', s: 'Funded.' }] }, post: '}' }
    const title = unitsOf([{ t: 'text', s: 'A title' }, note])
    const p2 = [{ glyphs: withMark('Atitle', 'Names'), points: [pt('h5s', 0), pt('h5e', 6), pt('6s', 7)] }]
    expect(run(p2, [[...Array(6).fill('u5'), null, ...Array(5).fill('u6')]], title)).toEqual([])
    // (and a piece of no point of its own between two points, as the statement read before: the painted mark between, nothing)
    const tail = unitsOf([{ t: 'text', s: 'a word.' }, ph('\\endgroup')])
    const p3 = [{ glyphs: withMark('aword.', 'Next'), points: [pt('5s', 0), pt('5e', 6), pt('6s', 7)] }]
    expect(run(p3, [[...Array(6).fill('u5'), null, ...Array(4).fill('u6')]], tail)).toEqual([])
  })
  it('bounds a nested unit’s mark as a placeholder, by its own points or the nearest around it, where nothing stands between', () => {
    // (a heading's `\thanks{…}`, its class setting no mark in the heading: the unit's end point and the next unit's start point,
    // nothing between them. 2608.18760v1's title: no statement made, its title unproven, the original's)
    const note = { t: 'nested', pre: '\\thanks{', unit: { kind: 'footnote', pieces: [{ t: 'text', s: 'Funded.' }] }, post: '}' }
    const title = unitsOf([{ t: 'text', s: 'A title' }, note])
    const heading = (mark: string, row: (string | null)[]) =>
      run([{ glyphs: glyphs(`Atitle${mark}Names`), points: [pt('h5s', 0), pt('h5e', 6), pt('6s', 6 + mark.length)] }], [row], title)
    expect(heading('', [...Array(6).fill('u5'), ...Array(5).fill('u6')])).toEqual([{ unit: 5, piece: '1' }])
    // (its mark set between them, a glyph of no unit's or of the unit's: unknown)
    expect(heading('*', [...Array(6).fill('u5'), null, ...Array(5).fill('u6')])).toEqual([])
    expect(heading('*', [...Array(7).fill('u5'), ...Array(5).fill('u6')])).toEqual([])
    // (its own two points, nothing between them: TeX set no mark; a glyph between them: its mark)
    const inPara = unitsOf([{ t: 'text', s: 'Some words' }, note, { t: 'text', s: ' and more.' }])
    const own = (mark: string, row: (string | null)[]) =>
      run([{ glyphs: glyphs(`Somewords${mark}andmore.`), points: [pt('5s', 0), pt('n5.1a', 9), pt('n5.1b', 9 + mark.length), pt('5e', 17 + mark.length)] }], [row], inPara)
    expect(own('', Array(17).fill('u5'))).toEqual([{ unit: 5, piece: '1' }])
    expect(own('1', [...Array(9).fill('u5'), 'u5.1', ...Array(8).fill('u5')])).toEqual([])
    // (after an opening point alone whose ink runs on to the text after it: the call's raised mark may be in that piece's ink —
    // a macro's glyphs and the call's digit read as one —; a call is drawn from its own ink, so none is stated, where a
    // placeholder of no point there is)
    const after = unitsOf([{ t: 'text', s: 'We use ' }, ph('\\tool{}'), note, { t: 'text', s: ', a system.' }])
    const pages = [{ glyphs: glyphs('WeuseTool1,asystem.'), points: [pt('5s', 0), pt('p5.1a', 5), pt('5e', 19)] }]
    const rows = [[...Array(5).fill('u5'), ...Array(5).fill('u5.1'), ...Array(9).fill('u5')]]
    expect(run(pages, rows, after)).toEqual([])
  })
})

describe('a piece TeX set before its unit’s start point (Instrument `outside`)', () => {
  // (lave.md §2: a piece the marking passes over at the unit's head, before the start point patch sets (latex-front.mjs startOf):
  // whatever TeX set for it stands before the unit's text, which begins at that point, and is never erased with it, as today's
  // OUTSIDE (make.mjs outsideOf): an affiliation's `\textsuperscript{1}`, `\acknowledgments`'s heading on the line above)
  const glyphs = (s: string) => [...s].map((u) => ({ u }))
  const pt = (name: string, glyph: number) => ({ name, glyph, box: 0 })
  const owners = (row: (string | null)[]) => ({
    unit: Int32Array.from(row.map((g) => (g ? Number(/^u(\d+)/.exec(g)![1]) : -1))),
    role: Uint8Array.from(row.map((g) => (!g ? 0 : g.includes('.') ? 2 : 1))),
    piece: Int32Array.from(row.map((g) => (g?.includes('.') ? Number(g.split('.')[1]) : -1))),
  })
  const units: unknown[] = []
  units[5] = { kind: 'affiliation', pieces: [ph('\\textsuperscript{1}'), { t: 'text', s: 'Univ. ' }, ph('\\cite{a}')] }
  units[6] = { kind: 'para', pieces: [ph('\\noindent'), ph('\\ours'), ph('\\ '), { t: 'text', s: 'keeps' }] }
  const run = (pages: { glyphs: { u: string }[]; points: unknown[] }[], rows: (string | null)[][]) =>
    outsidePieces(pages.map((pg) => ({ boxes: [], ...pg })) as never, units as never, { glyphs: rows.map(owners) } as never)
  it('states the unit’s head pieces outside it where its text begins at its start point', () => {
    expect(run([{ glyphs: glyphs('1Univ.'), points: [pt('5s', 1), pt('5e', 6)] }], [[null, ...Array(5).fill('u5')]])).toEqual([{ unit: 5, piece: '0' }])
  })
  it('states none from the first piece that owns a glyph on: its ink moves with the text, and the space after it with both', () => {
    const page = { glyphs: glyphs('Ternkeeps'), points: [pt('p6.1a', 0), pt('6s', 4), pt('6e', 9)] }
    expect(run([page], [[...Array(4).fill('u6.1'), ...Array(5).fill('u6')]])).toEqual([{ unit: 6, piece: '0' }])
    expect(run([page], [[...Array(4).fill(null), ...Array(5).fill('u6')]])).toEqual(['0', '1', '2'].map((piece) => ({ unit: 6, piece })))
  })
  it('states none where TeX set no start point, or the ownership gives the unit text before it', () => {
    expect(run([{ glyphs: glyphs('1Univ.'), points: [pt('5e', 6)] }], [[null, ...Array(5).fill('u5')]])).toEqual([])
    expect(run([{ glyphs: glyphs('1Univ.'), points: [pt('5s', 1), pt('5e', 6)] }], [Array(6).fill('u5')])).toEqual([])
  })
})

describe('the pieces TeX sets no ink for, as the instrument states them (Instrument `empty`)', () => {
  const units: unknown[] = []
  units[3] = {
    kind: 'reference',
    pieces: [
      { t: 'text', s: '\nA. Author and B. Author.\n' },
      ph('\\newblock'),
      { t: 'text', s: ' A title.\n' },
      ph('\\newblock'),
      { t: 'text', s: ' In ' },
      ph('\\sys'),
      ph('~'),
      ph('\\ttfamily'),
      { t: 'text', s: ', 2019.' },
    ],
  }
  const classes = units.map((u) => (u ? new Map(classesOf((u as { pieces: never[] }).pieces)) : null))
  it('states a text macro the marking never marks, its rendering never ink (marks.mjs classOf null), as today’s reader drew it', () => {
    // (a .bbl's \newblock, a declaration: today's file held no row of it and its reader drew it as nothing, proven (tex.mjs
    // inklessOf); stated nothing, the typesetter left every BibTeX entry unproven, English: 2010.11929v2 p10, 20 of 20)
    expect(classes[3]!.get('1')).toMatchObject({ cls: 'umacro', unknown: true })
    expect(inklessPieces(units as never, { classes: classes as never })).toEqual([
      { unit: 3, piece: '1' },
      { unit: 3, piece: '3' },
      { unit: 3, piece: '7' },
    ])
  })
  it('states a paper’s macro the marking marks only where its probe said it sets none; a space never', () => {
    // (\sys is marked: TeX may set its glyphs as the unit's text, which only the probe tells)
    expect(inklessPieces(units as never, { classes: classes as never, inkless: ['\\sys'] })).toEqual([
      { unit: 3, piece: '1' },
      { unit: 3, piece: '3' },
      { unit: 3, piece: '5' },
      { unit: 3, piece: '7' },
    ])
  })
})

describe('the instrument adapter’s wire facts of an element (what today’s wire reads of its source)', () => {
  type El = { t: 'el'; id: string; src: string; stop?: string; silent?: 1 }
  const elsOf = (content: unknown[]): El[] =>
    (content as { t: string; content?: unknown[] }[]).flatMap((p) => (p.t === 'el' ? [p as El] : p.t === 'span' ? elsOf(p.content ?? []) : []))
  it('states a display’s own stop and an element that sets nothing (`silent`), and nothing of a space, a break or a skip', () => {
    const content = contentOf([
      { t: 'text', s: 'We have' },
      ph('\\begin{equation} x = y. \\label{e}\\end{equation}'),
      { t: 'text', s: ' Then ' },
      ph('\\label{sec:a}'),
      ph('\\noindent'),
      { t: 'text', s: ' an exam' },
      ph('\\-'),
      { t: 'text', s: 'ple by Jane' },
      ph('~'),
      { t: 'text', s: 'Doe' },
      ph('\\\\'),
      ph('\\vspace{1em}'),
      { t: 'open', id: 'g', src: '\\textcolor{red}{' },
      ph('\\bfseries'),
      { t: 'text', s: ' word' },
      { t: 'close', id: 'g', src: '}' },
      ph('\\[ a = b \\]'),
      { t: 'text', s: ' and' },
    ] as never)
    const facts = elsOf(content).map((e) => [e.src, e.stop ?? null, e.silent ?? null])
    expect(facts).toEqual([
      ['\\begin{equation} x = y. \\label{e}\\end{equation}', '.', null],
      ['\\label{sec:a}', null, 1],
      ['\\noindent', null, 1],
      ['\\-', null, 1],
      ['~', null, null],
      ['\\\\', null, null],
      ['\\vspace{1em}', null, null],
      ['\\bfseries', null, 1],
      ['\\[ a = b \\]', null, null],
    ])
  })
  it('holds each fact equal to today’s wire: `stop` its displayStop, `silent` its isInkless (on no wire)', () => {
    const srcs = ['\\[ x = 1, \\]', '$$ y. $$', '\\begin{align} a &= b; \\nonumber \\end{align}', '\\begin{equation} z \\end{equation}', '\\begin{equation}\\text{.}\\end{equation}', '$x.$', '\\label{x}', '\\index{y}', '\\noindent', '\\-', '\\@', '\\/', '\\bf', '\\em', '\\small', '\\color{red}', '\\penalty-100', '\\nobreak', '\\allowbreak{}', '\\midrule', '\\cmidrule(lr){2-3}', '\\hline', '\\centering', '\\strut', '~', '\\,', '\\quad', '\\\\', '\\newline', '\\item', '\\vspace{2mm}', '\\hfill', '\\cite{a}', '\\ref{b}', '\\bert{}', '\\&']
    const content = contentOf(srcs.flatMap((s) => [ph(s), { t: 'text', s: ' w ' }]))
    const got = elsOf(content).map((e) => [e.src, e.stop ?? null, !!e.silent])
    expect(got).toEqual(srcs.map((s) => [s, displayStop(s), isInkless(ph(s))]))
    expect(got.filter(([, stop]) => stop).length).toBe(4)
    expect(got.filter(([, , silent]) => silent).length).toBe(18)
  })
  it('states backref’s list after a bibliography entry set after the unit’s text (`after`), with the gap today’s wire puts before it', () => {
    // (latex-front.mjs BACKREF_LIST: the piece the front end ends the entry's first paragraph in, where backref.sty's parscan
    // sets the list after the entry, \BR@@bibitem#1#2\par then \BR@backref; today's wire sends it on no wire and puts it back
    // after the translation, an en space before it, mt.mjs listOf, TRANSLATE_VERSION 7)
    const pieces = [{ t: 'text', s: 'A. Author. A title. In Proc., ' }, ph('5470--5479,'), { t: 'text', s: ' ' }, ph('2022.'), ph(BACKREF_LIST)]
    const content = contentOf(pieces as never)
    const els = elsOf(content) as (El & { after?: string })[]
    expect(els.map((e) => [e.src, e.after ?? null, e.silent ?? null])).toEqual([
      ['5470--5479,', null, null],
      ['2022.', null, null],
      [BACKREF_LIST, ' ', null],
    ])
    const todayWire = todayAnswer<{ back?: unknown[] }>('serialize', { pieces })
    expect(todayWire.back).toEqual([{ t: 'text', tr: true, s: els[2]?.after }, pieces[4]])
  })
})

describe('the ink TeX set past a unit’s end point for its tail pieces that no point bounds (tailInkOf)', () => {
  // (the marking sets a unit's end point after its last text: a piece after it that TeX gave no closing point — a paper's macro
  // that may read ahead, its opening point alone (2608.25210v2 u8's `doi:\vldbdoi`), or one no mark may stand before (2610.21313v1
  // u3's e-mail after `\\`, which reads ahead) — has ink no reading of the ownership's gives anyone: the typesetter drew the
  // translation's DOI over the original's DOI, never erased, 218 device px. TeX states what it sets: its probe's
  // text, a literal piece's characters as written, a text symbol's character; the glyphs right after its start that spell it)
  type G = { u: string }
  const glyphs = (s: string): G[] => [...s].map((u) => ({ u }))
  const pt = (name: string, glyph: number) => ({ name, glyph, box: 0 })
  const owners = (row: (string | null)[]) => {
    const O = { unit: new Int32Array(row.length).fill(-1), role: new Uint8Array(row.length), piece: new Int32Array(row.length).fill(-1) }
    row.forEach((g, j) => {
      const m = /^u(\d+)$/.exec(g ?? '')
      if (m) { O.unit[j] = Number(m[1]); O.role[j] = 1 }
    })
    return O
  }
  const unitAt = (at: number, kind: string, pieces: unknown[]) => {
    const units: unknown[] = []
    units[at] = { kind, pieces }
    return units
  }
  const run = (page: { glyphs: G[]; points: unknown[] }, row: (string | null)[], units: unknown[], classes: [number, [string, unknown][]]) => {
    const by: unknown[] = []
    by[classes[0]] = new Map(classes[1])
    return tailInkOf([{ boxes: [], ...page }] as never, units as never, { glyphs: [owners(row)], classes: by } as never).ink
  }
  const fill = (n: number, g: string | null) => Array(n).fill(g)
  const vldb = unitAt(8, 'footnote', [{ t: 'text', s: 'see doi:' }, ph('\\vldbdoi'), { t: 'close', src: '}' }, { t: 'text', s: ' ' }, ph('\\\\'), { t: 'text', s: '\n' }])
  const doi: [number, [string, unknown][]] = [8, [['1', { cls: 'umacro', unknown: true, text: '10.1/2' }], ['4', { cls: 'space', brk: true }]]]
  const vldbPage = { glyphs: glyphs('seedoi:10.1/2Next'), points: [pt('8s', 0), pt('8e', 7), pt('p8.1a', 7), pt('bs3', 13)] }
  it('gives a macro past the end point the glyphs after its opening point that spell the text TeX showed it sets', () => {
    expect(run(vldbPage, [...fill(7, 'u8'), ...fill(6, null), ...fill(4, 'u9')], vldb, doi)).toEqual([
      { unit: 8, piece: '1', page: 0, glyphs: [7, 8, 9, 10, 11, 12], role: 2 },
    ])
  })
  it('gives a literal piece of no point, its unit’s first of ink past the end point, the glyphs from that point (an e-mail)', () => {
    const units = unitAt(3, 'affiliation', [{ t: 'text', s: 'Haining, China ' }, ph('\\\\'), { t: 'text', s: '\n' }, ph('a@b.cn'), { t: 'close', src: '}' }])
    const page = { glyphs: glyphs('Haining,Chinaa@b.cnKai'), points: [pt('3s', 0), pt('3e', 13), pt('4s', 19)] }
    const got = run(page, [...fill(13, 'u3'), ...fill(6, null), ...fill(3, 'u4')], units, [3, [['1', { cls: 'space', brk: true }], ['3', { cls: 'other', copy: 'a@b.cn', literal: true }]]])
    expect(got).toEqual([{ unit: 3, piece: '3', page: 0, glyphs: [13, 14, 15, 16, 17, 18], role: 2 }])
  })
  it('gives a text symbol’s glyph its unit’s text, as own.mjs does, and nothing past what it sets (a cell’s `\\%` before others’)', () => {
    const units = unitAt(5, 'cell', [{ t: 'text', s: '12.3' }, ph('\\%')])
    const page = { glyphs: glyphs('12.3%0.19'), points: [pt('t5s', 0), pt('t5e', 4), pt('t6s', 9)] }
    expect(run(page, [...fill(4, 'u5'), ...fill(5, null)], units, [5, [['1', { cls: 'symbol', copy: '%', sym: ['%'] }]]])).toEqual([
      { unit: 5, piece: '1', page: 0, glyphs: [4], role: 1 },
    ])
  })
  it('reads the tail pieces in order, each from where the one before it ended', () => {
    const units = unitAt(5, 'para', [{ t: 'text', s: 'at' }, ph('\\%'), { t: 'text', s: ' ' }, ph('a@b.cn')])
    const page = { glyphs: glyphs('at%a@b.cn'), points: [pt('5s', 0), pt('5e', 2), pt('6s', 9)] }
    expect(run(page, [...fill(2, 'u5'), ...fill(7, null)], units, [5, [['1', { cls: 'symbol', copy: '%', sym: ['%'] }], ['3', { cls: 'other', copy: 'a@b.cn', literal: true }]]])).toEqual([
      { unit: 5, piece: '1', page: 0, glyphs: [2], role: 1 },
      { unit: 5, piece: '3', page: 0, glyphs: [3, 4, 5, 6, 7, 8], role: 2 },
    ])
  })
  it('gives none where the glyphs spell otherwise, another unit owns one first, or a point stands before its text ends', () => {
    const row = [...fill(7, 'u8'), ...fill(6, null), ...fill(4, 'u9')]
    expect(run({ ...vldbPage, glyphs: glyphs('seedoi:10.9/2Next') }, row, vldb, doi)).toEqual([])
    expect(run(vldbPage, [...fill(7, 'u8'), 'u9', ...fill(5, null), ...fill(4, 'u9')], vldb, doi)).toEqual([])
    expect(run({ ...vldbPage, points: [pt('8s', 0), pt('8e', 7), pt('p8.1a', 7), pt('9s', 10)] }, row, vldb, doi)).toEqual([])
  })
  it('gives none where TeX states no text for it, nor to a piece after it with no point of its own', () => {
    // (\inst{1}'s copy is the reader's reading of its source, no statement of TeX's: the e-mail after it has no known start)
    const units = unitAt(5, 'author', [{ t: 'text', s: 'Ann' }, ph('\\inst{1}'), ph('a@b.cn')])
    const page = { glyphs: glyphs('Ann1a@b.cn'), points: [pt('5s', 0), pt('5e', 3), pt('6s', 10)] }
    expect(run(page, [...fill(3, 'u5'), ...fill(7, null)], units, [5, [['1', { cls: 'other', copy: '1' }], ['2', { cls: 'other', copy: 'a@b.cn', literal: true }]]])).toEqual([])
  })
  it('spells it case aside, as TeX may set a macro’s text in capitals its probe’s box does not (2010.11929v2’s heading)', () => {
    const units = unitAt(5, 'heading', [{ t: 'text', s: 'Inspecting ' }, ph('\\oursfull{}')])
    const page = { glyphs: glyphs('InspectingVISIONTRANSFORMERNext'), points: [pt('h5s', 0), pt('h5e', 10), pt('p5.1a', 10), pt('6s', 27)] }
    expect(run(page, [...fill(10, 'u5'), ...fill(17, null), ...fill(4, 'u6')], units, [5, [['1', { cls: 'umacro', unknown: true, text: 'Vision Transformer' }]]])).toEqual([
      { unit: 5, piece: '1', page: 0, glyphs: Array.from({ length: 17 }, (_, j) => 10 + j), role: 2 },
    ])
  })
  it('gives a macro TeX bounded by the end point and its point after its group the glyphs between them, no unit’s', () => {
    // (\axttg: the end point its opening point, a point after the group it stands in its closing one; 2610.19159v1 u1264)
    const units = unitAt(5, 'para', [{ t: 'text', s: 'word' }, ph('\\mark{Lenient}')])
    const page = { glyphs: glyphs('word(Lenient)Next'), points: [pt('5s', 0), pt('5e', 4), pt('p5.1g', 13), pt('6s', 13)] }
    expect(run(page, [...fill(4, 'u5'), ...fill(9, null), ...fill(4, 'u6')], units, [5, [['1', { cls: 'other' }]]])).toEqual([
      { unit: 5, piece: '1', page: 0, glyphs: [4, 5, 6, 7, 8, 9, 10, 11, 12], role: 2 },
    ])
  })
  it('names a text macro past the end point whose ink it does not find: its glyphs are no text of its unit’s', () => {
    // (2608.06701v1 u133, `Comparison Against \sage`: "SAGE" the next paragraph's label by the ownership; the probe's text drawn
    // as the heading's, beside the label's "SAGE:" kept. Not where its own two points bound it: TeX's span says what it set)
    const by: unknown[] = []
    by[8] = new Map(doi[1])
    const got = tailInkOf([{ boxes: [], ...vldbPage }] as never, vldb as never, { glyphs: [owners([...fill(7, 'u8'), ...fill(6, 'u9'), ...fill(4, 'u9')])], classes: by } as never)
    expect(got).toEqual({ ink: [], unfound: [{ unit: 8, piece: '1' }] })
    const bounded = { ...vldbPage, points: [...vldbPage.points.slice(0, 3), pt('p8.1b', 13)] }
    expect(tailInkOf([{ boxes: [], ...bounded }] as never, vldb as never, { glyphs: [owners([...fill(7, 'u8'), ...fill(10, 'u9')])], classes: by } as never)).toEqual({ ink: [], unfound: [] })
  })
  it('leaves a piece its own two points bound, or the ownership gave ink, as it is, and reads on past its closing point', () => {
    const units = unitAt(5, 'para', [{ t: 'text', s: 'at' }, ph('\\cite{x}'), ph('\\%')])
    const page = { glyphs: glyphs('at[1]%Next'), points: [pt('5s', 0), pt('5e', 2), pt('p5.1a', 2), pt('p5.1b', 5), pt('6s', 6)] }
    const row = [...fill(2, 'u5'), ...fill(3, null), null, ...fill(4, 'u6')]
    expect(run(page, row, units, [5, [['1', { cls: 'cite' }], ['2', { cls: 'symbol', copy: '%', sym: ['%'] }]]])).toEqual([{ unit: 5, piece: '2', page: 0, glyphs: [5], role: 1 }])
  })
})

describe('a paper’s macro whose text TeX states and whose ink no reading found, read by that text (statedInkOf)', () => {
  // (stated a text with no ink, the element was drawn as that text while what TeX set for it stayed painted beside the
  // translation, or was another unit's ink and showed twice. It is read where TeX set it: from its own opening point, else its
  // unit's mark before it on its side, to the stream's next point; the first glyphs there that spell its text decide)
  type G = { u: string }
  const glyphs = (s: string): G[] => [...s].map((u) => ({ u }))
  const pt = (name: string, glyph: number) => ({ name, glyph, box: 0 })
  // (an owner as `u<unit>` its text, `u<unit>.l` its label, `u<unit>.e` its element role naming no piece, `u<unit>.<piece>` that
  // piece's element; null no unit's)
  const owners = (row: (string | null)[]) => {
    const O = { unit: new Int32Array(row.length).fill(-1), role: new Uint8Array(row.length), piece: new Int32Array(row.length).fill(-1) }
    row.forEach((g, j) => {
      const m = /^u(\d+)(?:\.(l|e|\d+))?$/.exec(g ?? '')
      if (!m) return
      O.unit[j] = Number(m[1])
      O.role[j] = m[2] === undefined ? 1 : m[2] === 'l' ? 4 : 2
      if (m[2] !== undefined && /^\d+$/.test(m[2])) O.piece[j] = Number(m[2])
    })
    return O
  }
  const fill = (n: number, g: string | null) => Array(n).fill(g)
  const text = (s: string) => ({ t: 'text', s })
  type Case = { kind: string; pieces: unknown[]; classes: [string, unknown][] }
  const run = (page: { glyphs: G[]; points: unknown[] }, row: (string | null)[], cases: Record<number, Case>, outside: { unit: number; piece: string }[] = []) => {
    const units: unknown[] = [],
      by: unknown[] = []
    for (const [u, c] of Object.entries(cases)) {
      units[Number(u)] = { kind: c.kind, pieces: c.pieces }
      by[Number(u)] = new Map(c.classes)
    }
    return statedInkOf([{ boxes: [], ...page }] as never, units as never, { glyphs: [owners(row)], classes: by, outside } as never)
  }
  const none = { ink: [], unstated: [] }
  it('gives a macro of no ink the glyphs after its own point that spell the text TeX states, no unit’s', () => {
    // (a caption's last macro past the end point, its opening point alone, the ask's text; and one of no point of its own past
    // the end point, read from that point)
    const caption = { kind: 'caption', pieces: [text('A plot. '), ph('\\seecolour')], classes: [['1', { cls: 'umacro', unknown: true, told: 'Seenincolour.' }]] } satisfies Case
    const page = { glyphs: glyphs('Aplot.Seenincolour.Next'), points: [pt('4s', 0), pt('4e', 6), pt('p4.1a', 6), pt('5s', 19)] }
    expect(run(page, [...fill(6, 'u4'), ...fill(13, null), ...fill(4, 'u5')], { 4: caption })).toEqual({
      ink: [{ unit: 4, piece: '1', page: 0, glyphs: Array.from({ length: 13 }, (_, j) => 6 + j), role: 2 }],
      unstated: [],
    })
    const para = { kind: 'para', pieces: [text('Done'), ph('\\qedword')], classes: [['1', { cls: 'umacro', unknown: true, told: 'QED' }]] } satisfies Case
    const after = { glyphs: glyphs('DoneQEDNext'), points: [pt('6s', 0), pt('6e', 4), pt('7s', 7)] }
    expect(run(after, [...fill(4, 'u6'), ...fill(3, null), ...fill(4, 'u7')], { 6: para })).toEqual({
      ink: [{ unit: 6, piece: '1', page: 0, glyphs: [4, 5, 6], role: 2 }],
      unstated: [],
    })
  })
  it('gives a macro before its unit’s start point the last run before that point that spells its text (a table’s row head)', () => {
    // (the marking passes over a cell's head: its macro is set before the cell's start point, after the stream's point before)
    const cell = { kind: 'cell', pieces: [ph('\\method'), text(' (ours)')], classes: [['0', { cls: 'umacro', unknown: true, text: 'Tool' }]] } satisfies Case
    const page = { glyphs: glyphs('NameTool/Tool(ours)'), points: [pt('t11s', 0), pt('t11e', 4), pt('t12s', 13), pt('t12e', 19)] }
    expect(run(page, [...fill(4, 'u11'), ...fill(9, null), ...fill(6, 'u12')], { 12: cell }, [{ unit: 12, piece: '0' }])).toEqual({
      ink: [{ unit: 12, piece: '0', page: 0, glyphs: [9, 10, 11, 12], role: 2 }],
      unstated: [],
    })
  })
  it('reads the macros before one start point from the last back, each before the run of the one after it (two row heads, one’s text the other’s beginning)', () => {
    // (TeX set them in the source's order: the earlier one's glyphs are the first "Tool", not the "Tool" its neighbour's begin with)
    const cell = {
      kind: 'cell',
      pieces: [ph('\\method'), ph('\\methodplus'), text(' (ours)')],
      classes: [
        ['0', { cls: 'umacro', unknown: true, text: 'Tool' }],
        ['1', { cls: 'umacro', unknown: true, text: 'ToolPlus' }],
      ],
    } satisfies Case
    const page = { glyphs: glyphs('NameToolToolPlus(ours)'), points: [pt('t11s', 0), pt('t11e', 4), pt('t12s', 16), pt('t12e', 22)] }
    const outside = [{ unit: 12, piece: '0' }, { unit: 12, piece: '1' }]
    expect(run(page, [...fill(4, 'u11'), ...fill(12, null), ...fill(6, 'u12')], { 12: cell }, outside)).toEqual({
      ink: [
        { unit: 12, piece: '0', page: 0, glyphs: [4, 5, 6, 7], role: 2 },
        { unit: 12, piece: '1', page: 0, glyphs: [8, 9, 10, 11, 12, 13, 14, 15], role: 2 },
      ],
      unstated: [],
    })
    // (a text that overlaps itself: the last run is read from the start point back, "AAA" the last three of "AAAA")
    const twin = {
      kind: 'cell',
      pieces: [ph('\\one'), ph('\\three'), text(' (ours)')],
      classes: [
        ['0', { cls: 'umacro', unknown: true, text: 'A' }],
        ['1', { cls: 'umacro', unknown: true, text: 'AAA' }],
      ],
    } satisfies Case
    const same = { glyphs: glyphs('NameAAAA(ours)'), points: [pt('t11s', 0), pt('t11e', 4), pt('t12s', 8), pt('t12e', 14)] }
    expect(run(same, [...fill(4, 'u11'), ...fill(4, null), ...fill(6, 'u12')], { 12: twin }, outside)).toEqual({
      ink: [
        { unit: 12, piece: '0', page: 0, glyphs: [4], role: 2 },
        { unit: 12, piece: '1', page: 0, glyphs: [5, 6, 7], role: 2 },
      ],
      unstated: [],
    })
  })
  it('leaves it as it is where its unit’s own text spells it on another page, or with the hyphen of a word TeX broke', () => {
    // (a paragraph over two pages, its text macro set on the second as the unit's text: the first page spells it nowhere)
    const para = { kind: 'para', pieces: [text('We use '), ph('\\name'), text(' here.')], classes: [['1', { cls: 'umacro', unknown: true, text: 'Name' }]] } satisfies Case
    const units: unknown[] = [],
      by: unknown[] = []
    units[5] = { kind: para.kind, pieces: para.pieces }
    by[5] = new Map(para.classes)
    const first = { boxes: [], glyphs: glyphs('Weuse'), points: [pt('5s', 0)] }
    const second = { boxes: [], glyphs: glyphs('Namehere.Next'), points: [pt('5e', 9), pt('6s', 9)] }
    const two = [owners(fill(5, 'u5')), owners([...fill(9, 'u5'), ...fill(4, 'u6')])]
    expect(statedInkOf([first, second] as never, units as never, { glyphs: two, classes: by } as never)).toEqual(none)
    // (the same under a footnote of the first page, whose points end the reading there)
    const noted = { boxes: [], glyphs: glyphs('WeuseNote'), points: [pt('5s', 0), pt('7s', 5), pt('7e', 9)] }
    const under = [owners([...fill(5, 'u5'), ...fill(4, 'u7')]), two[1]!]
    expect(statedInkOf([noted, second] as never, units as never, { glyphs: under, classes: by } as never)).toEqual(none)
    // (its unit's text spells it nowhere: TeX set that text nowhere)
    expect(run({ glyphs: first.glyphs, points: first.points }, fill(5, 'u5'), { 5: para })).toEqual({ ink: [], unstated: [{ unit: 5, piece: '1' }] })
    // (a word TeX broke at a line's end: its hyphen is no character of the text stated)
    const long = { kind: 'para', pieces: [text('We use '), ph('\\name'), text(' here.')], classes: [['1', { cls: 'umacro', unknown: true, text: 'Representation' }]] } satisfies Case
    expect(run({ glyphs: glyphs('WeuseRepre-sentationhere.'), points: [pt('5s', 0), pt('5e', 25)] }, fill(25, 'u5'), { 5: long })).toEqual(none)
  })
  it('gives it the glyphs its unit’s element role holds with no piece (a caption’s leading macro)', () => {
    const caption = { kind: 'caption', pieces: [ph('\\frameword'), text(' of the input.')], classes: [['0', { cls: 'umacro', unknown: true, text: 'Frame' }]] } satisfies Case
    const page = { glyphs: glyphs('Table1:Frameoftheinput.'), points: [pt('3s', 12), pt('3e', 23)] }
    expect(run(page, [...fill(7, 'u3.l'), ...fill(5, 'u3.e'), ...fill(11, 'u3')], { 3: caption }, [{ unit: 3, piece: '0' }])).toEqual({
      ink: [{ unit: 3, piece: '0', page: 0, glyphs: [7, 8, 9, 10, 11], role: 2 }],
      unstated: [],
    })
  })
  it('leaves it as it is where the glyphs that spell it are its unit’s own text or label, in its reading or on its page (a title’s macro)', () => {
    // (its unit's text, read from the start point: a text macro's glyphs, the unit's text)
    const para = { kind: 'para', pieces: [text('We call it '), ph('\\name'), text(' here.')], classes: [['1', { cls: 'umacro', unknown: true, text: 'Name' }]] } satisfies Case
    expect(run({ glyphs: glyphs('WecallitNamehere.'), points: [pt('5s', 0), pt('5e', 17)] }, fill(17, 'u5'), { 5: para })).toEqual(none)
    // (its unit's label before the start point: a proof's name)
    const proof = { kind: 'para', pieces: [ph('\\proofname'), text(' Trivial.')], classes: [['0', { cls: 'umacro', unknown: true, text: 'Proof.' }]] } satisfies Case
    const page = { glyphs: glyphs('Proof.Trivial.'), points: [pt('6s', 6), pt('6e', 14)] }
    expect(run(page, [...fill(6, 'u6.l'), ...fill(8, 'u6')], { 6: proof }, [{ unit: 6, piece: '0' }])).toEqual(none)
    // (a title's macro whose opening point TeX set after its text: nothing in its reading spells it, its unit's text does on the page)
    const title = { kind: 'heading', pieces: [ph('\\sys'), text(': a system')], classes: [['0', { cls: 'umacro', unknown: true, text: 'Sys' }]] } satisfies Case
    const top = { glyphs: glyphs('Sys:asystemAnn'), points: [pt('h0s', 0), pt('p0.0a', 11), pt('h0e', 11), pt('1s', 11)] }
    expect(run(top, [...fill(11, 'u0'), ...fill(3, 'u1')], { 0: title })).toEqual(none)
  })
  it('reads past a run already another element’s ink of its unit (a second `\\sep`)', () => {
    const words = {
      kind: 'para',
      pieces: [text('alpha'), ph('\\sep'), text(' beta'), ph('\\sep'), text(' gamma')],
      classes: [
        ['1', { cls: 'umacro', unknown: true, told: ',' }],
        ['3', { cls: 'umacro', unknown: true, told: ',' }],
      ],
    } satisfies Case
    const page = { glyphs: glyphs('alpha,beta,gamma'), points: [pt('9s', 0), pt('9e', 16)] }
    expect(run(page, [...fill(5, 'u9'), 'u9.1', ...fill(4, 'u9'), null, ...fill(5, 'u9')], { 9: words })).toEqual({
      ink: [{ unit: 9, piece: '3', page: 0, glyphs: [10], role: 2 }],
      unstated: [],
    })
  })
  it('states no text for it, the probe’s nor the ask’s, where the glyphs that spell it are another unit’s (a run-in label)', () => {
    // (a run-in heading's last macro, past its end point: the glyphs after its opening point that spell it are the next
    // paragraph's label; the ask's text and the probe's alike)
    const page = { glyphs: glyphs('AgainstSAGE:Text'), points: [pt('h7s', 0), pt('h7e', 7), pt('p7.1a', 7), pt('8s', 12)] }
    const row = [...fill(7, 'u7'), ...fill(5, 'u8.l'), ...fill(4, 'u8')]
    for (const stated of [{ told: 'SAGE' }, { text: 'SAGE' }]) {
      const heading = { kind: 'heading', pieces: [text('Against '), ph('\\sage')], classes: [['1', { cls: 'umacro', unknown: true, ...stated }]] } satisfies Case
      expect(run(page, row, { 7: heading })).toEqual({ ink: [], unstated: [{ unit: 7, piece: '1' }] })
    }
  })
  it('states no text for it where nothing between its mark and the stream’s next point spells it (the probe’s date, a counter’s value)', () => {
    // (the probe's date, set where the document's own date stands)
    const dated = { kind: 'para', pieces: [ph('\\today'), text(' Draft.')], classes: [['0', { cls: 'umacro', unknown: true, text: 'May1,2026' }]] } satisfies Case
    const page = { glyphs: glyphs('June3,2026Draft.'), points: [pt('2s', 10), pt('2e', 16)] }
    expect(run(page, [...fill(10, null), ...fill(6, 'u2')], { 2: dated }, [{ unit: 2, piece: '0' }])).toEqual({ ink: [], unstated: [{ unit: 2, piece: '0' }] })
    // (the probe's value of a counter, where another unit's name holds what TeX set)
    const caption = { kind: 'caption', pieces: [ph('\\thetable'), text(': results')], classes: [['0', { cls: 'umacro', unknown: true, text: '0' }]] } satisfies Case
    const named = { glyphs: glyphs('S1:results'), points: [pt('4s', 2)] }
    expect(run(named, [...fill(2, 'u9'), ...fill(8, 'u4')], { 4: caption }, [{ unit: 4, piece: '0' }])).toEqual({ ink: [], unstated: [{ unit: 4, piece: '0' }] })
  })
  it('leaves a piece with no mark of its unit to read from as it is', () => {
    const para = { kind: 'para', pieces: [text('a '), ph('\\x'), text(' b')], classes: [['1', { cls: 'umacro', unknown: true, text: 'X' }]] } satisfies Case
    expect(run({ glyphs: glyphs('aXb'), points: [] }, fill(3, null), { 3: para })).toEqual(none)
    // (before startOf's piece and not set before the start point (the unit's text begins before it): no mark on its side)
    const head = { kind: 'para', pieces: [ph('\\x'), text(' word')], classes: [['0', { cls: 'umacro', unknown: true, text: 'X' }]] } satisfies Case
    expect(run({ glyphs: glyphs('1.Xword'), points: [pt('3s', 3), pt('3e', 7)] }, [...fill(2, 'u3'), null, ...fill(4, 'u3')], { 3: head })).toEqual(none)
  })
  it('leaves a piece its own closing point or its point after its group bounds as it is, and every piece of a unit whose points TeX set twice', () => {
    // (its own points state its ink, the ownership's reading between them: TeX set nothing there)
    const para = { kind: 'para', pieces: [text('see '), ph('\\name'), text(' now')], classes: [['1', { cls: 'umacro', unknown: true, text: 'Name' }]] } satisfies Case
    const row = [...fill(3, 'u5'), ...fill(4, null), ...fill(3, 'u5')]
    expect(run({ glyphs: glyphs('seeNamenow'), points: [pt('5s', 0), pt('p5.1a', 3), pt('p5.1b', 3), pt('5e', 10)] }, row, { 5: para })).toEqual(none)
    expect(run({ glyphs: glyphs('seeNamenow'), points: [pt('5s', 0), pt('5e', 3), pt('p5.1g', 3)] }, row, { 5: para })).toEqual(none)
    // (a unit TeX set twice: which of its places a point names is not stated)
    expect(run({ glyphs: glyphs('seeNamenow'), points: [pt('5s', 0), pt('p5.1a', 3), pt('5e', 10), pt('5s', 10)] }, row, { 5: para })).toEqual(none)
  })
})

describe('the ink of a macro of its opening point alone and the one unmarked piece after it (splitInkOf)', () => {
  // (2608.25210v2 u41, `We introduce \sys\footnote{…}, a provenance …`: \sys may read ahead, so its opening point is alone and no
  // mark may stand before the call after it; own.mjs parts the two by \sys's text only where its next mark is the unit's next
  // one, and here the unit runs on past the column's end: "BLIP" and the call's "3" stayed the unit's text, the call had no ink,
  // and the typesetter left the paragraph English on p2 and p3 (owner comment #50). TeX states \sys's text (its probe's) and the
  // text after the call as written: the call's ink is what stands between them)
  type G = { u: string }
  const glyphs = (s: string): G[] => [...s].map((u) => ({ u }))
  const pt = (name: string, glyph: number) => ({ name, glyph, box: 0 })
  const owners = (row: (string | null)[]) => {
    const O = { unit: new Int32Array(row.length).fill(-1), role: new Uint8Array(row.length), piece: new Int32Array(row.length).fill(-1) }
    row.forEach((g, j) => {
      const m = /^u(\d+)(?:\.(\d+))?$/.exec(g ?? '')
      if (!m) return
      O.unit[j] = Number(m[1])
      O.role[j] = m[2] === undefined ? 1 : 2
      if (m[2] !== undefined) O.piece[j] = Number(m[2])
    })
    return O
  }
  const blip = (pieces: unknown[]) => {
    const units: unknown[] = []
    units[41] = { kind: 'para', pieces }
    return units
  }
  const source = [{ t: 'text', s: 'We introduce ' }, ph('\\sys'), { t: 'nested', unit: {} }, { t: 'text', s: ',\n' }, { t: 'open', src: '{' }, ph('\\em'), { t: 'text', s: ' a provenance' }, { t: 'close', src: '}' }]
  const classes: [string, unknown][] = [['1', { cls: 'umacro', unknown: true, text: 'BLIP' }], ['2', { cls: 'num', mark: true, nested: true }], ['5', { cls: 'zero' }]]
  const page = { glyphs: glyphs('WeintroduceBLIP3,aprovenance'), points: [pt('41s', 0), pt('p41.1a', 11), pt('be1', 28)] }
  const run = (pg: { glyphs: G[]; points: unknown[] }, row: (string | null)[], units = blip(source), cls = classes) => {
    const by: unknown[] = []
    by[41] = new Map(cls)
    return splitInkOf([{ boxes: [], ...pg }] as never, units as never, { glyphs: [owners(row)], classes: by } as never)
  }
  it('gives the macro the glyphs from its opening point that spell its text, and the call what stands before the text after it', () => {
    expect(run(page, Array(28).fill('u41'))).toEqual([
      { unit: 41, piece: '1', page: 0, glyphs: [11, 12, 13, 14], role: 2 },
      { unit: 41, piece: '2', page: 0, glyphs: [15], role: 2 },
    ])
  })
  it('gives none where the macro’s text is not spelled there, another unit owns a glyph, or the call would own nothing', () => {
    expect(run({ ...page, glyphs: glyphs('WeintroduceBLOP3,aprovenance') }, Array(28).fill('u41'))).toEqual([])
    expect(run(page, [...Array(15).fill('u41'), 'u42', ...Array(12).fill('u41')])).toEqual([])
    expect(run({ ...page, glyphs: glyphs('WeintroduceBLIP,aprovenance') }, Array(27).fill('u41'))).toEqual([])
  })
  it('gives none where two pieces of no point follow it, or the ownership gave the macro ink', () => {
    // (a paper's macro of ink after the call: which of the two set what stands between is not stated)
    const two = [...source.slice(0, 3), ph('\\cmark'), ...source.slice(3)]
    expect(run(page, Array(28).fill('u41'), blip(two), [...classes, ['3', { cls: 'umacro', unknown: true }]])).toEqual([])
    expect(run(page, [...Array(11).fill('u41'), ...Array(4).fill('u41.1'), ...Array(13).fill('u41')])).toEqual([])
  })
})
