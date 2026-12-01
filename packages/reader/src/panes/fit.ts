// A touch screen's fits (docs/PDF-READER.md §6.8): the paper opened at its text's width, and a double tap fitting the block under
// the finger. Both read the paper's text by TeX's own measure, as its parts state each line's (format's Line: m0..m1, the width
// TeX set the line in), never its ink: a heading or a short line of a column fits that column, and a mark in the margin that is
// no member's (arXiv's stamp) is outside by construction. Pure: the panes give the page's part, its pane's width and its fit.
import type { Part } from '@readarxiv/format'

/** CSS px left beside a fitted box, both sides together: PDF.js's own page-width fit's (pdf_viewer.mjs SCROLLBAR_PADDING), 20 px a
 *  side, so that a block fitted stands off the pane's edges as a page fitted does */
export const FIT_PADDING = 40
/** CSS px left above and below a page fitted by its height: PDF.js's own page-fit's (pdf_viewer.mjs VERTICAL_PADDING) */
export const FIT_PADDING_Y = 5

/**
 * A page's fit as PDF.js's preset computes it (pdf_viewer.mjs #setScale, its `page-width` and `page-fit`): over a page view `v`
 * (its box at its scale, CSS px, and that scale) in a pane `w` x `h` CSS px, the pane less FIT_PADDING over the view's width
 * times its scale, for a page fit the smaller of that and the pane's height less FIT_PADDING_Y over the view's height times its
 * scale. In PDF.js's own order of operations: over the same view and pane the scale is the preset's to its last bit, where the
 * same fit reckoned from the page's size at scale 1 differs in the last bits about a third of the time, and a page fitted to a
 * whole pixel is laid a pixel narrower or wider by it in an engine whose CSS reckons in doubles (PDF-READER §3)
 */
export const viewFit = (
  fit: 'page-width' | 'page-fit',
  w: number,
  h: number,
  v: { readonly width: number; readonly height: number; readonly scale: number },
): number => {
  const byWidth = ((w - FIT_PADDING) / v.width) * v.scale
  return fit === 'page-fit' ? Math.min(byWidth, ((h - FIT_PADDING_Y) / v.height) * v.scale) : byWidth
}

/** a page's lines by TeX's measure: each its measure's ends and its band, PDF units (y up) [m0, m1, y0, y1], with its table (an
 *  index of `tables`, -1 where its member is no table's cell); each table's extent, the union of its cells' measures */
export interface Measures {
  readonly lines: readonly (readonly [number, number, number, number, number])[]
  readonly tables: readonly (readonly [number, number])[]
}

/** the measures of the lines a part places on its own page (its flows; a turned frame's lines are in its frame's coordinates,
 *  and stay out), a table cell's with its table: a `cells` tie's members */
export function measuresOf(part: Part): Measures {
  const tableOf = new Map<number, number>()
  const tables: [number, number][] = []
  for (const tie of part.ties ?? []) {
    if (tie.rule !== 'cells') continue
    const t = tables.length
    tables.push([Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])
    for (const row of tie.cells) for (const ord of row) tableOf.set(ord, t)
  }
  const lines: [number, number, number, number, number][] = []
  for (const flow of part.flows)
    for (const m of flow) {
      const t = tableOf.get(m.ord) ?? -1
      for (const l of m.lines) {
        if (l[0] !== part.page) continue
        const [m0, m1] = [Math.min(l[7], l[8]), Math.max(l[7], l[8])]
        if (!(m1 > m0)) continue
        lines.push([m0, m1, Math.min(l[5], l[6]), Math.max(l[5], l[6]), t])
        const box = tables[t]
        if (box) {
          box[0] = Math.min(box[0], m0)
          box[1] = Math.max(box[1], m1)
        }
      }
    }
  return { lines, tables }
}

/** the horizontal extent of a page's lines' measures, PDF units; null where it states none */
export function extentOf(m: Measures): [number, number] | null {
  let x0 = Number.POSITIVE_INFINITY,
    x1 = Number.NEGATIVE_INFINITY
  for (const l of m.lines) {
    x0 = Math.min(x0, l[0])
    x1 = Math.max(x1, l[1])
  }
  return x1 > x0 ? [x0, x1] : null
}

/** the block under a point of the page (PDF units, y up): the measure of the line nearest it of those whose measure holds its x
 *  (nearest by its band: a point in the band is on the line), a table cell's its table's; null where no line's measure holds it
 *  (a margin, the gap between two columns) */
export function blockAt(m: Measures, x: number, y: number): [number, number] | null {
  let best: (typeof m.lines)[number] | null = null,
    far = Number.POSITIVE_INFINITY
  for (const l of m.lines) {
    if (x < l[0] || x > l[1]) continue
    const d = y < l[2] ? l[2] - y : y > l[3] ? y - l[3] : 0
    if (d < far) {
      far = d
      best = l
    }
  }
  if (!best) return null
  const table = m.tables[best[4]]
  return table ? [table[0], table[1]] : [best[0], best[1]]
}

/** the scale that fits a block's width into a pane: as near the page's natural size (1) as the block's width allows, never under
 *  the page's own fit (`page`): max(page, min(1, (pane - FIT_PADDING) / block)), the block in CSS px at scale 1 */
export const fitOf = (page: number, pane: number, block: number): number =>
  Math.max(page, Math.min(1, (pane - FIT_PADDING) / block))

/** the scale a double tap goes to from `now`: the block's fit, or the page's fit where the view stands at the block's already (to
 *  the hundredth PDF.js keeps a zoom's scale at) */
export const tapScale = (now: number, fit: number, page: number): number =>
  Math.round(now * 100) === Math.round(fit * 100) ? page : fit
