// A touch screen's fits (panes/fit.ts, the reader's design §6.8): the paper's text by TeX's own measure, the block under a point,
// the fit's scale and a double tap's. Parts of our own: a letter page (612 pt) in two columns, a heading, a table
import type { Part } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import {
  blockAt,
  extentOf,
  FIT_PADDING,
  FIT_PADDING_Y,
  fitOf,
  measuresOf,
  tapScale,
  viewFit,
} from '../src/panes/fit.ts'

const CSS = 96 / 72
/** a line on page `page` (format's Line): its ink x0..x1, its baseline and its band, its measure m0..m1 */
const line = (page: number, x0: number, x1: number, base: number, m0: number, m1: number) =>
  [page, 0, x0, x1, base, base + 8, base - 2, m0, m1, 0] as Part['flows'][number][number]['lines'][number]
const member = (ord: number, kind: string, lines: ReturnType<typeof line>[]) =>
  ({ ord, kind, lines }) as unknown as Part['flows'][number][number]

/** page 1: a title across both columns, two columns of a paragraph each (72..293 and 312..538), a heading of a short line in
 *  the right column, a table in the left (two cells of narrow measures), a line of another page (a member going on), and a
 *  turned frame's line (its own coordinates) */
const PART = {
  page: 1,
  flows: [
    [
      member(0, 'heading', [line(1, 200, 410, 720, 72, 538)]),
      member(1, 'para', [line(1, 72, 293, 680, 72, 293), line(1, 72, 250, 668, 72, 293)]),
      member(2, 'heading', [line(1, 312, 360, 680, 312, 538)]),
      member(3, 'para', [
        line(1, 312, 538, 660, 312, 538),
        line(1, 312, 538, 648, 312, 538),
        line(2, 72, 293, 720, 72, 293),
      ]),
      member(4, 'cell', [line(1, 80, 120, 500, 80, 120)]),
      member(5, 'cell', [line(1, 150, 230, 500, 150, 236)]),
    ],
  ],
  ties: [{ rule: 'cells', cells: [[4, 5]] }],
  frames: [{ dir: [0, 1], flows: [[member(6, 'figure', [line(1, -500, 900, 100, -500, 900)])]] }],
} as unknown as Part

describe('measuresOf and extentOf: the page by TeX’s measure', () => {
  it("holds the lines a part places on its own page by their measures, a table cell's with its table, and no frame's", () => {
    const m = measuresOf(PART)
    expect(m.lines).toHaveLength(8)
    expect(m.lines.every((l) => l[0] >= 72 && l[1] <= 538)).toBe(true)
    expect(m.tables).toEqual([[80, 236]])
  })

  it("the text's extent is the union of the measures, never the ink: a short line's measure is its column's", () => {
    expect(extentOf(measuresOf(PART))).toEqual([72, 538])
    // (the ink alone of the right column's heading would be 48 pt; its measure is the column's 226)
    const only = { ...PART, flows: [[member(2, 'heading', [line(1, 312, 360, 680, 312, 538)])]], ties: [] } as Part
    expect(extentOf(measuresOf(only))).toEqual([312, 538])
  })

  it('a page that places no line states no extent', () => {
    expect(extentOf(measuresOf({ ...PART, flows: [], ties: [] } as Part))).toBeNull()
  })
})

describe('blockAt: the block under a point', () => {
  const m = measuresOf(PART)
  it("in a column, the column's measure; a heading of a short line in a column fits that column", () => {
    expect(blockAt(m, 100, 670)).toEqual([72, 293])
    expect(blockAt(m, 330, 682)).toEqual([312, 538])
  })

  it('between two lines, the nearer one’s; above a column, the column', () => {
    expect(blockAt(m, 400, 655)).toEqual([312, 538])
    expect(blockAt(m, 400, 700)).toEqual([312, 538])
    // (above the title's band: the title, which spans both columns)
    expect(blockAt(m, 400, 760)).toEqual([72, 538])
  })

  it("a table's cell: its table's extent", () => {
    expect(blockAt(m, 100, 501)).toEqual([80, 236])
  })

  it('in the gap between the columns, the nearest line that spans it (the title); in a margin, none', () => {
    expect(blockAt(m, 300, 670)).toEqual([72, 538])
    expect(blockAt(m, 40, 670)).toBeNull()
    expect(blockAt(m, 560, 670)).toBeNull()
  })
})

describe('fitOf and tapScale: the scales', () => {
  // (a letter page, 612 pt: 816 CSS px at scale 1; a text block of 396 pt, 528 px)
  const page = (pane: number) => (pane - FIT_PADDING) / (612 * CSS)

  it('a phone upright opens at the text: as near its natural size as the text’s width allows', () => {
    const s = fitOf(page(393), 393, 396 * CSS)
    expect(page(393)).toBeCloseTo(0.4326, 4)
    expect(s).toBeCloseTo(353 / 528, 9)
    // (its 10 pt line, 13.3 CSS px at scale 1)
    expect(10 * CSS * s).toBeCloseTo(8.91, 2)
  })

  it('never under the page’s fit, never over the natural size', () => {
    // (a wide pane: the page's fit, bounded by the reading width, is larger)
    expect(fitOf(1060 / (612 * CSS), 1180, 396 * CSS)).toBeCloseTo(1060 / 816, 9)
    // (a narrow column at a tablet's width: the natural size)
    expect(fitOf(page(768), 768, 221 * CSS)).toBe(1)
  })

  it('a double tap goes to the fit, and to the page’s fit from the fit (to the hundredth a zoom keeps)', () => {
    expect(tapScale(0.43, 1, 0.43)).toBe(1)
    expect(tapScale(1, 1, 0.43)).toBe(0.43)
    expect(tapScale(0.6686, 0.67, 0.43)).toBe(0.43)
    expect(tapScale(0.43, 0.67, 0.43)).toBe(0.67)
  })
})

describe("viewFit: a page's fit in PDF.js's own arithmetic (PDF-READER §3)", () => {
  /** a page view of a page W x H pt at scale s, as PDF.js's PageViewport sizes it (CSS px: the PDF units times s × 96/72) */
  const view = (W: number, H: number, s: number) => ({ width: W * (s * CSS), height: H * (s * CSS), scale: s })

  it("the preset's own bits: over the view and the pane its expression reads, not the page's size at scale 1", () => {
    // (a letter page at 0.75 in a pane 302 px wide: PDF.js's preset 0.321078431372549; the same fit reckoned as (302 - 40) / 816
    // is 0.32107843137254904, and its box (round(down, 0.32107843137254904 × 96/72 × 612 px, 1px)) 262 px against the preset's
    // 261 where CSS reckons in doubles)
    expect(viewFit('page-width', 302, 700, view(612, 792, 0.75))).toBe(0.321078431372549)
    expect((302 - FIT_PADDING) / (612 * CSS)).toBe(0.32107843137254904)
  })

  it("a page fit is the smaller of the width's and the height's, the height less PDF.js's 5 px", () => {
    const v = view(612, 792, 1)
    expect(viewFit('page-fit', 1100, 700, v)).toBe(((700 - FIT_PADDING_Y) / v.height) * v.scale)
    expect(viewFit('page-fit', 300, 2000, v)).toBe(viewFit('page-width', 300, 2000, v))
  })
})
