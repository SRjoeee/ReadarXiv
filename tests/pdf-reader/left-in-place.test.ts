// @vitest-environment node
// A macro's word is drawn in the translation only where the original's was in the paragraph's ink, and so is erased with it
// (docs/PDF-READER.md §18.127). The marking's probe can state a word for a macro that TeX set elsewhere on the page (turned beside
// the line) or nowhere: drawn from the probe's text, "never" would stand on the page twice, or once where arXiv's page has none.
// Read from the instrument to the lines the typesetter draws, since each stage alone is right about what it is told.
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
/** a paragraph of `before`, a paper's macro the probe saw set `word`, and REST; and its translation */
const para = (before: string, word: string, translated: string): { unit: InstrumentUnit; row: Row } => {
  const el = { t: 'el', id: '1', kind: 'macro', src: '\\m' }
  const content = [...(before ? [{ t: 'text', s: before }] : []), el, { t: 'text', s: REST }] as Piece[]
  const id = unitId('para', content)
  return {
    unit: { id, kind: 'para', content, classes: [['1', { cls: 'umacro', unknown: true, text: word }]] },
    row: {
      id,
      ok: true,
      by: 'test',
      content: [...(before ? [{ t: 'text' as const, s: translated }] : []), { t: 'el', id: '1' }, { t: 'text', s: ' stimmen zu.' }],
    },
  }
}
const never = para('We ', 'never', 'Wir ')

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

/** what a reader sees of a page of one paragraph set as `line` with `turned` beside it, both files alike: the translated lines,
 *  and what the part leaves standing beside them, the label and the turned word. `label`: how many of the line's glyphs TeX set
 *  before the paragraph's start, its macro's */
function read1(line: string, { of = never, turned = '', label = 0 } = {}) {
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
      return O
    }),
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
    return {
      state: laid!.state,
      lines: laid!.lines.map((l) => l[3].map((item) => ('s' in item ? item.s : '')).join('').trim()),
      standing: (outside ? line.slice(0, label) : '') + (aside.every((g) => g === null) ? turned : ''),
    }
  }
  throw new Error('no part')
}

describe('a macro’s word, on the page once', () => {
  it('set turned beside the line: it stands there, and the translation does not print it again', () => {
    expect(read1(`We ${REST}`, { turned: 'never' })).toEqual({ state: 'laid', lines: ['Wir stimmen zu.'], standing: 'never' })
  })
  it('set nowhere on the page: the translation does not print it', () => {
    expect(read1(`We ${REST}`)).toEqual({ state: 'laid', lines: ['Wir stimmen zu.'], standing: '' })
  })
  it('set before the paragraph’s start, as its label: it stands there, and the translation does not print it again', () => {
    const of = para('', 'Proof.', '')
    expect(read1(`Proof.${REST}`, { of, label: 6 })).toEqual({ state: 'laid', lines: ['stimmen zu.'], standing: 'Proof.' })
  })
  it('set in the line: the translation prints it, in the place of the original’s', () => {
    expect(read1(`We never${REST}`)).toEqual({ state: 'laid', lines: ['Wir never stimmen zu.'], standing: '' })
  })
})
