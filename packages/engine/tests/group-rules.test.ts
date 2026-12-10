// The lines TeX drew under or through a group's text, read off A's ink (packages/engine/src/locate/group-rules.ts,
// docs/PDF-READER.md §18.126): stated where on every line of the group one unbroken run of rules spans its text from its first
// glyph to its last and no other meets it; none for a dashed line, a highlight, a line two groups share, a table's rule, a group
// that is part of a word. ulem.sty draws its line in pieces, a word's and a space's, each a rule pdfTeX strokes 0.4 pt thick
// and whose box the reading widens by half that on every side; the pieces overlap. Words and measures of our own.
import { SpanAt } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import {
  distinctGroups,
  type GroupRule,
  groupEdgesOf,
  groupGlyphsOf,
  groupRulesOf,
  type RuleBox,
  type RuleGlyph,
} from '../src/locate/group-rules.ts'

const SIZE = 10
const CHAR = 5
const SPACE = 3.3
/** a line of text set from x 72 on baseline y: its glyphs (no glyph for a space), and each word's extent */
const setLine = (text: string, y: number, x = 72, page = 1) => {
  const glyphs: RuleGlyph[] = []
  const words: [number, number][] = []
  let at = x
  for (const w of text.split(' ')) {
    const x0 = at
    for (const u of w) {
      glyphs.push({ u, page, x0: at, x1: at + CHAR, y, size: SIZE })
      at += CHAR
    }
    words.push([x0, at])
    at += SPACE
  }
  return { glyphs, words }
}
/** ulem's pieces under words `from`..`to` of a line: each word's and each space's between them, stroked `t` thick at `offset`
 *  below the baseline, each box widened by half the thickness; `gap` a dash's gap between pieces (0: they overlap) */
const pieces = (
  words: [number, number][],
  from: number,
  to: number,
  y: number,
  offset = 2.69,
  t = 0.4,
  gap = 0,
): RuleBox[] => {
  const out: RuleBox[] = []
  const mid = y - offset
  for (let k = from; k <= to; k++) {
    const [a, b] = words[k]!
    out.push([1, a - t / 2, mid - t / 2, b + t / 2 - gap, mid + t / 2])
    if (k < to) out.push([1, b - t / 2 + gap, mid - t / 2, words[k + 1]![0] + t / 2 - gap, mid + t / 2])
  }
  return out
}
/** the positions of the glyphs of words `from`..`to` of a line whose glyphs begin at `start` */
const range = (text: string, start: number, from: number, to: number): number[] => {
  const ws = text.split(' ')
  let q = start
  const out: number[] = []
  ws.forEach((w, k) => {
    for (let j = 0; j < w.length; j++, q++) if (k >= from && k <= to) out.push(q)
  })
  return out
}
const rules = (
  groups: [string, number[]][],
  glyphs: RuleGlyph[],
  boxes: RuleBox[],
  edges: Parameters<typeof groupRulesOf>[3] = new Map(),
) => new Map(groupRulesOf(new Map(groups), glyphs, boxes, edges).map(([id, rs]) => [id, rs]))
const UNDER: GroupRule[] = [[2.69, 0.4]]

describe('the lines TeX drew under or through a group’s text', () => {
  const L1 = 'In the long road over the hills'
  const L2 = 'to the lakes and then plain words'
  const a = setLine(L1, 700)
  const b = setLine(L2, 688)
  const glyphs = [...a.glyphs, ...b.glyphs]
  const n1 = a.glyphs.length
  // (the group: "the long road over the hills to the lakes", words 1..6 of the first line and 0..2 of the second)
  const g = [...range(L1, 0, 1, 6), ...range(L2, n1, 0, 2)]
  it('a group under ulem’s line on two lines: its offset and thickness, once for the group', () => {
    const boxes = [...pieces(a.words, 1, 6, 700), ...pieces(b.words, 0, 2, 688)]
    expect(rules([['s1', g]], glyphs, boxes).get('s1')).toEqual(UNDER)
  })
  it('ulem’s double line: both of its rules; its strike through: above the baseline', () => {
    const dbl = [
      ...pieces(a.words, 1, 6, 700),
      ...pieces(b.words, 0, 2, 688),
      ...pieces(a.words, 1, 6, 700, 1.3),
      ...pieces(b.words, 0, 2, 688, 1.3),
    ]
    expect(rules([['s1', g]], glyphs, dbl).get('s1')).toEqual([
      [1.3, 0.4],
      [2.69, 0.4],
    ])
    const struck = [...pieces(a.words, 1, 6, 700, -2.37), ...pieces(b.words, 0, 2, 688, -2.37)]
    expect(rules([['s1', g]], glyphs, struck).get('s1')).toEqual([[-2.37, 0.4]])
  })
  it('a dashed line, a line on one of its lines alone, a thick box behind its text: none', () => {
    const dashed = [...pieces(a.words, 1, 6, 700, 2.69, 0.4, 1.5), ...pieces(b.words, 0, 2, 688, 2.69, 0.4, 1.5)]
    expect(rules([['s1', g]], glyphs, dashed).has('s1')).toBe(false)
    expect(rules([['s1', g]], glyphs, pieces(a.words, 1, 6, 700)).has('s1')).toBe(false)
    const [x0] = a.words[1]!
    const [, x1] = a.words[6]!
    const highlight: RuleBox[] = [
      [1, x0, 697, x1, 708],
      [1, b.words[0]![0], 685, b.words[2]![1], 696],
    ]
    expect(rules([['s1', g]], glyphs, highlight).has('s1')).toBe(false)
  })
  it('a line that runs past the group’s text (two groups whose lines meet, a table’s rule under a row): none', () => {
    const one = range(L1, 0, 1, 2)
    const two = range(L1, 0, 3, 4)
    // (`\uline{the long}\uline{road over}` as one run of pieces from "the" to "over")
    const met = rules(
      [
        ['s1', one],
        ['s2', two],
      ],
      glyphs,
      pieces(a.words, 1, 4, 700),
    )
    expect(met.size).toBe(0)
    // (a rule from the line's start past its end, 3 pt under the baseline)
    const row: RuleBox[] = [[1, 66, 696.8, 260, 697.2]]
    expect(rules([['s1', range(L1, 0, 0, 6)]], glyphs, row).size).toBe(0)
  })
  it('a group inside an underlined one: the outer group’s line, none of the inner’s', () => {
    const inner = range(L1, 0, 3, 3)
    const out = rules(
      [
        ['outer', range(L1, 0, 1, 6)],
        ['inner', inner],
      ],
      a.glyphs,
      pieces(a.words, 1, 6, 700),
    )
    expect(out.get('outer')).toEqual(UNDER)
    expect(out.has('inner')).toBe(false)
  })
  it('two groups holding the same glyphs (a link around an underline): the line stated once, on the outermost', () => {
    const qs = range(L1, 0, 1, 6)
    // (the groups in the order the reading gives them, group-style.ts groupLettersOf: a group before the groups it holds)
    const out = rules(
      [
        ['link', qs],
        ['uline', qs],
      ],
      a.glyphs,
      pieces(a.words, 1, 6, 700),
    )
    expect([...out]).toEqual([['link', UNDER]])
    // (three deep, `\href{…}{\uline{\textcolor{…}{…}}}`: the outermost alone)
    const three = rules(
      [
        ['link', qs],
        ['uline', qs],
        ['colour', qs],
      ],
      a.glyphs,
      pieces(a.words, 1, 6, 700),
    )
    expect([...three.keys()]).toEqual(['link'])
  })
  // (TeX's rule takes the colour current where the line's command runs, not the colour of the text set inside it:
  // `\uline{\textcolor{red}{…}}` draws red letters over a black line. The rule's own painted fill, read off A, stated where some
  // glyph of the group is not set in it; where every glyph is, nothing more is stated, and the typesetter draws the line in its
  // text's fill as before)
  const RED = 0xff0000
  const tinted = (gs: RuleGlyph[], qs: number[], fill: number): RuleGlyph[] =>
    gs.map((g, q) => (qs.includes(q) ? { ...g, fill } : { ...g, fill: 0 }))
  const painted = (bs: RuleBox[], fill: number): RuleBox[] =>
    bs.map((b) => [...b.slice(0, 5), fill] as unknown as RuleBox)
  it('a black line under red letters: its fill stated with it; one in its letters’ fill: nothing more', () => {
    const qs = range(L1, 0, 1, 6)
    const red = tinted(a.glyphs, qs, RED)
    const black = painted(pieces(a.words, 1, 6, 700), 0)
    expect(groupRulesOf(new Map([['s1', qs]]), red, black)).toEqual([['s1', UNDER, 0]])
    // (a red line under red letters: the line as before, no fill stated)
    const redLine = painted(pieces(a.words, 1, 6, 700), RED)
    expect(groupRulesOf(new Map([['s1', qs]]), red, redLine)).toEqual([['s1', UNDER]])
    // (a black line under black letters, and a line whose fill the reading does not know: nothing more)
    expect(groupRulesOf(new Map([['s1', qs]]), tinted(a.glyphs, qs, 0), black)).toEqual([['s1', UNDER]])
    expect(groupRulesOf(new Map([['s1', qs]]), red, pieces(a.words, 1, 6, 700))).toEqual([['s1', UNDER]])
    // (its pieces in two fills: no one fill of the line, nothing more stated)
    const two = pieces(a.words, 1, 6, 700).map((b, k) => [...b.slice(0, 5), k % 2 ? RED : 0] as unknown as RuleBox)
    expect(groupRulesOf(new Map([['s1', qs]]), red, two)).toEqual([['s1', UNDER]])
  })
  it('a group whose text ends in punctuation, or holds a number the alignment does not take: its line to its last mark', () => {
    // (the alignment matches letters and digits alone: `\\emph{Long Papers (Volume 1: Long)}`, its glyphs aligned without its
    // parentheses and without the element `1:`; the line runs under the closing parenthesis)
    const text = 'In Long Papers (Volume 1: Long) pages'
    const line = setLine(text, 700)
    const letters = range(text, 0, 1, 5).filter((q) => /\p{L}/u.test(line.glyphs[q]!.u))
    const under = pieces(line.words, 1, 5, 700)
    const content = [
      { t: 'text' as const, s: 'In ' },
      {
        t: 'span' as const,
        id: 's1',
        content: [
          { t: 'text' as const, s: 'Long Papers (Volume ' },
          { t: 'el' as const, id: 'e1', kind: 'number' as const, src: '1:' },
          { t: 'text' as const, s: ' Long)' },
        ],
      },
      { t: 'text' as const, s: ' pages' },
    ]
    const edges = groupEdgesOf(content as never, () => undefined)
    expect(edges.get('s1')).toEqual({ lead: '', trail: ')' })
    expect(rules([['s1', letters]], line.glyphs, under, edges).get('s1')).toEqual(UNDER)
    // (its parenthesis not its text's: the line past the group's last glyph, none)
    expect(rules([['s1', letters]], line.glyphs, under).has('s1')).toBe(false)
    // (a parenthesis after the group, outside it, under its line: the line past the group's text, none)
    const outside = setLine('In Long Papers) pages', 700)
    const ls = range('In Long Papers) pages', 0, 1, 2).filter((q) => /\p{L}/u.test(outside.glyphs[q]!.u))
    const past = pieces(outside.words, 1, 2, 700)
    expect(rules([['s1', ls]], outside.glyphs, past, new Map([['s1', { lead: '', trail: '' }]])).has('s1')).toBe(false)
  })
  // (the part states a line's thickness at two decimals, and the format holds a positive one alone (SpanAt.rules): a hairline,
  // a stroke of width 0 or under 0.005, is a statement the format cannot hold, no line of the group's, decided on each line
  // before the lines are compared; the part's writer refused the whole part for it)
  it('a hairline the format cannot state is no line of the group: never a thickness of 0', () => {
    const stated = (boxes: RuleBox[]) => {
      const out = rules([['s1', g]], glyphs, boxes)
      for (const [, rs] of out) expect(SpanAt.safeParse({ rules: rs }).success).toBe(true)
      return out.get('s1')
    }
    // (under every line of the group, a stroke of width 0, and one 0.004 thick)
    expect(stated([...pieces(a.words, 1, 6, 700, 2.69, 0), ...pieces(b.words, 0, 2, 688, 2.69, 0)])).toBeUndefined()
    expect(
      stated([...pieces(a.words, 1, 6, 700, 2.69, 0.004), ...pieces(b.words, 0, 2, 688, 2.69, 0.004)]),
    ).toBeUndefined()
    // (0.004 on one line and 0.006 on the other: equal within the PDF's rounding, the first not stateable and the second
    // 0.01; the lines differ once the first is none, so none is stated)
    expect(
      stated([...pieces(a.words, 1, 6, 700, 2.69, 0.004), ...pieces(b.words, 0, 2, 688, 2.69, 0.006)]),
    ).toBeUndefined()
    expect(
      stated([...pieces(a.words, 1, 6, 700, 2.69, 0.006), ...pieces(b.words, 0, 2, 688, 2.69, 0.004)]),
    ).toBeUndefined()
    // (ulem's line under every line and a hairline beside it under every line too: the line the format holds, alone)
    expect(
      stated([
        ...pieces(a.words, 1, 6, 700),
        ...pieces(b.words, 0, 2, 688),
        ...pieces(a.words, 1, 6, 700, 1.3, 0),
        ...pieces(b.words, 0, 2, 688, 1.3, 0),
      ]),
    ).toEqual(UNDER)
  })
  it('a group that is part of a word (`\\uline{under}lined`): none', () => {
    const line = setLine('a word underlined here', 700)
    // (its first five letters of "underlined", the line under them alone)
    const start = 1 + 4
    const part = [start, start + 1, start + 2, start + 3, start + 4]
    const [w0] = line.words[2]!
    const box: RuleBox[] = [[1, w0 - 0.2, 697.11, w0 + 5 * CHAR + 0.2, 697.51]]
    expect(rules([['s1', part]], line.glyphs, box).size).toBe(0)
    // (the same line under the whole word: stated)
    const whole = range('a word underlined here', 0, 2, 2)
    const all: RuleBox[] = [[1, w0 - 0.2, 697.11, line.words[2]![1] + 0.2, 697.51]]
    expect(rules([['s1', whole]], line.glyphs, all).get('s1')).toEqual(UNDER)
  })
})

describe('the lines TeX drew under a group’s text: the review of round fb2', () => {
  it('a group inside another whose text holds more glyphs (`(Papers)` round `Papers`): the inner one’s line stated', () => {
    // (`\emph{(\uline{Papers})}`: the outer group's letters are the inner's, its parentheses its own; the line under "Papers"
    // alone. "(" at x 108.6, "Papers" 113.6..143.6, ")" 143.6..148.6)
    const text = 'In Long (Papers) pages'
    const line = setLine(text, 700)
    const letters = range(text, 0, 2, 2).filter((q) => /\p{L}/u.test(line.glyphs[q]!.u))
    const mid = 700 - 2.69
    const under: RuleBox[] = [[1, 113.6 - 0.2, mid - 0.2, 143.6 + 0.2, mid + 0.2]]
    const edges = new Map([
      ['outer', { lead: '(', trail: ')' }],
      ['inner', { lead: '', trail: '' }],
    ])
    // (the inner group alone: its line)
    expect(rules([['inner', letters]], line.glyphs, under, edges).get('inner')).toEqual(UNDER)
    // (with the group round it, whose letters are the same: the outer one's text runs past the line, none of its; the inner's
    // stated still)
    const both = rules(
      [
        ['outer', letters],
        ['inner', letters],
      ],
      line.glyphs,
      under,
      edges,
    )
    expect([...both]).toEqual([['inner', UNDER]])
  })
})

describe('a group’s edges compared as TeX’s text fonts set them: round fb3', () => {
  // (a group's letters are aligned alone; the characters its source holds at either end are each the glyph next in the stream.
  // TeX's roman font sets a typed pair of grave accents as the opening double quote, two apostrophes as the closing one, two
  // and three hyphens as the en and the em dash, !` and ?` as the inverted marks, ` and ' as the single quotes: one statement
  // of them, format's typed.ts)
  const glyphsOf = (s: string) => [...s].map((u) => ({ u }))
  const own = (line: string, letters: number[], lead: string, trail: string) =>
    [...groupGlyphsOf(letters, glyphsOf(line), { lead, trail })].sort((a, b) => a - b)
  it('the typed quote pair at either end: the quote glyph TeX made of it is the group’s', () => {
    // ("a “red” b": the letters 3..5)
    expect(own('a “red” b', [3, 4, 5], '``', "''")).toEqual([2, 3, 4, 5, 6])
  })
  it('a dash, an inverted mark, a single quote, with other punctuation beyond them', () => {
    expect(own('x (–red—) y', [4, 5, 6], '(--', '---)')).toEqual([2, 3, 4, 5, 6, 7, 8])
    expect(own('x ¡red! y', [3, 4, 5], '!`', '!')).toEqual([2, 3, 4, 5, 6])
    expect(own('x ‘red’ y', [3, 4, 5], '`', "'")).toEqual([2, 3, 4, 5, 6])
  })
  it('the marks set as typed (a face that ligates none): the typed characters, as before', () => {
    expect(own("a ``red'' b", [4, 5, 6], '``', "''")).toEqual([2, 3, 4, 5, 6, 7, 8])
    expect(own('x --red y', [4, 5, 6], '--', '')).toEqual([2, 3, 4, 5, 6])
  })
  it('a glyph that is neither: the group ends at its letters', () => {
    expect(own('a "red" b', [3, 4, 5], '``', '')).toEqual([3, 4, 5])
  })
})

describe('distinctGroups reads a group of any length one glyph at a time', () => {
  it('a group of 300,000 element glyphs (one spanning pages, before the boxes refuse it): read, no RangeError', () => {
    // (its extremes were taken as spread arguments, past V8's bound on a call's: "Maximum call stack size exceeded")
    const n = 300_000
    const glyphs = Array.from({ length: n }, () => ({ u: 'x' }))
    const out = distinctGroups(new Map(), glyphs, new Map(), new Map([['0', Array.from({ length: n }, (_, q) => q)]]))
    expect(out.map(([id, own]) => [id, own.size])).toEqual([['0', n]])
  })
})
