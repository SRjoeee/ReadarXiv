// The words of a page's glance to select, copy and find (docs/PDF-READER.md §8.2): the final page's own text layer, made by its own hand
// (compose/text.ts), over the lines read off the page. A chunk of its own, asked once a glance is before its reader.
import type { PageViewport, PDFPageProxy } from 'pdfjs-dist'
import type { Ink, Laid, Page } from '../compose/page.ts'
import { createSelection } from '../compose/selection.ts'
import type { Served } from '../compose/served.ts'
import { canvasMeasure, laidOver, type Piece, releaseText, textLayerOf } from '../compose/text.ts'
import { renderingOf } from '../compose/text-rendering.ts'
import type { Kit } from '../pdfjs/kit.ts'
import { copyOf, onFile } from './glyphs.ts'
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

/** a page as it is drawn: its lines as they were read, and its laid blocks, each with the lines it takes, and the inks of its formulas and
 *  of its label */
type Shown = { read: { original: PDFPageProxy; lines: L[] }; page: Page; lang: string; blocks: ShownBlock[] }
type ShownBlock = {
  b: { math: ReadonlyMap<Run, Ink>; label?: { line: L; is: { ink: Ink } } | undefined }
  own: { lines: L[] }
  m: Laid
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
  const taken = new Map(
    blocks.flatMap((x) => x.own.lines.flatMap((l) => (l.held ?? [l]).map((of) => [of, x] as const))),
  )
  const inks = new Map(blocks.flatMap(({ b }) => [...b.math]))
  for (const { b } of blocks) for (const r of b.label?.line.runs ?? []) inks.set(r, b.label?.is.ink as Ink)
  /** lines that stay the page's, `next` after them. A line ends, but where the next stands beside it, a table's next cell or the words after a
   *  number: a blank then, as wide as one */
  const kept = (ls: L[], next?: L, before?: (l: { y: number; x0: number; x1: number }) => boolean) =>
    ls.flatMap((l, i): Piece[] => {
      const to = ls[i + 1] ?? next
      const gap = to && Math.abs(to.base - l.base) < 0.5 * l.size ? to.x0 - l.x1 : 0
      const blank = () => ({ ...(l.runs.at(-1) as Run), s: ' ', at: [], x1: l.x1 + Math.min(gap, l.size / 4) })
      const items = itemsOf(gap > 0 ? [...l.runs, blank()] : l.runs, inks)
      return items.map((e, k) => {
        e.hasEOL = gap <= 0 && k === items.length - 1
        return { kind: 'kept', e, before }
      })
    })
  const stream = lines.flatMap((l, i): Piece[] => {
    const x = taken.get(l)
    if (!x) return kept([l], lines[i + 1])
    const own = x.own.lines
    // (a block is told whole where its first line stands: what it holds is before the lines laid under it where the block goes on)
    if (l !== own[0]) return []
    return own.flatMap((o, k): Piece[] => {
      const on = own[k + 1]
      if (!o.held || !on) return [{ kind: 'run', ord: x.m.ord, items: itemsOf(o.runs, inks) }]
      return kept(o.held, undefined, ({ y, x0, x1 }) => y < o.base && x0 < on.x1 && x1 > on.x0)
    })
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
