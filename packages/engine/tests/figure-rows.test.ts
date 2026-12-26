// Rows of real figures (PDF-READER §18.131), cut out of their pages with the ink that stands on them (fixtures/figure-rows.json:
// each its page's glyphs, boxes and paths inside a frame round the row, to a thousandth of a point): a sentence set in several
// colours is one text, and what a joined row could leave behind or run together keeps its pieces.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { DocGlyph } from '../src/doc.ts'
import { figureLinesOf, textOf } from '../src/locate/figure-lines.ts'
import { type FigurePage, figureUnitsOf } from '../src/locate/figure-text.ts'
import type { TodayPage } from '../src/locate/ledger.ts'
import { pageGlyphsOf } from './helpers/doc.ts'

type Row = {
  faces: string[]
  /** those of them the document sets its running text in */
  text: string[]
  glyphs: (string | number)[][]
  boxes: number[]
  paths: number[]
  shapes: [number, { segs: number[]; stroke: boolean; fill: boolean; hw: number }][]
}
const ROWS = JSON.parse(readFileSync(new URL('./fixtures/figure-rows.json', import.meta.url), 'utf8')) as Record<
  string,
  Row
>

/** the figure reading of a row's page */
function readingOf(name: string) {
  const row = ROWS[name]!
  const glyphs = pageGlyphsOf(
    row.glyphs.map(([u, f, size, x0, x1, y, top, bottom, ix0, ix1, fill, blank, , fid, pid], k) => {
      const font = row.faces[f as number]!
      const form = (fid as number) >= 0
      const at = { size, x0, x1, y, top, bottom, ix0, ix1, fill, pid, fid: form ? fid : undefined }
      return { ...at, u, font, base: font, code: 0, n: f, k, form, blank: !!blank } as unknown as DocGlyph
    }),
  )
  const page = {
    glyphs,
    turned: [],
    boxes: row.boxes,
    shapes: new Map(row.shapes),
    paths: row.paths,
    boxAt: row.glyphs.map((g) => g[12] as number),
    view: [0, 0, 612, 792],
    figures: new Map([...new Set(glyphs.map((g) => `${g.fid ?? 0}:${g.pid ?? 0}`))].map((f) => [f, [0, 0, 612, 792]])),
    pictures: [],
    points: [],
  } as unknown as FigurePage & TodayPage
  const fig = figureUnitsOf([page], null)
  return { glyphs, fig, texts: figureLinesOf([page], fig, () => false, null, new Set(row.text)) }
}
/** the texts it makes of a row: an element's in <>, a row's end /, one kept as the original's after its reason */
function read(name: string): string[] {
  const { glyphs, fig, texts } = readingOf(name)
  const said = new Map(texts.map((t) => [Math.min(...t.ks), t]))
  const held = new Set(texts.flatMap((t) => t.ks))
  return fig.units.flatMap((u) => {
    const t = said.get(u.k)
    if (!t) return held.has(u.k) ? [] : [`${u.why ? `[${u.why}] ` : ''}${u.text}`]
    const s = t.order.map((o) =>
      o.t === 'text' ? textOf(o.glyphs, glyphs) : o.t === 'el' ? `<${textOf(t.els[o.i]!.glyphs, glyphs)}>` : '/',
    )
    return [`${t.why ? `[${t.why}] ` : ''}${s.join(' ')}`]
  })
}

describe('a sentence set in several colours is one text', () => {
  it('its circled numbers elements, each with its circle (2612.05429v3 p1, the strip over the figure)', () => {
    expect(read('strip')).toEqual([
      'Vidu S3:',
      '130B+ MoE parameters; <2> Real-time <1080p> on consumer GPUs; <3> Real-time Avatar, Editing, and Gaming.',
    ])
  })
  it('over the rows of its box, each row going on from the one before it (2612.05429v3 p1, the grey box)', () => {
    expect(read('box')).toEqual([
      '\'Use this blazer, swap / her mic for a / sunflower, and cover / the frame in thin, / lightly cracked ice."',
    ])
  })
})

describe('a joined line stands where the original stood, not where its first piece stood against the next', () => {
  const anchorsOf = (name: string) => readingOf(name).texts.flatMap((t) => (t.ks.length > 1 ? [t.anchor] : []))
  it('in the middle of the box that holds it alone, its last piece drawn first (2608.18685v1 p4)', () => {
    expect(read('title')).toEqual(['End-to-End Workflow of DocClaw'])
    expect(anchorsOf('title')).toEqual(['centre'])
  })
  it('in their own middles, where neither end was set from an edge (2509.08438v2 p2)', () => {
    expect(read('triples')).toEqual([
      '(This Must Be the Place, performer, Talking Heads)',
      '(Talking Heads, genre, new wave)',
      '(This Must Be the Place, part of, Speaking in Tongues)',
      '(Speaking in Tongues, performer, Talking Heads)',
    ])
    expect(anchorsOf('triples')).toEqual(['centre', 'centre', 'centre', 'centre'])
  })
  it('from its start, its number right before it (2612.05429v3 p1)', () => {
    expect(anchorsOf('strip')).toEqual(['start'])
  })
})

describe('a row that would leave something behind, or run two texts together, keeps the texts it had', () => {
  const kept: [name: string, what: string, texts: string[]][] = [
    ['fused', 'a symbol and its subscript after a label (2608.03079v2 p7)', ['Fused Score']],
    ['raw', 'subscripts of the symbols in the row (2608.03319v1 p8, y 517)', ['consumes:', 'indices (v']],
    ['skipped', 'the same, the words after them (2608.03319v1 p8, y 471)', ['consumes:', '(indices not required)']],
    ['ground', 'a white word on a ground of its own (2608.05615v2 p1, y 467)', ['right lower', 'New']],
    ['toned', 'a ground that ends between two words (2608.05615v2 p1, y 518)', ['Decreased', 'prominence', 'of']],
    ['struck', 'a bar through one word (2312.15136v1 p6)', ['Hf', ', Be}']],
    ['doubled', 'labels drawn twice (2608.00368v1 p3)', ['[crowded] Router', '[crowded] Router', 'Gate']],
    ['icons', 'two labels, each under its icon (2608.05615v2 p4)', ['Max pooling', 'Self-Attention']],
    [
      'columns',
      'the heads of a table’s columns, no space typed between them (1804.02767v1 p2)',
      ['Type', 'Convolutional', 'Filters', 'Size'],
    ],
  ]
  it.each(kept)('%s: %s', (name, _what, texts) => {
    expect(read(name)).toEqual(texts)
  })
})
