// A crop's region on each pane (preview/crop.ts regionOf; link previews' §3.2, L12): the target's box on A on the left and on a
// right page not laid; on a laid right page, that box widened by the extent of every member laid there whose lines on A stand
// inside it (a float's translated caption, longer than the original's); a section's window runs on to the next page and fades
// at its foot (the one fade); a figure, a table, a display never fade. And the content made of it (contentOf over stand-ins):
// a far right page warmed (laid and drawn off the view) before it is cut; a crop that cannot be drawn shows no preview.
import type { Part, Placed, Target } from '@readarxiv/format'
import { describe, expect, it, vi } from 'vitest'
import type { Page } from '../../src/compose/page.ts'
import { cropContent, regionOf } from '../../src/preview/crop.ts'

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
    const r = regionOf(FIG, 'right', laid([60, 380, 560, 420]), part)
    expect(r.box).toEqual([60, 380, 560, 700])
    expect(r.fade).toBe(false)
  })
  it('a caption whose last line has no descender on A (the stated box ink-tight at its baseline) still widens it by its translation', () => {
    // (the float's box ends at the caption's last baseline, 400; its line's fonts box reaches 398 under it: the line stands in
    // the box by its ink across and its baseline, and its translation, whose descenders reach 396, widens the box down to them)
    const tight: Target = ['"figure.1"', 'float', 3, 4, [72, 400, 540, 700]]
    const cap = placed(4, [line(410, 100, 500), line(400, 100, 300)])
    const p: Part = { ...part, flows: [[cap, para]] }
    const r = regionOf(tight, 'right', laid([100, 396, 500, 420]), p)
    expect(r.box[1]).toBe(396)
  })
  it('a page not laid crops the target’s box alone, and so does the left', () => {
    expect(regionOf(FIG, 'right', null, part).box).toEqual(FIG[4])
    expect(regionOf(FIG, 'left', laid([60, 380, 560, 420]), part).box).toEqual(FIG[4])
  })
  it('a section runs on to the next page and fades', () => {
    const r = regionOf(SEC, 'left', null, null)
    expect(r.next).toEqual([4, [72, 700, 300, 740]])
    expect(r.fade).toBe(true)
  })
  it('a display never fades', () => {
    expect(regionOf(EQ, 'right', null, null).fade).toBe(false)
  })
})

describe('cropContent', () => {
  const words = {
    keep: (l: string) => `${l}: keep on screen`,
    close: (l: string) => `Close ${l}`,
    reset: 'Reset size',
    go: 'Go to',
    search: 'S',
    read: 'R',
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
