// A crop's region (preview/crop.ts regionOf; link previews' §3.2, L12): the target's box on A where the crop is drawn as the
// original; drawn from the laid pages, that box widened by the extent of every member laid there whose lines on A stand
// inside it (a float's translated caption, longer than the original's); a section's window runs on to the next page and fades
// at its foot (the one fade); a figure, a table, a display never fade. A section's window joined over a break (docs/PDF-READER.md
// §20.7, the seam): each part holds its lines whole as the pane draws them, and the two parts stand as their lines would in one
// column. And the content made of it (contentOf over stand-ins): a far right page warmed (laid and drawn off the view) before
// it is cut; a crop that cannot be drawn shows no preview; the right's in one language (every page laid, or the original whole).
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
    const r = regionOf(FIG, only(3, laid([60, 380, 560, 420]), part))
    expect(r.box).toEqual([60, 380, 560, 700])
    expect(r.fade).toBe(false)
  })
  it('a caption whose last line has no descender on A (the stated box ink-tight at its baseline) still widens it by its translation', () => {
    // (the float's box ends at the caption's last baseline, 400; its line's fonts box reaches 398 under it: the line stands in
    // the box by its ink across and its baseline, and its translation, whose descenders reach 396, widens the box down to them)
    const tight: Target = ['"figure.1"', 'float', 3, 4, [72, 400, 540, 700]]
    const cap = placed(4, [line(410, 100, 500), line(400, 100, 300)])
    const p: Part = { ...part, flows: [[cap, para]] }
    const r = regionOf(tight, only(3, laid([100, 396, 500, 420]), p))
    expect(r.box[1]).toBe(396)
  })
  it('a page not laid crops the target’s box alone', () => {
    expect(regionOf(FIG, only(3, null, part)).box).toEqual(FIG[4])
  })
  it('a section runs on to the next page and fades', () => {
    const r = regionOf(SEC, only(3, null, null))
    expect(r.next).toEqual([4, [72, 700, 300, 740]])
    expect(r.fade).toBe(true)
  })
  it('a display never fades', () => {
    expect(regionOf(EQ, only(3, null, null)).fade).toBe(false)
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
/** page n with member `ord` laid in these lines, each [baseline, x0, x1, its extent], the member's extent their union */
const laidLines = (
  n: number,
  ord: number,
  lines: [number, number, number, [number, number, number, number]][],
): Page => {
  const ext = lines.map(([, , , e]) => e)
  return {
    page: n,
    wait: { rows: [], faces: [] },
    links: [],
    members: [
      {
        ord,
        page: n,
        state: 'laid',
        off: 1,
        lines: lines.map(([y, x0, x1]) => [y, x0, x1, []]),
        lit: { left: [], right: [], own: [] },
        extent: [
          Math.min(...ext.map((e) => e[0])),
          Math.min(...ext.map((e) => e[1])),
          Math.max(...ext.map((e) => e[2])),
          Math.max(...ext.map((e) => e[3])),
        ],
        lineExtents: ext,
      },
    ],
  }
}
const at =
  (parts: Map<number, Part>, laid: Map<number, Page> = new Map()) =>
  (q: number) => ({ laid: laid.get(q) ?? null, part: parts.get(q) ?? null })
const r2 = (v: number) => Math.round(v * 100) / 100

describe('regionOf: a section’s window joined over a break', () => {
  it('the left: the part before holds its last line down to its depth, and the two stand one pitch apart (the member going on: its lead)', () => {
    const p10 = para10(true)
    const r = regionOf(RUNS, at(partsOf(p10, [p10])))
    // (its last line's descenders, under TeX's foot, are the part's)
    expect(r.box).toEqual([72, 97.92, 540, 140])
    expect(r.next).toEqual([4, [72, 600, 540, 727.25]])
    // (in one column 720 stands 12 under 100: 2.08 of it is the part before's, 7.25 the part after's, 2.67 between)
    expect(r2(r.seam ?? 0)).toBe(2.67)
  })
  it('a new paragraph after the break: the paragraph’s own separation (its room’s sep), not its lines’ pitch', () => {
    const p10 = para10(false, { below: 0, sep: 16.39 })
    const p11 = member(11, [ln(4, 72, 530, 720, 7.25, 2.08), ln(4, 72, 530, 708, 7.25, 2.08)])
    const r = regionOf(RUNS, at(partsOf(p10, [p11])))
    expect(r2(r.seam ?? 0)).toBe(r2(16.39 - 2.08 - 7.25))
    // (no separation stated: its lines' own pitch)
    const q = regionOf(RUNS, at(partsOf(para10(false), [p11])))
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
    const r = regionOf(RUNS, at(partsOf(p10, [p10]), laid))
    expect(r.box).toEqual([71, 96.5, 545, 141.2])
    expect(r.next).toEqual([4, [72, 600, 541, 729.4]])
    // (12 less the 3.5 the part before holds under its baseline and the 9.4 the part after holds over its own: nothing between,
    // never less)
    expect(r.seam).toBe(0)
  })
  it('the right: a member that runs past the part after’s foot lifts its head to what its first line draws there, and widens nothing else', () => {
    const p10 = para10(false)
    const p11 = member(11, [ln(4, 72, 530, 720, 7.25, 2.08), ln(4, 72, 530, 590, 7.25, 2.08)])
    const m11 = laidLines(4, 11, [
      [720, 72, 541, [72, 716, 541, 729.4]],
      [590, 70, 560, [70, 570, 560, 600]],
    ])
    const r = regionOf(RUNS, at(partsOf(p10, [p11]), new Map([[4, m11]])))
    expect(r.next).toEqual([4, [72, 600, 540, 729.4]])
  })
  it('the right, a paragraph going on in the next column of its page: the part after’s head is its first line’s there, never the member’s one box, whose top is its lines in the column before (two reviewers on #718)', () => {
    // (a heading in the left column, its paragraph to the column's foot and on in the right column under a tall float TeX set at
    // its top: the paragraph's lines in the left column stand higher than its first in the right)
    const COL: Target = ['"section.4"', 'heading', 4, 9, [72, 100, 300, 348], 4, [312, 140, 540, 267.25]]
    const lc = (y: number) => [4, 0, 72, 300, y, y + 7.25, y - 2.08, 72, 300, 0, 10] as Placed['lines'][number]
    const rc = (y: number) => [4, 1, 312, 540, y, y + 7.25, y - 2.08, 312, 540, 0, 10] as Placed['lines'][number]
    const h = {
      ...member(9, [[4, 0, 72, 200, 340, 348, 337.5, 72, 300, 0, 12] as Placed['lines'][number]]),
      kind: 'heading' as const,
    }
    const p = member(10, [lc(320), lc(308), lc(100), rc(260), rc(248)])
    const parts = new Map<number, Part>([[4, { format: 1, page: 4, paper: { faces: { fonts: [] } }, flows: [[h, p]] }]])
    // (its laid lines in both columns, each its own extent; the member's one box from 97 to 329)
    const m10 = laidLines(4, 10, [
      [320, 72, 300, [72, 317, 300, 329]],
      [308, 72, 300, [72, 305, 300, 317]],
      [100, 72, 300, [72, 97, 300, 109]],
      [260, 312, 540, [312, 257, 540, 270]],
      [248, 312, 540, [312, 245, 540, 258]],
    ])
    const r = regionOf(COL, at(parts, new Map([[4, m10]])))
    expect(r.next).toEqual([4, [312, 140, 540, 270]])
    expect(r.box[1]).toBe(97)
  })
  it('the right, the member going on: its own pitch as its translation is laid (the typesetter’s lead over its slots), not its lead on A (a reviewer on #718)', () => {
    const p10 = para10(true)
    // (laid at 14.2 a line, wider than A's 12: two lines on page 3, the last on TeX's foot, two on page 4 from its first slot)
    const m3 = laidLines(3, 10, [
      [114.2, 72, 530, [72, 111.4, 530, 124]],
      [100, 72, 530, [72, 97.2, 530, 109.8]],
    ])
    const m4 = laidLines(4, 10, [
      [720, 72, 530, [72, 717.2, 530, 729.8]],
      [705.8, 72, 530, [72, 703, 530, 715.6]],
    ])
    const r = regionOf(
      RUNS,
      at(
        partsOf(p10, [p10]),
        new Map([
          [3, m3],
          [4, m4],
        ]),
      ),
    )
    // (14.2 less the 2.8 under the last baseline and the 9.8 over the first: 1.6 between)
    expect(r2(r.seam ?? 0)).toBe(1.6)
  })
  it('the right, the member going on, its translation shorter: the last slot of A it left empty at the foot is no blank line at the seam, the part ending at its last drawn line’s foot (the lead on #718, section 3.2’s card)', () => {
    const p10 = para10(true)
    // (A sets two lines on page 3 (112, 100); its translation one there, at 112, and goes on on page 4 at 14.2 a line)
    const m3 = laidLines(3, 10, [[112, 72, 530, [72, 109.4, 530, 121.6]]])
    const m4 = laidLines(4, 10, [
      [720, 72, 530, [72, 717.2, 530, 729.8]],
      [705.8, 72, 530, [72, 703, 530, 715.6]],
    ])
    const r = regionOf(
      RUNS,
      at(
        partsOf(p10, [p10]),
        new Map([
          [3, m3],
          [4, m4],
        ]),
      ),
    )
    expect(r.box[1]).toBe(109.4)
    // (14.2 less the 2.6 under 112 and the 9.8 over 720)
    expect(r2(r.seam ?? 0)).toBe(1.8)
    // (on the left the slot is A's line, drawn: the part keeps it)
    expect(regionOf(RUNS, at(partsOf(p10, [p10]))).box[1]).toBe(97.92)
  })
  it('a crop that joins nothing has no seam, and its box is the target’s on the left', () => {
    const r = regionOf(FIG, only(3, null, part))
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
    /** the composer's generation (a target or the toggles changed: another) */
    const gen = { now: 1 }
    /** the pages committed now (the stand-in's lay answers `laid`: committed where it answers a page) */
    let laidNow = (_n: number): Page | null => o.laid
    return {
      lay,
      region,
      original,
      gen,
      committed: (f: (n: number) => Page | null) => {
        laidNow = f
      },
      deps: {
        scale: () => 1,
        composer: () => ({
          lay,
          region,
          generation: () => gen.now,
          laid: (n: number) => laidNow(n),
          muted: () => false,
        }),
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
  // ---------------------------------------------------------------- one language a card (docs/PDF-READER.md §20.7)
  /** a section's window over pages 3 and 4 on the right, each page laid where `laid` holds it: the pages drawn by the composer
   *  (`region`) and those drawn as arXiv's (`original`), at the crop and at a kept panel's redraw */
  const overTwo = async (laid: Map<number, Page>) => {
    const p10 = para10(true)
    const parts = partsOf(p10, [p10])
    const s = stand({ laid: null, region: null, original: null })
    s.lay.mockImplementation(async (n: number) => laid.get(n) ?? null)
    s.committed((n) => laid.get(n) ?? null)
    s.region.mockImplementation(async () => seg())
    s.original.mockImplementation(async () => seg())
    const c = await cropContent(
      RUNS,
      { side: 'right', max: { width: 800, height: 600 }, sheet: false, signal: new AbortController().signal },
      { ...s.deps, part: async (n: number) => parts.get(n) ?? null },
    )
    const drawn = () => ({
      region: s.region.mock.calls.map(([n]) => n),
      original: s.original.mock.calls.map(([n]) => n),
    })
    return { s, c, drawn }
  }
  const both = () =>
    new Map([
      [3, laidOn(3, [[10, [72, 96.5, 545, 121]]])],
      [4, laidOn(4, [[10, [72, 704, 541, 729.4]]])],
    ])
  it('the right, every page the target stands on laid: every part cut from the laid pages, none from the original', async () => {
    const { c, drawn } = await overTwo(both())
    expect(c?.kind).toBe('crop')
    expect(drawn()).toEqual({ region: [3, 4], original: [] })
  })
  it('the right, one of its two pages lays none (its translation not arrived): every part is the original’s, none laid, its region the left’s (never a mix)', async () => {
    const laid = both()
    laid.delete(4)
    const { c, drawn } = await overTwo(laid)
    expect(c?.kind).toBe('crop')
    expect(drawn()).toEqual({ region: [], original: [3, 4] })
    // (the boxes the left cuts: page 3's laid extents read nowhere)
    const p10 = para10(true)
    const parts = partsOf(p10, [p10])
    const l = stand({ laid: null, region: null, original: null })
    l.original.mockImplementation(async () => seg())
    await cropContent(
      RUNS,
      { side: 'left', max: { width: 800, height: 600 }, sheet: false, signal: new AbortController().signal },
      { ...l.deps, part: async (n: number) => parts.get(n) ?? null },
    )
    const boxes = (calls: unknown[][]) => calls.map(([n, b]) => [n, ...(b as number[]).map(r2)])
    const { s } = await overTwo(laid)
    expect(boxes(s.original.mock.calls)).toEqual(boxes(l.original.mock.calls))
  })
  it('the right, a target on one page not laid: the original', async () => {
    const s = stand({ laid: null, region: seg(), original: seg() })
    const c = await cropContent(
      FIG,
      { side: 'right', max: { width: 800, height: 600 }, sheet: false, signal: new AbortController().signal },
      s.deps,
    )
    expect(c?.kind).toBe('crop')
    expect(s.region).not.toHaveBeenCalled()
    expect(s.original).toHaveBeenCalledTimes(1)
  })
  it('a crop drawn as the original is drawn again as the original at a kept panel’s zoom, though its pages are laid since; one drawn from the laid pages, from them (never swapped while open)', async () => {
    const laid = both()
    laid.delete(4)
    const { s, c, drawn } = await overTwo(laid)
    // (page 4's translation arrived and laid meanwhile)
    laid.set(4, both().get(4)!)
    await c!.zoom!.draw(2, new AbortController().signal)
    expect(drawn()).toEqual({ region: [], original: [3, 4, 3, 4] })
    expect(s.lay).toHaveBeenCalledTimes(2)
    const t = await overTwo(both())
    await t.c!.zoom!.draw(2, new AbortController().signal)
    expect(t.drawn()).toEqual({ region: [3, 4, 3, 4], original: [] })
  })
  it('a kept crop drawn from the laid pages, its page let go since (laid again for a row stated otherwise, the keep’s bound): at a zoom its pages are laid again before their drawing is read (a reviewer on #723)', async () => {
    const { s, c } = await overTwo(both())
    // (the composer's region: a drawing only of a page committed now; its lay commits it again)
    const held = new Set([3, 4])
    s.lay.mockImplementation(async (n: number) => {
      held.add(n)
      return both().get(n) ?? null
    })
    s.region.mockImplementation(async (n: number) => (held.has(n) ? seg() : null))
    held.clear()
    expect(await c!.zoom!.draw(2, new AbortController().signal)).not.toBeNull()
  })
  it('a kept crop drawn from the laid pages of one generation is never drawn from another’s (another target, the toggles): it keeps what it shows (a reviewer on #723)', async () => {
    const { s, c } = await overTwo(both())
    const read = s.region.mock.calls.length
    s.gen.now = 2
    expect(await c!.zoom!.draw(2, new AbortController().signal)).toBeNull()
    expect(s.region.mock.calls.length).toBe(read)
  })
  it('the right, one page laying none while another still waits for its faces: the original whole at once, never waiting for that page; its lay goes on until the card goes (a reviewer on #723)', async () => {
    const p10 = para10(true)
    const parts = partsOf(p10, [p10])
    const s = stand({ laid: null, region: null, original: null })
    s.original.mockImplementation(async () => seg())
    let waited: AbortSignal | null = null
    s.lay.mockImplementation(async (n: number, signal: AbortSignal) => {
      if (n === 4) return null
      waited = signal
      // (page 3's faces held: answered only once its asker is gone)
      await new Promise((go) => signal.addEventListener('abort', go, { once: true }))
      return null
    })
    const c = await Promise.race([
      cropContent(
        RUNS,
        { side: 'right', max: { width: 800, height: 600 }, sheet: false, signal: new AbortController().signal },
        { ...s.deps, part: async (n: number) => parts.get(n) ?? null },
      ),
      new Promise<'waited'>((go) => setTimeout(() => go('waited'), 200)),
    ])
    expect(c === 'waited' ? c : c?.kind).toBe('crop')
    expect(s.original.mock.calls.map(([n]) => n)).toEqual([3, 4])
    expect((waited as AbortSignal | null)?.aborted).toBe(false)
    ;(c as { dispose?: () => void }).dispose?.()
    expect((waited as AbortSignal | null)?.aborted).toBe(true)
  })
  it('the right, a page not committed when the card is asked: at the moment it shows, the translation where every page is laid and drawn by then, else the original whole, its lay going on (the lead’s amended rule, 2026-11-30)', async () => {
    const p10 = para10(true)
    const parts = partsOf(p10, [p10])
    const at = async (lateMs: number | null) => {
      const s = stand({ laid: null, region: null, original: null })
      const marked = (c: string) => {
        const el = seg()
        el.dataset.from = c
        return el
      }
      s.region.mockImplementation(async () => marked('laid'))
      s.original.mockImplementation(async () => marked('original'))
      let signal: AbortSignal | null = null
      s.lay.mockImplementation(async (n: number, sg: AbortSignal) => {
        if (n === 4) {
          signal = sg
          if (lateMs === null) await new Promise((go) => sg.addEventListener('abort', go, { once: true }))
          else await new Promise((go) => setTimeout(go, lateMs))
        }
        return both().get(n) ?? null
      })
      let shown = () => {}
      const due = new Promise<void>((go) => (shown = go))
      setTimeout(() => shown(), 60)
      const c = await cropContent(
        RUNS,
        { side: 'right', max: { width: 800, height: 600 }, sheet: false, signal: new AbortController().signal, due },
        { ...s.deps, part: async (n: number) => parts.get(n) ?? null },
      )
      const from = [...(c?.el.querySelectorAll<HTMLElement>('.axt-pv-seg') ?? [])].map((x) => x.dataset.from)
      const kind = from.every((f) => f === 'laid')
        ? 'translated'
        : from.every((f) => f === 'original')
          ? 'original'
          : 'mix'
      const going = !(signal as AbortSignal | null)?.aborted
      c?.dispose?.()
      return { kind, region: s.region.mock.calls.length, going, gone: (signal as AbortSignal | null)?.aborted }
    }
    // (laid before the moment: the translation; laid after it, or never: the original whole, the lay going on till the card goes)
    expect(await at(0)).toMatchObject({ kind: 'translated' })
    expect(await at(null)).toEqual({ kind: 'original', region: 0, going: true, gone: true })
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
