// The words of a page's glance to select, copy and find (docs/PDF-READER.md §8.2): the final page's own text layer, made by its own hand
// (compose/text.ts), over the lines read off the page. A chunk of its own, asked once a glance is before its reader.
import type { PageViewport, PDFPageProxy } from 'pdfjs-dist'
import type { Ink, Laid, Page } from '../compose/page.ts'
import { createSelection } from '../compose/selection.ts'
import type { Served } from '../compose/served.ts'
import { canvasMeasure, type Held, laidOver, type Piece, releaseText, textLayerOf } from '../compose/text.ts'
import { renderingOf } from '../compose/text-rendering.ts'
import type { Kit } from '../pdfjs/kit.ts'
import { copyOf, onFile } from './glyphs.ts'
import { type Block, FROM_RIGHT } from './read.ts'
import { cut, type L, type Run } from './table.ts'

const FAMILY = { serif: 'serif', math: 'serif', sans: 'sans-serif', mono: 'monospace' }
const styles = Object.fromEntries(
  Object.entries(FAMILY).map(([fam, fontFamily]) => [fam, { fontFamily, ascent: 0.8, descent: -0.2, vertical: false }]),
)

/** a line's runs as PDF.js tells a page's text: those of one face, size and baseline side by side one item, a formula's or a label's (`inks`:
 *  the ink each run is of) apart from the words beside it */
const itemsOf = (runs: Run[], inks: ReadonlyMap<Run, Ink>) =>
  cut(
    runs,
    ([a], r) => !!a && a.font === r.font && a.size === r.size && a.base === r.base && inks.get(a) === inks.get(r),
  ).flatMap((rs, i, all) => {
    const [a, z] = [rs[0], rs.at(-1)] as [Run, Run]
    const str = copyOf(rs.map((r) => r.s).join(''))
    // (a blank has its end alone, the next run's place: it begins where the one before it ends)
    const x0 = a.at.length ? a.x0 : (all[i - 1]?.at(-1)?.x1 ?? a.x0)
    const [transform, width] = [[a.size, 0, 0, a.size, x0, a.base], z.x1 - x0]
    const it = { str, dir: 'ltr', transform, width, height: a.size, fontName: a.fam, hasEOL: false }
    return str ? [{ ...it, of: inks.get(a) ?? null }] : []
  })

/** a page as it is drawn: its lines as they were read, and its laid blocks, each with the lines it takes */
type Shown = {
  read: { original: PDFPageProxy; lines: L[] }
  page: Page
  lang: string
  blocks: { b: Pick<Block, 'math' | 'label'>; own: { lines: L[] }; m: Laid }[]
}

/** the text layer of a glance over its drawing `el`, gone with it (`signal`): each block's translation in the place of the
 *  lines it takes, what it holds between them in its place, and the page's other lines as they are */
export async function wordsOn(
  el: HTMLElement,
  { read: { original, lines }, page, lang, blocks }: Shown,
  vp: PageViewport,
  d: { kit: Pick<Kit, 'viewer'>; root: HTMLElement; served: Served; paints(make: typeof createSelection): void },
  signal: AbortSignal,
): Promise<void> {
  const inks = new Map(blocks.flatMap(({ b }) => [...b.math]))
  for (const { b } of blocks) for (const r of b.label?.line.runs ?? []) inks.set(r, b.label?.is.ink as Ink)
  /** each line read that a block has: its member, whose translation takes the line's place; or, of a row held in one, where it stands there */
  const taken = new Map<L, number | Held>()
  for (const { own, m } of blocks)
    for (const [k, l] of own.lines.entries()) {
      const on = own.lines[k + 1]
      const before: Held['before'] = ({ y, x0, x1 }) => y < l.base && !!on && x0 < on.x1 && x1 > on.x0
      for (const of of l.held ?? [l]) taken.set(of, l.held ? { ord: m.ord, before } : m.ord)
    }
  // (a line that stays the page's and is read from the right is left out: it is drawn from the left, and its copy would be backwards)
  const known = lines.filter((l) => typeof taken.get(l) === 'number' || !l.runs.some((r) => FROM_RIGHT.test(r.s)))
  const stream = known.flatMap((l, i): Piece[] => {
    const own = taken.get(l)
    if (typeof own === 'number') return [{ kind: 'run', ord: own, items: itemsOf(l.runs, inks) }]
    // (a line that stays the page's ends, but where the next stands beside it, a table's next cell or the words after a number: a blank
    // then, as wide as one; with one left out between the two it ends too)
    const next = known[i + 1] === lines[lines.indexOf(l) + 1] ? known[i + 1] : undefined
    const gap = next && Math.abs(next.base - l.base) < 0.5 * l.size ? next.x0 - l.x1 : 0
    const blank = { ...(l.runs.at(-1) as Run), s: ' ', at: [], x1: l.x1 + Math.min(gap, l.size / 4) }
    const items = itemsOf(gap > 0 ? [...l.runs, blank] : l.runs, inks)
    for (const e of items.slice(-1)) e.hasEOL = gap <= 0
    return items.map((e) => ({ kind: 'kept', e, held: own }))
  })
  const laid = new Map(blocks.map(({ m }) => [m.ord, m]))
  const measure = canvasMeasure(() => renderingOf(d.root))
  const spans = laidOver({ styles, lang: null }, stream, page, laid, d.served.faces, measure)
  spans.text.onto = onFile(original)
  el.append(await textLayerOf(d.kit, spans.content, vp, lang, spans))
  if (signal.aborted) return releaseText(el)
  signal.addEventListener('abort', () => releaseText(el))
  d.paints(createSelection)
}
