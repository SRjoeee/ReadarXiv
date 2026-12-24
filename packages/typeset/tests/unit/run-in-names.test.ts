// A name its part binds to the member after it (Placed.bound: amsthm's "Proof.", llncs's "Abstract."), over hand-made
// parts, one per shape the lab's corpus holds (1,820 run-in names in 530 prepared papers) and one per shape a part may
// state that it does not. What every shape must keep (docs/PDF-READER.md §18.130): the name, its counter, the joint and the
// member's first object stand once each, in TeX's order; the name's word is drawn only where the prefix TeX set before
// the member's text is known to be the pair's and can be drawn as TeX set it; else the name stays the original's, whole,
// and the member is laid after it.
import type { El, Ink, OutPiece, Part, Placed, Row } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { layPage } from '../../src/lay/entry.ts'
import { rulesFor } from '../../src/rules-for.ts'
import type { Item, Metrics, Page, Rows, Rules } from '../../src/types.ts'

const metrics = (o: Partial<Metrics> = {}): Metrics => ({
  ready: () => true,
  advance: (_f, size, t) => (size * [...t].length) / 2,
  ink: () => [0.7, 0.2, 0],
  ...o,
})
const de = rulesFor('de')
const ru = rulesFor('ru')
const idB = 'b'.repeat(64)
const slanted = { role: 'serif', size: 10, slant: 1, design: 'NimbusRomNo9L-ReguItal' } as const
const upright = { role: 'serif', size: 10, design: 'NimbusRomNo9L-Regu' } as const
type Line = Placed['lines'][number]
type Label = NonNullable<Placed['label']>
const line = (x0: number, x1: number, baseline = 700, flags = 0, column = 0): Line => [
  1,
  column,
  x0,
  x1,
  baseline,
  baseline + 7,
  baseline - 2,
  72,
  300,
  flags,
  10,
]
const ink = (x0: number, x1: number, baseline = 700): Ink => [1, x0, baseline - 2, x1, baseline + 7, baseline]
/** "Proof" at 72 to 100 on the baseline 700, bound to the member after it */
const proof = (o: Partial<Placed> = {}): Placed => ({
  ord: 0,
  kind: 'name',
  text: { name: 'proof' },
  plain: 'Proof',
  bound: 1,
  lead: 12,
  style: slanted,
  align: 'j',
  lines: [line(72, 100)],
  room: { below: 12, next: 20, side: [72, 100] },
  ...o,
})
/** "Proof." at 72 to 103, its stop the name's own text: the part states it the name's tail */
const proofStop = (o: Partial<Placed> = {}): Placed =>
  proof({
    plain: 'Proof.',
    lines: [line(72, 103)],
    tail: [['.', slanted]],
    room: { below: 12, next: 20, side: [72, 110] },
    ...o,
  })
/** the member the name leads: its first line's text from 110 on the name's baseline, a second line under it. `join`: 10 pt
 *  from the name's end to its text and no glyph's middle between the two (Placed.join's second, set where one stands there) */
const body = (o: Partial<Placed> = {}): Placed => ({
  ord: 1,
  kind: 'theorem',
  text: idB,
  lead: 12,
  join: [10],
  style: upright,
  align: 'j',
  lines: [line(110, 300), line(72, 200, 688)],
  room: { below: 20, next: 24 },
  ...o,
})
/** the member's own label on the name's line: the mark TeX set after the name, its box from `x0`, 3 pt wide. A part of
 *  today states the line it stands on (`line: 0`); one made before states none */
const mark = (ch: string, x0: number, o: Partial<Label> = {}): Label => ({
  kind: 'head',
  ink: ink(x0, x0 + 3),
  style: { role: 'serif', size: 10, slant: 1 },
  punct: [ch, ink(x0, x0 + 3)],
  ...o,
})
/** a label of several parts on the name's line, upright: each part's text and ink, its box from its first part's start to
 *  its last one's end */
const parted = (
  ps: [key: 'name' | 'num' | 'punct', text: string, x0: number, x1: number][],
  o: Partial<Label> = {},
): Label => ({
  kind: 'head',
  ink: ink(ps[0]![2], ps.at(-1)![3]),
  style: upright,
  line: 0,
  ...Object.fromEntries(ps.map(([key, text, x0, x1]) => [key, [text, ink(x0, x1)]])),
  ...o,
})
const part = (name: Placed, led: Placed, flows: Placed[][] = [[name, led]]): Part => ({
  format: 1,
  page: 1,
  paper: { faces: { fonts: [['NimbusRomNo9L-Regu', 100]] }, bases: 1 },
  flows,
})
const rowsOf = (content: string | OutPiece[]): Rows => {
  const r: Row = {
    id: idB,
    ok: true,
    by: 'test',
    content: typeof content === 'string' ? [{ t: 'text', s: content }] : content,
  }
  return { get: (k) => (k === idB ? r : undefined), done: true }
}
const SENTENCE = 'ein Satz'
const lay = (pt: Part, s: string | OutPiece[] = SENTENCE, rules: Rules = de, m: Metrics = metrics()): Page =>
  layPage(pt, rowsOf(s), rules, m)

const laidOf = (page: Page, ord: number) => page.members.find((m) => m.ord === ord)!
const itemsOf = (page: Page) => laidOf(page, 1).lines.flatMap((l) => l[3])
const isCrop = (it: Item): it is Extract<Item, { src: Ink }> => 'src' in it
type Run = Extract<Item, { face: string }>
/** the member's drawn runs, and the one that holds `s` */
const runsOf = (page: Page) => itemsOf(page).filter((it): it is Run => 'face' in it)
const runOf = (page: Page, s: string) => runsOf(page).find((it) => it.s.includes(s))!
/** what the page shows of the pair: each one's state and switches (the member's: 1 its text, 2 its elements, 4 its label), the
 *  member's first line (where it starts, what it draws, a crop as its piece between brackets), and all of its lines */
function seen(page: Page) {
  const n = laidOf(page, 0),
    b = laidOf(page, 1)
  const text = (l: Page['members'][number]['lines'][number]) =>
    l[3].map((it) => (isCrop(it) ? `[${it.piece}]` : it.s)).join('')
  return {
    name: [n.state, n.off],
    body: [b.state, b.off],
    x0: b.lines[0]?.[1],
    first: b.lines[0] ? text(b.lines[0]) : '',
    all: b.lines.map(text).join('\n'),
  }
}
/** how often the page shows `ch` before the member's text, by ink of the original's still on and by the lines drawn. The
 *  original's: the name's own text and counter where its group is on; the member's label, by its glyphs as the page holds
 *  them (`o.label`, where its parts name fewer: a bracket no part names), where its switch is on, which is its own group's or,
 *  where the add-on folded it into the member's text's (Placed.fixed 4), that text's; and ink no member owns (`o.stays`),
 *  which nothing turns off. Drawn: every run and every crop (by its copy text) of the member's lines before `at`, the
 *  translation's first word, which the lines must hold (thrown otherwise: nothing found is no count of none); `at` null for a
 *  member that is to stay the original's, which draws nothing */
function shown(
  pt: Part,
  page: Page,
  ch: string,
  at: string | null,
  o: { label?: string; stays?: string } = {},
): number {
  const [name, led] = pt.flows.flat() as [Placed, Placed]
  const n = laidOf(page, 0),
    b = laidOf(page, 1)
  const count = (s: string) => [...s].filter((c) => c === ch).length
  const lb = led.label
  const word = name.text as Exclude<Placed['text'], string>
  const own = n.off & 1 ? 0 : count(`${name.plain ?? ''}${word.counter?.[0] ?? ''}`)
  const labelOff = (led.fixed ?? 0) & 4 ? b.off & 1 : b.off & 4
  const parts = lb ? [lb.name, lb.num, lb.punct].map((x) => x?.[0] ?? '').join('') : ''
  const label = !lb || labelOff ? 0 : count(o.label ?? parts)
  const drawn = itemsOf(page)
    .map((it) => it.s)
    .join('')
  if (at === null) {
    if (b.state === 'laid' || drawn) throw new Error(`the member is drawn: "${drawn}"`)
    return own + label + count(o.stays ?? '')
  }
  const k = drawn.indexOf(at)
  if (k < 0) throw new Error(`the member's lines hold no "${at}": "${drawn}"`)
  return own + label + count(o.stays ?? '') + count(drawn.slice(0, k))
}
/** the name's word drawn with the member: both laid, the name's text off, the member's first line from the name's start */
const LED = { name: ['laid', 1], x0: 72 }
/** the name kept the original's, whole, and the member laid after it where its text stood, its own text alone off */
const KEPT = { name: ['name', 0], body: ['laid', 1] }

describe('a run-in name whose mark TeX set after it as the member’s own label', () => {
  // (shape 3, right before and kept: 1,698 of the corpus's 1,820; "Proof" then the member's label "." or ":" clear of the
  // name. A part of today states the label's line, one made before states none: both)
  it.each([
    ['.', 100, {}],
    [':', 100, {}],
    ['.', 103, {}],
    ['.', 100, { line: 0 }],
  ])(
    'draws the word, the mark %s from %d and the text from the name’s start, the name and the label off',
    (ch, x0, o) => {
      const pt = part(proof(), body({ label: mark(ch, x0, o) }))
      const page = lay(pt)
      expect(seen(page)).toMatchObject({ ...LED, body: ['laid', 5] })
      expect(seen(page).first).toMatch(new RegExp(`^Beweis\\${ch}\\s*ein Satz`))
      expect(shown(pt, page, ch, 'ein')).toBe(1)
    },
  )
  it('keeps the glue TeX set between the name and a mark clear of it, and after the mark', () => {
    // (the mark 3 pt after the name's end and 4 pt before the text: the word's run ends where the mark's begins less that glue)
    const page = lay(part(proof(), body({ label: mark('.', 103, { line: 0 }) })))
    const [word, stop, text] = itemsOf(page)
    expect([word!.s, stop!.s]).toEqual(['Beweis', '.'])
    expect(stop!.x - (word!.x + 30)).toBeCloseTo(3)
    expect(text!.x - (stop!.x + 5)).toBeCloseTo(4)
  })
  // (shape 2: the mark's box over the name's end, the slanted name's last glyph leaning over it: 52 of the corpus, 0.06 to
  // 0.65 pt, 2509.01361v2 p8 by 0.15 and one by 0.39. The label is the member's own, a stop alone, whole in its one part, from
  // after the name's start to past its end: the joint. Read as no joint, its group was turned off and nothing drew it)
  it.each([
    [0.15, {}],
    [0.39, {}],
    [0.15, { line: 0 }],
  ])('draws the mark whose box stands %d pt over the name’s end, once', (over, o) => {
    const pt = part(proof(), body({ label: mark('.', 100 - over, o) }))
    const page = lay(pt)
    expect(seen(page)).toMatchObject({ ...LED, body: ['laid', 5] })
    expect(seen(page).first).toMatch(/^Beweis\.\s*ein Satz/)
    expect(shown(pt, page, '.', 'ein')).toBe(1)
  })
  it('draws a number TeX set after the name on its baseline with the glue between them, as before', () => {
    const num: Label = { kind: 'number', ink: ink(102, 110), style: upright, num: ['1', ink(102, 110)], line: 0 }
    const pt = part(proof(), body({ label: num, lines: [line(114, 300), line(72, 200, 688)] }))
    const page = lay(pt)
    expect(seen(page)).toMatchObject({ ...LED, body: ['laid', 5] })
    expect(seen(page).first).toMatch(/^Beweis1\s*ein Satz/)
    expect(itemsOf(page)[1]!.x - (72 + 30)).toBeCloseTo(2)
  })
  // (the joint's edges, each at what a carry's rounding leaves: 0.05 pt between two pieces TeX set end to end, 0.01 pt
  // between a part's ink and its label's, each on its own grid)
  it.each<[string, Label, string]>([
    [
      'whose parts stand 0.04 pt apart',
      parted([
        ['num', '1', 100.5, 103],
        ['punct', ':', 103.04, 105],
      ]),
      '1:',
    ],
    ['a number that starts 0.04 pt before the name’s end', parted([['num', '1', 99.96, 103]]), '1'],
    ['that ends where the member’s text starts', mark('.', 107, { line: 0 }), '.'],
    [
      'whose part stands 0.005 pt inside its ink at both ends',
      mark('.', 100, { line: 0, punct: ['.', ink(100.005, 102.995)] }),
      '.',
    ],
  ])('draws the joint %s', (_which, label, joint) => {
    const page = lay(part(proof(), body({ label })))
    expect(seen(page)).toMatchObject({ ...LED, body: ['laid', 5] })
    expect(seen(page).first.startsWith(`Beweis${joint}`)).toBe(true)
  })
  it('sets no glue where TeX set none: a mark 0.03 pt after the name’s end, the text 0.03 pt after the mark', () => {
    // (the word and its stop one run, the text where that run ends)
    const led = body({ label: mark('.', 100.03, { line: 0 }), lines: [line(103.06, 300), line(72, 200, 688)] })
    const [lead, text] = itemsOf(lay(part(proof(), led)))
    expect(lead!.s).toBe('Beweis.')
    expect(text!.x - (lead!.x + 35)).toBeCloseTo(0, 3)
  })
})

describe('a run-in name before a label of the member’s that is no joint the lead can draw', () => {
  // (the member has a label and it is not the joint: the name stays the original's and the label stays as it stands, its
  // group on. Taken for no label at all, the word was drawn from the name's start and the label's group turned off with
  // nothing in its place)
  const kept = (lb: Label, glyphs?: string, x0 = 110) => {
    const pt = part(proof(), body({ label: lb }))
    const page = lay(pt)
    expect(seen(page)).toMatchObject({ ...KEPT, x0 })
    expect(seen(page).first).toMatch(/^ein Satz/)
    // (the label where it stood, in its own group: no crop of it among the member's lines)
    expect(itemsOf(page).some((it) => isCrop(it) && it.piece === 'label')).toBe(false)
    const chars = glyphs ?? [lb.name, lb.num, lb.punct].map((x) => x?.[0] ?? '').join('')
    for (const ch of new Set(chars))
      expect(shown(pt, page, ch, 'ein', glyphs ? { label: glyphs } : {})).toBe(
        [...chars].filter((c) => c === ch).length,
      )
  }
  it('keeps the name before "(1)", whose parts name the 1 and the closing bracket and not the opening one', () => {
    // (the engine's label form takes "(1)"; its parts are `1` and `)`, its ink from the opening bracket: drawn from its parts
    // it read "1)". Over the name's end by 0.15 and clear of it by 0.5: neither is drawn)
    for (const x0 of [99.85, 100.5])
      kept(
        {
          kind: 'number',
          ink: ink(x0, x0 + 6),
          style: upright,
          num: ['1', ink(x0 + 2, x0 + 4)],
          punct: [')', ink(x0 + 4, x0 + 6)],
          line: 0,
        },
        '(1)',
      )
  })
  it('keeps the name before "(a)", a glyph of which no part holds (Label.unheld)', () => {
    kept(
      {
        kind: 'head',
        ink: ink(100.5, 106.5),
        style: upright,
        name: ['a', ink(102.5, 104.5)],
        punct: [')', ink(104.5, 106.5)],
        unheld: 1,
        line: 0,
      },
      '(a)',
    )
  })
  // (a word with its number, "Lemma 2:": the space between them no part states, the lead drew "BeweisLemma2:". With the
  // name kept the label stays the original's too, in its own group: the member's own reading drew it anew apart from the
  // name (U.label's head), "Lemma 2):" from the parts of a part made before, which name no opening bracket, and after ink
  // that stays between the label and the text, out of TeX's order)
  const lemma = parted([
    ['name', 'Lemma', 100.5, 104],
    ['num', '2', 105, 106.5],
    ['punct', ':', 106.5, 108],
  ])
  it('keeps the name before a named label, "Lemma 2:", and the label as it stands, not drawn anew by the member', () => {
    kept(lemma)
  })
  it('keeps the label where it stands before ink that stays between it and the member’s text', () => {
    const pt = part(
      proof(),
      body({
        label: lemma,
        join: [27, 1],
        lines: [line(127, 300), line(72, 200, 688)],
        room: { below: 20, next: 24, stays: [[0, 118, 698, 123, 707]] },
      }),
    )
    const page = lay(pt)
    expect(seen(page)).toMatchObject({ ...KEPT, x0: 127 })
    expect(seen(page).first).toMatch(/^ein Satz/)
    expect(shown(pt, page, ':', 'ein')).toBe(1)
  })
  it('draws a named label anew where no name is bound before its member, as before', () => {
    // (the member's own reading, U.label's head: the rule of a label no name leads is not this file's)
    const alone = body({ label: lemma })
    const page = layPage({ ...part(proof(), alone), flows: [[alone]] }, rowsOf(SENTENCE), de, metrics())
    const b = laidOf(page, 1)
    expect([b.state, b.off]).toEqual(['laid', 5])
    expect(b.lines[0]![3].map((it) => it.s).join('')).toMatch(/^Lemma 2:\s*ein Satz/)
  })
  it('keeps the name before a label whose parts do not stand one after the other on its page', () => {
    // (a joint is drawn from its parts set end to end: parts 4 pt apart read "1:" for "1 :", one that starts before the one
    // before it, or where it starts, or stands on another page is no part of that line. The lab's 244 pairs of parts stand
    // -1.10 to 0.04 pt apart)
    kept(
      parted([
        ['num', '1', 101, 103],
        ['punct', ':', 107, 109],
      ]),
    )
    kept(
      parted([
        ['num', '1', 101, 103],
        ['punct', ':', 101, 104],
      ]),
    )
    kept(
      parted(
        [
          ['num', '1', 100.5, 108],
          ['punct', ':', 98.5, 110],
        ],
        { ink: ink(100.5, 110) },
      ),
    )
    const far = parted([
      ['num', '1', 101, 103],
      ['punct', ':', 103, 105],
    ])
    far.punct![1] = [2, ...far.punct![1].slice(1)] as unknown as Ink
    kept(far)
  })
  it('keeps the name before a label one of whose glyphs no part holds, its ends both held (Label.unheld)', () => {
    kept(
      parted(
        [
          ['name', 'A', 101, 103],
          ['punct', ':', 103, 105],
        ],
        { unheld: 1 },
      ),
    )
  })
  it('keeps the name before a mark at another size than the name’s and the member’s: the lead sets one size', () => {
    const small = { role: 'serif', size: 7, fill: 0xff0000 } as const
    for (const x0 of [99.85, 100]) kept(mark('.', x0, { line: 0, style: small }))
  })
  it('draws a joint at the member’s own size after a name at another', () => {
    // (2608.12112v1 p1: the name at 9.96, its stop and the text at 8.97; the lead is set at the member's size, the stop's own)
    const pt = part(proof({ style: { ...slanted, size: 12 } }), body({ label: mark('.', 100, { line: 0 }) }))
    expect(seen(lay(pt))).toMatchObject({ ...LED, body: ['laid', 5] })
  })
  it('keeps the name before a raised mark: a footnote’s, and a number 3 pt over the name’s baseline', () => {
    // (a mark by its kind, at 7 pt as at the member's own size: the lead sets its pieces on the baseline)
    for (const size of [7, 10])
      kept({ kind: 'mark', ink: ink(102, 106), style: { role: 'serif', size }, num: ['1', ink(102, 106)], line: 0 })
    kept({ kind: 'number', ink: ink(102, 110, 703), style: upright, num: ['1', ink(102, 110, 703)] })
  })
  it('keeps the name before a label on another line of the member’s, or on a line of its own', () => {
    kept({ ...mark('.', 100), line: 1 })
    kept({ ...mark('.', 100), align: 'l' })
  })
  it('keeps the name before a label whose box runs on over the member’s text', () => {
    // (the label stays, and the member's first line starts clear of it)
    kept({ kind: 'head', ink: ink(100, 115), style: upright, punct: ['.', ink(100, 115)], line: 0 }, undefined, 117.5)
    // (by 0.04 pt as much: the joint ends at the member's text at most. None of the lab's 1,750 labels ends past it)
    const pt = part(
      proof(),
      body({ label: mark('.', 99.85, { line: 0 }), join: [2.81, 1], lines: [line(102.81, 300), line(72, 200, 688)] }),
    )
    expect(seen(lay(pt))).toMatchObject(KEPT)
    expect(shown(pt, lay(pt), '.', 'ein')).toBe(1)
  })
  it('keeps the name before a mark over its end that is more than punctuation, or that starts before the name does', () => {
    kept({ kind: 'number', ink: ink(99.85, 103), style: upright, num: ['1', ink(99.85, 103)], line: 0 })
    kept({ kind: 'head', ink: ink(70, 103), style: upright, punct: ['.', ink(70, 103)], line: 0 })
    // (or where the name does: a rule under the whole name, no glyph its last one leans over)
    kept({ kind: 'head', ink: ink(72, 103), style: upright, punct: ['\u2014', ink(72, 103)], line: 0 })
  })
  it.each<[string, Label, string?]>([
    // (over the name's end by 0.15 pt: a letter or a number is no glyph a slanted name leans over, with a mark after it or
    // in the mark's own part, as the format lets a part state it)
    [
      'a letter and its stop over the name’s end',
      parted([
        ['name', 'a', 99.85, 102],
        ['punct', '.', 102, 104],
      ]),
    ],
    [
      'a number and its colon over the name’s end',
      parted([
        ['num', '1', 99.85, 102],
        ['punct', ':', 102, 104],
      ]),
    ],
    ['a mark over the name’s end whose part holds a letter, "a."', mark('a.', 99.85, { line: 0 })],
    ['a stop in the name’s own box, ending where the name ends', mark('.', 97, { line: 0 })],
    [
      'parts 0.06 pt apart',
      parted([
        ['num', '1', 100.5, 103],
        ['punct', ':', 103.06, 105],
      ]),
    ],
    // (a part made before its parts were stated, and one whose last part ends short of its ink: "1)" with the 1 alone named)
    ['a label none of whose glyphs a part holds', { kind: 'head', ink: ink(100.5, 103), style: upright, line: 0 }, '.'],
    ['a label with a glyph after its last part', parted([['num', '1', 100.5, 103]], { ink: ink(100.5, 106) }), '1)'],
  ])('keeps the name before %s', (_which, lb, glyphs) => kept(lb, glyphs))
  it('leaves the member the original’s too where its label and its text share one switch (Placed.fixed 4)', () => {
    // (a page whose labels the add-on folded into their texts' groups: the member's text off, its label goes with it, and
    // the lead that would draw it anew is not drawn. The one exception to "the member is laid": nothing can show the mark)
    // (and with its elements' group folded in too, Placed.fixed 6)
    for (const fixed of [4, 6]) {
      const pt = part(proof(), body({ label: mark('.', 100, { line: 0 }), fixed }))
      for (const rules of [de, { ...de, labels: { ...de.labels, proof: '' } }]) {
        const page = lay(pt, SENTENCE, rules)
        expect(seen(page)).toMatchObject({ name: ['name', 0], body: ['name', 0], all: '' })
        expect(shown(pt, page, '.', null)).toBe(1)
      }
    }
  })
})

describe('a run-in name kept before a member set centred or flush right, its label on the name’s line', () => {
  // (a line TeX set by its middle or by its end has no place after a prefix that stays. Laid anew after the name kept, the
  // member's own laying cut its label out of the original's and carried it to its translation's start (U.decor's carried
  // label): away from the name it stood after, 15.61 pt on 2608.13497v1 p24 where the word's face is lost, and past ink
  // that stays between the label and the text. The pair stays the original's whole: the name, the label and the text
  // where TeX set them, every group on, nothing drawn)
  const stop = mark('.', 100, { line: 0 })
  const lemma = parted([
    ['name', 'Lemma', 100.5, 104],
    ['num', '2', 105, 106.5],
    ['punct', ':', 106.5, 108],
  ])
  /** the member on one line, from 110, in a measure it has to itself */
  const one = (o: Partial<Placed>, room: Partial<Placed['room']> = {}): Placed =>
    body({ lines: [line(110, 300)], ...o, room: { below: 20, next: 24, side: [72, 300], ...room } })
  /** its text from 127, ink no member owns from 118 to 123 between the label and it */
  const after: Partial<Placed> = { lines: [line(127, 300)], join: [27, 1] }
  const stays: Partial<Placed['room']> = { stays: [[0, 118, 698, 123, 707]] }
  const noB = metrics({ ready: (_f, t) => (t.includes('B') ? 'never' : true), holds: (_f, t) => !t.includes('B') })
  const noWord = { ...de, labels: { ...de.labels, proof: '' } }
  const left = rulesFor('de', { leave: ['name'] })
  type Why = [why: string, state: string, name: Placed, led: Placed, x0: number, m?: Metrics, rules?: Rules]
  /** each way a name is kept, before a member whose label stands on the name's line */
  const whys = (align: Placed['align']): Why[] => [
    [
      'a stop at a size of neither',
      'name',
      proof(),
      one({ align, label: mark('.', 100, { line: 0, style: { role: 'serif', size: 7 } }) }),
      110,
    ],
    ['a name whose part states no text', 'name', proof({ plain: undefined }), one({ align, label: stop }), 110],
    ['a word no face draws', 'served', proof(), one({ align, label: stop }), 110, noB],
    ['a name of no word in the target', 'name', proof(), one({ align, label: stop }), 110, metrics(), noWord],
    ['a name the reader leaves', 'left', proof(), one({ align, label: stop }), 110, metrics(), left],
    [
      'ink that stays between the label and the text',
      'name',
      proof(),
      one({ align, label: mark('.', 101, { line: 0 }), ...after }, stays),
      127,
    ],
    ['a named label, "Lemma 2:", before such ink', 'name', proof(), one({ align, label: lemma, ...after }, stays), 127],
  ]
  /** the label's every character shown as often as the label holds it, before `at` (`shown`) */
  const once = (pt: Part, page: Page, at: string | null) => {
    const lb = (pt.flows[0]![1] as Placed).label!
    const chars = [lb.name, lb.num, lb.punct].map((x) => x?.[0] ?? '').join('')
    for (const ch of new Set(chars)) expect(shown(pt, page, ch, at)).toBe([...chars].filter((c) => c === ch).length)
  }
  for (const align of ['c', 'r'] as const)
    it.each(whys(align))(`leaves the pair the original’s whole, the member set ${align}: %s`, (...w) => {
      const [, state, name, led, , m, rules] = w
      const pt = part(name, led)
      const page = lay(pt, SENTENCE, rules, m)
      expect(page.wait).toEqual({ rows: [], faces: [] })
      expect(seen(page)).toMatchObject({ name: [state, 0], body: ['name', 0], all: '' })
      once(pt, page, null)
    })
  // (a member TeX set from its start: laid after the name kept from where its text stood, its label in its own group,
  // where its translation fits there (one that does not is left as any is, `unfit`; a heading of several lines, below))
  for (const align of ['j', 'l'] as const)
    it.each(whys(align))(`lays the member after the name kept, the member set ${align}: %s`, (...w) => {
      const [, state, name, led, x0, m, rules] = w
      const pt = part(name, led)
      const page = lay(pt, SENTENCE, rules, m)
      expect(seen(page)).toMatchObject({ name: [state, 0], body: ['laid', 1], x0, first: 'ein Satz ' })
      expect(itemsOf(page)[0]!.x).toBe(x0)
      once(pt, page, 'ein')
    })
  it.each<[Placed['align'], number]>([
    ['c', 145],
    ['r', 218],
  ])('leads a member set %s, its label the joint, as before', (align, x) => {
    // (the lead is the line's first piece: the whole line is set anew, by its middle or its end)
    const page = lay(part(proof(), one({ align, label: stop })))
    expect(seen(page)).toMatchObject({ name: ['laid', 1], body: ['laid', 5], first: 'Beweis.ein Satz ' })
    expect(itemsOf(page)[0]!.x).toBe(x)
  })
  it('lays a member set centred after the name kept where its label stands on a row of its own', () => {
    // (Label.align: no line of the member's starts at it, and its laying carries none)
    const page = lay(part(proof(), one({ align: 'c', label: { ...mark('.', 100), align: 'l' } })))
    expect(seen(page)).toMatchObject({ ...KEPT, first: 'ein Satz ' })
    expect(itemsOf(page)[0]!.x).toBe(185)
  })
  it('leaves the pair the original’s whole where its label states a line of the member’s and an alignment both', () => {
    // (on the member's first line by its `line`, as the adapter reads it: one test of a row of its own for both)
    const pt = part(proof(), one({ align: 'c', label: { ...stop, align: 'l' } }))
    const page = lay(pt)
    expect(seen(page)).toMatchObject({ name: ['name', 0], body: ['name', 0], all: '' })
    expect(shown(pt, page, '.', null)).toBe(1)
  })
  it('leaves a member set centred the original’s too where its label and its text share one switch', () => {
    const pt = part(proof(), one({ align: 'c', label: stop, fixed: 4 }))
    const page = lay(pt)
    expect(seen(page)).toMatchObject({ name: ['name', 0], body: ['name', 0], all: '' })
    expect(shown(pt, page, '.', null)).toBe(1)
  })
  // (what the rule costs: a caption set centred after the name "Figure" the part binds before it, its number "1:" the
  // caption's own label, stays the original's whole in a target whose word is the name's own, French's "Figure" (S.names:
  // the same word, no lead); German's "Abbildung" leads it. The corpus holds none: its 1,420 captions of one line set
  // centred with a label state no name before them, and the three captions it binds a name before are justified)
  it.each<[string, [state: string, off: number], [state: string, off: number]]>([
    ['fr', ['name', 0], ['name', 0]],
    ['de', ['laid', 1], ['laid', 5]],
  ])(
    'leaves a caption set centred after "Figure" and its "1:" whole in %s where the word is the name’s own',
    (to, n, b) => {
      const figure = proof({
        text: { name: 'figure' },
        plain: 'Figure',
        style: upright,
        lines: [line(72, 102)],
        room: { below: 12, next: 20, side: [72, 102] },
      })
      const one: Label = { kind: 'float', ink: ink(104.5, 112), style: upright, num: ['1', ink(104.5, 109.5)] }
      const caption = body({
        kind: 'caption',
        align: 'c',
        lines: [line(117, 200)],
        join: [2.5, 1],
        label: { ...one, punct: [':', ink(109.5, 112)] },
        room: { below: 12, next: 20, side: [72, 300] },
      })
      const page = lay(part(figure, caption), 'Une légende', rulesFor(to))
      expect(seen(page)).toMatchObject({ name: n, body: b })
    },
  )
  // (no name bound before it, a member's label is its own laying's, as before: carried as its crop to a centred line's
  // start, drawn anew where its reading names it, left with its text where the add-on folded the two)
  it.each<[string, Partial<Placed>, [state: string, off: number], string, number]>([
    ['a mark, carried', { label: mark(')', 100, { line: 0 }) }, ['laid', 5], '[label]ein Satz ', 175],
    ['a named label, drawn anew', { label: lemma }, ['laid', 5], 'Lemma 2: ein Satz ', 157.75],
    ['a label folded into its text’s group', { label: stop, fixed: 4 }, ['laid', 1], 'ein Satz ', 185],
  ])('lays a member set centred that no name is bound before: %s', (_which, o, body1, first, x) => {
    const alone = one({ align: 'c', ...o })
    const page = layPage({ ...part(proof(), alone), flows: [[alone]] }, rowsOf(SENTENCE), de, metrics())
    const b = laidOf(page, 1)
    expect([b.state, b.off]).toEqual(body1)
    expect(b.lines[0]![3].map((it) => (isCrop(it) ? `[${it.piece}]` : it.s)).join('')).toBe(first)
    expect(b.lines[0]![3][0]!.x).toBe(x)
  })
})

describe('a run-in name kept before a heading of two lines set from its start, its number on the name’s line', () => {
  // (a heading its translation sets in fewer lines goes onto the original's last ones (X.lastLines), its number with it as
  // its first line's crop where the number is the heading's own to move (X.numbered). After a name kept it is not: the name
  // and the number stand where TeX set them, every group on. Laid anew after the name kept, the heading's own laying cut the
  // number out of the original's and set it on its last line, 17.93 pt under the name it stood after on 2608.02661v1 p25
  // ("Appendix B", where a probe took the word's face away). The heading is laid on its first line after them, its text
  // where it stood)
  const appendix = (o: Partial<Placed> = {}): Placed =>
    proof({
      text: { name: 'appendix' },
      plain: 'Appendix',
      style: upright,
      lines: [line(72, 110)],
      room: { below: 12, next: 20, side: [72, 114] },
      ...o,
    })
  /** "B" from 114 to 120 on the name's baseline, the heading's own number */
  const B: Label = { kind: 'number', ink: ink(114, 120), style: upright, num: ['B', ink(114, 120)], line: 0 }
  /** two lines, both from 128: TeX's hang after the number */
  const heading = (align: Placed['align'], o: Partial<Placed> = {}): Placed =>
    body({ kind: 'heading', align, label: B, lines: [line(128, 300), line(128, 220, 688)], ...o })
  const noH = metrics({ ready: (_f, t) => (t.includes('h') ? 'never' : true), holds: (_f, t) => !t.includes('h') })
  const cropsOf = (page: Page) => itemsOf(page).filter((it) => isCrop(it) && it.piece === 'label')
  for (const align of ['j', 'l'] as const)
    it.each<[string, string, Placed, Placed, Metrics?]>([
      ['a word no face draws', 'served', appendix(), heading(align), noH],
      ['a name whose part states no text', 'name', appendix({ plain: undefined }), heading(align)],
      [
        'a heading whose style states no size above zero',
        'name',
        appendix(),
        heading(align, { style: { ...upright, size: 0 } }),
      ],
    ])(`keeps the number where TeX set it and lays the heading set ${align} on its first line: %s`, (...w) => {
      const [, state, name, led, m] = w
      const pt = part(name, led)
      const page = lay(pt, SENTENCE, de, m)
      expect(page.wait).toEqual({ rows: [], faces: [] })
      expect(seen(page)).toMatchObject({ name: [state, 0], body: ['laid', 1], x0: 128, first: 'ein Satz ' })
      expect(laidOf(page, 1).lines.map((l) => l[0])).toEqual([700])
      expect(cropsOf(page)).toEqual([])
      expect(shown(pt, page, 'B', 'ein')).toBe(1)
    })
  it('leads a heading the name is drawn with: its number the joint, on the heading’s last line, as before', () => {
    const page = lay(part(appendix(), heading('j')))
    expect(seen(page)).toMatchObject({ name: ['laid', 1], body: ['laid', 5], first: 'AnhangBein Satz ' })
    expect(laidOf(page, 1).lines.map((l) => l[0])).toEqual([688])
  })
  it('sets the number with the heading on its last line where no name is bound before it, as before', () => {
    const alone = heading('j')
    const page = layPage({ ...part(appendix(), alone), flows: [[alone]] }, rowsOf(SENTENCE), de, metrics())
    const b = laidOf(page, 1)
    expect([b.state, b.off]).toEqual(['laid', 5])
    expect(b.lines.map((l) => [l[0], l[3].map((it) => (isCrop(it) ? `[${it.piece}]` : it.s)).join('')])).toEqual([
      [688, '[label]ein Satz '],
    ])
  })
  it('lays a heading after the name kept where its number stands on a row of its own, as before', () => {
    // (no joint on the name's line: the name kept, Label.align)
    const page = lay(part(appendix(), heading('j', { label: { ...B, line: undefined, align: 'l' } })))
    expect(seen(page)).toMatchObject({ name: ['name', 0], body: ['laid', 1], first: 'ein Satz ' })
    expect(cropsOf(page)).toEqual([])
  })
  it('lays a heading of one line after the name kept, its number where TeX set it, as before', () => {
    const page = lay(part(appendix(), heading('j', { lines: [line(128, 300)] })), SENTENCE, de, noH)
    expect(seen(page)).toMatchObject({ name: ['served', 0], body: ['laid', 1], x0: 128, first: 'ein Satz ' })
    expect(cropsOf(page)).toEqual([])
  })
})

describe('a run-in name whose own text holds its mark', () => {
  // (shape 1: "Proof." one word of the class's, its stop the name's own text and the part's `tail` of it (Placed.tail):
  // 15 of the corpus, 2509.02277v1 p4, llncs's "Abstract."; the word replaced the whole text and the stop went with it)
  it.each(['.', ':', '\u2014'])('draws the word with the name’s own %s, once, in the mark’s own style', (ch) => {
    const pt = part(proofStop({ plain: `Proof${ch}`, tail: [[ch, slanted]] }), body({ join: [7] }))
    const page = lay(pt)
    expect(seen(page)).toMatchObject({ ...LED, body: ['laid', 1] })
    expect(seen(page).first).toMatch(new RegExp(`^Beweis\\${ch}\\s*ein Satz`))
    expect(shown(pt, page, ch, 'ein')).toBe(1)
  })
  it('draws each mark of a tail of several in its own style, and the member’s label after them', () => {
    // ("Proof.:" with an upright bold colon in another colour, then the member's own label, a dash)
    const colon = { role: 'serif', size: 10, bold: 1, fill: 0x0000ff } as const
    const name = proofStop({
      plain: 'Proof.:',
      lines: [line(72, 106)],
      tail: [
        ['.', slanted],
        [':', colon],
      ],
    })
    const pt = part(
      name,
      body({ label: mark('\u2014', 106, { line: 0 }), lines: [line(114, 300), line(72, 200, 688)] }),
    )
    const page = lay(pt)
    expect(seen(page)).toMatchObject({ ...LED, body: ['laid', 5] })
    expect(seen(page).first).toMatch(/^Beweis\.:\u2014\s*ein Satz/)
    for (const ch of '.:\u2014') expect(shown(pt, page, ch, 'ein')).toBe(1)
    const runs = itemsOf(page).filter((it): it is Extract<Item, { face: string }> => 'face' in it)
    const of = (ch: string) => runs.find((it) => it.s.includes(ch))!
    expect(of(':').fill).toBe(0x0000ff)
    expect(of(':').face).not.toBe(of('Beweis').face)
    expect(of('Beweis').fill).toBeUndefined()
  })
  // (a lead's pieces are set over the member's own style: a piece that states no colour took the member's. 2608.01567v1
  // p8, p14 and p58: a black "Proof" and its black stop before a member in green, both drawn green)
  const GREEN = { ...upright, fill: 0x008000 }
  it('draws a black mark black after a name in a colour', () => {
    const red = { ...slanted, fill: 0xff0000 }
    const page = lay(part(proofStop({ style: red }), body({ join: [7], style: GREEN })))
    expect(runOf(page, 'Beweis').fill).toBe(0xff0000)
    expect(runOf(page, '.').fill ?? 0).toBe(0)
    expect(runOf(page, 'ein').fill).toBe(0x008000)
  })
  it('draws a black name, its black mark and a black joint black before a member in a colour', () => {
    const tailed = lay(part(proofStop(), body({ join: [7], style: GREEN })))
    expect(seen(tailed)).toMatchObject(LED)
    expect([runOf(tailed, 'Beweis').fill ?? 0, runOf(tailed, '.').fill ?? 0]).toEqual([0, 0])
    expect(runOf(tailed, 'ein').fill).toBe(0x008000)
    for (const x0 of [99.85, 100, 103]) {
      const joined = lay(part(proof(), body({ label: mark('.', x0, { line: 0 }), style: GREEN })))
      expect(seen(joined)).toMatchObject(LED)
      expect([runOf(joined, 'Beweis').fill ?? 0, runOf(joined, '.').fill ?? 0]).toEqual([0, 0])
      expect(runOf(joined, 'ein').fill).toBe(0x008000)
    }
  })
  it('draws a joint in its own colour and face after a name in small capitals', () => {
    // ("APPENDIX" in faked small capitals, then the member's label "A:" upright in blue)
    const name = proof({ text: { name: 'appendix' }, plain: 'APPENDIX', style: { ...upright, sc: 0.8 } })
    const joint = parted(
      [
        ['name', 'A', 103, 105],
        ['punct', ':', 105, 107],
      ],
      { style: { ...upright, fill: 0x0000ff } },
    )
    const page = lay(part(name, body({ label: joint, lines: [line(113, 300), line(72, 200, 688)] })))
    expect(seen(page)).toMatchObject({ ...LED, body: ['laid', 5] })
    expect(runsOf(page).map((it) => [it.s.trim(), it.size, it.fill ?? 0])).toEqual([
      ['A', 10, 0],
      ['NHANG', 8, 0],
      ['A:', 10, 0x0000ff],
      ['ein', 10, 0],
      ['Satz', 10, 0],
    ])
  })
  it('sets the lead at the member’s size, and its glue as TeX set it, in em of that size (Lead.gap)', () => {
    // (a line states its own size where most of its glyphs are at another than its member's style's, Line's eleventh: the
    // translation is set at the style's, and a mark at the line's is not the lead's to draw. The lead's glue is TeX's at
    // the size the lead is set at: read in em of the line's 9 pt and drawn at 10, the 4 pt after the stop were 4.44, and
    // the 2 pt between a name and its colon 2.22; 9.96 over 7.97 after 2608.13497v1 p19 and p24's "Appendix A.")
    const first = [...line(107, 300).slice(0, 10), 9] as unknown as Line
    const pair = (label: Label, name = proof({ style: { ...slanted, size: 12 } })) =>
      part(name, body({ label, lines: [first, line(72, 200, 688)] }))
    const stopAt = (size: number) => mark('.', 100, { line: 0, style: { role: 'serif', size } })
    expect(seen(lay(pair(stopAt(9))))).toMatchObject(KEPT)
    const [, stop, text] = itemsOf(lay(pair(stopAt(10))))
    const [word, colon, after] = itemsOf(lay(pair(mark(':', 102, { line: 0 }), proof())))
    expect([word!.s, colon!.s]).toEqual(['Beweis', ':'])
    const glues = [text!.x - (stop!.x + 5), colon!.x - (word!.x + 30), after!.x - (colon!.x + 5)]
    expect(glues.map((v) => Math.round(v * 100) / 100)).toEqual([4, 2, 2])
  })
  it('sets a mark at the name’s size at the member’s with the word, and leaves one at the member’s size as it is', () => {
    // (the lead is set whole at the member's size. 2608.22432v2 p6: "Proof" and its stop at 10.04 before a member at 10.91,
    // "Beweis." drawn at 10.91, the stop with the word. 2608.12112v1 p1: "Abstract" at 9.96 and its stop at the member's
    // 8.97, which stays 8.97, the word alone changing size)
    const sized = (pt: Part) =>
      runsOf(lay(pt))
        .slice(0, 2)
        .map((it) => [it.s, it.size])
    const big = { ...slanted, size: 14 }
    const stopAt = (size: number) => mark('.', 100, { line: 0, style: { role: 'serif', size } })
    // (the name's own stop, its tail, and the member's label, the joint: each at the name's 14 before a member at 10)
    const tail = part(proofStop({ style: big, tail: [['.', { ...upright, size: 14 }]] }), body({ join: [7] }))
    const joint = part(proof({ style: big }), body({ label: stopAt(14) }))
    for (const pt of [tail, joint])
      expect(sized(pt)).toEqual([
        ['Beweis', 10],
        ['.', 10],
      ])
    // (the joint at the member's 9 after a name at 10)
    expect(sized(part(proof(), body({ style: { ...upright, size: 9 }, label: stopAt(9) })))).toEqual([
      ['Beweis', 9],
      ['.', 9],
    ])
  })
  it('keeps the name where the member’s style states no size above zero: the glue has no em to be read in', () => {
    // (the format lets a style state 0. Read in em of it the glue was infinite: the member stayed the original's with the
    // name where its one line had room for no other, and stood a line under the word where it had; in em of a size
    // under zero the glue was none. Kept, the name is the original's and the member is laid after it as after any)
    for (const size of [0, 0.004, -1])
      for (const lines of [[line(110, 300)], [line(110, 300), line(72, 200, 688)]]) {
        const led = body({ style: { ...upright, size }, lines, room: { below: 0, next: 12, side: [72, 300] } })
        expect(seen(lay(part(proof(), led)))).toMatchObject({ ...KEPT, x0: 110, first: 'ein Satz ' })
      }
  })
  it('draws a stop once where the target’s word ends with one: the word’s own stands for the original’s', () => {
    // (Russian's "Рис." for Figure, the rule set's own: after it the name's stop, or the member's label a stop with no
    // glue before it, drew "Рис..")
    const figure = { text: { name: 'figure' }, plain: 'Figure' } as const
    const tailed = part(proofStop({ ...figure, plain: 'Figure.' }), body({ join: [7] }))
    const joined = part(proof(figure), body({ label: mark('.', 100, { line: 0 }) }))
    for (const pt of [tailed, joined]) {
      const page = lay(pt, SENTENCE, ru)
      expect(seen(page).first).toMatch(/^\u0420\u0438\u0441\.\s*ein Satz/)
      expect(shown(pt, page, '.', 'ein')).toBe(1)
    }
    // (an ellipsis after it is three marks more, each the original's; and the translation's own first mark is its own)
    const dots = part(
      proofStop({
        ...figure,
        plain: 'Figure...',
        tail: [
          ['.', slanted],
          ['.', slanted],
          ['.', slanted],
        ],
      }),
      body({ join: [7] }),
    )
    expect(shown(dots, lay(dots, SENTENCE, ru), '.', 'ein')).toBe(4)
    expect(seen(lay(tailed, '. ein Satz', ru)).first).toMatch(/^\u0420\u0438\u0441\.\s*\. ein Satz/)
    // (a stop of the name's own, then the member's label a stop too: the word's stands for the first, the second drawn)
    const both = part(
      proofStop({ ...figure, plain: 'Figure.' }),
      body({ label: mark('.', 103, { line: 0 }), lines: [line(110, 300), line(72, 200, 688)] }),
    )
    expect(shown(both, lay(both, SENTENCE, ru), '.', 'ein')).toBe(2)
    // (and a stop TeX set clear of the name is not the word's own: both drawn, the glue between them)
    const clear = part(proof(figure), body({ label: mark('.', 102, { line: 0 }) }))
    expect(shown(clear, lay(clear, SENTENCE, ru), '.', 'ein')).toBe(2)
    // (and no mark but that lone stop is the word's own: a joint ".:" is drawn whole, and so is a stop that follows another
    // mark of the name's, "Figure:" then ".")
    const two = part(proof(figure), body({ label: mark('.:', 100, { line: 0 }) }))
    expect(shown(two, lay(two, SENTENCE, ru), ':', 'ein')).toBe(1)
    const later = part(
      proofStop({ ...figure, plain: 'Figure:', tail: [[':', slanted]] }),
      body({ label: mark('.', 103, { line: 0 }), lines: [line(110, 300), line(72, 200, 688)] }),
    )
    expect(shown(later, lay(later, SENTENCE, ru), ':', 'ein')).toBe(1)
  })
  it('keeps the name where the word’s own stop cannot stand for the original’s: another colour, another size', () => {
    // (the word's stop is drawn in the word's style: the original's blue stop went black, a 7 pt one 10 pt)
    const figure = { text: { name: 'figure' }, plain: 'Figure' } as const
    const blue = { ...upright, fill: 0x0000ff }
    for (const pt of [
      part(proofStop({ ...figure, plain: 'Figure.', tail: [['.', blue]] }), body({ join: [7] })),
      part(proof(figure), body({ label: mark('.', 100, { line: 0, style: blue }) })),
      part(proofStop({ ...figure, plain: 'Figure.', tail: [['.', { ...slanted, size: 7 }]] }), body({ join: [7] })),
    ]) {
      const page = lay(pt, SENTENCE, ru)
      expect(seen(page)).toMatchObject(KEPT)
      expect(seen(page).first).toMatch(/^ein Satz/)
      expect(shown(pt, page, '.', 'ein')).toBe(1)
    }
    // (black for black before a member in a colour: the word's own stands for it, black)
    const page = lay(part(proofStop({ ...figure, plain: 'Figure.' }), body({ join: [7], style: GREEN })), SENTENCE, ru)
    expect(seen(page)).toMatchObject(LED)
    expect(runOf(page, '\u0420\u0438\u0441.').fill ?? 0).toBe(0)
  })
  /** "Appendix S1." bound to its member: the mark its counter ends with (`ch`, in `st`) the part's tail */
  const counted = (ch = '.', st: Placed['style'] = upright, plain = 'Appendix') =>
    part(
      proof({
        text: { name: 'appendix', counter: [`S1${ch}`, ink(104, 116)] },
        plain,
        lines: [line(72, 116)],
        tail: [[ch, st]],
        room: { below: 12, next: 20, side: [72, 124] },
      }),
      body({ join: [8], lines: [line(124, 300), line(72, 200, 688)] }),
    )
  it.each(['.', ':'])(
    'draws no second mark where the name’s counter holds the %s the tail states ("Appendix S1.")',
    (ch) => {
      // (the tail is read over the name's whole text, its counter's too: 2608.05017v1 p61. The counter's own mark is drawn
      // with it, a stop as a colon: no word's own stands for it)
      const pt = counted(ch)
      const page = lay(pt)
      expect(seen(page)).toMatchObject({ ...LED, body: ['laid', 1] })
      expect(seen(page).first.startsWith(`Anhang S1${ch}`)).toBe(true)
      expect(shown(pt, page, ch, 'ein')).toBe(1)
    },
  )
  it('keeps the name where a mark its counter holds is in another colour or at another size than the name', () => {
    // (the counter is drawn with the word, in the name's style: a blue or a 7 pt stop of the counter's went black at 10 pt)
    for (const stop of [
      { ...upright, fill: 0x0000ff },
      { ...upright, size: 7 },
    ]) {
      const pt = counted('.', stop)
      const page = lay(pt)
      expect(seen(page)).toMatchObject({ ...KEPT, x0: 124 })
      expect(shown(pt, page, '.', 'ein')).toBe(1)
    }
    // (and where the name's own text ends with a stop of its own before its counter, "Appendix. S1.": no tail states it)
    expect(seen(lay(counted('.', upright, 'Appendix.')))).toMatchObject({ ...KEPT, x0: 124 })
  })
  it('keeps the glue TeX set between the name’s own mark and the member’s label after it', () => {
    // ("Proof." then the member's label ":" 1 pt after the name's end: the glue stands after the stop, not after the word)
    const pt = part(
      proofStop(),
      body({ label: mark(':', 104, { line: 0 }), lines: [line(114, 300), line(72, 200, 688)] }),
    )
    // (the word and its stop one run, both the name's slanted face)
    const [word, colon] = itemsOf(lay(pt))
    expect([word!.s, colon!.s]).toEqual(['Beweis.', ':'])
    expect(colon!.x - (word!.x + 35)).toBeCloseTo(1)
  })
  it('keeps the name the original’s where the part states no tail for the mark its text ends with (a part made before)', () => {
    // (no tail stated is no statement that the original has no mark: the word alone would drop it)
    const pt = part(proofStop({ tail: undefined }), body({ join: [7] }))
    const page = lay(pt)
    expect(seen(page)).toMatchObject({ ...KEPT, x0: 110 })
    expect(shown(pt, page, '.', 'ein')).toBe(1)
    // (and where it states no text of the name's at all: nothing to read its end from)
    const { plain: _plain, tail: _tail, ...bare } = proofStop()
    expect(seen(lay(part(bare, body({ join: [7] }))))).toMatchObject({ ...KEPT, x0: 110 })
  })
  it('keeps the name the original’s where its tail cannot be drawn as TeX set it', () => {
    // (a stop at another size than its name's: the lead sets one size; a tail that is no end of the name's text nor of its
    // counter's: not known whose it is)
    const small = part(proofStop({ tail: [['.', { ...slanted, size: 7 }]] }), body({ join: [7] }))
    const other = part(proofStop({ tail: [[':', slanted]] }), body({ join: [7] }))
    const counted = part(
      proof({
        text: { name: 'appendix', counter: ['A', ink(104, 110)] },
        plain: 'Appendix',
        lines: [line(72, 113)],
        tail: [['.', upright]],
      }),
      body({ join: [7], lines: [line(120, 300), line(72, 200, 688)] }),
    )
    for (const pt of [small, other, counted]) {
      const page = lay(pt)
      expect(seen(page)).toMatchObject(KEPT)
      expect(seen(page).first).toMatch(/^ein Satz/)
    }
    expect(shown(small, lay(small), '.', 'ein')).toBe(1)
  })
  it('takes a size the part rounds otherwise for the same size', () => {
    // (a style's size to 1/100, 8.97; a glyph's own 8.9664)
    const at = (size: number) => ({ ...slanted, size })
    const pt = part(proofStop({ style: at(8.97), tail: [['.', at(8.9664)]] }), body({ join: [7] }))
    expect(seen(lay(pt))).toMatchObject(LED)
  })
})

describe('a run-in name with no mark after it', () => {
  // (shape 4, right before and kept: 44 of the corpus, 2509.09032v1's "Proof" then the text)
  it('draws the word and the text from the name’s start, no mark between', () => {
    const pt = part(proof({ room: { below: 12, next: 20, side: [72, 110] } }), body())
    const page = lay(pt)
    expect(seen(page)).toMatchObject({ ...LED, body: ['laid', 1] })
    expect(seen(page).first).toMatch(/^Beweis\s*ein Satz/)
    expect(shown(pt, page, '.', 'ein') + shown(pt, page, ':', 'ein')).toBe(0)
  })
  it('draws the word before a formula the member’s text begins with, and keeps the mark TeX pushed to its end', () => {
    // (the member's first object is its formula's crop, not its first letter: 13 of the corpus begin so, 2308.16133v2 p27;
    // its end mark, amsthm's QED box at its last line's end, is its own element, no ink between the name and its text)
    const els: [string, El][] = [
      ['0', { kind: 'math', ink: [ink(110, 130)] }],
      ['~$', { kind: 'other', copy: '', ink: [[1, 293, 688, 300, 695, 688]], trail: 1, end: 1 }],
    ]
    const pt = part(
      proof(),
      body({ label: mark('.', 100, { line: 0 }), els, lines: [line(110, 300), line(72, 300, 688)] }),
    )
    const page = lay(pt, [
      { t: 'el', id: '0' },
      { t: 'text', s: ' ist klein.' },
    ])
    expect(seen(page)).toMatchObject({ ...LED, body: ['laid', 7] })
    expect(seen(page).first).toMatch(/^Beweis\.\s*\[0\]\s*ist klein\./)
    // (its end mark its own crop at its line's end)
    expect(seen(page).first).toMatch(/\[-2\]$/)
  })
  it('leads a member whose lines the part states in another column, and no member of another flow', () => {
    // (a name in column 0 bound to a member TeX set across both, column 2: one flow, led. Bound in a flow that holds no
    // member after it, it stays the original's and the member on its baseline in the other flow is laid as it stands)
    const wide = body({
      label: mark('.', 100, { line: 0 }),
      lines: [line(110, 300, 700, 0, 2), line(72, 200, 688, 0, 2)],
    })
    expect(seen(lay(part(proof(), wide)))).toMatchObject({ ...LED, body: ['laid', 5] })
    const apart = lay(part(proof(), body(), [[proof()], [body()]]))
    expect(seen(apart)).toMatchObject({ name: ['bound', 0], body: ['laid', 1], x0: 110 })
    expect(seen(apart).first).toMatch(/^ein Satz/)
  })
})

describe('a run-in name with ink no member owns between it and the member’s text', () => {
  // (the part states that ink beside the member's first line, Room.stays: nothing turns it off, and the member's first line
  // starts after it. The name's word cannot take the line from the name's start: drawn, it stood after that ink, 31 to 66 pt
  // from where the name was. 9 of the corpus)
  // (shape 5: a list's number, "Proof. (1) Since …", 2608.01037v3 p12: the stop and the number both no member's)
  it('keeps the name the original’s before a number that stays, and lays the member where it stood', () => {
    const name = proof({ room: { below: 12, next: 20, side: [72, 100], stays: [[0, 118, 698, 130, 707]] } })
    const led = body({
      lines: [line(136, 300), line(128, 200, 688, 1)],
      join: [36, 1],
      room: { below: 20, next: 24, side: [130, 300], stays: [[0, 100, 698, 130, 707]] },
    })
    const pt = part(name, led)
    const page = lay(pt)
    expect(seen(page)).toMatchObject({ ...KEPT, x0: 136 })
    expect(seen(page).first).toMatch(/^ein Satz/)
    // (the stop the original shows after the name, in the ink that stays: shown by it, drawn by nothing)
    expect(shown(pt, page, '.', 'ein', { stays: '.(1)' })).toBe(1)
  })
  // (shape 6: the stop alone, "Proof." whose stop no unit holds, 2312.02412v1 p4: its box 0.05 pt over the name's end)
  it('keeps the name the original’s before a stop that stays, and lays the member where it stood', () => {
    const name = proof({ room: { below: 12, next: 20, side: [72, 108] } })
    const led = body({
      kind: 'para',
      join: [8, 1],
      lines: [line(108, 300)],
      room: { below: 20, next: 24, side: [103, 300], stays: [[0, 99.95, 700, 103, 701.06]] },
    })
    const pt = part(name, led)
    const page = lay(pt)
    expect(seen(page)).toMatchObject({ ...KEPT, x0: 108 })
    expect(seen(page).first).toMatch(/^ein Satz/)
    expect(shown(pt, page, '.', 'ein', { stays: '.' })).toBe(1)
  })
  it('leads the member where the ink that stays on its first line is not between the two', () => {
    // (a rule at the line's far end, 2312.07267v1 p4: 477.60 to 485.34, right of the text)
    const led = body({
      label: mark('.', 100, { line: 0 }),
      room: { below: 20, next: 24, stays: [[0, 305, 698, 312, 707]] },
    })
    expect(seen(lay(part(proof(), led)))).toMatchObject({ ...LED, body: ['laid', 5] })
  })
  // (between the two: from the name's start, where the word is drawn from, to the member's text, beside the member's first
  // line: ink before the name, a margin's, is not, nor ink beside another line; ink in the name's own box is)
  it.each<[number, number, number, boolean]>([
    [0, 50, 60, false],
    [0, 72, 75, true],
    [1, 99, 107, false],
  ])('reads ink that stays beside line %d from %d to %d as between the two: %s', (k, x0, x1, between) => {
    const pt = part(proof(), body({ room: { below: 20, next: 24, stays: [[k, x0, 698, x1, 707]] } }))
    expect(seen(lay(pt))).toMatchObject(between ? KEPT : LED)
  })
  it('leads the member where ink that stays ends where the name starts: before the name, not between the two', () => {
    // (the member's line then starts clear of that ink, as any line beside ink that stays does)
    const pt = part(proof(), body({ room: { below: 20, next: 24, stays: [[0, 60, 698, 72, 707]] } }))
    expect(seen(lay(pt))).toMatchObject({ name: ['laid', 1], body: ['laid', 1], first: 'Beweisein Satz ' })
  })
  it('keeps the name where that ink stands under half a point from the member’s text, which no stay states', () => {
    // (a stay is stated half a point clear of its line; nearer, the part's join alone tells a glyph's middle between the two,
    // Placed.join's second, read where the member has no label: with one, the label's own glyphs set it)
    const pt = part(
      proof({ room: { below: 12, next: 20, side: [72, 103.2] } }),
      body({ kind: 'para', join: [3.2, 1], lines: [line(103.2, 300)] }),
    )
    const page = lay(pt)
    expect(seen(page)).toMatchObject({ ...KEPT, x0: 103.2 })
    expect(shown(pt, page, '.', 'ein', { stays: '.' })).toBe(1)
    // (with a label that is the joint, the same flag is the label's: led)
    expect(seen(lay(part(proof(), body({ join: [10, 1], label: mark('.', 100, { line: 0 }) }))))).toMatchObject(LED)
  })
  it('keeps the name where the member’s label is the joint and ink that stays stands between them too', () => {
    const led = body({
      join: [14, 1],
      label: mark('.', 100, { line: 0 }),
      lines: [line(114, 300), line(72, 200, 688)],
      room: { below: 20, next: 24, side: [109, 300], stays: [[0, 104, 698, 109, 707]] },
    })
    const pt = part(proof(), led)
    const page = lay(pt)
    expect(seen(page)).toMatchObject({ ...KEPT, x0: 114 })
    expect(shown(pt, page, '.', 'ein')).toBe(1)
    expect(shown(pt, page, '*', 'ein', { stays: '*' })).toBe(1)
  })
  it('keeps the name where a line of the member’s that stays stands between them on the name’s baseline', () => {
    // (a held stretch TeX set before the member's first word: no stay, a line of the member's own, KEPT)
    const pt = part(proof(), body({ lines: [line(110, 300), line(103.5, 109, 700, 1), line(72, 200, 688)] }))
    const page = lay(pt)
    expect(seen(page)).toMatchObject({ ...KEPT, x0: 110 })
    expect(seen(page).first).toMatch(/^ein Satz/)
    // (and where the member's first line is itself one that stays: no line of it starts at the name)
    const held = lay(part(proof(), body({ lines: [line(110, 300, 700, 1), line(72, 200, 688)] })))
    expect(seen(held)).toMatchObject({ name: ['name', 0] })
  })
  it('leads the member where a line of its own between them on the name’s baseline is not one that stays', () => {
    // (the held flag alone says a line's ink stays: one without it is set anew with the member's others)
    const pt = part(proof(), body({ lines: [line(110, 300), line(103.5, 109, 700), line(72, 200, 688)] }))
    expect(seen(lay(pt))).toMatchObject(LED)
  })
  it.each<[string, Line]>([
    ['on another page', [2, ...line(103.5, 109, 700, 1).slice(1)] as unknown as Line],
    ['over its first line', line(80, 90, 712, 1)],
    ['under it', line(80, 90, 688, 1)],
    ['after its text’s start', line(250, 300, 700, 1)],
  ])('leads the member where a line of its own that stays stands %s', (_where, stays) => {
    const pt = part(proof(), body({ lines: [line(110, 300), stays, line(72, 200, 676)] }))
    expect(seen(lay(pt))).toMatchObject(LED)
  })
  it.each<[number, object]>([
    [110, LED],
    [109.99, KEPT],
  ])('reads a line of its own that stays from %d, its text’s start 110, in its first line’s band: led %o', (x0, as) => {
    // (between the two is short of the member's text, strictly: one from its text's start on is beside it. A 6 pt star TeX
    // set under the first line's baseline and over the next line's, a line of the member's own (the part's lines,
    // lineGeometry) that no stay states)
    const pt = part(proof(), body({ lines: [line(110, 300), line(x0, 114, 699, 1), line(72, 200, 688)] }))
    expect(seen(lay(pt))).toMatchObject(as)
  })
})

describe('a run-in name whose word cannot be set with the member', () => {
  // (shape 7: one line and no room under it; the row fits that line after the name as it stands, at the fit's last size, and
  // not with the name's word before it)
  const LONG = Array.from({ length: 13 }, (_, i) => 'abcdefghij'[i % 10]!.repeat(4)).join(' ')
  // (with ink that stays between the two, where the word started after that ink and took its whole width from the row: the
  // review's 2312.02412v1 p4 at 46 characters of zh-TW. The name is kept for that ink, and the row has its line)
  it('lays a long row after the name kept before a stop that stays, where the word left the member the original’s', () => {
    const pt = part(
      proof({ room: { below: 0, next: 12, side: [72, 108] } }),
      body({
        kind: 'para',
        join: [8, 1],
        lines: [line(108, 300)],
        room: { below: 0, next: 12, side: [103, 300], stays: [[0, 99.95, 700, 103, 701.06]] },
      }),
    )
    const page = lay(pt, LONG)
    expect(seen(page)).toMatchObject({ ...KEPT, x0: 108 })
    expect(seen(page).all.replace(/\s+/g, ' ').trim()).toBe(LONG)
  })
  // (a known limit, docs/PDF-READER.md §18.130: nothing between the two, the target's word far longer than the name (Russian's
  // 14 letters for 5) and the row at the fit's last size exactly: with the word the member is `unfit` and both stay the
  // original's, where the name kept would leave the row its line. No pair of the corpus's 1,818 nor of the lab's real rows is
  // so; a second lay of the page for it is not made. Expected to fail until one is)
  const oneLine = () =>
    part(
      proof({ room: { below: 0, next: 12, side: [72, 110] } }),
      body({ lines: [line(110, 300)], room: { below: 0, next: 12 } }),
    )
  it('lays that long row on its line after a name of no word in the target', () => {
    // (the control of the limit below: the same row with the name kept by a rule set of no word for it)
    const kept = lay(oneLine(), LONG, { ...ru, labels: { ...ru.labels, proof: '' } })
    expect(seen(kept)).toMatchObject({ name: ['name', 0], body: ['laid', 1], x0: 110 })
    expect(seen(kept).all.replace(/\s+/g, ' ').trim()).toBe(LONG)
  })
  it.fails('lays a long row after the name kept where it fits the line but not with the longer word before it', () => {
    const page = lay(oneLine(), LONG, ru)
    expect(seen(page)).toMatchObject({ name: ['name', 0], body: ['laid', 1], x0: 110 })
  })
  // (shape 8: a character of the name's word no served face will ever give, the catalogue holding none or its slice lost for
  // the visit: the member's own text is all served. The name is found unserved where it is read, as a name drawn alone is,
  // and the member is laid after it kept; found only in the member's tokens, it left the member the original's too)
  const NEVER = '\u8bc1'
  const never = (holds: boolean, more = '') =>
    metrics({
      ready: (_f, t) => ([NEVER, ...more].some((c) => t.includes(c)) ? 'never' : true),
      holds: (_f, t) => holds || ![NEVER, ...more].some((c) => t.includes(c)),
    })
  it.each([
    ['no face holds it', false],
    ['its slice is lost', true],
  ])('lays the member after the name kept where a character of the word is never served: %s', (_how, holds) => {
    const zh = rulesFor('zh')
    const pt = part(proof(), body({ label: mark('.', 100, { line: 0 }) }))
    const page = lay(pt, '\u6210\u7acb\u3002', zh, never(holds))
    expect(page.wait).toEqual({ rows: [], faces: [] })
    expect(seen(page)).toMatchObject({ name: ['served', 0], body: ['laid', 1], x0: 110 })
    expect(seen(page).all).toMatch(/\u6210\u7acb\u3002/)
    expect(seen(page).all).not.toMatch(new RegExp(NEVER))
    expect(shown(pt, page, '.', '\u6210')).toBe(1)
  })
  it('lays the member after the name kept, an element of its own no face draws as its crop', () => {
    // (the name's word unserved and the member's own macro TeX set as a symbol in a face we serve none of: the one is kept, the
    // other drawn as its ink's crop, in the readings the member is given already, entry-unserved.test.ts)
    const X = '\u2717'
    const symbol: El = {
      kind: 'umacro',
      cmd: 'xmark',
      bare: 1,
      unknown: 1,
      text: X,
      style: { role: 'serif', size: 10, design: 'Dingbats' },
      ink: [ink(150, 158)],
    }
    const zh = rulesFor('zh')
    const pt = part(proof(), body({ label: mark('.', 100, { line: 0 }), els: [['1', symbol]] }))
    const row: OutPiece[] = [
      { t: 'text', s: '\u6210\u7acb' },
      { t: 'el', id: '1' },
      { t: 'text', s: '\u3002' },
    ]
    const page = lay(pt, row, zh, never(false, X))
    expect(page.wait).toEqual({ rows: [], faces: [] })
    expect(seen(page)).toMatchObject({ name: ['served', 0], body: ['laid', 3], x0: 110 })
    expect(seen(page).all).toMatch(/\u6210\u7acb\[1\]\u3002/)
    expect(shown(pt, page, '.', '\u6210')).toBe(1)
  })
  // (the lead's every piece, not its word alone: the mark of the name's own text and the joint are set in faces of their
  // own, a bold stop after "Abstract" the one character of its slice on 2610.19860v1 p1. Read in the faces its tokens are
  // set in, before the lead is decided: a face not in yet is waited for, one that will not come keeps the name and the
  // member is laid after it. Found in the member's tokens, the 17 lines of that page's abstract stayed the original's)
  const BOLD = { role: 'serif', size: 10, slant: 1, bold: 1, design: 'NimbusRomNo9L-MediItal' } as const
  const boldStop = (f: string, t: string) => / 700 /.test(` ${f}`) && t.includes('.')
  const prefixes: [string, () => Part][] = [
    ['the name’s own mark', () => part(proofStop({ tail: [['.', BOLD]] }), body({ join: [7] }))],
    ['the joint', () => part(proof(), body({ label: mark('.', 99.85, { line: 0, style: BOLD }) }))],
  ]
  describe.each(prefixes)('a character of %s in a face of its own', (_what, make) => {
    it.each([
      ['its slice is lost', true],
      ['no face holds it', false],
    ])('lays the member after the name kept where it is never served: %s', (_how, holds) => {
      const pt = make()
      const lost = metrics({
        ready: (f, t) => (boldStop(f, t) ? 'never' : true),
        holds: (f, t) => holds || !boldStop(f, t),
      })
      const page = lay(pt, 'ein Satz.', de, lost)
      expect(page.wait).toEqual({ rows: [], faces: [] })
      expect(seen(page)).toMatchObject({ name: ['served', 0], body: ['laid', 1], x0: 110 })
      expect(seen(page).all).toMatch(/^ein Satz\./)
      expect(shown(pt, page, '.', 'ein')).toBe(1)
    })
    it('waits for it where its face is not in yet', () => {
      const page = lay(make(), 'ein Satz.', de, metrics({ ready: (f, t) => !boldStop(f, t) }))
      expect(page.wait.faces.length).toBeGreaterThan(0)
      expect(page.members.every((m) => m.state !== 'laid')).toBe(true)
    })
    it('lays the member after the name kept, an element of its own no face draws as its crop', () => {
      const X = '\u2717'
      const symbol: El = {
        kind: 'umacro',
        cmd: 'xmark',
        bare: 1,
        unknown: 1,
        text: X,
        style: { role: 'serif', size: 10, design: 'Dingbats' },
        ink: [ink(150, 158)],
      }
      const pt = make()
      pt.flows[0]![1] = { ...pt.flows[0]![1]!, els: [['1', symbol]] }
      const row: OutPiece[] = [
        { t: 'text', s: 'ein' },
        { t: 'el', id: '1' },
        { t: 'text', s: 'Satz' },
      ]
      const none = (f: string, t: string) => boldStop(f, t) || t.includes(X)
      const page = lay(
        pt,
        row,
        de,
        metrics({ ready: (f, t) => (none(f, t) ? 'never' : true), holds: (f, t) => !none(f, t) }),
      )
      expect(page.wait).toEqual({ rows: [], faces: [] })
      expect(seen(page)).toMatchObject({ name: ['served', 0], body: ['laid', 3], x0: 110 })
      expect(seen(page).all).toMatch(/^ein\[1\]Satz/)
      expect(shown(pt, page, '.', 'ein')).toBe(1)
    })
  })
  it('asks no face for a word that is not to be drawn: the page does not wait for it', () => {
    // (what keeps the name is read first: a label folded into its text's group, ink between the two. Asked before, a face
    // of the word's not in yet held the whole page for a word no reading of it draws)
    const coming = metrics({ ready: (_f, t) => !t.includes('B') })
    const folded = lay(part(proof(), body({ label: mark('.', 100, { line: 0 }), fixed: 4 })), SENTENCE, de, coming)
    expect(folded.wait).toEqual({ rows: [], faces: [] })
    expect(seen(folded)).toMatchObject({ name: ['name', 0], body: ['name', 0] })
    const between = lay(part(proof(), body({ kind: 'para', join: [10, 1] })), SENTENCE, de, coming)
    expect(between.wait).toEqual({ rows: [], faces: [] })
    expect(seen(between)).toMatchObject({ ...KEPT, x0: 110 })
  })
  it('waits for a face of the word’s that is not in yet, as for any', () => {
    const zh = rulesFor('zh')
    const coming = metrics({ ready: (_f, t) => !t.includes(NEVER) })
    const page = lay(part(proof(), body({ label: mark('.', 100, { line: 0 }) })), '\u6210\u7acb\u3002', zh, coming)
    expect(page.wait.faces.length).toBeGreaterThan(0)
    expect(page.members.every((m) => m.state !== 'laid')).toBe(true)
  })
  it('leaves the pair the original’s where a character of the member’s own text is never served, the lead’s all are', () => {
    // (the translation's own text in no face: the member stays the original's (entry-unserved.test.ts) and its name with
    // it, bound to it, not kept for a lead that could be drawn)
    const X = '\u2717'
    const none = metrics({ ready: (_f, t) => (t.includes(X) ? 'never' : true), holds: (_f, t) => !t.includes(X) })
    const pt = part(proof(), body({ label: mark('.', 100, { line: 0 }) }))
    const page = lay(pt, `ein ${X} Satz`, de, none)
    expect(seen(page)).toMatchObject({ name: ['bound', 0], body: ['served', 0], all: '' })
    expect(shown(pt, page, '.', null)).toBe(1)
  })
})
