// A link's hit area (compose/links.ts; link previews' §3.9 and the lead's look of 2026-11-28): on a narrow screen a link's area is
// widened (7 px above and below, 3 px at the sides) to be hit by a finger, but never over a neighbour's: between two links of a
// line each one's area ends at the midpoint between them, and between lines at the midpoint between their boxes. A tap on "1" of
// [1, 2, 3] opened [2]'s sheet: "2"'s widened area lay over "1". Each limit is stated in PDF units, CSS px at the page's scale
// (--total-scale-factor), and the sheet takes the smaller of it and the widening.
import { describe, expect, it } from 'vitest'
import { linkLayer } from '../../src/compose/links.ts'
import type { Page } from '../../src/compose/page.ts'
import { READER_CSS } from '../../src/styles.ts'

const viewport = { width: 612, height: 792, convertToViewportPoint: (x: number, y: number) => [x, 792 - y] } as never
const page = (boxes: [number, number, number, number][]): Page => ({
  page: 1,
  wait: { rows: [], faces: [] },
  members: [],
  links: boxes.map((b, i) => [b, { dest: `"cite.${i}"` }, 0, undefined, '5'] as Page['links'][number]),
})
const hooks = { open: () => {}, follow: () => {}, unnamed: () => 'link' }
const vars = (a: HTMLElement) =>
  ['l', 'r', 't', 'b'].map((k) => Number(/([\d.]+)px/.exec(a.style.getPropertyValue(`--axt-hit-${k}`))?.[1] ?? 'NaN'))

describe('a link’s hit area never reaches over a neighbour’s', () => {
  it('three numbers of a bracket a point apart: each area ends at the midpoint between them', () => {
    // ([1, 2, 3] at 9 pt: "1" 100-104.5, "2" 106.5-111, "3" 113-117.5; a line of its own, the next 12 pt under)
    const layer = linkLayer(
      page([
        [100, 698, 104.5, 707],
        [106.5, 698, 111, 707],
        [113, 698, 117.5, 707],
        [100, 686, 140, 695],
      ]),
      viewport,
      hooks,
    ) as HTMLElement
    const [one, two, three, below] = [...layer.querySelectorAll<HTMLElement>('a.axt-link')].sort(
      (a, b) => Number(a.dataset.axtAt) - Number(b.dataset.axtAt),
    )
    // (left, right, top, bottom limits, PDF units)
    expect(vars(one!)[1]).toBeCloseTo(1, 6)
    expect(vars(two!)[0]).toBeCloseTo(1, 6)
    expect(vars(two!)[1]).toBeCloseTo(1, 6)
    expect(vars(three!)[0]).toBeCloseTo(1, 6)
    // (between the lines: half their 3 pt gap)
    expect(vars(one!)[3]).toBeCloseTo(1.5, 6)
    expect(vars(below!)[2]).toBeCloseTo(1.5, 6)
    // (a side with no neighbour: the widening's own reach, stated as none)
    expect(Number.isNaN(vars(one!)[0])).toBe(true)
  })
  it('a diagonal neighbour limits it too: on the axis the two stand the farther apart, at the midpoint', () => {
    // ("1" at a line's end, "2" on the next line 1.5 pt to its right and 3 pt under it: apart the more up and down)
    const layer = linkLayer(
      page([
        [100, 698, 104.5, 707],
        [106, 686, 110.5, 695],
      ]),
      viewport,
      hooks,
    ) as HTMLElement
    const [one, two] = [...layer.querySelectorAll<HTMLElement>('a.axt-link')].sort(
      (a, b) => Number(a.dataset.axtAt) - Number(b.dataset.axtAt),
    )
    expect(vars(one!)[3]).toBeCloseTo(1.5, 6)
    expect(vars(two!)[2]).toBeCloseTo(1.5, 6)
    for (const k of [0, 1]) {
      expect(Number.isNaN(vars(one!)[k]!)).toBe(true)
      expect(Number.isNaN(vars(two!)[k]!)).toBe(true)
    }
  })
  it('no link’s widened area reaches into another link’s box, at any zoom', () => {
    const boxes: [number, number, number, number][] = [
      // (a bracket, the line under it)
      [100, 698, 104.5, 707],
      [106.5, 698, 111, 707],
      [113, 698, 117.5, 707],
      [100, 686, 140, 695],
      // (a link with a neighbour at each of its corners, on the lines over and under it)
      [200, 600, 210, 609],
      [190, 612, 198.5, 621],
      [212, 611, 220, 620],
      [189, 589, 199, 598],
      [211, 590.5, 219, 599.5],
      // (two whose boxes meet at a height, apart across)
      [300, 600, 310, 609],
      [311, 609, 320, 618],
    ]
    const layer = linkLayer(page(boxes), viewport, hooks) as HTMLElement
    const as = [...layer.querySelectorAll<HTMLElement>('a.axt-link')].sort(
      (a, b) => Number(a.dataset.axtAt) - Number(b.dataset.axtAt),
    )
    // (the sheet's reach, 3 px at the sides and 7 above and below, each the smaller of it and its limit at the page's scale)
    const widened = (i: number, tsf: number) => {
      const [l, r, t, b] = vars(as[i]!)
      const pt = (v: number, reach: number) => Math.min(reach, Number.isNaN(v) ? Infinity : tsf * v) / tsf
      const o = boxes[i]!
      return [o[0] - pt(l!, 3), o[1] - pt(b!, 7), o[2] + pt(r!, 3), o[3] + pt(t!, 7)]
    }
    const into: string[] = []
    for (const tsf of [0.5, 4 / 3, 3])
      for (let i = 0; i < boxes.length; i++)
        for (let j = 0; j < boxes.length; j++) {
          if (i === j) continue
          const w = widened(i, tsf),
            c = boxes[j]!
          if (
            Math.min(w[2]!, c[2]) - Math.max(w[0]!, c[0]) > 1e-9 &&
            Math.min(w[3]!, c[3]) - Math.max(w[1]!, c[1]) > 1e-9
          )
            into.push(`${i} into ${j} at ${tsf}`)
        }
    expect(into).toEqual([])
  })
  it('the sheet widens by the smaller of the reach and each limit, at the page’s scale', () => {
    expect(READER_CSS).toMatch(
      /\.axt-link > \.axt-link-box::before \{ content: ""; position: absolute; inset: calc\(-1 \* min\(7px, var\(--axt-hit-t, 7px\)\)\)/,
    )
  })
})
