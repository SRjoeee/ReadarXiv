// A figure's texts as its printed lines tell them (src/locate/figure-lines.ts, PDF-READER §18.26): F0's lines, a line of code,
// and the relation reading of a crowded text's ink (the owner's reformulation of 2026-11-10 of the no-touch rule).
import { describe, expect, it } from 'vitest'
import type { DocGlyph } from '../src/doc.ts'
import { copyRunsOf, type FigureText, figureLinesOf, setApart, textOf } from '../src/locate/figure-lines.ts'
import type { TodayFigures, TodayMet, TodayShape } from '../src/locate/figure-text.ts'
import type { TodayPage } from '../src/locate/ledger.ts'
import { pageGlyphsOf } from './helpers/doc.ts'

type Glyph = {
  u: string
  font: string
  size: number
  x0: number
  x1: number
  y: number
  top: number
  bottom: number
  ix0: number
  ix1: number
  form: boolean
  fid: number
  blank: boolean
}
/** a line's glyphs from x at size 10 on baseline y, each its own advance (a proportional face: 5 to 7 pt; one of one pitch: 6;
 *  a space 3, a word's, or `space` where a justified line stretches it) */
function glyphsOf(text: string, x: number, y: number, font: string, size = 10, space = 3, gaps = false): Glyph[] {
  const out: Glyph[] = []
  for (const u of text) {
    const w = ((u === ' ' ? space : font.includes('Mono') ? 6 : 5 + (u.codePointAt(0)! % 3)) * size) / 10
    if (gaps && u === ' ') {
      x += w
      continue
    }
    out.push({
      u,
      font,
      size,
      x0: x,
      x1: x + w,
      y,
      top: y + 0.7 * size,
      bottom: y - 0.2 * size,
      ix0: x,
      ix1: x + w,
      form: true,
      fid: 1,
      blank: u === ' ',
    })
    x += w
  }
  return out
}
/** a page of glyph lines, each line's runs (its glyphs' ranges) figure units by k; `boxes` [x0, y0, x1, y1] each */
function pageOf(
  parts: {
    text: string
    font: string
    run?: boolean
    x?: number
    size?: number
    dy?: number
    space?: number
    gaps?: boolean
  }[][],
  boxes: number[][] = [],
) {
  const glyphs: Glyph[] = []
  const units: TodayFigures['units'] = []
  const map = new Map<number, number>()
  parts.forEach((line, li) => {
    let x = 72
    const y = 700 - 14 * li
    for (const p of line) {
      const gs = glyphsOf(p.text, p.x ?? x, y + (p.dy ?? 0), p.font, p.size, p.space, p.gaps)
      const k = units.length
      if (p.run !== false) {
        units.push({
          k,
          text: p.text.trim(),
          why: null,
          x: gs[0]!.x0,
          y: y + (p.dy ?? 0),
          length: gs.at(-1)!.x1 - gs[0]!.x0,
          anchor: 'start',
          before: 20,
          after: 20,
          under: null,
        })
        gs.forEach((g, j) => {
          if (!g.blank) map.set(glyphs.length + j, k)
        })
      }
      glyphs.push(...gs)
      x = gs.at(-1)!.x1
    }
  })
  const page = { glyphs, boxes: boxes.flat(), paths: boxes.map(() => 0) } as unknown as TodayPage
  const fig: TodayFigures = { units, glyphs: [map], turned: [new Map()], met: new Map() }
  return { page, fig, glyphs }
}
const MONO = new Set(['LMMono10-Regular'])
/** a text's words in its order */
const said = (t: FigureText, page: TodayPage) =>
  t.order.map((o) => (o.t === 'text' ? textOf(o.glyphs, page.glyphs as never) : o.t)).join('')
const rect = (x0: number, y0: number, x1: number, y1: number, o: Partial<TodayShape> = {}): TodayShape => ({
  segs: [x0, y0, x1, y0, x1, y0, x1, y1, x1, y1, x0, y1, x0, y1, x0, y0],
  stroke: true,
  fill: false,
  hw: 0.2,
  ...o,
})
const boxMet = (b: number, shape: TodayShape): TodayMet => {
  const s = shape.segs as number[]
  const xs = s.filter((_, i) => i % 2 === 0),
    ys = s.filter((_, i) => i % 2 === 1)
  return { b, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], shape, kind: 0 }
}

describe('figure-lines: F0, a figure’s line of words and a run of one pitch', () => {
  it('makes "Project Page:" and its address one figure text, the address a code element, the icon before it none of it (2611.03178v1)', () => {
    const { page, fig } = pageOf([
      [
        { text: '\u{f0ac}', font: 'FontAwesome', run: false },
        { text: ' Project Page: ', font: 'LMSans10-Bold' },
        { text: 'coworkos-ai.github.io', font: 'LMMono10-Regular' },
      ],
    ])
    const [t, ...rest] = figureLinesOf([page], fig, () => false, MONO)
    expect(rest).toEqual([])
    expect(t!.ks).toEqual([0, 1])
    expect(t!.why).toBeNull()
    expect(t!.order.map((o) => o.t)).toEqual(['text', 'el'])
    expect(t!.els.map((e) => e.kind)).toEqual(['code'])
    // (the icon, a glyph no run holds before the line's first run, is neither its text nor claimed)
    expect(t!.claimed).toEqual([])
    expect((t!.order[0] as { glyphs: number[] }).glyphs[0]).toBeGreaterThan(0)
  })
  it('keeps a line whose every word stands between glyphs of one pitch whole, as code (2411.13093v4 p19)', () => {
    const { page, fig } = pageOf([
      [
        { text: '"ASR": "The number of the ', font: 'LMMono10-Regular' },
        { text: 'attractions', font: 'Georgia' },
        { text: '.",', font: 'LMMono10-Regular' },
      ],
    ])
    const [t] = figureLinesOf([page], fig, () => false, MONO)
    expect(t!.why).toBe('code')
    expect(t!.els).toEqual([])
    expect(t!.ks).toEqual([0, 1, 2])
  })
  it('keeps a bracket abutting the line’s first run its text, and makes no element of a mark of one pitch alone (2610.22197v1, 2608.06701v1)', () => {
    // ("(lin2; feed only)": the bracket no run holds, set against "lin2": the text's, never an icon's; "behavior." its period in
    // the face of one pitch: no element of it)
    const { page, fig } = pageOf([
      [
        { text: '(', font: 'DejaVuSans', run: false },
        { text: 'lin2', font: 'LMMono10-Regular' },
        { text: '; feed only)', font: 'DejaVuSans' },
      ],
      [
        { text: 'consistent with behavior', font: 'DejaVuSans' },
        { text: '.', font: 'LMMono10-Regular', run: false },
      ],
    ])
    const texts = figureLinesOf([page], fig, () => false, MONO)
    expect(texts).toHaveLength(1)
    const [t] = texts
    expect(t!.order.map((o) => o.t)).toEqual(['text', 'el', 'text'])
    expect(t!.claimed).toEqual([0])
  })
  it('reads a line’s runs one text where Rule 1 keeps nothing (no faces of one pitch given), its words set one after another (§18.131)', () => {
    const { page, fig } = pageOf([
      [
        { text: 'Action: Write ', font: 'LMSans10-Bold' },
        { text: '/tmp/f.py', font: 'LMMono10-Regular' },
      ],
    ])
    const texts = figureLinesOf([page], fig, () => false, null)
    expect(texts).toMatchObject([{ ks: [0, 1], els: [], why: null }])
    expect(said(texts[0]!, page)).toBe('Action: Write /tmp/f.py')
  })
  it('joins a chip to the words beside it across its ground, two boxed labels never', () => {
    // (a chip's fill holds its text with room round it: the gap from the word before to its text past the run gap, to its fill
    // within it; two labels each on a box of its own stay two)
    // ("I audited" ends at 123, "final.py" 130-178 on its fill 126-182, " which is" from 185: 7 pt to the text either side, a
    // word space to the fill)
    const chip = [126, 696, 182, 709]
    const { page, fig } = pageOf(
      [
        [
          { text: 'I audited', font: 'SFNS' },
          { text: 'final.py', font: 'LMMono10-Regular', x: 130 },
          { text: ' which is', font: 'SFNS', x: 182 },
        ],
      ],
      [chip],
    )
    const [t] = figureLinesOf([page], fig, () => false, MONO)
    expect(t!.ks).toEqual([0, 1, 2])
    expect(t!.order.map((o) => o.t)).toEqual(['text', 'el', 'text'])
    const two = pageOf(
      [
        [
          { text: 'MCP', font: 'SFNS' },
          { text: 'mcp.py', font: 'LMMono10-Regular', x: 120 },
        ],
      ],
      [
        [70, 696, 92, 709],
        [116, 696, 158, 709],
      ],
    )
    expect(figureLinesOf([two.page], two.fig, () => false, MONO)).toEqual([])
    // (a label on a badge of its own beside a title (2610.19159v1's "Step 284" by "Agent Action: Write"): no chip, no bridge; the
    // title and its path one text, the badge's label its own)
    const badge = pageOf(
      [
        [
          { text: 'Step 284', font: 'SFNS' },
          { text: 'Action: Write ', font: 'SFNS', x: 132 },
          { text: 'a.py', font: 'LMMono10-Regular' },
        ],
      ],
      [[70, 696, 128, 709]],
    )
    const [b] = figureLinesOf([badge.page], badge.fig, () => false, MONO)
    expect(b!.ks).toEqual([1, 2])
    // (the same row on a band the whole line stands on, its badge on it (2610.19159v1 p53): the band holds the badge's label as
    // well as the path, no chip's fill; the label 7 pt from the title stays its own)
    const band = pageOf(
      [
        [
          { text: 'Step 284', font: 'SFNS' },
          { text: 'Agent Action: Write ', font: 'SFNS', x: 129 },
          { text: 'a.py', font: 'LMMono10-Regular' },
        ],
      ],
      [
        [70, 696, 400, 709],
        [70, 696, 124, 709],
      ],
    )
    const banded = figureLinesOf([band.page], band.fig, () => false, MONO)
    expect(banded.map((t) => t.ks)).toEqual([[1, 2]])
  })
  it('joins runs in no face of one pitch where each begins at the one before’s end, a bold label and its colon (§18.131); no doubled copy (f0e)', () => {
    // (2608.06701v1 p1's "Thought" and ": The user…" abut: one sentence. 2610.21924v1's doubled "PARAMETER", each glyph twice, 0.4 pt
    // apart, is no text after another)
    const label = pageOf([
      [
        { text: 'Thought', font: 'Arial-BoldMT' },
        { text: ': The user wants to implement the', font: 'ArialMT' },
      ],
    ])
    const texts = figureLinesOf([label.page], label.fig, () => false, MONO)
    expect(texts).toMatchObject([{ ks: [0, 1], els: [], why: null }])
    expect(said(texts[0]!, label.page)).toBe('Thought: The user wants to implement the')
    const twice = pageOf([
      [
        { text: 'PARAMETER', font: 'Copperplate' },
        { text: 'PARAMETER', font: 'Copperplate', x: 72.4 },
      ],
    ])
    expect(figureLinesOf([twice.page], twice.fig, () => false, MONO)).toEqual([])
  })
})

describe('figure-lines: the relation reading of a crowded figure text’s ink (the owner’s reformulation of 2026-11-10)', () => {
  const crowd = (fig: TodayFigures, k: number, items: TodayMet[]) => {
    fig.units[k]!.why = 'crowded'
    fig.met.set(k, { items, under: null })
  }
  it('frees a text whose frame holds a stretch of its words: the stretch an element carrying its frame (a citation’s border, 2609.19644v1 p58)', () => {
    const { page, fig } = pageOf([[{ text: 'as shown in Garza et al.', font: 'NimbusRomNo9L' }]])
    // (the frame round "Garza et al.": glyphs 12 to 23)
    const g = page.glyphs as Glyph[]
    const frame = rect(g[12]!.x0 - 0.5, 696, g[23]!.x1 + 0.5, 709)
    crowd(fig, 0, [boxMet(0, frame)])
    const [t] = figureLinesOf([page], fig, () => false, null)
    // (no ink keeps it crowded; a word of it its decoration holds keeps it whole, §18.61)
    expect(t!.why).toBe('decoration')
    expect(t!.els).toEqual([
      { kind: 'cite', glyphs: Array.from({ length: 12 }, (_, i) => 12 + i).filter((i) => !g[i]!.blank), boxes: [0] },
    ])
    expect(t!.order.map((o) => o.t)).toEqual(['text', 'el'])
  })
  it('makes no element of a letter a plot’s marker sits on: a decoration holds whole words, their ink inside it (2610.21085v1 p21)', () => {
    // (a marker over the "j" of "jury": its box holds the letter's ink centre, not its ink, and the stretch is no word; read as one
    // it split the word's show in a Type 3 face and the page's wrap went without its figures, every figure text the original's)
    const { page, fig } = pageOf([[{ text: 'jury', font: 'DejaVuSans' }]])
    const g = page.glyphs as Glyph[]
    const cx = (g[0]!.x0 + g[0]!.x1) / 2
    crowd(fig, 0, [boxMet(0, rect(cx - 1.5, 700, cx + 1.5, 703, { fill: true, stroke: false }))])
    const [t] = figureLinesOf([page], fig, () => false, null)
    // (the marker is ink that is no text: the word laid, no element of its letter (step 2))
    expect([t?.why, t?.els]).toEqual([null, []])
  })
  it('makes no element of a mark a box holds inside a number: a decoration holds a word, a letter or a digit in it (2610.42112v1)', () => {
    const { page, fig } = pageOf([[{ text: '3.61 pp', font: 'DejaVuSans' }]])
    const g = page.glyphs as Glyph[]
    crowd(fig, 0, [boxMet(0, rect(g[1]!.x0 - 0.3, 697, g[1]!.x1 + 0.3, 708))])
    // (the box is ink that is no text: the number laid whole, no element of its mark (step 2))
    expect(figureLinesOf([page], fig, () => false, null).map((t) => [t.why, t.els])).toEqual([[null, []]])
  })
  // (2608.06701v1 p2's node "Any / signal / detected?" in a diamond, its branch label "yes" beside it: inside the diamond's box,
  // outside the diamond)
  const diamond = (cx: number, cy: number, w: number, h: number): TodayShape => ({
    segs: [cx, cy + h, cx + w, cy, cx + w, cy, cx, cy - h, cx, cy - h, cx - w, cy, cx - w, cy, cx, cy + h],
    stroke: true,
    fill: false,
    hw: 0.5,
  })
  const node = () =>
    pageOf([
      [{ text: 'Any', font: 'TimesNewRomanPSMT', x: 90 }],
      [{ text: 'signal', font: 'TimesNewRomanPSMT', x: 82.5 }],
      [
        { text: 'detected?', font: 'TimesNewRomanPSMT', x: 71.5 },
        { text: 'yes', font: 'TimesNewRomanPSMT', x: 140, dy: -7 },
      ],
    ])
  it('makes the lines a closed path holds alone one text: a node’s label, its lines centred, its room the path’s (F3)', () => {
    const { page, fig } = node()
    fig.holds = [{ p: 1, b: 0, ks: [0, 1, 2], shape: diamond(100, 688, 60, 30) }]
    const texts = figureLinesOf([page], fig, () => false, null)
    const t = texts.find((x) => x.ks.includes(0))
    expect(t!.ks).toEqual([0, 1, 2])
    expect(t!.order.map((o) => (o.t === 'br' ? o.end : o.t))).toEqual(['text', 'space', 'text', 'space', 'text'])
    expect(t!.para).toEqual({ justified: false, by: 'container', align: 'c' })
    expect(t!.why).toBeNull()
    expect(t!.container).not.toBeNull()
    expect(texts.some((x) => x.ks.includes(3))).toBe(false)
  })
  it('joins a node’s word broken with no hyphen where the paper writes it whole elsewhere: "test_password|_lookup.py" (2608.06701v1 p9)', () => {
    const gapped = (text: string, x: number) => [{ text, font: 'TimesNewRomanPSMT', gaps: true, x }]
    const end = (elsewhere: boolean) => {
      const { page, fig } = pageOf([
        gapped('test_password', 79.5),
        gapped('_lookup.py', 91),
        [],
        [],
        elsewhere ? gapped('run test_password_lookup.py now', 300) : [],
      ])
      const p = { ...page, glyphs: pageGlyphsOf(page.glyphs as unknown as DocGlyph[]) } as unknown as TodayPage
      fig.holds = [{ p: 1, b: 0, ks: [0, 1], shape: rect(70, 680, 170, 712) }]
      const t = figureLinesOf([p], fig, () => false, null).find((x) => x.ks.includes(0))
      return t?.order.find((o) => o.t === 'br')
    }
    expect(end(true)).toEqual({ t: 'br', end: 'join' })
    expect(end(false)).toEqual({ t: 'br', end: 'space' })
  })
  it('joins a path’s lines as a node’s label alone: centred, in one face, no item among them (its rows, a title, a list apart)', () => {
    const T = 'TimesNewRomanPSMT'
    const holds = (parts: Parameters<typeof pageOf>[0]) => {
      const { page, fig } = pageOf(parts)
      fig.holds = [{ p: 1, b: 0, ks: parts.map((_, k) => k), shape: rect(60, 600, 200, 712) }]
      return figureLinesOf([page], fig, () => false, null).filter((t) => t.ks.length > 1)
    }
    // (rows set flush left over an image, a value over a value: 2610.37668v1's PSNR / LPIPS / FPS)
    expect(holds([[{ text: 'PSNR 17.03 dB', font: T, x: 72 }], [{ text: 'LPIPS 0.481', font: T, x: 72 }]])).toEqual([])
    // (a title over a subtitle in another face, centred: two texts)
    expect(
      holds([
        [{ text: 'Subtask B', font: 'TimesNewRomanPS-BoldMT', x: 100 }],
        [{ text: 'dependent', font: T, x: 100 }],
      ]),
    ).toEqual([])
    // (a list in a node: its items' own)
    expect(holds([[{ text: '- identify', font: T, x: 100 }], [{ text: '- place', font: T, x: 106 }]])).toEqual([])
  })
  it('joins no two lines a path holds on one baseline: two labels side by side (2608.06701v1 p8’s "Prefix Phase", "Full Phase")', () => {
    const { page, fig } = pageOf([
      [
        { text: 'Prefix Phase', font: 'TimesNewRomanPSMT', x: 72 },
        { text: 'Full Phase', font: 'TimesNewRomanPSMT', x: 200 },
      ],
    ])
    fig.holds = [{ p: 1, b: 0, ks: [0, 1], shape: rect(60, 690, 280, 712) }]
    expect(figureLinesOf([page], fig, () => false, null)).toEqual([])
  })
  // (a row's width as glyphsOf sets it at size 10: x where a row of these parts stands centred on cx, its parts `gap` apart)
  const widthOf = (t: string) => [...t].reduce((w, u) => w + (u === ' ' ? 3 : 5 + (u.codePointAt(0)! % 3)), 0)
  const centred = (cx: number, font: string, texts: string[], gap = 0) => {
    let x = cx - (texts.reduce((w, t) => w + widthOf(t), 0) + gap * (texts.length - 1)) / 2
    return texts.map((text) => {
      const part = { text, font, x }
      x += widthOf(text) + gap
      return part
    })
  }
  it('gives a path’s label its inside across as its room beside its lines, its stroke’s half width in (§18.36)', () => {
    // (a centred label of three rows in a frame 60..200 drawn 0.4 wide: its room across is the frame's inside, 60.2..199.8,
    // whatever ink stands past the frame; the room over and under it, the frame's edges about its baseline, as before)
    const T = 'TimesNewRomanPSMT'
    const { page, fig } = pageOf([
      centred(130, T, ['Locate the actual']),
      centred(130, T, ['validate the record']),
      centred(130, T, ['checks']),
    ])
    fig.holds = [{ p: 1, b: 0, ks: [0, 1, 2], shape: rect(60, 660, 200, 712) }]
    const [t] = figureLinesOf([page], fig, () => false, null).filter((x) => x.ks.length > 1)
    expect(t!.container!.side![0]).toBeCloseTo(60.2, 6)
    expect(t!.container!.side![1]).toBeCloseTo(199.8, 6)
    // (a diamond's inside across is where its slanted sides cross each row a third of its size over its baseline, the narrowest
    // of the rows', its stroke's half width in: the top row's, 71..129 at 703.5, less 0.5 a side)
    const node = pageOf([
      [{ text: 'Any', font: 'TimesNewRomanPSMT', x: 90 }],
      [{ text: 'signal', font: 'TimesNewRomanPSMT', x: 82.5 }],
      [{ text: 'detected?', font: 'TimesNewRomanPSMT', x: 71.5 }],
    ])
    node.fig.holds = [{ p: 1, b: 0, ks: [0, 1, 2], shape: diamond(100, 688, 60, 30) }]
    const [u] = figureLinesOf([node.page], node.fig, () => false, null).filter((x) => x.ks.length > 1)
    expect(u!.container!.side![0]).toBeCloseTo(71.5, 6)
    expect(u!.container!.side![1]).toBeCloseTo(128.5, 6)
  })
  it('reads the runs a path holds on one baseline one line: a row its words stand wide apart in, a node’s label still', () => {
    const T = 'TimesNewRomanPSMT'
    const { page, fig } = pageOf([
      centred(130, T, ['Locate the actual']),
      centred(130, T, ['validate', 'record'], 12),
      centred(130, T, ['checks']),
    ])
    fig.holds = [{ p: 1, b: 0, ks: [0, 1, 2, 3], shape: rect(60, 660, 200, 712) }]
    const [t] = figureLinesOf([page], fig, () => false, null).filter((x) => x.ks.length > 1)
    expect(t!.ks).toEqual([0, 1, 2, 3])
    expect(t!.para).toEqual({ justified: false, by: 'container', align: 'c' })
    expect(t!.order.filter((o) => o.t === 'br')).toHaveLength(2)
  })
  it('reads a row whose bold words outnumber its others in the face of its family (2608.06701v1 p2’s "… to inspect the")', () => {
    const R = 'MUFUZY+ArialMT',
      B = 'MUFUZY+Arial-BoldMT'
    const { page, fig } = pageOf([
      centred(130, R, ['Open the relevant']),
      [...centred(130, R, ['to', 'inspect', 'it'], 3)].map((q, i) => (i === 1 ? { ...q, font: B } : q)),
      centred(130, R, ['validation checks']),
    ])
    fig.holds = [{ p: 1, b: 0, ks: [0, 1, 2, 3, 4], shape: rect(60, 660, 200, 712) }]
    const [t] = figureLinesOf([page], fig, () => false, null).filter((x) => x.ks.length > 1)
    expect(t?.ks).toEqual([0, 1, 2, 3, 4])
  })
  it('joins no legend a frame holds: its entries each led by a sample of its own, whatever their lengths (1512.03385v1 p5)', () => {
    // (two entries of one length, their centres one: "plain-18" over "plain-81" (glyphsOf's widths by character), a line sample
    // before each; the frame round them holds them alone, its samples a stroke within one line's band each)
    const T = 'TimesNewRomanPSMT'
    const { page, fig } = pageOf(
      [[{ text: 'plain-18', font: T, x: 100 }], [{ text: 'plain-81', font: T, x: 100 }]],
      [
        [80, 702, 95, 703],
        [80, 688, 95, 689],
      ],
    )
    fig.holds = [{ p: 1, b: 9, ks: [0, 1], shape: rect(75, 680, 160, 712) }]
    expect(figureLinesOf([page], fig, () => false, null).filter((t) => t.ks.length > 1)).toEqual([])
    // (its samples after its entries, or a marker before each past a leader's reach, a frame's side beside both: each row's own ink
    // beside its words is a legend's still, 1512.03385v1 p1 and p5, 2610.21085v1 p31, 2010.11929v2 p7)
    const beside = (boxes: number[][]) => {
      const { page: pg, fig: f } = pageOf(
        [[{ text: 'plain-18', font: T, x: 100 }], [{ text: 'plain-81', font: T, x: 100 }]],
        boxes,
      )
      f.holds = [{ p: 1, b: 9, ks: [0, 1], shape: rect(75, 680, 180, 712) }]
      return figureLinesOf([pg], f, () => false, null).filter((t) => t.ks.length > 1)
    }
    expect(
      beside([
        [150, 702, 170, 703],
        [150, 688, 170, 689],
      ]),
    ).toEqual([])
    expect(
      beside([
        [78, 700, 82, 704],
        [78, 686, 82, 690],
        [90, 680, 90.5, 712],
      ]),
    ).toEqual([])
  })
  it('joins a node’s label its neighbours’ edges lead, and no rows of one length: they show no centring (2609.26457v1 p6)', () => {
    const T = 'TimesNewRomanPSMT'
    const node = (rows: Parameters<typeof pageOf>[0], boxes: number[][], x0: number) => {
      const { page, fig } = pageOf(rows, boxes)
      fig.holds = [{ p: 1, b: 9, ks: rows.map((_, k) => k), shape: rect(x0, 680, 190, 712) }]
      return figureLinesOf([page], fig, () => false, null).filter((t) => t.ks.length > 1)
    }
    // ("patches an error" over "crashed an error", centred, their left edges a point apart; the edges of the nodes beside it end
    // right before each row, outside its path: no legend's samples, the node's label one text)
    const two = [centred(135, T, ['patches an error']), centred(135, T, ['crashed an error'])]
    expect(node(two, [], 88.5)).toHaveLength(1)
    expect(
      node(
        two,
        [
          [70, 699, 87, 700],
          [70, 685, 87, 686],
        ],
        88.5,
      ),
    ).toHaveLength(1)
    // (two rows of one length, their edges one: centred or flush, no fact says which (1512.03385v1 p1's "56-layer" over
    // "20-layer", two curves' labels))
    expect(node([[{ text: '56-layer', font: T, x: 100 }], [{ text: '65-layer', font: T, x: 100 }]], [], 75)).toEqual([])
  })
  it('reads a closed path’s inside by its interior: a glyph inside its box and outside it crowds nothing (2608.06701v1 p2)', () => {
    // (one line in the diamond, "yes" beside it: in the diamond's box, outside the diamond)
    const { page, fig } = pageOf([
      [
        { text: 'detected?', font: 'TimesNewRomanPSMT', x: 71.5 },
        { text: 'yes', font: 'TimesNewRomanPSMT', x: 140, dy: -22 },
      ],
    ])
    fig.units[0]!.why = 'crowded'
    fig.met.set(0, { items: [boxMet(0, diamond(100, 700, 60, 30))], under: null })
    const [t] = figureLinesOf([page], fig, () => false, null).filter((x) => x.ks.includes(0))
    expect(t!.why).toBeNull()
    expect(t!.container).not.toBeNull()
  })
  it('frees a text a closed shape holds whole: its room the shape’s inside, its edges over and under its baseline', () => {
    const { page, fig } = pageOf([[{ text: 'CTJA module', font: 'DejaVuSans' }]])
    const box = rect(66, 694, 140, 712)
    crowd(fig, 0, [boxMet(0, box)])
    const [t] = figureLinesOf([page], fig, () => false, null)
    expect(t!.why).toBeNull()
    expect(t!.container!.over).toBeCloseTo(712 - 0.2 - 700, 6)
    expect(t!.container!.under).toBeCloseTo(700 - (694 + 0.2), 6)
  })
  it('reads a fill drawn word by word as one fill: a highlight under the whole text its room, no word an element (2610.40576v1 p17)', () => {
    const { page, fig } = pageOf([[{ text: 'So row 2, col3 must be 2.', font: 'DejaVuSans' }]])
    const g = page.glyphs as Glyph[]
    // (a piece under each word, abutting its neighbour's in the space between, on one band: the highlight a package sets word
    // by word, a point beyond the text's ends)
    const pieces: TodayShape[] = []
    let from = g[0]!.x0 - 1
    for (let i = 0; i <= g.length; i++)
      if (i === g.length || g[i]!.blank) {
        const to = i === g.length ? g.at(-1)!.x1 + 1 : (g[i]!.x0 + g[i]!.x1) / 2
        pieces.push(rect(from, 697, to, 709, { stroke: false, fill: true, hw: 0 }))
        from = to
      }
    crowd(
      fig,
      0,
      pieces.map((s, i) => boxMet(i, s)),
    )
    const [t] = figureLinesOf([page], fig, () => false, null)
    expect(t!.why).toBeNull()
    expect(t!.els).toEqual([])
    expect(t!.container!.over).toBeCloseTo(709 - 700, 6)
    // (a piece under one word alone, its neighbour's fill a word space away: that word's decoration still)
    const one = pageOf([[{ text: 'see the final.py now', font: 'DejaVuSans' }]])
    const h = one.page.glyphs as Glyph[]
    crowd(one.fig, 0, [boxMet(0, rect(h[8]!.x0 - 1, 697, h[15]!.x1 + 1, 709, { stroke: false, fill: true, hw: 0 }))])
    const [u] = figureLinesOf([one.page], one.fig, () => false, null)
    expect(u!.els.map((e) => e.kind)).toEqual(['cite'])
  })
  it('holds a text whole as the original where a decoration holds a word of it; a decorated number stays a crop in its translation (§18.61)', () => {
    // (the owner's ruling of 2026-11-12: until a decoration can follow its words, a label that holds a decorated word is never
    // translated around it, no half-original line; a decorated stretch with no letter makes none and stays an element)
    const word = pageOf([[{ text: 'Sprinkle the ginger on the fish', font: 'ArialMT' }]])
    const g = word.page.glyphs as Glyph[]
    const tone = (G: Glyph[], a: number, b: number): TodayMet => ({
      ...boxMet(0, rect(G[a]!.x0 - 0.5, 697, G[b]!.x1 + 0.5, 709, { stroke: false, fill: true, hw: 0 })),
      ground: true,
    })
    word.fig.met.set(0, { items: [tone(g, 13, 18)], under: null })
    const [t] = figureLinesOf([word.page], word.fig, () => false, null)
    expect([t!.why, t!.els.map((e) => e.kind)]).toEqual(['decoration', ['cite']])
    const number = pageOf([[{ text: 'Step 12 of the recipe', font: 'ArialMT' }]])
    const h = number.page.glyphs as Glyph[]
    number.fig.met.set(0, { items: [tone(h, 5, 6)], under: null })
    const [u] = figureLinesOf([number.page], number.fig, () => false, null)
    expect([u!.why, u!.els.map((e) => e.kind)]).toEqual([null, ['ref']])
  })
  it('makes a stretch a tone under it holds whole an element carrying the tone, in a text nothing crowds (2608.06701v1 p1)', () => {
    // ("`host_label` static method in `CallbackBase`": a blue bar under each name, its backticks outside it, painted before it)
    const { page, fig } = pageOf([[{ text: '`host_label` static method in `CallbackBase`', font: 'ArialMT' }]])
    const g = page.glyphs as Glyph[]
    const bar = (a: number, b: number): TodayMet => ({
      ...boxMet(0, rect(g[a]!.x0 - 0.5, 697, g[b]!.x1 + 0.5, 709, { stroke: false, fill: true, hw: 0 })),
      ground: true,
    })
    const first = bar(1, 10)
    const second = { ...bar(31, 42), b: 1 }
    fig.met.set(0, { items: [first, second], under: null })
    const [t, ...rest] = figureLinesOf([page], fig, () => false, null)
    expect(rest).toEqual([])
    // (no ink keeps it crowded; a word of it its decoration holds keeps it whole, §18.61)
    expect(t!.why).toBe('decoration')
    expect(t!.els.map((e) => [e.kind, e.boxes, e.glyphs.length])).toEqual([
      ['cite', [0], 10],
      ['cite', [1], 12],
    ])
    // (a tone whose edge cuts a word, a plot's region under a label's end: a ground still, nothing of the text's)
    const cut = pageOf([[{ text: 'Accuracy rises', font: 'ArialMT' }]])
    const h = cut.page.glyphs as Glyph[]
    cut.fig.met.set(0, {
      items: [
        {
          ...boxMet(0, rect(h[3]!.x0, 697, h.at(-1)!.x1 + 5, 709, { stroke: false, fill: true, hw: 0 })),
          ground: true,
        },
      ],
      under: null,
    })
    expect(figureLinesOf([cut.page], cut.fig, () => false, null)).toEqual([])
  })
  it('reads tone pieces under consecutive stretches as one tone, a word space between them or not, their heights the words’ (2411.13093v4 p19)', () => {
    // ("D. It is hidden": a box under each word, as tall as the word's own ink and a point round it, a word space between boxes;
    // the option before it under it, as Figure 9 lists them)
    const { page, fig } = pageOf([
      [{ text: 'D. It is hidden', font: 'Georgia' }],
      [{ text: 'C. It is shown', font: 'Georgia' }],
    ])
    const g = page.glyphs as Glyph[]
    const words: [number, number][] = [
      [0, 1],
      [3, 4],
      [6, 7],
      [9, 14],
    ]
    fig.met.set(0, {
      items: words.map(([a, b], i) => ({
        ...boxMet(
          i,
          rect(g[a]!.x0 - 1, 697 - (i === 3 ? 1 : 0), g[b]!.x1 + 1, 708, { stroke: false, fill: true, hw: 0 }),
        ),
        ground: true,
      })),
      under: null,
    })
    // (an item, F3: its marker "D." its label; the tone under the label and under every word of its text is its ground, no
    // word an element)
    const texts = figureLinesOf([page], fig, () => false, null)
    expect(texts.map((x) => x.label.map((j) => g[j]!.u).join(''))).toEqual(['D.', 'C.'])
    expect([texts[0]!.els, texts[0]!.why]).toEqual([[], null])
  })
  it('makes no element of a stretch a plot’s shading holds, a tone taller than the line (2610.21547v1 p14 "bound m = 1")', () => {
    const { page, fig } = pageOf([[{ text: 'bound m = 1', font: 'Times' }]])
    const g = page.glyphs as Glyph[]
    // (the shaded column from the axis to the plot's top, under "m = 1")
    fig.met.set(0, {
      items: [
        {
          ...boxMet(0, rect(g[6]!.x0 - 2, 560, g.at(-1)!.x1 + 4, 760, { stroke: false, fill: true, hw: 0 })),
          ground: true,
        },
      ],
      under: null,
    })
    expect(figureLinesOf([page], fig, () => false, null)).toEqual([])
  })
  it('leaves a run kept whole for its pitch as it was, a tone under a stretch of it (2608.06701v1 p1’s path line)', () => {
    const { page, fig } = pageOf([[{ text: 'lib/callback.py is', font: 'LMMono10-Regular' }]])
    const g = page.glyphs as Glyph[]
    fig.met.set(0, {
      items: [
        {
          ...boxMet(0, rect(g[0]!.x0 - 1, 697, g[14]!.x1 + 1, 709, { stroke: false, fill: true, hw: 0 })),
          ground: true,
        },
      ],
      under: null,
    })
    expect(figureLinesOf([page], fig, () => false, MONO)).toEqual([])
  })
  it('reads a diamond’s room at the text’s ends, where its slanted sides come nearest', () => {
    const { page, fig } = pageOf([[{ text: 'detected?', font: 'DejaVuSans' }]])
    const g = page.glyphs as Glyph[]
    const [x0, x1] = [g[0]!.x0, g.at(-1)!.x1]
    const mid = (x0 + x1) / 2
    const diamond: TodayShape = {
      segs: [mid - 40, 701, mid, 721, mid, 721, mid + 40, 701, mid + 40, 701, mid, 681, mid, 681, mid - 40, 701],
      stroke: true,
      fill: true,
      hw: 0,
    }
    crowd(fig, 0, [boxMet(0, diamond)])
    const [t] = figureLinesOf([page], fig, () => false, null)
    // (the top sides at the text's ends: 721 - 20 * (half the text's width) / 40 over the line's 701 apex)
    const over = 721 - (20 * (x1 - x0)) / 2 / 40 - 700
    expect(t!.container!.over).toBeCloseTo(over, 6)
  })
  it('hides a doubled copy with the text it doubles, and lays a text a curve crosses (step 2)', () => {
    const { page, fig } = pageOf([[{ text: 'import', font: 'Courier' }], [{ text: 'Loss', font: 'DejaVuSans' }]])
    const glyphs = page.glyphs as Glyph[]
    // (a copy of "i" over the first, 0.5 pt up; and a curve through "Loss")
    glyphs.push({ ...glyphs[0]!, y: glyphs[0]!.y + 0.5, top: glyphs[0]!.top + 0.5, bottom: glyphs[0]!.bottom + 0.5 })
    crowd(fig, 0, [{ g: glyphs.length - 1 }])
    const curve: TodayShape = { segs: [60, 684, 120, 690], stroke: true, fill: false, hw: 0.5 }
    crowd(fig, 1, [boxMet(0, curve)])
    const texts = figureLinesOf([page], fig, () => true, null)
    expect(texts.map((t) => [t.ks, t.why, t.copies.length])).toEqual([
      [[0], null, 1],
      [[1], null, 0],
    ])
  })
  it('gives a rule inside a code element’s extent to the element, an underline of a stretch of words its element', () => {
    const { page, fig } = pageOf([
      [
        { text: 'see ', font: 'SFNS' },
        { text: 'mm_and', font: 'LMMono10-Regular' },
        { text: ' and more words', font: 'SFNS' },
      ],
    ])
    const g = page.glyphs as Glyph[]
    const under: TodayShape = { segs: [g[4]!.x0 + 13, 699, g[4]!.x0 + 17, 699], stroke: true, fill: false, hw: 0.3 }
    const line: TodayShape = { segs: [g[11]!.x0, 697, g[13]!.x1, 697], stroke: true, fill: false, hw: 0.3 }
    crowd(fig, 0, [])
    crowd(fig, 2, [boxMet(0, under), boxMet(1, line)])
    const [t] = figureLinesOf([page], fig, () => false, MONO)
    // (no ink keeps it crowded; a word of it its decoration holds keeps it whole, §18.61)
    expect(t!.why).toBe('decoration')
    expect(t!.els[0]).toMatchObject({ kind: 'code', boxes: [0] })
    expect(t!.els[1]).toMatchObject({ kind: 'cite', boxes: [1] })
  })
})

describe('figure-lines: a path’s flush rows joined where the sentence goes on (option 3, the coordinator’s ruling of 2026-11-11)', () => {
  const T = 'ArialMT'
  /** a box round flush-left rows, `pad` to the right of its widest row, 5 to the left of them all */
  const box = (rows: string[], pad: number) => {
    const { page, fig } = pageOf(rows.map((text) => [{ text, font: T, x: 80 }]))
    const g = page.glyphs as Glyph[]
    const x1 = Math.max(...g.map((x) => x.x1)) + pad
    fig.holds = [{ p: 1, b: 9, ks: rows.map((_, k) => k), shape: rect(75, 700 - 14 * rows.length, x1, 712) }]
    return figureLinesOf([page], fig, () => false, null)
      .filter((t) => t.ks.length > 1)
      .map((t) => [t.ks, t.para?.align])
  }
  it('joins a bubble whose every break is forced and whose next row goes on in lower case (2608.06701v1 p2)', () => {
    expect(box(['Update the core', 'import validation', 'logic to accept', 'override validation'], 5)).toEqual([
      [[0, 1, 2, 3], 'l'],
    ])
    // (the first letter after a row's leading punctuation: "… to inspect the" goes on from the row above; the box 4 right of its
    // widest row, "…" unable to stand after "load")
    expect(box(['Open the relevant', 'portion, and load', '\u2026 to inspect the', 'validation checks'], 4)).toEqual([
      [[0, 1, 2, 3], 'l'],
    ])
  })
  it('joins no rows a capital, a digit or a symbol begins, and no break the box does not force', () => {
    // (a value over a value, 2610.37668v1's overlays: each row a statement of its own)
    expect(box(['PSNR 29.49 dB', 'LPIPS 0.1086', 'FPS 69.7'], 5)).toEqual([])
    // (a list of short statements, a sentence of two rows among them, 2611.03178v1 p21)
    expect(
      box(
        [
          'Review: long traces dominate',
          'Generate new tasks and traces;',
          'repair failed traces.',
          'Continue SFT from R2.',
        ],
        5,
      ),
    ).toEqual([[[1, 2], 'l']])
    // (rows in a box wide enough for the next row's first word: no break forced, rows)
    expect(box(['Update the core', 'import validation'], 80)).toEqual([])
  })
})

describe('figure-lines: a path’s rows whose paragraphs a blank line ends, as the rows themselves show it (§18.36)', () => {
  const T = 'ArialMT'
  /** rows set flush left at 80 at a leading of 10 (size 10), `null` a blank line, in a box `pad` right of its widest row; `space`
   *  each row's word space where given (a row stretched to an edge) */
  const panel = (rows: (string | null)[], pad: number, space: (number | undefined)[] = []) => {
    const { page, fig } = pageOf(
      rows.map((text, li) => (text === null ? [] : [{ text, font: T, x: 80, dy: 4 * li, space: space[li] }])),
    )
    const g = page.glyphs as Glyph[]
    const x1 = Math.max(...g.map((x) => x.x1)) + pad
    fig.holds = [{ p: 1, b: 9, ks: fig.units.map((u) => u.k), shape: rect(75, 700 - 10 * rows.length - 5, x1, 712) }]
    return figureLinesOf([page], fig, () => false, null)
      .filter((t) => t.ks.length > 1)
      .map((t) => [t.ks, t.para?.align])
  }
  /** a row's word space that sets its text from 80 to `x1` (glyphsOf's advances at size 10) */
  const spaceTo = (text: string, x1: number) => {
    const n = [...text].filter((u) => u === ' ').length
    const w = [...text].filter((u) => u !== ' ').reduce((s, u) => s + 5 + (u.codePointAt(0)! % 3), 0)
    return (x1 - 80 - w) / n
  }
  it('reads each paragraph of a ragged block a blank line ends as one text: a short row, a capital or a digit ends none', () => {
    // (2611.18114v1 p26's shape, words of our own: rows wrapped short of the box's measure, so the next row's first word would
    // have stood on the row above; a sentence that opens a row; a number that opens one)
    const rows = [
      'Each image is filtered at three',
      'scales with a bank of oriented',
      'filters weighted by',
      '0.5 at the coarse end.',
      null,
      'Responses are pooled on grids of',
      'four sizes and the means kept.',
      'Each pool is scaled by its mean',
      'energy and then compressed.',
      null,
      'Last of all the maps are joined',
      'and weighted.',
    ]
    expect(panel(rows, 40)).toEqual([
      [[0, 1, 2, 3], 'l'],
      [[4, 5, 6, 7], 'l'],
      [[8, 9], 'l'],
    ])
  })
  it('ends a paragraph at a short row where the block’s full rows end at one edge, the next at the same leading', () => {
    // (rows stretched to one right edge, TeX's justified paragraph: its last row short (\parfillskip); the next paragraph at the
    // same leading, no blank line: two texts, whether or not a blank line ends another paragraph in the path)
    const full = ['Each image is filtered at three', 'scales with a bank of oriented', 'Responses are pooled on grids']
    const sp = full.map((t) => spaceTo(t, 260))
    const one = [full[0]!, full[1]!, 'filters in turn.', full[2]!, 'of four sizes.']
    expect(panel(one, 5, [sp[0], sp[1], undefined, sp[2]])).toEqual([
      [[0, 1, 2], 'l'],
      [[3, 4], 'l'],
    ])
    expect(
      panel([...one, null, 'Last of all the maps are joined', 'and weighted.'], 5, [sp[0], sp[1], undefined, sp[2]]),
    ).toEqual([
      [[0, 1, 2], 'l'],
      [[3, 4], 'l'],
      [[5, 6], 'l'],
    ])
  })
  it('joins no rows between blank lines where no break goes on: values over values stay rows', () => {
    // (2610.37668v1's overlays, words of our own, two groups a blank line apart: no row goes on from the one above)
    expect(panel(['PSNR 29.49 dB', 'LPIPS 0.1086', null, 'FPS 69.7', 'SSIM 0.912'], 40)).toEqual([])
  })
  it('reads no blank line off a step between rows of two faces: a heading set apart over its rows shows none', () => {
    // (2608.17019v1 p3's box, words of our own: a bold heading a larger step over three statements at the leading, one of which
    // goes on in lower case. The heading's step is a change of face, not the rows' blank line: the rows are read by the wrap
    // test, which joins none of them in a box this wide)
    const rows: [string, string, number][] = [
      ['Changes made:', 'Arial-BoldMT', 0],
      ['Restart level raised', T, 18],
      ['safety latch held', T, 18 + 10],
      ['Manual reset after use', T, 18 + 20],
    ]
    const { page, fig } = pageOf(rows.map(([text, font, d], li) => [{ text, font, x: 80, dy: 14 * li - d }]))
    const g = page.glyphs as Glyph[]
    const x1 = Math.max(...g.map((x) => x.x1)) + 40
    fig.holds = [{ p: 1, b: 9, ks: fig.units.map((u) => u.k), shape: rect(75, 650, x1, 712) }]
    expect(figureLinesOf([page], fig, () => false, null).filter((t) => t.ks.length > 1)).toEqual([])
  })
  it('reads each face’s rows against their own leading: a tighter heading’s leading is no measure of the body’s (Codex on #693)', () => {
    // (a two-row bold heading at a leading of 10 over three rows of body at 14, all size 10, the box forcing every break: read
    // against the heading's 10, every body step would be a blank line and the body rows singletons; against their own 14 they
    // show none, and the wrap test joins them)
    const rows: [string, string, number][] = [
      ['Changes made to the', 'Arial-BoldMT', 0],
      ['restart rule', 'Arial-BoldMT', 10],
      ['Update the core', T, 24],
      ['import validation', T, 38],
      ['logic to accept', T, 52],
    ]
    const { page, fig } = pageOf(rows.map(([text, font, d], li) => [{ text, font, x: 80, dy: 14 * li - d }]))
    const g = page.glyphs as Glyph[]
    const x1 = Math.max(...g.map((x) => x.x1)) + 5
    fig.holds = [{ p: 1, b: 9, ks: fig.units.map((u) => u.k), shape: rect(75, 630, x1, 712) }]
    const texts = figureLinesOf([page], fig, () => false, null).filter((t) => t.ks.length > 1)
    expect(texts.map((t) => t.ks)).toContainEqual([2, 3, 4])
  })
  it('joins no rows of a script without letter case, a blank line shown or not: no break shows its text going on', () => {
    // (Hebrew words of our own, ragged, two paragraphs a blank line apart, and the same rows with no blank line: no row opens in
    // lower case and none ends in a hyphen, so no run shows running text, as before the blank line was read)
    const he = ['כל תמונה מסוננת', 'בשלושה קני מידה', 'והתוצאות נאספות']
    expect(panel([he[0]!, he[1]!, null, he[2]!, he[0]!], 40)).toEqual([])
    expect(panel([he[0]!, he[1]!, he[2]!], 40)).toEqual([])
  })
  it('reads a row set apart for its taller ink as no blank line: its paragraph goes on across it', () => {
    // (row 1 holds a glyph of size 16: at the leading its ink would stand 3.2 into row 0's, so it is set 1 under it as the rows
    // at the leading are (TeX's push); a blank line later in the path. Row 0 to row 1 is one paragraph's break)
    const ys = [700, 685.8, 675.8, 655.8, 645.8]
    const at = (li: number) => ys[li]! - (700 - 14 * li)
    const { page, fig } = pageOf([
      [{ text: 'Each image is filtered at three', font: T, x: 80, dy: at(0) }],
      [
        { text: 'scales with a bank of ', font: T, x: 80, dy: at(1) },
        { text: 'Q', font: T, size: 16, dy: at(1) },
      ],
      [{ text: 'filters in turn.', font: T, x: 80, dy: at(2) }],
      [{ text: 'Last of all the maps are joined', font: T, x: 80, dy: at(3) }],
      [{ text: 'and weighted.', font: T, x: 80, dy: at(4) }],
    ])
    const g = page.glyphs as Glyph[]
    const x1 = Math.max(...g.map((x) => x.x1)) + 40
    fig.holds = [{ p: 1, b: 9, ks: fig.units.map((u) => u.k), shape: rect(75, 640, x1, 712) }]
    const texts = figureLinesOf([page], fig, () => false, null).filter((t) => t.ks.length > 1)
    expect(texts.map((t) => [t.ks, t.para?.align])).toEqual([
      [[0, 1, 2, 3], 'l'],
      [[4, 5], 'l'],
    ])
  })
})

describe('figure-lines: a path’s flush rows that make a list, whose a glyph inside it is, and the hold over a held item (§18.36, §18.61)', () => {
  const T = 'ArialMT'
  /** a box round rows set flush left at 80, 5 to the right of its widest row and 5 to the left of them all; `free`, glyphs no run
   *  holds, each [row, text, x (none: right after the row), dy, its face (the rows' where none)] */
  const listBox = (rows: string[], free: [number, string, number | undefined, number, string?][] = []) => {
    const parts = rows.map((text, li) => [
      { text, font: T, x: 80 },
      ...free.filter((f) => f[0] === li).map(([, text, x, dy, font]) => ({ text, font: font ?? T, x, dy, run: false })),
    ])
    const { page, fig } = pageOf(parts)
    const g = page.glyphs as Glyph[]
    const x1 = Math.max(...g.map((x) => x.x1)) + 5
    const ks = fig.units.map((u) => u.k)
    const others = g.flatMap((x, i) => (free.length && ![...fig.glyphs[0]!.keys()].includes(i) && !x.blank ? [i] : []))
    fig.holds = [
      { p: 1, b: 9, ks, shape: rect(75, 700 - 14 * rows.length, x1, 712), ...(others.length ? { others } : {}) },
    ]
    return { page, fig, g, others }
  }
  const labelOf = (t: { label: number[] }, g: Glyph[]) => t.label.map((i) => g[i]!.u).join('')
  it('takes a path whose glyph no run holds the line reading sets on its rows; not one whose such glyph stands on none', () => {
    const rows = ['Run the checks to make', 'sure the outputs are', 'kept as they were']
    // (the full stop after the last row, no run's: that row's, by the line reading)
    const end = listBox(rows, [[2, '.', undefined, 0]])
    const [t, ...rest] = figureLinesOf([end.page], end.fig, () => false, null)
    expect([t!.ks, t!.para?.by, t!.claimed, rest]).toEqual([[0, 1, 2], 'container', end.others, []])
    // (a mark between two rows, half a pitch off either baseline: no line of the path holds it, so the path holds its rows with
    // another glyph and its rows are no text of the path's, as before)
    const between = listBox(rows, [[0, '*', 160, -7]])
    expect(figureLinesOf([between.page], between.fig, () => false, null).filter((x) => x.ks.length > 1)).toEqual([])
  })
  it('carries a pictograph no run holds that ends a joined row as an element of its text, never its text (2608.06701v1 p10)', () => {
    // (a warning sign a word space after the last row, in a face of its own: the line reading sets it on that row; the text is
    // translated, the sign carried as the original's ink, sent as no character a face must draw)
    const rows = ['Run the checks to make', 'sure the outputs are', 'kept as they were.']
    const { page, fig, g, others } = listBox(rows, [[2, ' \u{1F6A8}', undefined, 0, 'AppleColorEmoji']])
    const [t, ...rest] = figureLinesOf([page], fig, () => false, null)
    expect([t!.ks, t!.para?.by, t!.why, rest]).toEqual([[0, 1, 2], 'container', null, []])
    expect(t!.els).toEqual([{ kind: 'symbol', glyphs: others, boxes: [] }])
    expect(t!.order.flatMap((o) => (o.t === 'text' ? o.glyphs : [])).map((i) => g[i]!.u)).not.toContain('\u{1F6A8}')
    expect(t!.order.at(-1)).toEqual({ t: 'el', i: 0 })
  })
  it('leaves a sign whose ink the page does not state out of its row’s text: page ink where it stands, nothing sent (p10)', () => {
    // (a colour sign PDF.js states with no ink, its box on its baseline: no element can carry it; it stays where it stands, out of
    // the text and of its glyphs, and the text, its own full stop with it, is translated)
    const rows = ['Run the checks to make', 'sure the outputs are', 'kept as they were.']
    const { page, fig, g, others } = listBox(rows, [[2, ' \u{1F6A8}', undefined, 0, 'AppleColorEmoji']])
    const sign = g[others[0]!]!
    sign.top = sign.y
    sign.bottom = sign.y
    const [t, ...rest] = figureLinesOf([page], fig, () => false, null)
    expect([t!.ks, t!.para?.by, t!.why, t!.els, rest]).toEqual([[0, 1, 2], 'container', null, [], []])
    expect(t!.order.flatMap((o) => (o.t === 'text' ? o.glyphs : []))).not.toContain(others[0])
    expect(t!.claimed).not.toContain(others[0])
    expect(
      t!.order
        .flatMap((o) => (o.t === 'text' ? o.glyphs : []))
        .map((i) => g[i]!.u)
        .at(-1),
    ).toBe('.')
  })
  it('carries a stop in another face on a chip of its own that ends an item as an element, its chip with it (2608.06701v1 p1)', () => {
    // (item 2's last row "as they were before" and its full stop in a face of one pitch on a tone of its own, as the plan box's
    // item 4 ends: the stop the text's element, the chip its box; the item translated, nothing held, §18.61 being for words)
    const { page, fig, g, others } = listBox(
      [
        '1. Find every place in the',
        'default output where the',
        'labels are made for tasks',
        '2. Run the checks to make',
        'sure the outputs are kept',
        'as they were before',
      ],
      [[5, '.', undefined, 0, 'LMMono10-Regular']],
    )
    const stop = g[others[0]!]!
    fig.met.set(5, {
      items: [
        {
          ...boxMet(4, rect(stop.x0, stop.y - 2.4, stop.x1, stop.y + 9.6, { stroke: false, fill: true, hw: 0 })),
          ground: true,
        },
      ],
      under: null,
    })
    const texts = figureLinesOf([page], fig, () => false, MONO)
    const item = texts.find((t) => t.ks.includes(5))!
    expect([item.ks, labelOf(item, g), item.why]).toEqual([[3, 4, 5], '2.', null])
    expect(item.els).toEqual([{ kind: 'symbol', glyphs: others, boxes: [4] }])
  })
  it('joins each item’s rows of a list set flush in a path, its marker its label; a capital or a digit begins a row of its own', () => {
    const { page, fig, g } = listBox([
      '1. Find every place in the',
      'default output where the',
      'labels are made for tasks.',
      '2. Add a helper method in',
      'the module that formats',
      'every label it is given.',
      '3. Keep the old output too.',
      'Then run the checks again',
      '2024 runs were kept as is',
    ])
    const texts = figureLinesOf([page], fig, () => false, null)
    expect(texts.filter((t) => t.ks.length > 1).map((t) => [t.ks, t.para?.align, labelOf(t, g)])).toEqual([
      [[0, 1, 2], 'l', '1.'],
      [[3, 4, 5], 'l', '2.'],
    ])
    // (an item of one row its own text, its marker its label, as a list's outside a path; the rows a capital and a digit begin
    // are no item's and join nothing)
    expect(texts.filter((t) => t.ks.length === 1).map((t) => [t.ks, labelOf(t, g)])).toEqual([[[6], '3.']])
    // (a marker is never sent: no text's text holds its glyphs)
    for (const t of texts)
      expect(t.order.some((o) => o.t === 'text' && o.glyphs.some((i) => t.label.includes(i)))).toBe(false)
  })
  it('holds a held item’s rows whole however the path joined them: a word on a tone broken over two rows, a word in its other text', () => {
    const rows = [
      '1. Find every place in the',
      'default output where the',
      'labels are made for tasks.',
      '2. Add a helper method in',
      'the module plugins/name_',
      '_util.py which formats each',
      'label it is given safely.',
      '3. Replace each copy of the',
      'label code with calls to',
      '`Base.label(result)` while',
      'keeping the old format.',
    ]
    const { page, fig, g } = listBox(rows)
    /** the glyphs of `s` on row `li` */
    const on = (li: number, s: string) => {
      const row = g.flatMap((x, i) => (x.y === 700 - 14 * li && !x.blank ? [i] : []))
      const at = row.findIndex(
        (_, j) =>
          row
            .slice(j, j + s.length)
            .map((i) => g[i]!.u)
            .join('') === s,
      )
      return row.slice(at, at + s.length)
    }
    // (a chip's tone under a stretch of a row: a line tall, a point round it)
    const tone = (b: number, gs: number[]): TodayMet => ({
      ...boxMet(
        b,
        rect(g[gs[0]!]!.x0 - 0.5, g[gs[0]!]!.y - 3, g[gs.at(-1)!]!.x1 + 0.5, g[gs[0]!]!.y + 9, {
          stroke: false,
          fill: true,
          hw: 0,
        }),
      ),
      ground: true,
    })
    // (item 2's one word on a chip broken over its rows 4 and 5, "plugins/name_|_util.py"; item 3's "Base.label(result)" on row 9,
    // its backticks outside its tone)
    fig.met.set(4, { items: [tone(0, on(4, 'plugins/name_'))], under: null })
    fig.met.set(5, { items: [tone(1, on(5, '_util.py'))], under: null })
    fig.met.set(9, { items: [tone(2, on(9, 'Base.label(result)'))], under: null })
    const texts = figureLinesOf([page], fig, () => false, null)
    const of = (k: number) => texts.find((t) => t.ks.includes(k))!
    // (item 2: its four rows one text, its marker its label, held whole as the original for its word on the chip, never sent; the
    // word an element on each row, as each row read alone makes it: an element is ink of one line)
    expect([of(3).ks, labelOf(of(3), g), of(3).why]).toEqual([[3, 4, 5, 6], '2.', 'decoration'])
    expect(of(3).els.map((e) => [e.kind, e.glyphs.map((i) => g[i]!.u).join(''), e.boxes])).toEqual([
      ['cite', 'plugins/name_', [0]],
      ['cite', '_util.py', [1]],
    ])
    // (item 3: the text its decorated word stands in, and the text its label pairs with it, both held)
    expect([of(7).ks, of(7).why, of(7).withLabel, of(9).ks, of(9).why]).toEqual([
      [7, 8],
      'decoration',
      true,
      [9, 10],
      'decoration',
    ])
    // (every run of items 2 and 3 in a held text; item 1 translated)
    expect(texts.filter((t) => t.ks.some((k) => k >= 3)).every((t) => t.why === 'decoration')).toBe(true)
    expect(new Set(texts.filter((t) => t.ks.some((k) => k >= 3)).flatMap((t) => t.ks)).size).toBe(8)
    expect([of(0).ks, of(0).why]).toEqual([[0, 1, 2], null])
  })
})

describe('figure-lines: step 2, ink that is no text never keeps a figure text (the owner’s ruling; G2, 2026-11-11)', () => {
  const crowd = (fig: TodayFigures, k: number, items: TodayMet[]) => {
    fig.units[k]!.why = 'crowded'
    fig.met.set(k, { items, under: null })
  }
  const T = 'DejaVuSans'
  it('lays a label an arrow or a plot line crosses, in its place (2610.21924v1 p5, 2610.21312v1 p3)', () => {
    const { page, fig } = pageOf([[{ text: 'Computational Cost', font: T, x: 100 }]])
    const arrow: TodayShape = { segs: [130, 680, 130, 720], stroke: true, fill: false, hw: 0.5 }
    const curve: TodayShape = { segs: [90, 690, 200, 708], stroke: true, fill: false, hw: 0.75 }
    crowd(fig, 0, [boxMet(0, arrow), boxMet(1, curve)])
    const [t, ...rest] = figureLinesOf([page], fig, () => false, null)
    expect(rest).toEqual([])
    expect([t!.ks, t!.why]).toEqual([[0], null])
    expect(t!.container).toBeNull()
  })
  it('lays a legend entry beside its sample and a node label beside its icon', () => {
    const { page, fig } = pageOf([
      [{ text: 'Training (nominal)', font: T, x: 100 }],
      [{ text: 'Video Databases', font: T, x: 100 }],
    ])
    const sample: TodayShape = { segs: [80, 703, 95, 703], stroke: true, fill: false, hw: 0.5 }
    const icon = rect(84, 682, 96, 694, { fill: true, stroke: false })
    crowd(fig, 0, [boxMet(0, sample)])
    crowd(fig, 1, [boxMet(1, icon)])
    const texts = figureLinesOf([page], fig, () => false, null)
    expect(texts.map((t) => [t.ks, t.why])).toEqual([
      [[0], null],
      [[1], null],
    ])
  })
  it('frees turned labels their axis or a tick label crowds (the line reading reads level lines)', () => {
    const { page, fig } = pageOf([[{ text: 'Accuracy', font: T, x: 100 }], [{ text: 'Loss', font: T, x: 100 }]])
    // (both set turned a quarter: a y axis's title, its glyphs the page's turned ones; the first crowded by the axis line, the
    // second by a tick label's glyph)
    for (const u of fig.units) Object.assign(u, { ux: 0, uy: 1 })
    fig.turned = [fig.glyphs[0]!]
    fig.glyphs = [new Map()]
    const axis: TodayShape = { segs: [96, 600, 96, 720], stroke: true, fill: false, hw: 0.4 }
    crowd(fig, 0, [boxMet(0, axis)])
    crowd(fig, 1, [{ g: 0 }])
    const turned = fig.units.map((u) => u.why)
    figureLinesOf([page], fig, () => false, null)
    expect([turned, fig.units.map((u) => u.why)]).toEqual([
      ['crowded', 'crowded'],
      [null, null],
    ])
  })
  it('lays two rows of one label each in its place, though each row’s band holds the other’s glyphs (2610.42112v1 p22)', () => {
    // ("LongBench v2" over "(thinking)", 9 pt apart at size 10: each row's room meets the other's glyphs; neither is the other's
    // double, and the translation of each stands where that row stands)
    const { page, fig } = pageOf([
      [{ text: 'LongBench v2', font: T, x: 100 }],
      [{ text: '(thinking)', font: T, x: 104, dy: 5 }],
    ])
    const glyphs = page.glyphs as Glyph[]
    crowd(fig, 0, [{ g: glyphs.findIndex((g) => g.u === '(') }])
    crowd(fig, 1, [{ g: glyphs.findIndex((g) => g.u === 'L') }])
    expect(figureLinesOf([page], fig, () => false, null).map((t) => [t.ks, t.why])).toEqual([
      [[0], null],
      [[1], null],
    ])
  })
  it('draws an exact overprint once: the copy hidden with its text, no unit kept (2610.22214v1’s legend)', () => {
    // (a legend's entry drawn twice on itself: each unit's room meets every glyph of the other, each the other's twin; the first
    // text holds the second's glyphs as its copies, and ink.ts gives a run wholly its copies no text of its own: one translation)
    const { page, fig } = pageOf([
      [{ text: 'Grouping range:', font: T, x: 100 }],
      [{ text: 'Grouping range:', font: T, x: 100, dy: 14 }],
    ])
    const g = page.glyphs as Glyph[]
    const n = g.length / 2
    const first = [...Array(n).keys()].filter((i) => !g[i]!.blank),
      second = first.map((i) => i + n)
    fig.units[1]!.y = fig.units[0]!.y
    crowd(
      fig,
      0,
      second.map((i) => ({ g: i })),
    )
    crowd(
      fig,
      1,
      first.map((i) => ({ g: i })),
    )
    const texts = figureLinesOf([page], fig, () => false, null)
    expect(texts.map((t) => [t.ks, t.why])).toEqual([
      [[0], null],
      [[1], null],
    ])
    expect(texts[0]!.copies.sort((a, b) => a - b)).toEqual(second)
    // (the second run, its space a glyph of its run as today's reading maps it and no copy (no ink to pair), wholly the first
    // text's copies: no text of its own in ink.ts, one translation drawn)
    g.forEach((x, i) => {
      if (x.blank) fig.glyphs[0]!.set(i, i < n ? 0 : 1)
    })
    expect(copyRunsOf(texts[0]!, fig, [page])).toEqual([1])
    // (drawn once: no unit marked kept for being drawn twice)
    expect(fig.units.map((u) => u.double)).toEqual([undefined, undefined])
  })
  it('keeps an overprint the reading did not make one text, and a run whose every glyph is set twice (2610.21924v1 p5)', () => {
    // (two units of "CONDITIONAL RESCUE" on one another, neither's room meeting the other's glyphs: no copy recorded, two
    // translations would be drawn over each other; both kept)
    const { page, fig } = pageOf([
      [{ text: 'RESCUE', font: T, x: 100 }],
      [{ text: 'RESCUE', font: T, x: 100.16, dy: 14 }],
    ])
    fig.units[1]!.y = fig.units[0]!.y
    figureLinesOf([page], fig, () => false, null)
    expect(fig.units.map((u) => u.why)).toEqual(['crowded', 'crowded'])
    // (each marked kept for being drawn twice: the made unit's `double`, the dump's `keptBy: 'double'`, the differential's (q))
    expect(fig.units.map((u) => u.double)).toEqual([true, true])
    // (one run whose glyphs are each set twice, a hair apart: its text "SSEEAARRCCHH", no text to send)
    const twice = pageOf([[{ text: 'SEARCH', font: T, x: 100 }]])
    const g = twice.page.glyphs as Glyph[]
    const n = g.length
    for (let i = 0; i < n; i++)
      g.push({ ...g[i]!, x0: g[i]!.x0 + 0.2, x1: g[i]!.x1 + 0.2, ix0: g[i]!.ix0 + 0.2, ix1: g[i]!.ix1 + 0.2 })
    for (let i = n; i < 2 * n; i++) twice.fig.glyphs[0]!.set(i, 0)
    figureLinesOf([twice.page], twice.fig, () => false, null)
    expect(twice.fig.units.map((u) => u.why)).toEqual(['crowded'])
    expect(twice.fig.units.map((u) => u.double)).toEqual([true])
  })
  it('reads each page’s units by that page’s glyphs: a long label on one page, a short one on the next (2610.21924v1)', () => {
    // (the overprint test sorted every unit's glyphs by the last page's glyph array, and a unit of an earlier page whose glyphs
    // that page has not crashed the paper)
    const one = pageOf([[{ text: 'a long label of many glyphs here', font: T, x: 100 }]])
    const two = pageOf([[{ text: 'ab', font: T, x: 100 }]])
    const u2 = { ...two.fig.units[0]!, k: 1 }
    const fig: TodayFigures = {
      units: [{ ...one.fig.units[0]!, page: 1 } as never, { ...u2, page: 2 } as never],
      glyphs: [one.fig.glyphs[0]!, new Map([...two.fig.glyphs[0]!].map(([g]) => [g, 1]))],
      turned: [new Map(), new Map()],
      met: new Map(),
    }
    expect(() => figureLinesOf([one.page, two.page], fig, () => false, null)).not.toThrow()
  })
  it('reads no double in one token on two lines a pitch under its size apart: their ink does not overlap (2609.19644v1 p38)', () => {
    // ("import" at the head of two lines of code 10 pt apart at size 10.5: the same string within the size, two lines)
    const { page, fig } = pageOf([
      [{ text: 'import', font: T, x: 100, size: 10.5 }],
      [{ text: 'import', font: T, x: 100, size: 10.5, dy: 4 }],
    ])
    Object.assign(fig.units[0]!, { size: 10.5 })
    Object.assign(fig.units[1]!, { size: 10.5 })
    figureLinesOf([page], fig, () => false, null)
    expect(fig.units.map((u) => u.why)).toEqual([null, null])
  })
  it('keeps a text drawn twice: a copy of its string a little off it, or a pale copy under it (2610.21313v1)', () => {
    // (two copies of one label 0.7 of the size apart, each the other's ink: both kept, never two translations over each other)
    const twice = (dx: number, dy: number, fill?: number) => {
      const { page, fig } = pageOf([
        [{ text: 'SAMA', font: T, x: 100 }],
        [{ text: 'SAMA', font: T, x: 100 + dx, dy: 14 + dy }],
      ])
      const g = page.glyphs as Glyph[]
      if (fill !== undefined) for (const x of g.slice(4)) Object.assign(x, { fill })
      fig.units[1]!.y = fig.units[0]!.y! + dy
      crowd(fig, 0, [{ g: 4 }])
      crowd(fig, 1, [{ g: 0 }])
      return figureLinesOf([page], fig, () => false, null).filter((t) => !t.why)
    }
    expect(twice(7, 3.5)).toEqual([])
    // ("Psum Buffer" under a pale copy of itself, 2.4 pt up and across: within half its size, but another fill, no overprint)
    expect(twice(2.4, 2.4, 0xcccccc)).toEqual([])
  })
})

describe('figure-lines: F1, a formula in a figure is an element, never sent (the owner’s ruling of 2026-11-10)', () => {
  it('keeps a line that is a formula whole, its upright face one the document sets no word of apart from a formula (2609.19644v1 p37)', () => {
    // ("P" in KaTeX's math italic, no run of today's; "Mah" its subscript in KaTeX_Main, smaller and lower; " = 0.5" after it)
    const { page, fig } = pageOf([
      [
        { text: 'P', font: 'KaTeX_Math-Italic', run: false },
        { text: 'Mah', font: 'KaTeX_Main-Regular', size: 7, dy: -1.5 },
        { text: ' = 0.5', font: 'KaTeX_Main-Regular' },
      ],
    ])
    const [t, ...rest] = figureLinesOf([page], fig, () => false, null)
    expect(rest).toEqual([])
    expect(t!.ks).toEqual([0, 1])
    expect(t!.why).toBe('formula')
  })
  it('makes each formula of a line with words an element `math`: "x and y" in the body face, a letter in a math face', () => {
    const { page, fig } = pageOf([
      [
        { text: 'x', font: 'CMMI10', run: false },
        { text: ' and ', font: 'CMR10' },
        { text: 'y', font: 'CMMI10', run: false },
      ],
    ])
    // (CMR10 the face the paper's source units set their text in: no formula's own face)
    const [t] = figureLinesOf([page], fig, () => false, null, new Set(['CMR10']))
    expect(t!.why).toBeNull()
    expect(t!.order.map((o) => o.t)).toEqual(['el', 'text', 'el'])
    expect(t!.els.map((e) => e.kind)).toEqual(['math', 'math'])
  })
  it('takes a script word that touches its base into the formula, an operator and a number a word space after it too', () => {
    // ("x" math italic, "base" its \\text subscript in the roman face, then " = 3 for the loss")
    const { page, fig } = pageOf([
      [
        { text: 'x', font: 'CMMI10', run: false },
        { text: 'base', font: 'CMR7', size: 7, dy: -1.5 },
        { text: ' = 3 for the loss', font: 'CMR10' },
      ],
    ])
    const [t] = figureLinesOf([page], fig, () => false, null, new Set(['CMR10']))
    expect(t!.ks).toEqual([0, 1])
    expect(t!.els).toHaveLength(1)
    const G = page.glyphs as Glyph[]
    expect(t!.els[0]!.glyphs.map((g) => G[g]!.u).join('')).toBe('xbase=3')
  })
  it('keeps a label’s words text where its face sets no letter inside a formula: "jury, α = 8", the face’s only line (2610.21085v1)', () => {
    // (a face is a formula's own only where a letter of it stands in a formula's cluster, no word space from a formula's glyph:
    // a label's face beside a formula is the label's, though the document sets no other word in it)
    const { page, fig } = pageOf([
      [
        { text: 'jury, ', font: 'Helvetica' },
        { text: 'α', font: 'CMMI10', run: false },
        { text: ' = 8', font: 'Helvetica' },
      ],
    ])
    const [t, ...rest] = figureLinesOf([page], fig, () => false, null)
    expect(rest).toEqual([])
    expect(t!.why).toBeNull()
    expect(t!.order.map((o) => o.t)).toEqual(['text', 'el'])
    const G = page.glyphs as Glyph[]
    expect(t!.els[0]!.glyphs.map((g) => G[g]!.u).join('')).toBe('α=8')
  })
  it('takes a phrase in a formula’s own face that touches a formula into it: "log det" between two formulas (2609.19644v1 p37)', () => {
    // ("Tr(" abuts the math italic x: KaTeX_Main sets letters inside a formula's cluster; "log det" a word space from the formulas
    // either side, every letter of it in that face: the formula's, the line a formula whole)
    const { page, fig } = pageOf([
      [
        { text: 'Tr(', font: 'KaTeX_Main-Regular' },
        { text: 'x', font: 'KaTeX_Math-Italic', run: false },
        { text: ') log det ', font: 'KaTeX_Main-Regular' },
        { text: 'y', font: 'KaTeX_Math-Italic', run: false },
      ],
    ])
    const [t] = figureLinesOf([page], fig, () => false, null)
    expect(t!.why).toBe('formula')
  })
  it('reads a number’s sign and ASCII marks in a text face as no formula: "−1.04", "<task-root>/"', () => {
    for (const text of ['gain −1.04 on it', 'open <task-root>/ now']) {
      const { page, fig } = pageOf([[{ text, font: 'Helvetica' }]])
      expect(figureLinesOf([page], fig, () => false, null)).toEqual([])
    }
  })
  it('reads a sum with its limits as one formula of its line, its lower limit spanning the gap past the run gap (2609.19644v1 p60)', () => {
    // ("analogue sub-bands are y_knn^band = Σ_{i=1}^k w_i y_i^band, and the …": the main line's math glyphs no run holds, its
    // scripts runs of their own, the sum's lower limit "i=1" under the baseline the only ink across the 8 pt from "k" to "w")
    const T = 'NimbusRomNo9L-Regu'
    const { page, fig } = pageOf([
      [
        { text: 'analogue sub-bands are', font: T },
        { text: 'y', font: 'CMMI10', run: false, x: 150 },
        { text: 'band', font: T, size: 7, dy: 2.8, x: 154.5 },
        { text: '=', font: 'CMR10', run: false, x: 175 },
        { text: 'P', font: 'CMEX10', run: false, x: 182, dy: 5.7 },
        { text: 'k', font: 'CMMI7', size: 7, run: false, x: 190, dy: 3.8 },
        { text: 'i', font: 'CMMI7', size: 7, run: false, x: 190, dy: -2.3 },
        { text: '=1', font: 'CMR7', size: 7, run: false, x: 192, dy: -2.3 },
        { text: 'w', font: 'CMMI10', run: false, x: 203 },
        { text: 'y', font: 'CMMI10', run: false, x: 210 },
        { text: 'band', font: T, size: 7, dy: 2.8, x: 214.5 },
        { text: ', and the rest', font: T, x: 232 },
      ],
    ])
    const G = page.glyphs as Glyph[]
    const texts = figureLinesOf([page], fig, () => false, null, new Set([T]))
    expect(texts).toHaveLength(1)
    const [t] = texts
    expect(t!.ks).toEqual([0, 1, 2, 3])
    const inEls = new Set(t!.els.flatMap((e) => e.glyphs))
    const limit = G.flatMap((g, i) => (g.y < 699 && /[i=1]/.test(g.u) ? [i] : []))
    expect(limit).toHaveLength(3)
    expect(limit.every((g) => inEls.has(g))).toBe(true)
  })
  it('keeps a line its scripts join at its own size and baseline: a display whose superscript runs outnumber its text (2609.19644v1 p59)', () => {
    // ("ŷ^final = ŷ^base + β · scale_q · (g_low(x)": the superscripts "final" and "base" and the subscript "low" runs of their
    // own, "scale" a run of the body face, every math glyph no run's; the subscript q right after "scale", on the subscripts'
    // baseline: the runs outnumber the text's, and a line voted by its runs alone stood on a script's baseline)
    const T = 'NimbusRomNo9L-Regu'
    const { page, fig } = pageOf([
      [
        { text: 'y', font: 'CMMI10', run: false, x: 196 },
        { text: 'final', font: T, size: 7, dy: 4.05, x: 202.9 },
        { text: '=', font: 'CMR10', run: false, x: 225 },
        { text: 'y', font: 'CMMI10', run: false, x: 232 },
        { text: 'base', font: T, size: 7, dy: 4.05, x: 237 },
        { text: '+', font: 'CMR10', run: false, x: 258 },
        { text: 'β', font: 'CMMI10', run: false, x: 265 },
        { text: '·', font: 'CMSY10', run: false, x: 272 },
        { text: 'scale', font: T, x: 278 },
        { text: 'q', font: 'CMMI7', size: 7, run: false, x: 307, dy: -1.57 },
        { text: '·', font: 'CMSY10', run: false, x: 314.8 },
        { text: '(', font: 'CMR10', run: false, x: 320 },
        { text: 'g', font: 'CMMI10', run: false, x: 326 },
        { text: 'low', font: T, size: 7, dy: -1.57, x: 332 },
        { text: '(', font: 'CMR10', run: false, x: 345 },
        { text: 'x', font: 'CMMI10', run: false, x: 349 },
        { text: ')', font: 'CMR10', run: false, x: 355 },
      ],
    ])
    const G = page.glyphs as Glyph[]
    const texts = figureLinesOf([page], fig, () => false, null, new Set([T]))
    expect(texts).toHaveLength(1)
    const [t] = texts
    expect(t!.why).toBe('formula')
    const all = new Set(t!.order.flatMap((o) => (o.t === 'text' ? o.glyphs : o.t === 'el' ? t!.els[o.i]!.glyphs : [])))
    expect(G.every((g, i) => g.blank || all.has(i))).toBe(true)
  })
  it('keeps a text the original’s where ink no line holds stands under its formula: the element would move, that ink stay', () => {
    // (a sum set with its limits under it, 0.7 of the size below the baseline: past half the size, no line takes them; the
    // words before it translated would carry the sum away from its limits)
    const T = 'NimbusRomNo9L-Regu'
    const { page, fig } = pageOf([
      [
        { text: 'the weights are', font: T },
        { text: 'P', font: 'CMEX10', run: false, x: 160, dy: 3 },
        { text: 'i=1', font: 'CMMI7', size: 7, run: false, x: 159, dy: -7 },
        { text: 'w', font: 'CMMI10', run: false, x: 168 },
        { text: 'for each band', font: T, x: 178 },
      ],
    ])
    const [t, ...rest] = figureLinesOf([page], fig, () => false, null, new Set([T]))
    expect(rest).toEqual([])
    expect(t!.els.map((e) => e.kind)).toEqual(['math'])
    expect(t!.why).toBe('crowded')
  })
  it('reads ink no line took standing on another line’s baseline as that line’s, never its formula’s (2609.19644v1 p11)', () => {
    // (a table's group header over its rows: the number cells no unit, ink no line takes, stand on the row's baseline under the
    // header's formula)
    const T = 'NimbusRomNo9L-Regu'
    const table = pageOf([
      [
        { text: 'train loss ', font: T },
        { text: 'y', font: 'CMMI10', run: false },
        { text: ' lower is better', font: T },
      ],
      [
        { text: 'Epoch 0', font: T },
        { text: '0.3844', font: 'CMR10', run: false, x: 134 },
      ],
    ])
    const head = figureLinesOf([table.page], table.fig, () => false, null, new Set([T])).find((t) => t.ks.includes(0))
    expect(head!.els.map((e) => e.kind)).toEqual(['math'])
    expect(head!.why).toBeNull()
  })
  it('reads a caption’s last mark past its line’s run gap as that line’s, never the formula under it (2609.19644v1 p11)', () => {
    // (a caption's last "(" 16 past its line's end, past the run gap: ink no line takes, over the next line's formula "d", the
    // caption 11 over it at size 10 as 19644's 2.5 at 2.26)
    const T = 'NimbusRomNo9L-Regu'
    const caption = pageOf([
      [
        { text: 'Figure 5: QP scaling', font: T, dy: -3 },
        { text: '(', font: 'CMR10', run: false, x: 196, dy: -3 },
      ],
      [
        { text: 'time ', font: T, x: 170 },
        { text: 'd', font: 'CMMI10', run: false, x: 198 },
        { text: ' rises', font: T, x: 204 },
      ],
    ])
    const line = figureLinesOf([caption.page], caption.fig, () => false, null, new Set([T])).find((t) =>
      t.ks.includes(1),
    )
    expect(line!.els.map((e) => e.kind)).toEqual(['math'])
    expect(line!.why).toBeNull()
  })
  it('reads a mark set between two words, no space either side and no math face, as the words’: "Near−monopoly" (2610.11256v1 p17)', () => {
    // (a plot's labels set with the minus sign for their hyphen: each one text, translated; between two letters of a formula
    // it is the formula's: "x−y" kept)
    for (const text of ['Near−monopoly', 'Over−priced', 'input→output']) {
      const { page, fig } = pageOf([[{ text, font: 'Helvetica' }]])
      expect(figureLinesOf([page], fig, () => false, null)).toEqual([])
    }
    const { page, fig } = pageOf([[{ text: 'x−y', font: 'Helvetica' }]])
    expect(figureLinesOf([page], fig, () => false, null).map((t) => t.why)).toEqual(['formula'])
  })
  it('reads an upright face the document sets a word of apart from any formula as text: its words translated', () => {
    // (KaTeX_Main also sets a label of its own, no formula on its line: a text face; "arg min" a word before the formula)
    const { page, fig } = pageOf([
      [
        { text: 'arg min ', font: 'KaTeX_Main-Regular' },
        { text: 'x', font: 'KaTeX_Math-Italic', run: false },
      ],
      [{ text: 'Legend', font: 'KaTeX_Main-Regular' }],
    ])
    const [t, ...rest] = figureLinesOf([page], fig, () => false, null)
    expect(rest).toEqual([])
    expect(t!.why).toBeNull()
    expect(t!.order.map((o) => o.t)).toEqual(['text', 'el'])
  })
})

describe('figure-lines: F3, a figure’s paragraph is one text; an item’s marker its label (the owner’s ruling of 2026-11-10)', () => {
  const body = (text: string) => [{ text, font: 'NimbusRomNo9L-Regu' }]
  /** a justified block's lines: each but the last set from 72 to `right`, its word spaces stretched alike (TeX's); the last as set */
  const justified = (lines: string[], right = 260) =>
    lines.map((text, i) => {
      if (i === lines.length - 1) return body(text)
      const letters = [...text].filter((u) => u !== ' ').reduce((w, u) => w + 5 + (u.codePointAt(0)! % 3), 0)
      return [{ text, font: 'NimbusRomNo9L-Regu', space: (right - 72 - letters) / (text.split(' ').length - 1) }]
    })
  it('joins a justified block into one text, a space at each line’s end; leaves three ragged lines as they were', () => {
    const { page, fig } = pageOf(
      justified(['the quick brown fox jumps over the', 'lazy dogs while Garza et al. run', 'away from it']),
    )
    const [t, ...rest] = figureLinesOf([page], fig, () => false, null)
    expect(rest).toEqual([])
    expect(t!.ks).toEqual([0, 1, 2])
    expect(t!.order.map((o) => (o.t === 'br' ? o.end : o.t))).toEqual(['text', 'space', 'text', 'space', 'text'])
    expect(t!.why).toBeNull()
    expect(t!.para).toEqual({ justified: true, by: 'strong' })
    const ragged = pageOf([
      body('the quick brown fox jumps over'),
      body('lazy dogs while the others run'),
      body('away from it'),
    ])
    expect(figureLinesOf([ragged.page], ragged.fig, () => false, null)).toEqual([])
  })
  it('joins two lines at TeX’s hyphen, and leaves two ragged lines alone as they were', () => {
    const hyphen = pageOf([body('all of the foun-'), body('dation models')])
    const [t] = figureLinesOf([hyphen.page], hyphen.fig, () => false, null)
    expect(t!.ks).toEqual([0, 1])
    expect(t!.order.map((o) => (o.t === 'br' ? o.end : o.t))).toEqual(['text', 'drop', 'text'])
    const two = pageOf([body('the quick brown fox jumps over'), body('lazy dogs')])
    expect(figureLinesOf([two.page], two.fig, () => false, null)).toEqual([])
  })
  it('reads a line’s end off a page’s own glyphs, their coordinates in its array: TeX’s break dropped (2609.19644v1 p60 "con-|text")', () => {
    // (a page read from a PDF holds its glyphs' coordinates in one array, read by getters: a spread of a glyph copies none of them;
    // and TeX sets no glyph for a word space, a gap alone: the word's start is a gap, and a number earlier on the line is no part of it)
    const gapped = (text: string) => [{ text, font: 'NimbusRomNo9L-Regu', gaps: true }]
    const hyphen = pageOf([gapped('in 2024 the foun-'), gapped('dation models')])
    const page = {
      ...hyphen.page,
      glyphs: pageGlyphsOf(hyphen.page.glyphs as unknown as DocGlyph[]),
    } as unknown as TodayPage
    const [t] = figureLinesOf([page], hyphen.fig, () => false, null)
    expect(t!.ks).toEqual([0, 1])
    expect(t!.order.map((o) => (o.t === 'br' ? o.end : o.t))).toEqual(['text', 'drop', 'text'])
  })
  it('keeps a line-end hyphen the paper writes in the word elsewhere, in any case: a compound, never TeX’s break (2609.19644v1, 2610.21098v1)', () => {
    // (a figure's paragraph "per-|timestep" whose paper writes "per-timestep" on another line; a plot's two-line label
    // "Success-|superior" whose paper writes "success-superior": the source tells the word, as a body unit's does)
    const gapped = (text: string, x?: number) => [{ text, font: 'NimbusRomNo9L-Regu', gaps: true, ...(x ? { x } : {}) }]
    const end = (lines: { text: string; font: string; gaps: boolean; x?: number }[][]) => {
      const { page, fig } = pageOf(lines)
      const p = { ...page, glyphs: pageGlyphsOf(page.glyphs as unknown as DocGlyph[]) } as unknown as TodayPage
      const t = figureLinesOf([p], fig, () => false, null).find((x) => x.ks.includes(0))
      return t?.order.find((o) => o.t === 'br')
    }
    expect(
      end([gapped('in 2024 the per-'), gapped('timestep gate'), [], [], gapped('a per-timestep scale', 300)]),
    ).toEqual({
      t: 'br',
      end: 'join',
    })
    expect(
      end([gapped('in 2024 a Success-'), gapped('superior repair'), [], [], gapped('is success-superior', 300)]),
    ).toEqual({
      t: 'br',
      end: 'join',
    })
    // (written nowhere else: TeX's rules, its break)
    expect(end([gapped('in 2024 the per-'), gapped('timestep gate')])).toEqual({ t: 'br', end: 'drop' })
    // (a digit beside the hyphen: TeX hyphenates letters alone, the author's hyphen, joined: 2609.19644v1's "128-|bit")
    expect(end([gapped('in 2024 a 128-'), gapped('bit vector')])).toEqual({ t: 'br', end: 'join' })
  })
  it('holds a decorated word’s whole label: its other lines the paragraph reading pairs it with, to a line that opens an item (§18.61)', () => {
    // (2111.09276v1 p8's "Paint [cabinets] for an / authentic look": the hold spreads by the pairing the reading refuses to join
    // on, one face, its pitch, its left edge; the next item, and a line on another edge, stay translated)
    const { page, fig } = pageOf([
      body('1. Paint the cabinets for an'),
      body('authentic and warm look'),
      body('2. Wash the fish thoroughly'),
      [{ text: 'a note set apart', font: 'NimbusRomNo9L-Regu', x: 160 }],
    ])
    const G = page.glyphs as Glyph[]
    const at = G.findIndex(
      (g, i) =>
        g.u === 'c' &&
        G.slice(i, i + 8)
          .map((x) => x.u)
          .join('') === 'cabinets',
    )
    fig.met.set(0, {
      items: [
        {
          ...boxMet(0, rect(G[at]!.x0 - 0.5, 697, G[at + 7]!.x1 + 0.5, 709, { stroke: false, fill: true, hw: 0 })),
          ground: true,
        },
      ],
      under: null,
    })
    const texts = figureLinesOf([page], fig, () => false, null)
    const first = texts.find((t) => t.ks.includes(0))!
    expect([first.why, first.withLabel ?? false]).toEqual(['decoration', false])
    expect(fig.units[1]!.decorated).toBe('label')
    expect([
      texts.find((t) => t.ks.includes(2))?.why ?? null,
      fig.units[2]!.decorated,
      fig.units[3]!.decorated,
    ]).toEqual([null, undefined, undefined])
  })
  it('makes an item’s marker its label, never its text: "A. 12:30 PM in the car", an item of a list (2411.13093v4 p19)', () => {
    // (each marker with the next item's, one under the other at one left edge: a list)
    for (const [marker, next] of [
      ['A.', 'B.'],
      ['c)', 'd)'],
      ['(b)', '(c)'],
      ['1.', '2.'],
      ['-', '-'],
    ]) {
      const { page, fig } = pageOf([body(`${marker} 12:30 PM in the car`), body(`${next} 1:30 PM in the canteen`)])
      const [t, u, ...rest] = figureLinesOf([page], fig, () => false, null)
      expect(rest).toEqual([])
      const G = page.glyphs as Glyph[]
      expect(t!.label.map((g) => G[g]!.u).join('')).toBe(marker)
      expect(u!.label.map((g) => G[g]!.u).join('')).toBe(next)
      expect(t!.order).toHaveLength(1)
      const text = t!.order[0] as { t: 'text'; glyphs: number[] }
      expect(text.glyphs.map((g) => G[g]!.u).join('')).toBe('12:30PMinthecar')
    }
    // (no marker: a word, an abbreviation, a number with its unit, a marker alone)
    for (const text of ['An option in the car', 'e.g. in the car', '12.5 km from here', 'A.']) {
      const { page, fig } = pageOf([body(text)])
      expect(figureLinesOf([page], fig, () => false, null)).toEqual([])
    }
  })
  it('joins a list’s marker no run holds to no line of the column before it, however near (2111.09276v1 p8)', () => {
    // (Figure 5: two columns of a list, the second's bullets set in a symbol face no run holds, three quarters of an em before
    // their items, the first column's word "furniture" ending 0.62 pt before one of them: the bullet joined that line as the
    // nearest, one cluster with the word, and the word and the bullet were kept as one formula. A list's marker opens its item's
    // line: it joins none that begins before it)
    const width = (s: string) => [...s].reduce((w, u) => w + (u === ' ' ? 3 : 5 + (u.codePointAt(0)! % 3)), 0)
    const at = 190
    const row = (left: string, right: string, end: number) => [
      { text: left, font: 'NimbusRomNo9L-Regu', x: end - width(left) },
      { text: '•', font: 'SymbolMT', run: false, x: at },
      { text: right, font: 'NimbusRomNo9L-Regu', x: at + 5 + 7.5 },
    ]
    const { page, fig } = pageOf([
      row('Wipe down the boards', 'Choose a light stain', at - 0.6),
      row('Sand the top', 'Apply the coat', at - 40),
      row('Rinse the cloth', 'Let it dry', at - 30),
    ])
    const G = page.glyphs as Glyph[]
    const texts = figureLinesOf([page], fig, () => false, null)
    // (no line holds a bullet: the first column's lines are plain words, the bullets the page's ink where they stand)
    expect(texts.flatMap((t) => t.els.map((e) => [e.kind, e.glyphs.map((g) => G[g]!.u).join('')]))).toEqual([])
    expect(
      texts.flatMap((t) => [...t.claimed, ...t.order.flatMap((o) => (o.t === 'text' ? o.glyphs : []))]),
    ).not.toContain(G.findIndex((g) => g.u === '•'))
  })
  it('keeps a formula’s raised star with its formula, though stars stand in a column before another column’s words (2610.10492v1 p10)', () => {
    // (a legend's "Model c∗1" over "Model c∗2", the star a superscript no run holds, the next column's entries on the same rows:
    // a star in MARKER's class, in a column, a line of words after it; but raised off its row's baseline, no list's marker)
    const row = (n: string) => [
      { text: 'Model c', font: 'NimbusRomNo9L-Regu', x: 129 },
      { text: '∗', font: 'CMSY7', run: false, size: 7, dy: 3.5 },
      { text: n, font: 'CMR7', run: false, size: 7, dy: -1.5 },
      { text: 'IBM model run', font: 'NimbusRomNo9L-Regu', x: 184 },
    ]
    const { page, fig } = pageOf([row('1'), row('2')])
    const G = page.glyphs as Glyph[]
    const els = figureLinesOf([page], fig, () => false, null).flatMap((t) =>
      t.els.map((e) => [e.kind, e.glyphs.map((g) => G[g]!.u).join('')]),
    )
    expect(els).toEqual([
      ['math', 'c∗1'],
      ['math', 'c∗2'],
    ])
  })
  it('reads options set as a grid as a list: the next marker one apart on one baseline or at one left edge (2411.13093v4 p19)', () => {
    // (A. B. / C. D.: two options a row, A over C and B over D, at two left edges)
    const { page, fig } = pageOf([
      [
        { text: 'A. 12:30 PM in the car.', font: 'NimbusRomNo9L-Regu' },
        { text: 'B. 12:30 PM in the canteen.', font: 'NimbusRomNo9L-Regu', x: 260 },
      ],
      [
        { text: 'C. 12:30 PM in the classroom.', font: 'NimbusRomNo9L-Regu' },
        { text: 'D. 12:00 PM in the classroom.', font: 'NimbusRomNo9L-Regu', x: 260 },
      ],
    ])
    const G = page.glyphs as Glyph[]
    const texts = figureLinesOf([page], fig, () => false, null)
    expect(texts.map((t) => t.label.map((g) => G[g]!.u).join('')).sort()).toEqual(['A.', 'B.', 'C.', 'D.'])
    for (const t of texts)
      expect(t.order.every((o) => o.t !== 'text' || !/^[A-D]\./u.test(o.glyphs.map((g) => G[g]!.u).join('')))).toBe(
        true,
      )
  })
  it('reads the enumerators LaTeX’s list counters print: roman numerals, a number of any length, letters, bullets and dashes', () => {
    // (\roman and \Roman's "ii." and "IV)", "(iii)"; \arabic's past 999; "i." an \alph's or a \roman's, either list)
    for (const [marker, next] of [
      ['ii.', 'iii.'],
      ['IV)', 'V)'],
      ['(iii)', '(iv)'],
      ['1000.', '1001.'],
      ['i.', 'ii.'],
      ['i.', 'j.'],
      ['•', '•'],
    ]) {
      const { page, fig } = pageOf([body(`${marker} the first item here`), body(`${next} the second item here`)])
      const G = page.glyphs as Glyph[]
      expect(figureLinesOf([page], fig, () => false, null).map((t) => t.label.map((g) => G[g]!.u).join(''))).toEqual([
        marker,
        next,
      ])
    }
  })
  it('reads no label where no list stands: an initial opening a reference’s line, a bracket’s end (2609.19644v1 pp. 66, 70)', () => {
    // ("S. Smith and P. Li. A title" alone; "64) and the rest" with no "63)" or "65)"; "A." and "C." are no list)
    for (const lines of [
      ['S. Smith and P. Li. A title'],
      ['64) and the rest of it'],
      ['A. the first one', 'C. the third one'],
    ]) {
      const { page, fig } = pageOf(lines.map(body))
      expect(figureLinesOf([page], fig, () => false, null).flatMap((t) => t.label)).toEqual([])
    }
  })
  it('begins an item at each marker: an item of two lines one text with its label, the next item its own', () => {
    const { page, fig } = pageOf([
      body('A. all of the foun-'),
      [{ text: 'dation models', font: 'NimbusRomNo9L-Regu', x: 84 }],
      body('B. the second option'),
    ])
    const texts = figureLinesOf([page], fig, () => false, null)
    const G = page.glyphs as Glyph[]
    expect(texts.map((t) => [t.ks, t.label.map((g) => G[g]!.u).join('')])).toEqual([
      [[0, 1], 'A.'],
      [[2], 'B.'],
    ])
  })
  it('reads two fragments of a justified line across its stretched space as one line of its paragraph; a gutter under a title never', () => {
    // (a justified block: its second line set in two runs 8 pt apart, past the run gap, the line over it with ink across that
    // gap: one line, the paragraph whole)
    const just = pageOf([
      justified(['a quick brown fox jumps over', 'x'], 249)[0]!,
      [
        { text: 'lazy dogs while.', font: 'NimbusRomNo9L-Regu' },
        { text: 'The others run', font: 'NimbusRomNo9L-Regu', x: 170 },
      ],
      body('away from it'),
    ])
    const [t, ...rest] = figureLinesOf([just.page], just.fig, () => false, null)
    expect(rest).toEqual([])
    expect(t!.ks).toEqual([0, 1, 2, 3])
    // (a title over two columns: the row under the first has the gutter too: two columns, each its own paragraph)
    const cols = pageOf([
      body('a title set over both of the columns here'),
      [
        { text: 'the left col-', font: 'NimbusRomNo9L-Regu' },
        { text: 'the right col-', font: 'NimbusRomNo9L-Regu', x: 190 },
      ],
      [
        { text: 'umn goes on', font: 'NimbusRomNo9L-Regu' },
        { text: 'umn goes on', font: 'NimbusRomNo9L-Regu', x: 190 },
      ],
    ])
    expect(figureLinesOf([cols.page], cols.fig, () => false, null).map((x) => x.ks)).toEqual([
      [1, 3],
      [2, 4],
    ])
  })
  it('frees a paragraph’s line its own lines crowd, and makes a framed stretch of one an element (2609.19644v1 p58)', () => {
    const { page, fig } = pageOf(
      justified(['the quick brown fox jumps over the', 'lazy dogs while Garza et al. run', 'away from it']),
    )
    const G = page.glyphs as Glyph[]
    // (the second line's band meets a glyph of the first: its own paragraph's; and a frame round "Garza et al.")
    const at = G.findIndex((g) => g.u === 'G')
    const dot = G.findIndex((g, i) => i > at && g.u === '.')
    const frame = rect(G[at]!.x0 - 1, 683, G[dot]!.x1 + 1, 695)
    fig.units[1]!.why = 'crowded'
    fig.met.set(1, { items: [{ g: 2 }, boxMet(0, frame)], under: null })
    const [t] = figureLinesOf([page], fig, () => false, null)
    expect(t!.ks).toEqual([0, 1, 2])
    // (no ink keeps it crowded; a word of it its decoration holds keeps it whole, §18.61)
    expect(t!.why).toBe('decoration')
    expect(t!.els.map((e) => [e.kind, e.boxes])).toEqual([['cite', [0]]])
  })
  it('makes a framed citation an element where its brackets’ and commas’ ink crosses the frame (2609.19644v1 p58)', () => {
    // (Preview's link frame round "(Garza et al.," is tight on the words: the bracket's ink 0.7 pt left of it, the comma's
    // 0.4 pt right; the letters' ink inside)
    const { page, fig } = pageOf(
      justified(['a quick brown fox jumps over the', 'lazy dogs (Garza et al., 2021) run', 'away from it']),
    )
    const G = page.glyphs as Glyph[]
    const a = G.findIndex((g) => g.u === '(')
    const c = G.findIndex((g, i) => g.u === ',' && i > a)
    const frame = rect(G[a]!.x0 + 0.7, 683, G[c]!.x1 - 0.4, 695)
    fig.units[1]!.why = 'crowded'
    fig.met.set(1, { items: [boxMet(0, frame)], under: null })
    const [t, ...rest] = figureLinesOf([page], fig, () => false, null)
    expect(rest).toEqual([])
    expect(t!.ks).toEqual([0, 1, 2])
    // (no ink keeps it crowded; a word of it its decoration holds keeps it whole, §18.61)
    expect(t!.why).toBe('decoration')
    expect(t!.els.map((e) => [e.kind, e.glyphs.map((g) => G[g]!.u).join('')])).toEqual([['cite', '(Garzaetal.,']])
  })
  it('reads a frame its paragraph’s runs each met once: its box on its element once', () => {
    const { page, fig } = pageOf(
      justified(['the quick brown fox jumps over the', 'lazy dogs while Garza et al. run', 'away from it']),
    )
    const G = page.glyphs as Glyph[]
    const at = G.findIndex((g) => g.u === 'G')
    const dot = G.findIndex((g, i) => i > at && g.u === '.')
    const frame = rect(G[at]!.x0 - 1, 683, G[dot]!.x1 + 1, 695)
    for (const k of [0, 1, 2]) {
      fig.units[k]!.why = 'crowded'
      fig.met.set(k, { items: [boxMet(0, frame)], under: null })
    }
    const [t, ...rest] = figureLinesOf([page], fig, () => false, null)
    expect(rest).toEqual([])
    expect(t!.ks).toEqual([0, 1, 2])
    // (no ink keeps it crowded; a word of it its decoration holds keeps it whole, §18.61)
    expect(t!.why).toBe('decoration')
    expect(t!.els.map((e) => [e.kind, e.boxes])).toEqual([['cite', [0]]])
  })
  it('gives a frame on another line its own element, never one an element of this line spans across (2609.19644v1 p58)', () => {
    // (two citations on two lines of a paragraph, one frame under the other: each line's frame its own citation's)
    const T = 'NimbusRomNo9L-Regu'
    const { page, fig } = pageOf([
      [
        { text: 'the quick', font: T, x: 72 },
        { text: 'Garza et al.', font: T, x: 128 },
        { text: 'jumps over the foun-', font: T, x: 199 },
      ],
      [
        { text: 'dation of a', font: T, x: 76 },
        { text: 'Woo', font: T, x: 137 },
        { text: 'while run', font: T, x: 155 },
      ],
    ])
    // (the second line's frame, round "Woo", inside the first line's citation's extent across)
    fig.units[1]!.why = 'crowded'
    fig.met.set(1, { items: [boxMet(0, rect(127, 697, 197, 709))], under: null })
    fig.units[4]!.why = 'crowded'
    fig.met.set(4, { items: [boxMet(1, rect(136, 683, 153, 695))], under: null })
    const [t] = figureLinesOf([page], fig, () => false, null)
    expect(t!.ks).toEqual([0, 1, 2, 3, 4, 5])
    // (no ink keeps it crowded; a word of it its decoration holds keeps it whole, §18.61)
    expect(t!.why).toBe('decoration')
    expect(t!.els.map((e) => [e.kind, e.boxes])).toEqual([
      ['cite', [0]],
      ['cite', [1]],
    ])
    // (lines so close that the second line's frame reaches into the first one's band: its middle on its own line, its own
    // citation's still, 2609.19644v1 p3)
    fig.met.set(4, { items: [boxMet(1, rect(136, 683, 153, 699))], under: null })
    const [u] = figureLinesOf([page], fig, () => false, null)
    expect(u!.els.map((e) => [e.kind, e.boxes])).toEqual([
      ['cite', [0]],
      ['cite', [1]],
    ])
  })
  it('reads a paragraph’s line break as a word’s end: a framed stretch ending one line or starting the next is an element', () => {
    const { page, fig } = pageOf(
      justified(['the quick brown fox jumps over the', 'lazy dogs while the others run', 'away from it']),
    )
    const G = page.glyphs as Glyph[]
    // (a frame round "the", the first line's last word, and one round "lazy", the second line's first)
    const first = G.flatMap((g, i) => (g.y === 700 && !g.blank ? [i] : [])).slice(-3)
    const second = G.flatMap((g, i) => (g.y === 686 && !g.blank ? [i] : [])).slice(0, 4)
    const end = rect(G[first[0]!]!.x0 - 1, 697, G[first[2]!]!.x1 + 1, 709)
    const start = rect(G[second[0]!]!.x0 - 1, 683, G[second[3]!]!.x1 + 1, 695)
    fig.units[0]!.why = 'crowded'
    fig.units[1]!.why = 'crowded'
    fig.met.set(0, { items: [boxMet(0, end)], under: null })
    fig.met.set(1, { items: [boxMet(1, start)], under: null })
    const [t] = figureLinesOf([page], fig, () => false, null)
    expect(t!.ks).toEqual([0, 1, 2])
    // (no ink keeps it crowded; a word of it its decoration holds keeps it whole, §18.61)
    expect(t!.why).toBe('decoration')
    expect(t!.els.map((e) => [e.kind, e.boxes, e.glyphs.map((g) => G[g]!.u).join('')])).toEqual([
      ['cite', [0], 'the'],
      ['cite', [1], 'lazy'],
    ])
  })
})

describe("F3's `script`: a figure text the engine cannot draw as it was set is the original's (2026-11-11)", () => {
  // (glyphs of one text in its order: [character, font, size, x0, x1, baseline], their ink 0.7 of the size up and 0.2 down)
  const gl = (spec: [string, string, number, number, number, number][]) =>
    spec.map(([u, font, size, x0, x1, y]) => ({
      u,
      font,
      size,
      x0,
      x1,
      y,
      top: y + 0.7 * size,
      bottom: y - 0.2 * size,
      ix0: x0,
      ix1: x1,
    }))
  const text = (n: number) => ({ order: [{ t: 'text' as const, glyphs: [...Array(n).keys()] }], els: [] })
  it("keeps 2610.22214v1 p4's a_mn x_n = b_m: its subscripts smaller and off the row's baseline (ink-units.mjs scriptsOf)", () => {
    const G = gl([
      ['a', 'CMMI10', 6, 100, 103, 650],
      ['m', 'CMMI7', 4.2, 103, 106, 648.5],
      ['n', 'CMMI7', 4.2, 106, 108, 648.5],
      ['x', 'CMMI10', 6, 110, 113, 650],
      ['n', 'CMMI7', 4.2, 113, 115, 648.5],
      ['b', 'CMMI10', 6, 120, 123, 650],
      ['m', 'CMMI7', 4.2, 123, 126, 648.5],
    ])
    expect(setApart(text(7), G as never)).toBe(true)
    // (a row of one size on one baseline holds none)
    expect(setApart(text(1), G as never)).toBe(false)
  })
  it('keeps no glyph a hair smaller and lower: a plotting program\'s face, no script (2610.19274v1 p35\'s "SSIM vs C")', () => {
    const G = gl([
      ['S', 'DejaVuSans', 9.11, 100, 105, 712.89],
      ['S', 'DejaVuSans', 9.11, 105, 110, 712.89],
      ['v', 'DejaVuSans', 9.11, 112, 116, 712.89],
      ['C', 'DejaVuSans-Oblique', 9.06, 120, 126, 712.66],
    ])
    expect(setApart(text(4), G as never)).toBe(false)
  })
  it('keeps a superscript inside the text (cm³), never a note mark after a word (a raised ∗, a number at the end)', () => {
    const word = (mark: string, then: boolean) =>
      gl([
        ['c', 'Arial', 6, 100, 103, 650],
        ['m', 'Arial', 6, 103, 107, 650],
        [mark, 'Arial', 4.2, 107, 109, 652.5],
        ...(then
          ? ([
              ['k', 'Arial', 6, 112, 115, 650],
              ['m', 'Arial', 6, 115, 119, 650],
            ] as [string, string, number, number, number, number][])
          : []),
      ])
    expect(setApart(text(5), word('3', true) as never)).toBe(true)
    expect(setApart(text(3), word('1', false) as never)).toBe(false)
    expect(setApart(text(5), word('∗', true) as never)).toBe(false)
  })
  it("keeps 2610.20947v1 p3's μ̂: a formula's hat over its μ (two fonts, no text accent), its element's glyphs read too", () => {
    const G = gl([
      ['ˆ', 'CMR10', 6.5, 233.5, 236, 195.35],
      ['μ', 'CMMI10', 6.5, 232.5, 237.7, 195.08],
      ['a', 'Times', 6.5, 240, 243, 195.08],
      ['l', 'Times', 6.5, 243, 245, 195.08],
    ])
    // (the hat's ink over the μ's: its bottom at 199.0, the μ's top at its x-height)
    G[0]!.bottom = 199.0
    G[1]!.top = 197.9
    const t = {
      order: [
        { t: 'el' as const, i: 0 },
        { t: 'text' as const, glyphs: [2, 3] },
      ],
      els: [{ kind: 'math' as const, glyphs: [0, 1], boxes: [] }],
    }
    expect(setApart(t, G as never)).toBe(true)
  })
  it('keeps no code quote beside a letter: its ink beside the letter\'s, not over it (2608.06701v1 p1\'s "`rg`")', () => {
    // (a backtick after a g, the g's advance past the quote's middle: the quote's ink stands beside the g's, past its ink's end)
    const G = gl([
      ['r', 'Arial', 6, 100, 102.6, 650],
      ['g', 'Arial', 6, 102.6, 107.5, 650],
      ['`', 'Arial', 6, 105.8, 108, 650],
    ])
    G[1]!.ix1 = 105.7
    G[2]!.ix0 = 106.3
    G[2]!.bottom = 654.5
    G[1]!.top = 653.2
    expect(setApart(text(3), G as never)).toBe(false)
  })
  it('reads an accent against its own row\'s glyphs: a quote over the row under it is none (2608.06701v1 p1\'s "`rg`")', () => {
    // (two rows: a backtick on the first, its ink over a letter of the second, a row's pitch under it)
    const G = gl([
      ['u', 'Arial', 6, 100, 103, 660],
      ['`', 'Arial', 6, 103, 105, 660],
      ['r', 'Arial', 6, 103, 106, 652],
      ['g', 'Arial', 6, 106, 109, 652],
    ])
    G[1]!.bottom = 664.5
    const t = {
      order: [
        { t: 'text' as const, glyphs: [0, 1] },
        { t: 'br' as const, end: 'space' as const },
        { t: 'text' as const, glyphs: [2, 3] },
      ],
      els: [],
    }
    expect(setApart(t, G as never)).toBe(false)
  })
  it('keeps no text accent TeX set over its letter (Física: the accent joins its letter, accents.mjs accentOver)', () => {
    // (OT1's acute set over a dotless i in one font, its advance centred on the letter's: the reading's one character)
    const G = gl([
      ['F', 'CMR10', 10, 100, 106, 600],
      ['´', 'CMR10', 10, 106.2, 110.8, 600],
      ['ı', 'CMR10', 10, 106, 111, 600],
      ['s', 'CMR10', 10, 111, 115, 600],
    ])
    G[1]!.bottom = 606.5
    expect(setApart(text(4), G as never)).toBe(false)
  })
  it("leaves a text translated where a neighbour's smaller text stands in its band: its own glyphs alone (2602.23285v2 p9)", () => {
    // ("Ours (Continuous modeling)" and a view's smaller caption under it, two units: the text's own glyphs one size, one baseline)
    const { page, fig } = pageOf([
      [
        { text: 'Ours (Continuous modeling)', font: 'DejaVuSans', size: 8 },
        { text: 'view: T', font: 'DejaVuSans', size: 5, dy: -2, x: 110 },
      ],
    ])
    const texts = figureLinesOf([page], fig, () => false, null)
    expect(fig.units.map((u) => u.script)).toEqual([undefined, undefined])
    expect(texts.every((t) => t.why !== 'script')).toBe(true)
  })
})

// A figure's title with a logo set between two of its words: "Agent Tool + [logo]ITAL + Model 5" (a logo of filled paths standing
// for a letter, the word's other letters glyphs after it). The logo is no glyph and holds none of the text's: the relation
// reading judges it other ink, which keeps nothing (§18.36 step 2), and the text is laid in its own room, the whole of its line,
// as if the logo were not there: a translation of another length stands over it. The original's relation is the logo's place
// IN the line, between two words, as an inline graphic is a piece of a paragraph's line: carried as an element of the text at
// that place (its ink moved with the translation, never sent as a word), the translation never stands over it. Recorded with
// `it.fails` (2026-11-25): the geometry that would tell it from ink not the text's (its whole path inside the gap and the
// line's box) misjudges the case itself, the logo standing taller than its line by either reading of the box (its glyphs'
// ink, the reading's band); a hole to rule, not yet a rule. Content of our own.
describe('figure-lines: ink between two of a figure text’s own words on its line, holding none of them (an inline logo)', () => {
  const T = 'TimesNewRomanPS-BoldMT'
  /** the title on one line: its words, the logo's room 12 pt wide after "+ " (three word spaces), its paths there */
  const titled = () => {
    const { page, fig } = pageOf([[{ text: 'Agent Tool +    ITAL + Model 5', font: T, x: 100, gaps: true }]])
    const g = page.glyphs as Glyph[]
    const plus = g.findIndex((x) => x.u === '+')
    const i = g.findIndex((x) => x.u === 'I')
    // (the logo: three filled paths inside the band of the line, between the "+" and the "I", holding no glyph's ink centre)
    const a = g[plus]!.x1 + 1,
      b = g[i]!.x0 - 0.3
    const parts = [
      rect(a, 700, a + 4, 708, { fill: true, stroke: false }),
      rect(a + 3, 700, b, 708, { fill: true, stroke: false }),
      rect(a + 1, 704, a + 3, 706, { fill: true, stroke: false }),
    ]
    fig.units[0]!.why = 'crowded'
    fig.met.set(0, { items: parts.map((s, j) => boxMet(j, s)), under: null })
    return { page, fig, g, plus, i }
  }
  it('lays the title translated (the case’s premise: no ink but its own double keeps a figure text, step 2)', () => {
    const { page, fig } = titled()
    const [t, ...rest] = figureLinesOf([page], fig, () => false, null)
    expect(rest).toEqual([])
    expect(t!.why).toBeNull()
  })
  it.fails('carries the logo as an element of the text where it stands, between the words its ink stands between', () => {
    const { page, fig, g, plus, i } = titled()
    const [t] = figureLinesOf([page], fig, () => false, null)
    // (one element holding the logo's three paths, no glyph of the text's; in the text's order after the "+" and before the "I")
    expect(t!.els.map((e) => [e.glyphs, [...e.boxes].sort()])).toEqual([[[], [0, 1, 2]]])
    const at = t!.order.findIndex((o) => o.t === 'el')
    const before = t!.order.slice(0, at).flatMap((o) => (o.t === 'text' ? o.glyphs : []))
    const after = t!.order.slice(at + 1).flatMap((o) => (o.t === 'text' ? o.glyphs : []))
    expect([before.at(-1) === plus || g[before.at(-1)!]!.blank, after.find((j) => !g[j]!.blank)]).toEqual([true, i])
  })
  it('leaves a shape beside the line’s first or last word as it is: an icon before a label is none of it (F0, step 2)', () => {
    // (the control: the same paths before the title's first word, standing between none of its words: no element, laid)
    const { page, fig } = pageOf([[{ text: 'Agent Tool + ITAL + Model 5', font: T, x: 120 }]])
    fig.units[0]!.why = 'crowded'
    fig.met.set(0, { items: [boxMet(0, rect(104, 700, 116, 708, { fill: true, stroke: false }))], under: null })
    const [t] = figureLinesOf([page], fig, () => false, null)
    expect([t!.why, t!.els]).toEqual([null, []])
  })
})

describe('figure-lines: a line’s runs of words are one text only where that text is whole (§18.131)', () => {
  const T = 'Times',
    B = 'Times-Bold'
  /** "Our" and "Agentic System", a word space the file types between them */
  const phrase = () =>
    pageOf([
      [
        { text: 'Our ', font: T },
        { text: 'Agentic System', font: B },
      ],
    ])
  const ks = (p: { page: TodayPage; fig: TodayFigures }) =>
    figureLinesOf([p.page], p.fig, () => false, null).map((t) => [t.ks, t.why])
  it('joins them where nothing of the text would stay behind (the premise)', () => {
    expect(ks(phrase())).toEqual([[[0, 1], null]])
  })
  it('keeps its runs where a decoration holds a word of it: never the whole line the original’s for the join', () => {
    const p = phrase()
    const g = p.glyphs.filter((x) => x.font === B && x.x0 < p.glyphs.at(-6)!.x0 && !x.blank)
    p.fig.met.set(1, { items: [boxMet(0, rect(g[0]!.x0 - 0.5, 696, g.at(-1)!.x1 + 0.5, 709))], under: null })
    expect(ks(p).every(([k]) => (k as number[]).length === 1)).toBe(true)
  })
  it('keeps its runs where a hat in one stands over a letter of the other', () => {
    const p = pageOf([
      [
        { text: 'Our ', font: T },
        { text: 'xˆ to', font: B },
      ],
    ])
    const [x, hat] = [p.glyphs[4]!, p.glyphs[5]!]
    Object.assign(hat, {
      x0: x.x1 - 0.1,
      x1: x.x1,
      ix0: x.ix0,
      ix1: x.ix1,
      bottom: x.top,
      top: x.top + 2,
      font: 'CMR10',
    })
    expect(setApart({ order: [{ t: 'text', glyphs: [4, 5] }], els: [] }, p.glyphs as never)).toBe(true)
    expect(ks(p)).toEqual([])
  })
  it('keeps its runs where a glyph no line took stands under it', () => {
    const p = pageOf([
      [
        { text: 'Our ', font: T },
        { text: 'Agentic System', font: B },
      ],
      [{ text: 'k', font: T, x: 90, dy: 8, size: 6, run: false }],
    ])
    expect(ks(p)).toEqual([])
  })
  it('keeps two runs another run is drawn between: labels of two rows side by side, each drawn whole', () => {
    const p = pageOf([
      [{ text: 'Our ', font: T }],
      [{ text: 'Team', font: T }],
      [{ text: 'Agentic System', font: B, x: 92, dy: 28 }],
    ])
    expect(p.glyphs.at(-1)!.y).toBe(700)
    expect(ks(p)).toEqual([])
  })
  describe('a node’s rows of several colours', () => {
    const RED = 255
    /** two centred rows in a box, each its runs' words and fills; a ground under the second row's words `on`; the first letter
     *  `unread` a glyph no run holds, of a face whose map does not read it */
    const node = (rows: [string, number][][], on?: string, unread?: string) => {
      const p = pageOf(rows.map((r) => r.map(([text]) => ({ text, font: T }))))
      let at = 0
      rows.forEach((r, n) => {
        const gs = p.glyphs.filter((g) => g.y === 700 - 14 * n)
        const by = 150 - (gs[0]!.x0 + gs.at(-1)!.x1) / 2
        for (const g of gs) Object.assign(g, { x0: g.x0 + by, x1: g.x1 + by, ix0: g.ix0 + by, ix1: g.ix1 + by })
        for (const [text, fill] of r) {
          const run = p.glyphs.slice(at, at + text.length)
          at += text.length
          for (const g of run) Object.assign(g, { fill })
          if (text.trim() === on)
            Object.assign(p.page, { boxes: [run[0]!.x0 - 1, 683, run.at(-1)!.x1 + 1, 695], paths: [0] })
        }
      })
      if (unread) {
        const at = p.glyphs.findIndex((g) => g.u === unread)
        Object.assign(p.glyphs[at]!, { nu: true })
        p.fig.glyphs[0]!.delete(at)
      }
      p.fig.units.forEach((u) => {
        u.x = p.glyphs[[...p.fig.glyphs[0]!].find(([, k]) => k === u.k)![0]]!.x0
      })
      p.fig.holds = [{ p: 1, b: 9, ks: p.fig.units.map((u) => u.k), shape: rect(40, 670, 260, 715) }]
      return ks(p)
    }
    const SECOND: [string, number][] = [
      ['is ', 0],
      ['then set', RED],
    ]
    it('are one text where a row changes its colour inside it', () => {
      expect(node([[['the shared mask', 0]], SECOND])).toEqual([[[0, 1, 2], null]])
    })
    it('are each their own where a glyph of one is one its font vouches for no reading of, the other row one still', () => {
      expect(node([[['the shared mask', 0]], SECOND], undefined, 'm')).toEqual([[[1, 2], null]])
    })
    it('are each their own where the colour changes at their breaks alone, whatever letter a row begins with', () => {
      expect(node([[['the shared mask', 0]], [['is then set', RED]]])).toEqual([])
    })
    it('are each their own where a ground stands under a part of one, or under one of them', () => {
      expect(node([[['the shared mask', 0]], SECOND], 'then set')).toEqual([])
      const first: [string, number][] = [
        ['a ', 0],
        ['mask', RED],
      ]
      expect(node([first, [['is then set', 0]]])).toEqual([[[0, 1, 2], null]])
      expect(node([first, [['is then set', 0]]], 'is then set')).toEqual([[[0, 1], null]])
    })
  })
})
