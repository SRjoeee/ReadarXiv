// A crop's region on each pane (preview/crop.ts regionOf; link previews' §3.2, L12): the target's box on A on the left and on a
// right page not laid; on a laid right page, that box widened by the extent of every member laid there whose lines on A stand
// inside it (a float's translated caption, longer than the original's); a section's window runs on to the next page and fades
// at its foot (the one fade); a figure, a table, a display never fade. A section's window joined over a break (docs/PDF-READER.md
// §20.7, the seam): each part holds its lines whole as the pane draws them, and the two parts stand as their lines would in one
// column. And the content made of it (contentOf over stand-ins): a far right page warmed (laid and drawn off the view) before
// it is cut; a crop that cannot be drawn shows no preview.
import type { Part, Placed, Target } from '@readarxiv/format'
import { describe, expect, it, vi } from 'vitest'
import type { Page } from '../../src/compose/page.ts'
import { cropContent, regionOf } from '../../src/preview/crop.ts'

/** what regionOf reads of page `n` alone: its laid Page and its part; nothing of any other page */
const only =
  (n: number, laid: Page | null, part: Part | null) =>
  (q: number): { laid: Page | null; part: Part | null } =>
    q === n ? { laid, part } : { laid: null, part: null }

const FIG: Target = ['"figure.1"', 'float', 3, 4, [72, 400, 540, 700]]
const SEC: Target = ['"section.2"', 'heading', 3, 9, [72, 60, 300, 140], 4, [72, 700, 300, 740]]
const EQ: Target = ['"equation.3"', 'display', 3, 6, [150, 300, 450, 330]]
const line = (y: number, x0: number, x1: number): Placed['lines'][number] => [
  3,
  0,
  x0,
  x1,
  y,
  y + 8,
  y - 2,
  72,
  540,
  0,
  9,
]
const placed = (ord: number, lines: Placed['lines']): Placed => ({
  ord,
  kind: 'caption',
  text: String(ord).repeat(64).slice(0, 64),
  lead: 11,
  style: { role: 'serif', size: 9 },
  align: 'j',
  lines,
  room: { below: 2, next: 12 },
})
// (the caption inside the float's box, a paragraph below it outside)
const caption = placed(4, [line(410, 100, 500), line(400 + 2, 100, 300)])
const para = placed(5, [line(380, 72, 540)])
const part: Part = { format: 1, page: 3, paper: { faces: { fonts: [] } }, flows: [[caption, para]] }
const laid = (extent: [number, number, number, number]): Page => ({
  page: 3,
  wait: { rows: [], faces: [] },
  members: [
    { ord: 4, page: 3, state: 'laid', off: 1, lines: [], lit: { left: [], right: [], own: [] }, extent },
    {
      ord: 5,
      page: 3,
      state: 'laid',
      off: 1,
      lines: [],
      lit: { left: [], right: [], own: [] },
      extent: [72, 300, 560, 390],
    },
  ],
  links: [],
})

describe('regionOf', () => {
  it('the right’s region of a laid float widens by its translated caption’s extent', () => {
    const r = regionOf(FIG, 'right', only(3, laid([60, 380, 560, 420]), part))
    expect(r.box).toEqual([60, 380, 560, 700])
    expect(r.fade).toBe(false)
  })
  it('a caption whose last line has no descender on A (the stated box ink-tight at its baseline) still widens it by its translation', () => {
    // (the float's box ends at the caption's last baseline, 400; its line's fonts box reaches 398 under it: the line stands in
    // the box by its ink across and its baseline, and its translation, whose descenders reach 396, widens the box down to them)
    const tight: Target = ['"figure.1"', 'float', 3, 4, [72, 400, 540, 700]]
    const cap = placed(4, [line(410, 100, 500), line(400, 100, 300)])
    const p: Part = { ...part, flows: [[cap, para]] }
    const r = regionOf(tight, 'right', only(3, laid([100, 396, 500, 420]), p))
    expect(r.box[1]).toBe(396)
  })
  it('a page not laid crops the target’s box alone, and so does the left', () => {
    expect(regionOf(FIG, 'right', only(3, null, part)).box).toEqual(FIG[4])
    expect(regionOf(FIG, 'left', only(3, laid([60, 380, 560, 420]), part)).box).toEqual(FIG[4])
  })
  it('a section runs on to the next page and fades', () => {
    const r = regionOf(SEC, 'left', only(3, null, null))
    expect(r.next).toEqual([4, [72, 700, 300, 740]])
    expect(r.fade).toBe(true)
  })
  it('a display never fades', () => {
    expect(regionOf(EQ, 'right', only(3, null, null)).fade).toBe(false)
  })
})

// ---------------------------------------------------------------- a section's window joined over a break (the seam)
// (TeX's frame foot is its last line's baseline: the window's first part ends there, its line's depth outside it; its next
// part begins at the next column's first line's top (its fonts' box on A). Lines: [page, col, x0, x1 (ink), baseline, top,
// bottom (fonts' boxes), m0, m1 (TeX's measure), flags, size])
const ln = (p: number, x0: number, x1: number, y: number, up: number, down: number): Placed['lines'][number] => [
  p,
  0,
  x0,
  x1,
  y,
  y + up,
  y - down,
  72,
  540,
  0,
  10,
]
const member = (ord: number, lines: Placed['lines'], room: Placed['room'] = { below: 0 }): Placed => ({
  ord,
  kind: 'para',
  text: String(ord).repeat(64).slice(0, 64),
  lead: 12,
  style: { role: 'serif', size: 10 },
  align: 'j',
  lines,
  room,
})
const RUNS: Target = ['"section.2"', 'heading', 3, 9, [72, 100, 540, 140], 4, [72, 600, 540, 727.25]]
const head9 = { ...member(9, [ln(3, 72, 200, 132, 8, 2.5)]), kind: 'heading' as const, lead: 14.4 }
/** the heading's paragraph: its first line's ink a fraction left of the measure (a W's overhang), its last on TeX's foot (100,
 *  its descenders to 97.92); `goes` its next lines on page 4 (the member going on), else it ends on page 3 */
const para10 = (goes: boolean, room?: Placed['room']) =>
  member(
    10,
    [
      ln(3, 71.5, 530, 112, 7.25, 2.08),
      ln(3, 72, 520, 100, 7.25, 2.08),
      ...(goes ? [ln(4, 72, 530, 720, 7.25, 2.08), ln(4, 72, 530, 708, 7.25, 2.08)] : []),
    ],
    room,
  )
const partsOf = (p10: Placed, onFour: Placed[]): Map<number, Part> =>
  new Map([
    [3, { format: 1, page: 3, paper: { faces: { fonts: [] } }, flows: [[head9, p10]] }],
    [4, { format: 1, page: 4, paper: { faces: { fonts: [] } }, flows: [onFour] }],
  ])
const laidOn = (n: number, extents: [number, [number, number, number, number]][]): Page => ({
  page: n,
  wait: { rows: [], faces: [] },
  members: extents.map(([ord, extent]) => ({
    ord,
    page: n,
    state: 'laid' as const,
    off: 1,
    lines: [],
    lit: { left: [], right: [], own: [] },
    extent,
  })),
  links: [],
})
const at =
  (parts: Map<number, Part>, laid: Map<number, Page> = new Map()) =>
  (q: number) => ({ laid: laid.get(q) ?? null, part: parts.get(q) ?? null })
const r2 = (v: number) => Math.round(v * 100) / 100

describe('regionOf: a section’s window joined over a break', () => {
  it('the left: the part before holds its last line down to its depth, and the two stand one pitch apart (the member going on: its lead)', () => {
    const p10 = para10(true)
    const r = regionOf(RUNS, 'left', at(partsOf(p10, [p10])))
    // (its last line's descenders, under TeX's foot, are the part's)
    expect(r.box).toEqual([72, 97.92, 540, 140])
    expect(r.next).toEqual([4, [72, 600, 540, 727.25]])
    // (in one column 720 stands 12 under 100: 2.08 of it is the part before's, 7.25 the part after's, 2.67 between)
    expect(r2(r.seam ?? 0)).toBe(2.67)
  })
  it('a new paragraph after the break: the paragraph’s own separation (its room’s sep), not its lines’ pitch', () => {
    const p10 = para10(false, { below: 0, sep: 16.39 })
    const p11 = member(11, [ln(4, 72, 530, 720, 7.25, 2.08), ln(4, 72, 530, 708, 7.25, 2.08)])
    const r = regionOf(RUNS, 'left', at(partsOf(p10, [p11])))
    expect(r2(r.seam ?? 0)).toBe(r2(16.39 - 2.08 - 7.25))
    // (no separation stated: its lines' own pitch)
    const q = regionOf(RUNS, 'left', at(partsOf(para10(false), [p11])))
    expect(r2(q.seam ?? 0)).toBe(2.67)
  })
  it('the right: each part widened by what its translation draws, the part after too; a line standing in the window by its measure though its ink overhangs it', () => {
    const p10 = para10(true)
    const laid = new Map([
      // (the translation of the paragraph on page 3 starts left of the measure and its last line's foot is 96.5)
      [
        3,
        laidOn(3, [
          [9, [72, 129, 210, 141.2]],
          [10, [71, 96.5, 545, 121]],
        ]),
      ],
      // (on page 4 its first line rises over A's top, to 729.4)
      [4, laidOn(4, [[10, [72, 704, 541, 729.4]]])],
    ])
    const r = regionOf(RUNS, 'right', at(partsOf(p10, [p10]), laid))
    expect(r.box).toEqual([71, 96.5, 545, 141.2])
    expect(r.next).toEqual([4, [72, 600, 541, 729.4]])
    // (12 less the 3.5 the part before holds under its baseline and the 9.4 the part after holds over its own: nothing between,
    // never less)
    expect(r.seam).toBe(0)
  })
  it('the right: a member that runs past the part after’s foot lifts its head to what it draws there, and widens nothing else', () => {
    const p10 = para10(false)
    const p11 = member(11, [ln(4, 72, 530, 720, 7.25, 2.08), ln(4, 72, 530, 590, 7.25, 2.08)])
    const laid = new Map([[4, laidOn(4, [[11, [70, 570, 560, 729.4]]])]])
    const r = regionOf(RUNS, 'right', at(partsOf(p10, [p11]), laid))
    expect(r.next).toEqual([4, [72, 600, 540, 729.4]])
  })
  it('a crop that joins nothing has no seam, and its box is the target’s on the left', () => {
    const r = regionOf(FIG, 'left', only(3, null, part))
    expect(r.seam ?? 0).toBe(0)
    expect(r.box).toEqual(FIG[4])
  })
})

describe('cropContent', () => {
  const words = {
    keep: (l: string) => `${l}: keep on screen`,
    close: (l: string) => `Close ${l}`,
    reset: 'Reset size',
    go: 'Go to',
    search: 'S',
  }
  const stand = (o: { laid: Page | null; region: HTMLElement | null; original: HTMLElement | null }) => {
    const lay = vi.fn(async (_n: number, _signal: AbortSignal) => o.laid)
    const region = vi.fn(
      async (_n: number, _box: [number, number, number, number], _scale: number, _signal: AbortSignal) => o.region,
    )
    const original = vi.fn(async (_n: number, _box: unknown, _scale: number, _signal: AbortSignal) => o.original)
    return {
      lay,
      region,
      original,
      deps: {
        scale: () => 1,
        composer: () => ({ lay, region }),
        part: async () => part,
        original,
        words: () => words,
        label: () => 'Figure 1',
      },
    }
  }
  const seg = () => {
    const el = document.createElement('div')
    el.className = 'seg'
    return el
  }
  it('a laid right page is laid, then cut from its drawing by the composer, wherever that drawing stands', async () => {
    const s = stand({ laid: laid([60, 380, 560, 420]), region: seg(), original: null })
    const c = await cropContent(
      FIG,
      { side: 'right', max: { width: 800, height: 600 }, sheet: false, signal: new AbortController().signal },
      s.deps,
    )
    expect(s.lay).toHaveBeenCalledWith(3, expect.anything())
    expect(s.region).toHaveBeenCalledWith(3, expect.anything(), expect.any(Number), expect.any(AbortSignal))
    expect(s.original).not.toHaveBeenCalled()
    // (the region widened by the caption's extent, and one CSS px of the page round it at the crop's scale (1: 0.75 PDF units):
    // its drawing's antialiased edge, where a descender's last pixel falls)
    const [x0, y0, x1, y1] = s.region.mock.calls[0]![1]
    expect([x0, y0, x1, y1].map((v) => Math.round(v * 100) / 100)).toEqual([59.25, 379.25, 560.75, 700.75])
    expect(c?.kind).toBe('crop')
    expect(c?.el.querySelector('.seg')).not.toBeNull()
    // (named by its label; kept by a button named for keeping it)
    expect(c?.described.getAttribute('role')).toBe('img')
    expect(c?.described.getAttribute('aria-label')).toBe('Figure 1')
    expect(c?.el.getAttribute('aria-label') ?? c?.el.querySelector('button')?.getAttribute('aria-label')).toBe(
      'Figure 1: keep on screen',
    )
  })
  it('a right page not laid shows what the pane shows for it: the original’s drawing, never waiting for a translation', async () => {
    const s = stand({ laid: null, region: null, original: seg() })
    const c = await cropContent(
      FIG,
      { side: 'right', max: { width: 800, height: 600 }, sheet: false, signal: new AbortController().signal },
      s.deps,
    )
    expect(s.original).toHaveBeenCalled()
    expect(c).not.toBeNull()
  })
  it('a crop that cannot be drawn shows no preview, and is asked again at the next hover (nothing remembered)', async () => {
    const o = { laid: laid([60, 380, 560, 420]), region: null as HTMLElement | null, original: null }
    const s = stand(o)
    const at = () =>
      cropContent(
        FIG,
        { side: 'right', max: { width: 800, height: 600 }, sheet: false, signal: new AbortController().signal },
        s.deps,
      )
    expect(await at()).toBeNull()
    // (its drawing to be had now: the next hover's crop shows; the laid page never handed to the original's drawing)
    o.region = seg()
    expect((await at())?.kind).toBe('crop')
    expect(s.region).toHaveBeenCalledTimes(2)
    expect(s.original).not.toHaveBeenCalled()
    const t = stand({ laid: null, region: null, original: null })
    expect(
      await cropContent(
        FIG,
        { side: 'left', max: { width: 800, height: 600 }, sheet: false, signal: new AbortController().signal },
        t.deps,
      ),
    ).toBeNull()
  })
  it('a kept crop zooms by itself: its opening scale, its size at any scale, and its region drawn again at a scale (the same boxes)', async () => {
    const s = stand({ laid: laid([60, 380, 560, 420]), region: null, original: null })
    s.region.mockImplementation(async () => seg())
    const c = await cropContent(
      FIG,
      { side: 'right', max: { width: 800, height: 600 }, sheet: false, signal: new AbortController().signal },
      s.deps,
    )
    const z = c?.zoom
    expect(z?.scale).toBe(1)
    expect(z?.segs).toBe(1)
    // (the region and its pixel round it, 501.5 x 321.5 PDF units, at 4/3 CSS px a unit)
    expect(z?.extent.width).toBeCloseTo((501.5 * 4) / 3, 6)
    expect(z?.size(2)).toEqual({ width: Math.ceil((501.5 * 8) / 3), height: Math.ceil((321.5 * 8) / 3) })
    const el = await z!.draw(2, new AbortController().signal)
    expect(s.region).toHaveBeenLastCalledWith(3, s.region.mock.calls[0]![1], 2, expect.any(AbortSignal))
    expect(el?.classList.contains('axt-pv-crop')).toBe(true)
    expect(el?.getAttribute('role')).toBe('img')
    expect(el?.getAttribute('aria-label')).toBe('Figure 1')
    expect(el?.querySelector<HTMLElement>('.axt-pv-seg')?.style.width).toBe(`${Math.ceil((501.5 * 8) / 3)}px`)
    // (a drawing that cannot be had at that scale: null, the panel keeps what it shows)
    s.region.mockImplementation(async () => null)
    expect(await z!.draw(2.5, new AbortController().signal)).toBeNull()
  })
  it('a section’s window joined over a break: its two parts set apart by the white at the seam, less the pixel each holds round it and what the part before gained in being rounded up, in its image’s size too', async () => {
    const p10 = para10(true)
    const parts = partsOf(p10, [p10])
    const s = stand({ laid: null, region: null, original: null })
    s.original.mockImplementation(async () => seg())
    const c = await cropContent(
      RUNS,
      { side: 'left', max: { width: 800, height: 600 }, sheet: false, signal: new AbortController().signal },
      { ...s.deps, part: async (n: number) => parts.get(n) ?? null },
    )
    const segs = [...(c?.el.querySelectorAll<HTMLElement>('.axt-pv-seg') ?? [])]
    expect(segs.length).toBe(2)
    // (each part padded by one CSS px of the page (0.75 PDF units at scale 1): the seam's 2.67 less 1.5, 1.17, is 1.56 px; the
    // part before, 43.58 units, 58.11 px, drawn in 59: 0.67 px between them)
    expect(s.original.mock.calls.map(([n, b]) => [n, ...(b as number[]).map(r2)])).toEqual([
      [3, 71.25, 97.17, 540.75, 140.75],
      [4, 71.25, 599.25, 540.75, 728],
    ])
    const gap = (1.17 * 4) / 3 - (59 - (43.58 * 4) / 3)
    expect(segs[0]!.style.marginTop).toBe('')
    expect(Number.parseFloat(segs[1]!.style.marginTop)).toBeCloseTo(gap, 3)
    const z = c?.zoom
    expect(z?.segs).toBe(2)
    expect(z?.size(1).height).toBeCloseTo(59 + Math.ceil((128.75 * 4) / 3) + gap, 3)
    expect(z?.extent.height).toBeCloseTo(((43.58 + 128.75 + 1.17) * 4) / 3, 6)
  })
  it('the sheet’s crop does not zoom', async () => {
    const s = stand({ laid: null, region: null, original: seg() })
    const c = await cropContent(
      FIG,
      { side: 'left', max: { width: 800, height: 600 }, sheet: true, signal: new AbortController().signal },
      s.deps,
    )
    expect(c?.zoom).toBeUndefined()
  })
})
