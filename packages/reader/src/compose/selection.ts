// The selection on a laid page (docs/PDF-READER.md §11.11, "The selection's paint"), whichever text layer of ours is on it, the final
// page's or a glance's: the layer's own paint is transparent (styles.ts) and the selection is painted here, in the page's highlight
// layer, from the laid lines: one band a line from its first selected character to its last (rangeBands), merged across the line's
// spans and what stands between them, at the line's band; a span the layer keeps as the page's own (a heading's number, a
// reference) by its own boxes, as PDF.js paints the left's. The selection itself is the browser's, untouched: what is selected, its
// copy, the keyboard, a screen reader, touch handles.
//
// One a reader, made with the first such layer there is, a glance's where a paper has no final page (reader.ts `paints`). It is read
// once a frame of the selection's changes, as it is made, and as a page is laid, drawn again or comes near or goes far (a selection
// made before a page came near holds it, unchanged); drawn again from what was read at a new scale.
import { GLANCE } from '../glance/built.ts'
import type { Panes } from '../panes/panes.ts'
import type { Clock } from '../stack/clock.ts'
import type { Box, Item, Laid } from './page.ts'
import { layerText, unitsOf } from './text.ts'

/** a laid line's band over and under its baseline, shares of its size (its largest run on the baseline, else its largest run):
 *  a CJK face's em box over it (the typesetter's tokenBand: 0.88), the text layer's descent under it (0.2, the share of a span's
 *  height laidText gives PDF.js under its baseline: a Latin face's descenders), so that a line of either script or of both is one
 *  band of one height: the selection's look docs/PDF-READER.md §11.11 states */
export const BAND_OVER = 0.88
export const BAND_UNDER = 0.2
/** where a laid item draws its text: the edge before its UTF-16 unit `u` of its text as text.ts unitsOf counts it, its drawn end
 *  at its length (text.ts edgeAt over the reader's measure and faces) */
export type Edge = (it: Item, u: number) => number

/** a laid line's band, PDF units [foot, head]: BAND_UNDER and BAND_OVER of its size; a line of crops alone, their drawn boxes */
function lineBand(y: number, items: readonly Item[]): [number, number] | null {
  const runs = items.filter((it): it is Extract<Item, { face: string }> => 'face' in it)
  const base = runs.filter((it) => !it.rise)
  const size = Math.max(0, ...(base.length ? base : runs).map((it) => it.size))
  if (size > 0) return [y - BAND_UNDER * size, y + BAND_OVER * size]
  let foot = Number.POSITIVE_INFINITY,
    head = Number.NEGATIVE_INFINITY
  for (const it of items)
    if ('src' in it) {
      foot = Math.min(foot, y + (it.src[2] - it.src[5]) * it.k)
      head = Math.max(head, y + (it.src[4] - it.src[5]) * it.k)
    }
  return head > foot ? [foot, head] : null
}
const white = (c: string | undefined) => c !== undefined && /\s/.test(c)
/**
 * The bands of a range of a member's laid text on its page, PDF units (y up): its lines' items' texts in order (text.ts unitsOf),
 * [from, to) of their UTF-16 units. One band a line the range meets, at the line's band (BAND_UNDER, BAND_OVER of its size),
 * from the left of its first selected character that is not white space to the end of its last one (`edge`: the next
 * character's place, or its item's drawn end), merged across the line's items and whatever stands between them (a crop inside
 * the range, the room between two runs). A line set along a direction (a turned figure text) has none here: its text layer's
 * own boxes paint it. What the selection paints of a laid page, and what a highlight a reader keeps and a find's hit will paint
 * of a range of a unit's text
 */
export function rangeBands(m: Pick<Laid, 'lines'>, from: number, to: number, edge: Edge): Box[] {
  const out: Box[] = []
  let at = 0
  for (const [y, , , items] of m.lines) {
    let x0 = Number.POSITIVE_INFINITY,
      x1 = Number.NEGATIVE_INFINITY,
      turned = false
    for (const it of items) {
      const s = unitsOf(it)
      const lo = Math.max(from, at) - at,
        hi = Math.min(to, at + s.length) - at
      at += s.length
      if (it.dir) turned = true
      if (turned || hi <= lo) continue
      let a = lo,
        b = hi
      while (a < b && white(s[a])) a++
      while (b > a && white(s[b - 1])) b--
      if (b <= a) continue
      x0 = Math.min(x0, edge(it, a))
      x1 = Math.max(x1, edge(it, b))
    }
    const band = turned || !(x1 > x0) ? null : lineBand(y, items)
    if (band) out.push([x0, band[0], x1, band[1]])
  }
  return out
}
/** the stretches [from, to) of a member's laid text a selection holds, one a range of it (a range is one stretch: from the
 *  first unit it covers to the last, a crop or the room between runs inside it included), in order, made one only where two
 *  overlap or touch: a selection of several ranges (Firefox's Ctrl and a drag) is painted range by range, the text between
 *  them unpainted as it is left out of the copy; an empty one paints nothing */
export function unionOf(stretches: readonly (readonly [number, number])[]): [number, number][] {
  const out: [number, number][] = []
  for (const [f, t] of [...stretches].filter(([f, t]) => t > f).sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1)
    if (last && f <= last[1]) last[1] = Math.max(last[1], t)
    else out.push([f, t])
  }
  return out
}

/** the layer over a page's text that the highlight and the selection are painted in (styles.ts), made where it has none */
export function layerOn(page: HTMLElement): HTMLElement {
  const has = page.querySelector<HTMLElement>(':scope > .axt-hl-layer')
  if (has) return has
  const layer = Object.assign(document.createElement('div'), { className: 'axt-hl-layer' })
  page.append(layer)
  return layer
}

export interface SelectionPaint {
  /** a text of ours is laid on a page: a selection there is may hold it */
  again(): void
  /** the selection as painted (the probe's): each laid page's boxes in its CSS px at its scale now, upright, and each reading's
   *  script time (ms) */
  painted(): { pages: Record<number, Box[]>; ms: number[] }
  dispose(): void
}

export function createSelection({ panes, clock }: { panes: Panes; clock: Clock }): SelectionPaint {
  const ac = new AbortController()
  let disposed = false
  /** each laid page's selection as last read: its translated lines' bands (PDF units) and its kept spans' boxes (shares of its
   *  frame, upright: x across its width, y down its height) */
  let sel = new Map<number, { bands: Box[]; kept: Box[] }>()
  const selEls = new Map<number, SVGSVGElement>()
  const selMs: number[] = []
  let selFrame = 0
  /** the selection's part on a laid page's text layer: each member's selected range of its laid text, one band a line
   *  (rangeBands), and the boxes of the kept spans' selected characters */
  function selectionOn(
    n: number,
    tl: HTMLElement,
    ranges: Range[],
    was: Box[] | undefined,
  ): { bands: Box[]; kept: Box[] } | null {
    const lt = layerText(tl)
    if (!lt) return null
    /** each member's stretches, one a range (unionOf) */
    const per = new Map<number, [number, number][]>()
    const keptAt: [Text, number, number][] = []
    for (const r of ranges) {
      if (!r.intersectsNode(tl)) continue
      const one = new Map<number, [number, number]>()
      lt.spans.forEach((span, k) => {
        const text = span.firstChild
        if (!(text instanceof Text) || !r.intersectsNode(text)) return
        const len = text.length
        const i0 = r.startContainer === text ? r.startOffset : r.comparePoint(text, 0) >= 0 ? 0 : len
        const i1 = r.endContainer === text ? r.endOffset : r.comparePoint(text, len) <= 0 ? len : 0
        if (i1 <= i0) return
        const owners = lt.owners[k]
        if (!owners) {
          keptAt.push([text, i0, i1])
          return
        }
        for (const [at, n, ord, from, l] of owners) {
          const a = Math.max(i0, at),
            b = Math.min(i1, at + n)
          if (b <= a) continue
          const f = from + Math.floor(((a - at) * l) / n),
            t = from + Math.ceil(((b - at) * l) / n)
          const p = one.get(ord)
          one.set(ord, p ? [Math.min(p[0], f), Math.max(p[1], t)] : [f, t])
        }
      })
      for (const [ord, s] of one) per.set(ord, [...(per.get(ord) ?? []), s])
    }
    const bands: Box[] = []
    for (const [ord, stretches] of per) {
      const m = lt.page.members.find((x) => x.ord === ord)
      const at = (b: Box) => (GLANCE && lt.onto?.(b)) || b
      if (m) for (const [f, t] of unionOf(stretches)) for (const b of rangeBands(m, f, t, lt.edge)) bands.push(at(b))
    }
    // (the kept spans' characters by their own boxes, as the browser lays them out, in shares of the layer's box turned back into
    // the page's own frame; a layer out of layout (a zoom's steps) keeps what was read before)
    const kept: Box[] = []
    const R = tl.getBoundingClientRect()
    if (keptAt.length && !(R.width > 0 && R.height > 0)) kept.push(...(was ?? []))
    else if (keptAt.length) {
      const turn = panes.frameOf('right', n)?.turn ?? 0
      const up = (u: number, v: number): [number, number] =>
        turn === 90 ? [v, 1 - u] : turn === 180 ? [1 - u, 1 - v] : turn === 270 ? [1 - v, u] : [u, v]
      const part = document.createRange()
      for (const [text, i0, i1] of keptAt) {
        part.setStart(text, i0)
        part.setEnd(text, i1)
        for (const c of part.getClientRects()) {
          if (!(c.width > 0 && c.height > 0)) continue
          const [p0, q0] = up((c.left - R.left) / R.width, (c.top - R.top) / R.height)
          const [p1, q1] = up((c.right - R.left) / R.width, (c.bottom - R.top) / R.height)
          kept.push([Math.min(p0, p1), Math.min(q0, q1), Math.max(p0, p1), Math.max(q0, q1)])
        }
      }
    }
    return bands.length || kept.length ? { bands, kept } : null
  }
  function readSelection() {
    selFrame = 0
    if (disposed) return
    const t0 = performance.now()
    const s = document.getSelection()
    const ranges: Range[] = []
    if (s && !s.isCollapsed) for (let i = 0; i < s.rangeCount; i++) ranges.push(s.getRangeAt(i))
    const next = new Map<number, { bands: Box[]; kept: Box[] }>()
    // (the laid pages near the view alone, a far one draws nothing; each from its own layer and the Page that layer was made of,
    // another generation's drawing still shown too: its layer's native paint is transparent as well)
    if (ranges.length)
      for (let n = 1; n <= panes.right.pages; n++) {
        if (!panes.right.near(n)) continue
        const tl = panes.pageElement('right', n)?.querySelector<HTMLElement>('.axt-over:not([inert]) > .textLayer')
        const got = tl ? selectionOn(n, tl, ranges, sel.get(n)?.kept) : null
        if (got) next.set(n, got)
      }
    sel = next
    drawSelection()
    selMs.push(performance.now() - t0)
    if (selMs.length > 256) selMs.shift()
  }
  const selSoon = () => {
    if (!selFrame && !disposed) selFrame = clock.frame(readSelection)
  }
  /** the selection's bands drawn, each laid page's one path in its layer (a union: nothing painted twice), in the page's CSS px at
   *  the scale it was drawn at, scaled with the page about its origin as the shapes are */
  function drawSelection() {
    for (const [n, el] of selEls)
      if (!sel.has(n)) {
        el.remove()
        selEls.delete(n)
      }
    for (const [n, { bands, kept }] of sel) {
      const page = panes.pageElement('right', n)
      const frame = panes.frameOf('right', n)
      if (!page || !frame) continue
      const layer = layerOn(page)
      if (frame.turn && layer.dataset.axtTurn !== String(frame.turn)) {
        layer.dataset.axtTurn = String(frame.turn)
        layer.style.setProperty('--axt-frame-w', `calc(var(--total-scale-factor) * ${frame.w}px)`)
        layer.style.setProperty('--axt-frame-h', `calc(var(--total-scale-factor) * ${frame.h}px)`)
      }
      const f = (v: number) => Math.round(v * 100) / 100
      let d = ''
      const rect = (x0: number, y0: number, x1: number, y1: number) => {
        if (x1 > x0 && y1 > y0) d += `M${f(x0)} ${f(y0)}H${f(x1)}V${f(y1)}H${f(x0)}Z`
      }
      for (const b of bands) {
        const r = panes.boxOf('right', n, b, { upright: true })
        if (r) rect(r.left, r.top, r.left + r.width, r.top + r.height)
      }
      for (const [p0, q0, p1, q1] of kept)
        rect(p0 * frame.width, q0 * frame.height, p1 * frame.width, q1 * frame.height)
      let el = selEls.get(n)
      if (!el || el.parentElement !== layer) {
        el?.remove()
        el = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
        el.setAttribute('class', 'axt-sel')
        el.setAttribute('aria-hidden', 'true')
        el.append(document.createElementNS('http://www.w3.org/2000/svg', 'path'))
        layer.append(el)
        selEls.set(n, el)
      }
      Object.assign(el.style, {
        width: `${f(frame.width)}px`,
        height: `${f(frame.height)}px`,
        scale: `calc(var(--total-scale-factor) / ${panes.scale * (96 / 72)})`,
      })
      el.firstElementChild?.setAttribute('d', d)
    }
  }
  document.addEventListener('selectionchange', selSoon, { signal: ac.signal })
  const again = () => {
    if (sel.size || !document.getSelection()?.isCollapsed) selSoon()
  }
  const offs = [
    panes.on('scale', drawSelection),
    panes.on('drawn', again),
    // (a page coming near or going far: a drawing kept off the view comes back as it was, told no `drawn` nor `laid`, and its
    // selection is read again; one gone far is painted no more)
    panes.right.on('near', again),
  ]
  again()
  return {
    again,
    painted() {
      const pages: Record<number, Box[]> = {}
      for (const [n, el] of selEls) {
        const d = el.firstElementChild?.getAttribute('d') ?? ''
        pages[n] = [...d.matchAll(/M([\d.-]+) ([\d.-]+)H([\d.-]+)V([\d.-]+)/g)].map(
          (x) => [Number(x[1]), Number(x[2]), Number(x[3]), Number(x[4])] as Box,
        )
      }
      return { pages, ms: selMs.slice() }
    },
    dispose() {
      disposed = true
      ac.abort()
      for (const f of offs) f()
      clock.cancel(selFrame)
      for (const el of selEls.values()) el.remove()
    },
  }
}
