// The words of a page's glance to select, copy and find (docs/PDF-READER.md §8.2): the final page's own text layer, made by its own hand
// (compose/text.ts), over the lines read off the page. A chunk of its own, asked once a glance is before its reader.
import type { PageViewport, PDFPageProxy } from 'pdfjs-dist'
import type { Laid, Page } from '../compose/page.ts'
import type { Served } from '../compose/served.ts'
import { canvasMeasure, laidOver, type Piece, releaseText, type TextItem, textLayerOf } from '../compose/text.ts'
import { renderingOf } from '../compose/text-rendering.ts'
import type { Kit } from '../pdfjs/kit.ts'
import { type Box, copyOf, onFile } from './glyphs.ts'
import { cut, type L, type Run } from './table.ts'

const FAMILY = { serif: 'serif', math: 'serif', sans: 'sans-serif', mono: 'monospace' }
const styles = Object.fromEntries(
  Object.entries(FAMILY).map(([fam, fontFamily]) => [fam, { fontFamily, ascent: 0.8, descent: -0.2, vertical: false }]),
)

/** a line's runs as PDF.js tells a page's text: those of one face, size and baseline side by side one item, a formula's (`math`) apart from
 *  the words beside it */
const itemsOf = (runs: Run[], math: ReadonlySet<Run>): TextItem[] =>
  cut(
    runs,
    ([a], r) => !!a && a.font === r.font && a.size === r.size && a.base === r.base && math.has(a) === math.has(r),
  ).flatMap((rs, i, all) => {
    const [a, z] = [rs[0], rs.at(-1)] as [Run, Run]
    const str = copyOf(rs.map((r) => r.s).join(''))
    // (a blank has its end alone, the next run's place: it begins where the one before it ends)
    const x0 = a.at.length ? a.x0 : (all[i - 1]?.at(-1)?.x1 ?? a.x0)
    const at = { transform: [a.size, 0, 0, a.size, x0, a.base], width: z.x1 - x0, height: a.size }
    return str ? [{ str, dir: 'ltr', ...at, fontName: a.fam, hasEOL: false }] : []
  })

/** a page as it is drawn: its lines as they were read, and its laid blocks, each with the lines it takes and its formulas' runs */
type Shown = { read: { original: PDFPageProxy; lines: L[] }; page: Page; lang: string; blocks: ShownBlock[] }
type ShownBlock = { b: { math: Run[] }; own: { lines: L[] }; m: Laid }

/** the text layer of a glance over its drawing `el`, gone with it (`signal`): each block's translation in the place of the
 *  lines it takes, and the page's other lines as they are */
export async function wordsOn(
  el: HTMLElement,
  { read: { original, lines }, page, lang, blocks }: Shown,
  vp: PageViewport,
  { kit, root, served }: { kit: Pick<Kit, 'viewer'>; root: HTMLElement; served: Served },
  signal: AbortSignal,
): Promise<void> {
  const taken = new Map<L, number>(blocks.flatMap(({ own, m }) => own.lines.map((l) => [l, m.ord] as const)))
  const math = new Set(blocks.flatMap((x) => x.b.math))
  const stream = lines.flatMap((l, i): Piece[] => {
    const [next, ord] = [lines[i + 1], taken.get(l)]
    if (ord !== undefined) return [{ kind: 'run', ord, items: itemsOf(l.runs, math) }]
    // (it ends, but where the next stands beside it, a table's next cell or the words after a number: a blank then, as wide as one)
    const gap = next && Math.abs(next.base - l.base) < 0.5 * l.size ? next.x0 - l.x1 : 0
    const blank = { ...(l.runs.at(-1) as Run), s: ' ', at: [], x1: l.x1 + Math.min(gap, l.size / 4) }
    const items = itemsOf(gap > 0 ? [...l.runs, blank] : l.runs, math)
    return items.map((e, k) => ({ kind: 'kept', e: { ...e, hasEOL: gap <= 0 && k === items.length - 1 } }))
  })
  const { content, text, ...spans } = laidOver(
    { styles, lang: null },
    stream,
    page,
    served.faces,
    canvasMeasure(() => renderingOf(root)),
  )
  const its = { ...text, onto: (box: Box) => onFile(original, box) }
  el.append(await textLayerOf(kit, content, vp, lang, { ...spans, text: its }))
  if (signal.aborted) releaseText(el)
  else signal.addEventListener('abort', () => releaseText(el))
}
