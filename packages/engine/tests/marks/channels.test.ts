// The marked compile's log channels (src/marks/channels.ts), which the front half's adapter reads (src/pdf-reader/engine/
// pipeline/instrument.mjs): each unit's alignment (AXT-ALIGN), each page's text frame (AXT-BODY at its body's opening point)
// and each unit's paragraph skips (AXT-LINES); the separations the rebuilt prepare's compile states (STATEMENTS_TEX: each
// heading's AXT-SECT, the paper's AXT-GLUE).
import { describe, expect, it } from 'vitest'
import {
  boxedAlignOf,
  framesOf,
  readAlign,
  readBodies,
  readBoxAlign,
  readGlues,
  readHeads,
  readMeasures,
  readParas,
  readWhole,
  readRefNames,
  readSkips,
} from '../../src/marks/channels.ts'

const pt = (v: number) => (v * 72) / 72.27

describe('readAlign: each unit’s alignment as TeX stated it at its end mark', () => {
  it('reads each unit’s alignment as its end mark states it, the first paragraph’s of one TeX set in two', () => {
    const log = [
      'AXT-ALIGN 3 p 1 0.0pt 1 0.0pt 0 0.0pt',
      'AXT-ALIGN 4 p 0 0.0pt 0 0.0pt 1 0.0pt',
      'AXT-ALIGN 5 p 0 0.0pt 0 0.0pt 1 0.0pt',
      'AXT-ALIGN 5 p 0 0.0pt 1 0.0pt 0 0.0pt',
    ].join('\n')
    expect([...readAlign(log)]).toEqual([
      [3, 'c'],
      [4, 'j'],
      [5, 'j'],
    ])
    // (2608.25210v2's title, unit 0 set as heading 0: centred at \maketitle, then set ragged right again in VLDB's reference
    // format block from the same \@title; its own the first, never dropped for the copy)
    const vldb =
      'AXT-ALIGN h0 p 1 1.0pt 1 1.0pt 0 0.0pt\nAXT-ALIGN 2 p 0 0.0pt 0 0.0pt 1 1.0pt\nAXT-ALIGN h0 p 0 0.0pt 1 1.0pt 1 1.0pt'
    expect(readAlign(vldb).get(0)).toBe('c')
    // (set as a paragraph then in an \hbox: none, the box's tells nothing)
    expect(readAlign('AXT-ALIGN 4 p 1 1.0pt 1 1.0pt 0 0.0pt\nAXT-ALIGN 4 h 0 0.0pt 0 0.0pt 1 1.0pt').has(4)).toBe(false)
  })

  it('reads a cell’s alignment from the class LaTeX built its column’s template from (AXT-CELL), its own paragraph’s first', () => {
    const log = [
      // (2602.23285v2 p7's "Acc", t61: a braced text in a siunitx S column, which is array's c; its \hbox's skips tell nothing)
      'AXT-ALIGN t61 h 0 0.0pt 0 0.0pt 1 1.0pt',
      'AXT-CELL 61 0',
      // (\multicolumn{3}{c}{\textbf{TUSZ}}: the multicolumn's own spec)
      'AXT-CELL 59 0',
      'AXT-CELL 70 1',
      'AXT-CELL 71 2',
      // (a p column: the class says nothing of its lines, its paragraph does: >{\centering}p{3cm} centred, a bare p justified)
      'AXT-ALIGN t72 p 1 1.0pt 1 1.0pt 0 0.0pt',
      'AXT-CELL 72 4',
      'AXT-ALIGN t73 p 0 0.0pt 0 0.0pt 1 1.0pt',
      'AXT-CELL 73 4',
      'AXT-CELL 74 3',
      'AXT-CELL 75 5',
      // (a \parbox{2cm}{\raggedright …} in a c column: its lines are the parbox's paragraph's)
      'AXT-ALIGN t76 p 0 0.0pt 1 1.0pt 1 1.0pt',
      'AXT-CELL 76 0',
      // (tabularx sets its table once for each trial width and once more: the cell's first)
      'AXT-CELL 77 0',
      'AXT-CELL 77 0',
      'AXT-CELL 77 0',
    ].join('\n')
    expect(Object.fromEntries(readAlign(log))).toEqual({
      59: 'c',
      61: 'c',
      70: 'l',
      71: 'r',
      72: 'c',
      73: 'j',
      76: 'l',
      77: 'c',
    })
    // (a unit's own end mark beside: a cell's paragraph is read as any unit's, by its index)
    expect(readAlign('AXT-ALIGN 3 p 1 1.0pt 1 1.0pt 0 0.0pt\nAXT-ALIGN t4 p 0 0.0pt 1 1.0pt 1 1.0pt').get(4)).toBe('l')
    // (a line not of the form, a class TeX has no letter of: none)
    expect(readAlign('AXT-CELL 80 6\nAXT-CELL 81\nAXT-CELL x 0').size).toBe(0)
    // (an author block's unit, no cell's, the one unit of its cell's line (1706.03762v7's names and places, each a row of
    // NeurIPS's tabular[t]{c}): its \hbox's skips tell nothing, its cell's class does; a name set again as a paragraph
    // (acmart's reference format) its paragraph's)
    expect(
      Object.fromEntries(
        readAlign(
          'AXT-ALIGN 176 h 1 1.0pt 1 1.0pt 0 0.0pt\nAXT-CELL 176 0\nAXT-ALIGN 4 h 1 1.0pt 1 1.0pt 0 0.0pt\nAXT-CELL 4 0\nAXT-ALIGN 4 p 0 0.0pt 0 0.0pt 1 1.0pt',
        ),
      ),
    ).toEqual({ 4: 'j', 176: 'c' })
  })
})

describe('a unit TeX set in a box inside a paragraph: its line’s alignment as the skips in force and the paragraph’s end state it', () => {
  // (2611.03953v2 p1, ICML 2026: \icmlauthor sets each name in \mbox{\bf #1} inside its author list's center environment, so
  // its end mark's record is an \hbox's (`h`), which readAlign takes for nothing: the skips in force are the paragraph's, both
  // stretching (1fil), and the paragraph TeX ends after the last name states `qe3c`, centred; the names were laid justified)
  const icml = [
    'AXT-ALIGN h0 p 1 1.0pt 1 1.0pt 0 0.0pt',
    'AXT-ALIGN 1 h 1 1.0pt 1 1.0pt 0 0.0pt',
    'AXT-ALIGN 2 h 1 1.0pt 1 1.0pt 0 0.0pt',
  ].join('\n')
  it('reads the skips in force at a unit’s end mark where its every record is an \\hbox’s, and a stretch on a side alone', () => {
    expect(readAlign(icml).has(1)).toBe(false)
    expect(Object.fromEntries(readBoxAlign(icml))).toEqual({ 1: 'c', 2: 'c' })
    // (an \hbox in a justified paragraph, its skips none: nothing stated; a unit set as a paragraph anywhere: its paragraph's,
    // readAlign's; flush left and right read as a paragraph's skips are)
    expect(readBoxAlign('AXT-ALIGN 3 h 0 0.0pt 0 0.0pt 1 1.0pt').size).toBe(0)
    expect(readBoxAlign('AXT-ALIGN 4 h 1 1.0pt 1 1.0pt 0 0.0pt\nAXT-ALIGN 4 p 0 0.0pt 0 0.0pt 1 1.0pt').size).toBe(0)
    expect(
      Object.fromEntries(readBoxAlign('AXT-ALIGN 5 h 0 0.0pt 1 1.0pt 1 1.0pt\nAXT-ALIGN 6 h 1 1.0pt 0 0.0pt 1 1.0pt')),
    ).toEqual({ 5: 'l', 6: 'r' })
    // (two boxes of the unit under two skips: none; a box in a table's cell, AXT-CELL, the cell's line and no paragraph's: none,
    // 1706.03762v7's names in \author's tabular, which readAlign reads by their column's class)
    expect(readBoxAlign('AXT-ALIGN 7 h 1 1.0pt 1 1.0pt 0 0.0pt\nAXT-ALIGN 7 h 0 0.0pt 1 1.0pt 1 1.0pt').size).toBe(0)
    expect(readBoxAlign('AXT-ALIGN 176 h 1 1.0pt 1 1.0pt 0 0.0pt\nAXT-CELL 176 0').size).toBe(0)
  })
  it('takes it where the paragraph the box stands in ends with the same alignment, nothing between but the units’ marks', () => {
    // (B's page as the stream holds it: each name's start and end marks, its marks' glyphs between, then the paragraph's end
    // `qe3c` past the last name's, before the body's bracket)
    const page = {
      points: [
        { name: 'h0e', glyph: 72 },
        { name: '1s', glyph: 72 },
        { name: '1e', glyph: 81 },
        { name: '2s', glyph: 83 },
        { name: '2e', glyph: 93 },
        { name: 'bs2', glyph: 176 },
      ],
      paras: [{ name: 'q9', glyph: 1107 }],
      paraEnds: [{ name: 'qe3c', glyph: 176, point: 5 }],
    }
    expect(Object.fromEntries(boxedAlignOf(readBoxAlign(icml), [page]))).toEqual({ 1: 'c', 2: 'c' })
    // (the paragraph's end another alignment: none; a body's or a float's bracket, a paragraph begun, or a cell's mark between
    // the unit's end and it: the box is no line of that paragraph's, none)
    const at = (o: object) => Object.fromEntries(boxedAlignOf(readBoxAlign(icml), [{ ...page, ...o }]))
    expect(at({ paraEnds: [{ name: 'qe3j', glyph: 176, point: 5 }] })).toEqual({})
    expect(at({ paraEnds: [{ name: 'qe3c', glyph: 176, point: 6 }] })).toEqual({})
    expect(at({ paras: [{ name: 'q4', glyph: 100 }] })).toEqual({})
    expect(
      at({
        points: [...page.points.slice(0, 5), { name: 't9e', glyph: 95 }, page.points[5]!],
        paraEnds: [{ name: 'qe3c', glyph: 176, point: 6 }],
      }),
    ).toEqual({})
    // (no paragraph's end on the unit's page: none)
    expect(at({ paraEnds: [] })).toEqual({})
  })
})

describe('framesOf: each page’s text frame as TeX shipped it (LAYOUT_TEX’s AXT-BODY at each body’s opening point)', () => {
  // (what pdfLaTeX, XeLaTeX, LuaLaTeX and latex + dvipdfmx each wrote for article's twocolumn on letter paper, a \twocolumn
  // title, then \onecolumn: a left column at 1 in, a right one at 311.77 pt, \columnwidth 229.5 pt, \textwidth 469 pt)
  const log = [
    'AXT-BODY 1 1 229.5pt 469.0pt 4736286',
    'AXT-BODY 2 2 229.5pt 469.0pt 20432158',
    '[1]',
    'AXT-BODY 3 2 229.5pt 469.0pt 20432158',
    '[2]',
    'AXT-BODY 7 0 469.0pt 469.0pt 4736286',
  ].join('\n')
  const pts = (...names: string[]) => ({ points: names.map((name) => ({ name })) })
  const bp = (pt: number) => Math.round(((pt * 72) / 72.27) * 100) / 100
  it('reads each statement in PDF units, the first of a serial; a line not of its form tells nothing', () => {
    const b = readBodies(`${log}\nAXT-BODY 1 1 1.0pt 1.0pt 1\nAXT-BODY 9 1 229.5pt 469.0pt \nAXT-BODY 10 3 1pt 2pt 3`)
    expect([...b.keys()]).toEqual([1, 2, 3, 7])
    expect(b.get(1)!.side).toBe(1)
    expect(b.get(1)!.x).toBeCloseTo(72, 4)
    expect(b.get(2)!.x).toBeCloseTo((20432158 / 65536) * (72 / 72.27), 6)
  })
  it('gives a two-column page its block and both columns, from a left column’s body or a right one’s alone', () => {
    const two = {
      block: [72, bp(72.27 + 469)],
      columns: [
        [72, bp(72.27 + 229.5)],
        [bp(311.77), bp(72.27 + 469)],
      ],
    }
    const f = framesOf([pts('c2-1', 'bs1', 'bs2'), pts('c2-2', 'bs3'), pts('c1-3', 'bs7'), pts('c1-4')], log)
    expect(f[0]).toEqual(two)
    // (page 2: its left column void, its right column's body tells the block, \textwidth less \columnwidth before it)
    expect(f[1]).toEqual(two)
    expect(f[2]).toEqual({ block: [72, bp(72.27 + 469)], columns: [[72, bp(72.27 + 469)]] })
    // (a page no stated body stands on: none)
    expect(f[3]).toBeNull()
  })
  it('splits a text block its class ships whole where TeX set the page in two columns, and states none it cannot split', () => {
    // (revtex's ltxgrid: no column made by \@makecol, the page's text block bracketed at \@outputpage, \columnwidth the
    // column's; multicol: one body, \columnwidth the block's, its columns set inside it, unstated)
    const grid = 'AXT-BODY 4 0 246.0pt 510.0pt 3946905\nAXT-BODY 5 0 510.0pt 510.0pt 3946905'
    const [g, mc, one] = framesOf([pts('c2-1', 'bs4'), pts('c2-2', 'bs5'), pts('c1-3', 'bs5')], grid)
    const x0 = Math.round((3946905 / 65536) * (72 / 72.27) * 100) / 100
    expect(g!.columns).toHaveLength(2)
    expect(g!.columns[0]).toEqual([x0, Math.round((x0 + bp(246)) * 100) / 100])
    expect(mc).toBeNull()
    expect(one!.columns).toEqual([one!.block])
  })
  it('states the page’s text block bottom where TeX states it: the depth of \\textheight’s foot under the page’s top', () => {
    // (the borrowing ruling of 2026-11-08: no translation's line past TeX's text block bottom in its column. LaTeX's
    // \@outputpage ships the text block an inch, \voffset, \topmargin, \headheight and \headsep under the page's top edge, its
    // bottom \textheight under that: what pdfLaTeX, XeLaTeX, LuaLaTeX and latex + dvipdfmx each wrote for one bare twocolumn
    // article on A4, whose right column, set flush to its bottom, ends at 169.14. A dimension, no saved position: every engine's
    // alike. A compile made before the statement states none)
    const told = [
      'AXT-BODY 1 1 229.5pt 469.0pt 4736286 675.26999pt',
      'AXT-BODY 2 2 229.5pt 469.0pt 20432158 675.26999pt',
      'AXT-BODY 3 0 469.0pt 469.0pt 4736286 675.26999pt',
    ].join('\n')
    expect(readBodies(told).get(1)!.foot).toBeCloseTo((675.26999 * 72) / 72.27, 6)
    const view = [0, 0, 595.28, 841.89]
    const [two, one] = framesOf(
      [
        { ...pts('c2-1', 'bs1', 'bs2'), view },
        { ...pts('c1-2', 'bs3'), view },
      ],
      told,
    )
    expect(two!.foot).toBe(169.14)
    expect(one!.foot).toBe(169.14)
    expect(framesOf([{ ...pts('c2-1', 'bs1', 'bs2'), view }], log)[0]!.foot).toBeUndefined()
  })
})

describe('readSkips: each unit’s \\baselineskip and \\parskip at its paragraph’s end (LAYOUT_TEX’s AXT-SKIPS)', () => {
  it('reads both skips’ natural sizes in PDF units, by unit; a line that is no statement tells none', () => {
    const s = readSkips(
      [
        'AXT-SKIPS 3 13.6pt 0.0pt plus 1.0pt',
        'AXT-SKIPS 7 12.0pt',
        'AXT-SKIPS 8 12.0pt plus 1.0pt 5.5pt minus 1.0pt',
        'AXT-SKIPS 9 12.0pt x',
      ].join('\n'),
    )
    expect([...s.keys()]).toEqual([3, 8])
    expect(s.get(3)![0]).toBeCloseTo((13.6 * 72) / 72.27, 6)
    expect(s.get(3)![1]).toBe(0)
    expect(s.get(8)![0]).toBeCloseTo((12 * 72) / 72.27, 6)
    expect(s.get(8)![1]).toBeCloseTo((5.5 * 72) / 72.27, 6)
  })
  it('reads \\parskip’s shrink, a third, where it is of points (zero where TeX printed none), none where it is infinite', () => {
    const s = readSkips(
      [
        'AXT-SKIPS 3 13.6pt 0.0pt plus 1.0pt',
        'AXT-SKIPS 8 12.0pt plus 1.0pt 5.5pt plus 2.0pt minus 1.5pt',
        'AXT-SKIPS 9 12.0pt 6.0pt minus 1.0fil',
      ].join('\n'),
    )
    expect(s.get(3)![2]).toBe(0)
    expect(s.get(8)![2]).toBeCloseTo(pt(1.5), 6)
    expect(s.get(9)!.length).toBe(2)
  })
  it('a unit stated twice with the same skips has them; with others it has none, whichever came last', () => {
    const same = 'AXT-SKIPS 3 12.0pt 0.0pt',
      other = 'AXT-SKIPS 3 14.0pt 0.0pt'
    expect(readSkips([same, same].join('\n')).get(3)![0]).toBeCloseTo(pt(12), 6)
    expect(readSkips([same, other].join('\n')).size).toBe(0)
    expect(readSkips([same, other, same].join('\n')).size).toBe(0)
  })
})

describe('readHeads: each heading’s \\@startsection skips where TeX set its title (STATEMENTS_TEX’s AXT-SECT)', () => {
  it('reads the four glues of a heading’s first mark, signed as its class gives them, natural and shrink in PDF units', () => {
    const h = readHeads(
      [
        'AXT-SECT h4s b -15.0694pt plus -4.30554pt minus -0.86108pt',
        'AXT-SECT h4s a 9.90276pt plus 0.86108pt',
        'AXT-SECT h4s l 12.0pt',
        'AXT-SECT h4s p 0.0pt plus 1.0pt',
        // (a run-in title's: its after-skip negative)
        'AXT-SECT h9s b 13.99301pt plus 4.30554pt minus 0.86108pt',
        'AXT-SECT h9s a -10.0pt',
        'AXT-SECT h9s l 12.0pt',
        'AXT-SECT h9s p 0.0pt plus 1.0pt',
        // (a title set twice: its first)
        'AXT-SECT h9s a -20.0pt',
      ].join('\n'),
    )
    expect([...h.keys()]).toEqual([4, 9])
    const s4 = h.get(4)!
    expect(s4.before[0]).toBeCloseTo(pt(-15.0694), 6)
    expect(s4.before[1]).toBeCloseTo(pt(-0.86108), 6)
    expect(s4.after[0]).toBeCloseTo(pt(9.90276), 6)
    expect(s4.after[1]).toBe(0)
    expect(s4.baselineskip).toBeCloseTo(pt(12), 6)
    expect(s4.parskip).toEqual([0, 0])
    expect(h.get(9)!.after[0]).toBeCloseTo(pt(-10), 6)
  })
  it('joins a statement TeX wrapped at the log’s 79 columns; states nothing of a heading short of a glue, or of an infinite shrink', () => {
    const long = 'AXT-SECT h123456789s b -16383.99998pt plus -16383.99998fill minus -16383.99998pt'
    const h = readHeads(
      [
        long.slice(0, 79),
        long.slice(79),
        '',
        'AXT-SECT h123456789s a 1.0pt',
        'AXT-SECT h123456789s l 12.0pt',
        'AXT-SECT h123456789s p 0.0pt',
        'AXT-SECT h2s b 1.0pt',
        'AXT-SECT h2s a 1.0pt',
        'AXT-SECT h2s l 12.0pt',
        'AXT-SECT h3s b 1.0pt minus 1.0fil',
        'AXT-SECT h3s a 1.0pt',
        'AXT-SECT h3s l 12.0pt',
        'AXT-SECT h3s p 0.0pt',
      ].join('\n'),
    )
    expect([...h.keys()]).toEqual([123456789])
    expect(h.get(123456789)!.before[1]).toBeCloseTo(pt(-16383.99998), 4)
  })
})

describe('readGlues: the paper’s float, caption and footnote separations (STATEMENTS_TEX’s AXT-GLUE)', () => {
  it('reads each in TeX’s order, at the document’s start and at a float, natural and shrink; a dimension a glue of neither', () => {
    const g = readGlues(
      [
        'AXT-GLUE 0 textfloatsep 20.0pt plus 2.0pt minus 4.0pt',
        'AXT-GLUE 0 footnotesep 6.65pt',
        'AXT-GLUE 0 fpsep 8.0pt plus 1.0fil',
        'AXT-GLUE 0 unknownsep 1.0pt',
        'AXT-GLUE 7 textfloatsep 5.0pt',
        'AXT-GLUE 8 intextsep 1.0pt minus 1.0fill',
      ].join('\n'),
    )
    expect(g.map((x) => [x.at, x.name])).toEqual([
      [0, 'textfloatsep'],
      [0, 'footnotesep'],
      [0, 'fpsep'],
      [7, 'textfloatsep'],
    ])
    expect(g[0]!.natural).toBeCloseTo(pt(20), 6)
    expect(g[0]!.shrink).toBeCloseTo(pt(4), 6)
    expect(g[1]!.shrink).toBe(0)
    expect(g[2]!.shrink).toBe(0)
  })
})

describe('readRefNames: each reference’s item type and the full name the paper gives it (AXT-REF, AXT-REFNAME)', () => {
  it('takes the first of the names TeX wrote that is plain words and no abbreviation, in the order it wrote them', () => {
    const log = [
      'AXT-REF 0 figure',
      // (cleveref's capitalised name, its abbreviated one, hyperref's, LaTeX's: the first full one)
      'AXT-REFNAME 0 C macro:->Fig.',
      'AXT-REFNAME 0 c macro:->fig.',
      'AXT-REFNAME 0 a macro:->Figure',
      'AXT-REFNAME 0 n macro:->Figure',
      'AXT-REF 1 section',
      'AXT-REFNAME 1 a macro:->section',
      // (a type no name of which TeX knows: stated, no name)
      'AXT-REF 2 section*',
      // (a name that is no plain words: a command in it, refused)
      'AXT-REF 3 table',
      'AXT-REFNAME 3 n macro:->\\scshape Table',
      'AXT-REF 4 equation',
      'AXT-REFNAME 4 a \\long macro:->Equation',
    ].join('\n')
    expect([...readRefNames(log)]).toEqual([
      [0, { type: 'figure', name: 'Figure' }],
      [1, { type: 'section', name: 'section' }],
      [2, { type: 'section*' }],
      [3, { type: 'table' }],
      [4, { type: 'equation', name: 'Equation' }],
    ])
  })
  it('reads a name TeX wrote as UTF-8 bytes (the log read byte for byte) and one it wrote in ^^ notation', () => {
    const latin1 = (s: string) => String.fromCharCode(...new TextEncoder().encode(s))
    const log = [
      'AXT-REF 0 figure',
      `AXT-REFNAME 0 n macro:->${latin1('Abbildung')}`,
      'AXT-REF 1 figure',
      `AXT-REFNAME 1 n macro:->${latin1('Ilustración')}`,
      'AXT-REF 2 table',
      'AXT-REFNAME 2 n macro:->Tabla^^c3^^b3n',
    ].join('\n')
    const got = readRefNames(log)
    expect(got.get(0)?.name).toBe('Abbildung')
    expect(got.get(1)?.name).toBe('Ilustración')
    expect(got.get(2)?.name).toBe('Tablaón')
  })
  it('reads a name the marked compile’s own babel-name wrapper holds as the text it wraps (NAMES_TEX)', () => {
    // (the layout compile wraps each babel name macro, \figurename, as \relax\axtnma{key}<its text>\axtnmb{key}: an article
    // with no hyperref has no other name for a figure; IEEEtran's wrapped text is an abbreviation still)
    const log = [
      'AXT-REF 0 figure',
      'AXT-REFNAME 0 n \\long macro:->\\relax \\axtnma {figure}Figure\\axtnmb {figure}',
      'AXT-REF 1 figure',
      'AXT-REFNAME 1 n \\long macro:->\\relax \\axtnma {figure}Fig.\\axtnmb {figure}',
      'AXT-REF 2 thm',
      'AXT-REFNAME 2 n \\long macro:#1->#1',
    ].join('\n')
    expect([...readRefNames(log)]).toEqual([
      [0, { type: 'figure', name: 'Figure' }],
      [1, { type: 'figure' }],
      [2, { type: 'thm' }],
    ])
  })
  it('states the language TeX declared where it read the names (babel’s BCP 47 tag, AXT-REFLANG) on every name', () => {
    const log = [
      'AXT-REFLANG macro:->pt-BR',
      'AXT-REF 0 figure',
      'AXT-REFNAME 0 a macro:->Figura',
      'AXT-REF 1 section*',
    ].join('\n')
    expect([...readRefNames(log)]).toEqual([
      [0, { type: 'figure', name: 'Figura', lang: 'pt-BR' }],
      [1, { type: 'section*' }],
    ])
    // (no language declared: no babel)
    expect(readRefNames('AXT-REF 0 figure\nAXT-REFNAME 0 a macro:->Figure').get(0)).toEqual({
      type: 'figure',
      name: 'Figure',
    })
    // (a main language babel declares but knows no tag of: BCP 47's `und`, undetermined; 2307.16209v1's "brazil" on the 2023
    // tree, whose babel 24.2 has no babel-brazil.tex to read the tag from)
    expect(readRefNames('AXT-REFLANG \nAXT-REF 0 figure\nAXT-REFNAME 0 a macro:->Figura').get(0)).toEqual({
      type: 'figure',
      name: 'Figura',
      lang: 'und',
    })
  })
  it('states nothing where TeX wrote nothing (a log of before, a paper with no reference)', () => {
    expect(readRefNames('AXT-ALIGN 3 p 1 0.0pt 1 0.0pt 0 0.0pt').size).toBe(0)
  })
})

describe('readMeasures: each paragraph’s measure as TeX breaks it (STATEMENTS_TEX’s AXT-MEASURE, at its end)', () => {
  it('reads \\hsize, \\hangindent, \\hangafter, \\leftskip’s and \\rightskip’s natural sizes and \\parshape, by the end’s serial', () => {
    const long = `AXT-MEASURE 12 345.0pt 0.0pt 1 0.0pt 0.0pt 4 ${Array.from({ length: 4 }, (_, i) => `${i * 10}.5pt 300.0pt`).join(' ')}`
    const m = readMeasures(
      [
        'AXT-MEASURE 3 469.75499pt 0.0pt 1 0.0pt 0.0pt 1 25.0pt 444.75499pt',
        'AXT-MEASURE 4 469.75499pt 20.0pt -2 10.0pt 0.0pt 0',
        long.slice(0, 79),
        long.slice(79),
        '',
        'AXT-MEASURE 5 469.75499pt 0.0pt 1 0.0pt 0.0pt 2 1.0pt',
      ].join('\n'),
    )
    const near = (a: number[], b: number[]) => a.length === b.length && a.every((x, k) => Math.abs(x - b[k]!) < 1e-9)
    expect([...m.keys()]).toEqual([3, 4, 12])
    expect(m.get(3)!.hsize).toBeCloseTo(pt(469.75499), 6)
    expect(near(m.get(3)!.shape!.flat(), [pt(25), pt(444.75499)])).toBe(true)
    const four = m.get(4)!
    expect(four.shape).toBeUndefined()
    expect(four.hangafter).toBe(-2)
    expect(near([four.hsize, four.hangindent, four.leftskip, four.rightskip], [pt(469.75499), pt(20), pt(10), 0])).toBe(
      true,
    )
    expect(
      near(
        m.get(12)!.shape!.map(([i]) => i),
        [0.5, 10.5, 20.5, 30.5].map(pt),
      ),
    ).toBe(true)
  })
  it('reads no record with fewer fields than its count names, a record cut short before its count among them', () => {
    // (a log's last line cut where TeX stopped writing: no \parshape count, or less; the record after it read as ever)
    const m = readMeasures(
      [
        'AXT-MEASURE 6 469.75499pt 0.0pt 1 0.0pt 0.0pt',
        'AXT-MEASURE 7 469.75499pt',
        'AXT-MEASURE 8',
        'AXT-MEASURE',
        'AXT-MEASURE 9 469.75499pt 0.0pt 1 0.0pt 0.0pt 0',
      ].join('\n'),
    )
    expect([...m.keys()]).toEqual([9])
  })
})

describe('readParas: each unit’s paragraph by TeX’s own order (AXT-MEASURE at para/end, the unit’s AXT-ALIGN p at para/after)', () => {
  it('pairs a unit with the last measure before its `p` line, a heading’s by its unit; none for a box’s `h` alone or `v`', () => {
    const log = [
      'AXT-MEASURE 141 469.75502pt 0.0pt 1 0.0pt 0.0pt 0',
      'AXT-LINES 140 6 13.6pt 10.95 0.0pt plus 1.0pt',
      'AXT-ALIGN 140 p 0 0.0pt 0 0.0pt 1 1.0pt',
      'AXT-ALIGN h145 h 0 0.0pt 0 0.0pt 1 1.0pt',
      'AXT-MEASURE 145 469.75502pt 0.0pt 1 0.0pt 0.0pt 0',
      'AXT-ALIGN 146 p 0 0.0pt 0 0.0pt 1 1.0pt',
      'AXT-MEASURE 146 469.75502pt 24.29997pt 1 0.0pt 0.0pt 0',
      'AXT-ALIGN h147 p 0 0.0pt 0 0.0pt 1 1.0pt',
      // (a caption measured in \\sbox and set in an \\hbox to \\hsize: `h` alone; a long one `h` then `p`)
      'AXT-ALIGN 150 h 0 0.0pt 0 0.0pt 1 1.0pt',
      'AXT-ALIGN 151 h 0 0.0pt 0 0.0pt 1 1.0pt',
      'AXT-MEASURE 147 469.75502pt 0.0pt 1 0.0pt 0.0pt 0',
      'AXT-ALIGN 151 p 0 0.0pt 0 0.0pt 1 1.0pt',
      'AXT-ALIGN 152 v 0 0.0pt 0 0.0pt 1 1.0pt',
      // (a cell's end: none)
      'AXT-ALIGN t9 p 0 0.0pt 0 0.0pt 1 1.0pt',
    ].join('\n')
    expect([...readParas(log)]).toEqual([
      [140, 141],
      [146, 145],
      [147, 146],
      [151, 147],
    ])
  })
})

describe('readWhole: the body brackets an output routine of its own made of a whole page (STATEMENTS_TEX’s AXT-WHOLE)', () => {
  it('reads each serial once, in order', () => {
    expect(readWhole(['AXT-WHOLE 7', '[3', 'AXT-WHOLE 9', 'AXT-WHOLE 7', 'AXT-WHOLEX 1'].join('\n'))).toEqual([7, 9])
  })
})
