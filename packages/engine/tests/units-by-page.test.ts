// The order the bundle tells its units in: the source's in reading order, as they were, then the units made on arXiv's page by the
// first page whose part holds each. They came by their maker, every running head and note of the paper before its first figure's
// text (locate/ink.ts), so a host that asks for the units as they are told asked page 1's figure texts after the last page's head.
// An order alone: what each unit states, its id, and every page's part are what they were.
import { read, type Unit, unitId } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { align } from '../src/align/align.ts'
import { bundle } from '../src/bundle/bundle.ts'
import type { Doc } from '../src/doc.ts'
import type { PageInk } from '../src/ink.ts'
import { type Instrument, type InstrumentUnit, ownersOf, ROLE } from '../src/instrument.ts'
import type { AddOn } from '../src/wrap/wrap.ts'
import { docOf, type PageSpec } from './helpers/doc.ts'
import { locate } from './helpers/locate.ts'

const text = (s: string) => ({ t: 'text' as const, s })
const unitOf = (kind: string, s: string): InstrumentUnit => {
  const content = [text(s)]
  return { id: unitId(kind, content), kind, content }
}
/** A's pages as pageInk gives them (read.ts `raw`): their glyphs and boxes, nothing else on them */
const rawOf = (doc: Doc): PageInk[] =>
  doc.pages.map(
    (pg) =>
      ({
        glyphs: pg.glyphs.map((g) => ({ ...g })),
        boxes: pg.boxes,
        paths: pg.kinds,
        boxAt: pg.boxAt,
        points: [],
        paras: [],
        paraEnds: [],
        regions: [],
        turned: [],
        pictures: [],
        shapes: new Map(),
        figures: new Map(),
        unseen: new Set(),
        cut: new Map(),
        capped: false,
        timedOut: false,
        degraded: false,
        mergedAt: null,
        rotated: false,
      }) as unknown as PageInk,
  )
/** a page: a line at its top no source unit has (an ink unit), its paragraph and, where it has one, the text of an included figure */
const pageOf = (head: string, para: string, figure?: string): PageSpec => ({
  lines: [
    { text: head, y: 760 },
    { text: para, y: 700 },
    ...(figure ? [{ text: figure, y: 600, form: true, font: 'ABCDEF+Helvetica' }] : []),
  ],
})
/** the bundle of the pages, their paragraphs the source's units in the order given (the page of each), the rest made on arXiv's */
function told(pages: PageSpec[], units: InstrumentUnit[], pageOfUnit: number[]) {
  const A = docOf(pages)
  const B = structuredClone(A)
  const ins: Instrument = {
    ink: B,
    units,
    glyphs: B.pages.map((pg, p) => {
      const O = ownersOf(pg.glyphs.length)
      pg.glyphs.forEach((g, j) => {
        O.unit[j] = g.n === 1 ? pageOfUnit.indexOf(p + 1) : -1
        O.role[j] = ROLE.text
      })
      return O
    }),
    boxes: B.pages.map((pg) => ownersOf(pg.kinds.length)),
    tex: {},
    made: { compiler: 'pdflatex', tree: '2025', front: 'test' },
  }
  const located = locate(ins, A, align(B, A), { pages: rawOf(A) })
  const addOn = {
    bytes: new Uint8Array([1, 2, 3]),
    pages: new Map(pages.map((_, i) => [i + 1, { ok: true }])),
    groups: new Set(located.groups.flatMap((g) => g.glyphs.filter((x): x is string => x !== null))),
    ocgs: new Map(),
    lost: new Set(),
    stats: {},
  } as unknown as AddOn
  const objects = [
    ...bundle({
      ins,
      located,
      addOn,
      original: new Uint8Array(10),
      paper: { id: '2501.00001', version: 1, pages: pages.length },
      made: 'test',
    }),
  ]
  const out = objects.flatMap((x): Unit[] => (x.kind === 'units' ? read('units', x.bytes, x.digest).units : []))
  return { located, units: out }
}
const words = (u: Unit) => u.content.map((p) => (p.t === 'text' ? p.s : '')).join('')

describe('the order the bundle tells its units in', () => {
  const pages = [
    pageOf('Head of the first', 'a paragraph on the first page', 'Loss of the first run'),
    pageOf('Head of the second', 'another paragraph on the second page'),
    pageOf('Head of the third', 'the last paragraph on the third page', 'Rate of the last run'),
  ]
  const paras = [
    unitOf('para', 'a paragraph on the first page'),
    unitOf('para', 'another paragraph on the second page'),
    unitOf('para', 'the last paragraph on the third page'),
  ]

  it('tells the units made on arXiv’s page by the first page that holds each, after the source’s', () => {
    const { located, units } = told(pages, paras, [1, 2, 3])
    // (as their makers made them: every page's line, then every page's figure texts)
    expect(located.units.slice(paras.length).map((u) => u.kind)).toEqual([
      'inkorphan',
      'inkorphan',
      'inkorphan',
      'inkfigures',
      'inkfigures',
    ])
    expect(units.map(words)).toEqual([
      'a paragraph on the first page',
      'another paragraph on the second page',
      'the last paragraph on the third page',
      'Head of the first',
      'Loss of the first run',
      'Head of the second',
      'Head of the third',
      'Rate of the last run',
    ])
  })

  it('keeps the source’s units in reading order, whatever page TeX set each on', () => {
    // (a float's caption set pages after the text around it; the reader's contents list the headings in this order)
    const { units } = told(pages, [paras[2]!, paras[0]!, paras[1]!], [3, 1, 2])
    expect(units.slice(0, 3).map(words)).toEqual([
      'the last paragraph on the third page',
      'a paragraph on the first page',
      'another paragraph on the second page',
    ])
  })

  it('tells one that several pages hold at the first of them, once', () => {
    const same = [
      pageOf('Head of them all', 'a paragraph on the first page'),
      pageOf('Head of them all', 'another paragraph on the second page', 'Loss of the first run'),
      pageOf('Head of them all', 'the last paragraph on the third page'),
    ]
    const { units } = told(same, paras, [1, 2, 3])
    expect(units.slice(3).map(words)).toEqual(['Head of them all', 'Loss of the first run'])
  })

  it('tells each unit’s form with the block’s names right after it', () => {
    const named = [
      pageOf('Head of the first', 'Ann Lee'),
      pageOf('Head of the second', 'another paragraph on the second page'),
      pageOf('Head of the third', 'the last paragraph on the third page', 'Photo of Ann Lee here'),
    ]
    named[0]!.lines.push({ text: 'Drawn by Ann Lee', y: 600, form: true, font: 'ABCDEF+Helvetica' })
    const { units } = told(named, [unitOf('author', 'Ann Lee'), paras[1]!, paras[2]!], [1, 2, 3])
    const kinds = units.slice(3).map((u) => u.kind)
    expect(kinds).toEqual(['inkorphan', 'inkfigures', 'named', 'inkorphan', 'inkorphan', 'inkfigures', 'named'])
  })
})
