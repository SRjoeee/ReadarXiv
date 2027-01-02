// @vitest-environment node
// The words of a paragraph's ink are the words its translation prints in the line, no more and no fewer (PDF-READER §18.127).
// The marking's probe can state a word for a macro that TeX set elsewhere on the page (turned beside the line, before it as its
// label) or nowhere: drawn from the probe's text, "never" would stand on the page twice, or once where arXiv's has none. And of
// two macros of one word, the paragraph's ink can hold the one's and not the other's. Read from the instrument to the lines the
// typesetter draws, since each stage alone is right about what it is told.
import { type Piece, type Row, read, unitId } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { align } from '../../packages/engine/src/align/align.ts'
import { bundle } from '../../packages/engine/src/bundle/bundle.ts'
import type { Doc, DocTurned } from '../../packages/engine/src/doc.ts'
import { type Instrument, type InstrumentUnit, ownersOf, ROLE } from '../../packages/engine/src/instrument.ts'
import type { AddOn } from '../../packages/engine/src/wrap/wrap.ts'
import { docOf } from '../../packages/engine/tests/helpers/doc.ts'
import { locate } from '../../packages/engine/tests/helpers/locate.ts'
import { layPage } from '../../packages/typeset/src/lay/entry.ts'
import { rulesFor } from '../../packages/typeset/src/rules-for.ts'
import type { Metrics } from '../../packages/typeset/src/types.ts'

const metrics: Metrics = {
  ready: () => true,
  advance: (_font, size, t) => (size * [...t].length) / 2,
  ink: () => [0.7, 0.2, 0],
}
const REST = ' agree that the old trees stand in rows of four behind the red house.'
/** a paragraph of text and a paper's macros, each by its piece id, `word` what the probe saw each set (`by` told: what TeX set for it
 *  where it was asked, one use of it); and its translation */
function para(
  source: readonly (string | number)[],
  word: Record<number, string>,
  translated: readonly (string | number)[],
  by: 'text' | 'told' = 'text',
) {
  const pieces = (l: readonly (string | number)[], el: object) =>
    l.map((x) => (typeof x === 'string' ? { t: 'text', s: x } : { t: 'el', id: String(x), ...el })) as Piece[]
  const content = pieces(source, { kind: 'macro', src: '\\m' })
  const id = unitId('para', content)
  const unit: InstrumentUnit = {
    id,
    kind: 'para',
    content,
    classes: Object.entries(word).map(([k, s]) => [k, { cls: 'umacro', unknown: true, [by]: s }]),
  }
  return { unit, row: { id, ok: true, by: 'test', content: pieces(translated, {}) } as Row }
}
const never = para(['We ', 1, REST], { 1: 'never' }, ['Wir ', 1, ' stimmen zu.'])
const twice = para(['We ', 1, 2, REST], { 1: 'never', 2: 'never' }, ['Wir ', 1, ' ', 2, ' stimmen zu.'])

/** a word set turned beside the line, no unit's ink */
const upright = (word: string): DocTurned[] =>
  [...word].map((u, j) => ({
    u,
    code: u.codePointAt(0) as number,
    base: 'CMR10',
    n: 2,
    k: j,
    at: 3,
    box: -1,
    ox: 90,
    oy: 690 + 6 * j,
    ex: 90,
    ey: 696 + 6 * j,
    ux: 0,
    uy: 1,
    size: 10,
    ascent: 0.7,
    descent: -0.2,
    form: false,
  }))

type Stretch = readonly [from: number, to: number]
interface Set1 {
  of?: ReturnType<typeof para>
  /** a word turned beside the line, no unit's */
  turned?: string
  /** how many of the line's glyphs TeX set before the paragraph's start, macro 1's */
  label?: number
  /** the line's glyphs that are a macro's own ink; a macro's two points (one it has no mark for, NaN); those TeX said set none */
  own?: Record<number, Stretch>
  points?: Record<number, Stretch>
  empty?: readonly number[]
}
/** what a reader sees of a page of one paragraph set as `line`, both files alike: the translated lines, and what the part leaves
 *  standing beside them, the label and the turned word */
function read1(line: string, { of = never, turned = '', label = 0, own = {}, points = {}, empty = [] }: Set1 = {}) {
  const { unit, row } = of
  const page = (): Doc => {
    const d = docOf([{ lines: [line] }])
    d.pages[0]!.turned = upright(turned)
    return d
  }
  const [ink, original] = [page(), page()]
  const ins: Instrument = {
    ink,
    units: [unit],
    glyphs: ink.pages.map((pg) => {
      const O = ownersOf(pg.glyphs.length)
      O.unit.fill(0)
      O.role.fill(ROLE.text).fill(ROLE.label, 0, label)
      for (const [k, [from, to]] of Object.entries(own)) {
        O.role.fill(ROLE.element, from, to)
        O.piece.fill(Number(k), from, to)
      }
      return O
    }),
    places: Object.entries(points).flatMap(([piece, ends]) =>
      ends.flatMap((glyph, q) => (Number.isNaN(glyph) ? [] : [{ unit: 0, piece, page: 1, glyph, end: q === 1 }])),
    ),
    empty: empty.map((k) => ({ unit: 0, piece: String(k) })),
    ...(label ? { outside: [{ unit: 0, piece: '1' }] } : {}),
    boxes: ink.pages.map((pg) => ownersOf(pg.kinds.length)),
    turned: ink.pages.map((pg) => ownersOf(pg.turned?.length ?? 0)),
    tex: {},
    made: { compiler: 'pdflatex', tree: '2025', front: 'test' },
  }
  const located = locate(ins, original, align(ink, original))
  const { glyphs, turned: aside } = located.groups[0]!
  const addOn: AddOn = {
    bytes: new Uint8Array([1, 2, 3]),
    pages: new Map([[1, { ok: true }]]),
    groups: new Set([...glyphs, ...aside].filter((g) => g !== null)),
    ocgs: new Map(),
    lost: new Set(),
    stats: {} as AddOn['stats'],
  }
  const paper = { id: '2501.00001', version: 1, pages: 1 }
  for (const o of bundle({ ins, located, addOn, original: new Uint8Array(70_000), paper, made: 'test' })) {
    if (o.kind !== 'part') continue
    const rows = { get: (id: string) => (id === unit.id ? row : undefined), done: true }
    const part = read('part', o.bytes)
    const outside = part.flows[0]![0]!.els?.some(([, e]) => e.keep)
    const [laid] = layPage(part, rows, rulesFor('de'), metrics).members
    // (its label's own ink, off the page where the label is drawn anew)
    const LABEL_OFF = 4
    return {
      state: laid!.state,
      lines: laid!.lines.map((l) => l[3].map((item) => ('s' in item ? item.s : '')).join('').trim()),
      standing: (outside && !(laid!.off & LABEL_OFF) ? line.slice(0, label) : '') + (aside.every((g) => g === null) ? turned : ''),
    }
  }
  // (the page has no part: it stays arXiv's, whole)
  return { state: 'original', lines: [], standing: '' }
}

describe('a macro’s word stands on the page as often as arXiv’s sets it', () => {
  it('set turned beside the line: it stands there, and the translation does not print it again', () => {
    expect(read1(`We ${REST}`, { turned: 'never' })).toEqual({ state: 'laid', lines: ['Wir stimmen zu.'], standing: 'never' })
  })
  it('set nowhere on the page: the translation does not print it', () => {
    expect(read1(`We ${REST}`)).toEqual({ state: 'laid', lines: ['Wir stimmen zu.'], standing: '' })
  })
  it('set before the paragraph’s start, as its label: it stands there, and the translation does not print it again', () => {
    const of = para([1, REST], { 1: 'Basis.' }, [1, ' stimmen zu.'])
    expect(read1(`Basis.${REST}`, { of, label: 6 })).toEqual({ state: 'laid', lines: ['stimmen zu.'], standing: 'Basis.' })
  })
  it('set before the paragraph’s start, a label the target has a word for: that word once, the original’s ink off the page', () => {
    const of = para([1, REST], { 1: 'Proof.' }, [1, ' stimmen zu.'])
    expect(read1(`Proof.${REST}`, { of, label: 6 })).toEqual({ state: 'laid', lines: ['Beweis. stimmen zu.'], standing: '' })
  })
  it('set in the line: the translation prints it, in the place of the original’s', () => {
    expect(read1(`We never${REST}`)).toEqual({ state: 'laid', lines: ['Wir never stimmen zu.'], standing: '' })
  })

  // (two macros of one word, one after the other: the ink the paragraph takes holds one word or two, and says whose it is only
  // where TeX's points or a macro's own ink do)
  const once = `We never${REST}`
  const both = `We never never${REST}`
  it.each<[string, string, Set1, string]>([
    ['its text holds one, and nothing was set at the second’s points', once, { points: { 2: [8, 8] } }, 'Wir never stimmen zu.'],
    ['its text holds one, and TeX said the second sets nothing', once, { empty: [2] }, 'Wir never stimmen zu.'],
    ['its text holds one, the second is ink of its own', both, { own: { 2: [9, 14] } }, 'Wir never never stimmen zu.'],
    ['its text holds one, the first is ink of its own', both, { own: { 1: [3, 8] } }, 'Wir never never stimmen zu.'],
    ['its text holds one, at the first’s points', once, { points: { 1: [3, 8] } }, 'Wir never stimmen zu.'],
    ['its text holds one, at the second’s points', once, { points: { 2: [3, 8] } }, 'Wir never stimmen zu.'],
    ['its text holds one, and nothing says whose: either way it reads the same', once, {}, 'Wir never stimmen zu.'],
    ['its text holds none, the one is the first’s own ink', once, { own: { 1: [3, 8] } }, 'Wir never stimmen zu.'],
    ['its text holds none, the one is the second’s own ink', once, { own: { 2: [3, 8] } }, 'Wir never stimmen zu.'],
    ['its text holds both', both, {}, 'Wir never never stimmen zu.'],
  ])('two macros of one word: %s', (_, line, how, seen) => {
    const { state, lines } = read1(line, { of: twice, ...how })
    expect([state, lines.join(' ').replace(/\s+/g, ' ')]).toEqual(['laid', seen])
  })
  it('two uses of one macro, the first glued to the word before it, only the second at a point of TeX’s', () => {
    const of = para(
      ['We test anti', 1, ' (', 3, ') tools help keep the other computers running smoothly in all conditions.'],
      { 1: 'virus', 3: 'virus' },
      ['Wir testen Anti', 1, ' (', 3, ') Systeme.'],
    )
    const line = 'We test antivirus (virus) tools help keep the other computers running smoothly in all conditions.'
    const how = { own: { 3: [19, 24] as const }, points: { 3: [19, Number.NaN] as const } }
    expect(read1(line, { of, ...how }).lines).toEqual(['Wir testen Antivirus (virus) Systeme.'])
  })
  it.each([
    ['US', 'us'],
    ['1.0', '10'],
  ])('two macros of words spelt alike, %s and %s, one of them there: nothing says which, and the original stays', (a, b) => {
    const of = para(['We ', 1, 2, REST], { 1: a, 2: b }, ['Wir ', 1, ' ', 2, ' stimmen zu.'])
    expect(read1(`We ${a}${REST}`, { of }).lines).toEqual([])
    expect(read1(`We ${a} ${b}${REST}`, { of }).lines).toEqual([`Wir ${a} ${b} stimmen zu.`])
  })
  it('a macro’s word TeX was asked for at one use, which another use may not set: the original stays', () => {
    // (a macro that defines itself anew where it is first used: 1.0 where TeX was asked, 10 on this page)
    const of = para(['We compare v', 1, ' and v', 2, REST], { 1: '10', 2: '10' }, ['Wir vergleichen v', 1, ' und v', 2, '.'], 'told')
    expect(read1(`We compare v10 and v1.0${REST}`, { of }).lines).toEqual([])
    expect(read1(`We compare v and v${REST}`, { of }).lines).toEqual([])
  })
  it('a sign TeX was asked for, no letter and no digit: the translation prints it', () => {
    const of = para(['We', 1, ' too', REST], { 1: ',' }, ['Wir', 1, ' auch, stimmen zu.'], 'told')
    expect(read1(`We, too${REST}`, { of }).lines).toEqual(['Wir, auch, stimmen zu.'])
  })
  it('three macros, 1, 0 and 10, one 10 there: a translation can set them in another order, and the original stays', () => {
    const of = para(['We test v', 1, 2, 3, REST], { 1: '1', 2: '0', 3: '10' }, ['Wir testen v', 2, 1, 3, '.'])
    expect(read1(`We test v10${REST}`, { of }).lines).toEqual([])
    expect(read1(`We test v1010${REST}`, { of }).lines).toEqual(['Wir testen v0110.'])
    // (10, the source's own 1, 0; or the source's 1, 0, 10)
    const between = para(['We test v', 1, '1', 2, 3, REST], { 1: '10', 2: '0', 3: '10' }, ['Wir testen v', 1, 2, 3, '.'])
    expect(read1(`We test v1010${REST}`, { of: between }).lines).toEqual([])
  })
  it('two macros of one word with the source’s own words between: the ink says whose it is', () => {
    const of = para(['We ', 1, ' say ', 2, REST], { 1: 'never', 2: 'never' }, ['Wir ', 1, ' sagen ', 2, ' ja.'])
    expect(read1(`We say never${REST}`, { of }).lines).toEqual(['Wir sagen never ja.'])
    expect(read1(`We never say${REST}`, { of }).lines).toEqual(['Wir never sagen ja.'])
  })
  it('wherever TeX set each of two macros’ words, the translation prints those it set, or the original stays', () => {
    const ways = ['text', 'its text at its points', 'its own ink', 'nowhere', 'nowhere, TeX said'] as const
    const kept: string[] = []
    for (const [a, b] of [['never', 'never'], ['US', 'us'], ['never', 'often']] as const)
      for (const one of ways)
        for (const two of ways) {
          let line = 'We '
          const how = { own: {} as Record<number, Stretch>, points: {} as Record<number, Stretch>, empty: [] as number[] }
          const printed: string[] = []
          for (const [k, word, way] of [[1, a, one], [2, b, two]] as const) {
            if (way === 'nowhere, TeX said') how.empty.push(k)
            if (way.startsWith('nowhere')) continue
            const at: Stretch = [line.length, line.length + word.length]
            if (way === 'its own ink') how.own[k] = at
            if (way === 'its text at its points') how.points[k] = at
            line += `${word} `
            printed.push(word)
          }
          const of = para(['We ', 1, 2, REST], { 1: a, 2: b }, ['Wir ', 1, ' ', 2, ' stimmen zu.'])
          const said = read1(line.trimEnd() + REST, { of, ...how }).lines.join(' ').replace(/\s+/g, ' ')
          if (said) expect([one, two, said]).toEqual([one, two, `Wir ${printed.map((x) => `${x} `).join('')}stimmen zu.`])
          else kept.push(`${a} ${b}: ${one}, ${two}`)
        }
    // (two words spelt alike, one there, nothing on the page saying whose)
    expect(kept).toEqual(['US us: text, nowhere', 'US us: nowhere, text'])
  })
})
