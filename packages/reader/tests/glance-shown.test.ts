// What a reader sees of a page under its glance, and copies of it, read, laid over and painted for real but for the typesetter's own
// work: a page of a PDF written here, drawn by PDF.js, and at a point of it the pixel that is on top. Nothing here says how the
// glance holds a page: `opened` alone knows how it is begun, and how its language is changed.
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Lay, Page } from '../src/compose/page.ts'
import { layerText } from '../src/compose/text.ts'
import { type GlanceDeps, glance } from '../src/glance/glance.ts'
import type { Stack } from '../src/stack/stack.ts'
import { drawing } from './drawing.ts'
import { pdf } from './export/pdf-build.ts'

/** how a page is set in its file: turned (its /Rotate), its box from `at` on, its points `unit` of a point's each */
type Way = { turn: 0 | 90 | 180 | 270; at?: [number, number]; unit?: number }
const LEVEL: Way = { turn: 0 }
/** a PDF of one page of these drawing commands, its faces /R, its text's, /B, that in bold, and /M, its mathematics': every letter half
 *  its size wide. Whatever way it is set, its reader sees it 600 wide and 800 high, what is drawn level and at the same places: a
 *  paper that turns a page sets what is on it turned back */
const paper = (content: string, { turn, at: [x, y] = [0, 0], unit = 1 }: Way) => {
  const back = {
    0: [1, 0, 0, 1, x, y],
    90: [0, 1, -1, 0, x + 800, y],
    180: [-1, 0, 0, -1, x + 600, y + 800],
    270: [0, -1, 1, 0, x, y + 600],
  }
  const [w, h] = turn % 180 ? [800, 600] : [600, 800]
  return pdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 2000 2000] /CropBox [${x} ${y} ${x + w} ${y + h}] /Rotate ${turn} /UserUnit ${unit} /Contents 4 0 R /Resources << /Font << /R 5 0 R /B 6 0 R /M 7 0 R >> >> >>`,
    { dict: '', data: `${back[turn].join(' ')} cm ${content}` },
    ...['CMR10', 'CMBX10', 'CMMI10'].map(
      (name) =>
        `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /FirstChar 32 /LastChar 126 /Widths [250 ${'500 '.repeat(94)}] >>`,
    ),
  ])
}
const text = (x: number, y: number, s: string, face = 'R') => `BT /${face} 10 Tf ${x} ${y} Td (${s}) Tj ET `
const [LINE, NEXT] = [
  'We measured the two groups of adults with care and',
  'wrote down every measurement for each of the groups',
]

let sees: ReturnType<typeof drawing>
beforeEach(() => {
  sees = drawing()
  Element.prototype.animate = (() => ({ finished: Promise.resolve() })) as never
})
afterEach(() => sees.end())

/** PDF.js's builder of a text layer, as its spans stand for a copy: one an item, and a break at a line's end */
class TextLayerBuilder {
  div = Object.assign(document.createElement('div'), { className: 'textLayer' })
  readonly told: {
    pdfPage: { streamTextContent(): ReadableStream }
    highlighter: { setTextMapping(d: Element[]): void }
  }
  constructor(told: TextLayerBuilder['told']) {
    this.told = told
  }
  async render() {
    const { value } = await this.told.pdfPage.streamTextContent().getReader().read()
    const spans = (value as { items: { str: string; hasEOL: boolean }[] }).items.map(({ str, hasEOL }) => {
      const span = Object.assign(document.createElement('span'), { textContent: str })
      this.div.append(span, ...(hasEOL ? ['\n'] : []))
      return span
    })
    this.told.highlighter.setTextMapping(spans)
  }
  cancel() {}
}
type Member = {
  text: string
  label?: object
  els?: [string, { ink: number[][]; copy: string; keep?: 1 }][]
  lines: number[][]
  room?: { next?: number; runs?: [number, number, number][] }
}
/** a page of these commands with its glance over it, once all of it is there: what is seen at a point of the page (its foot
 *  zero), and the words set on it; each translation set a line on each of its original's baselines (a formula's between them aside), and on past the last while
 *  the room it is told of lets it, eight lines at most, its formulas after the words of its first. `bare`: whether the page can be painted without its text; `way`: how it is set */
async function opened(content: string, bare = true, way = LEVEL) {
  const doc = await getDocument({ data: paper(content, way), verbosity: 0 }).promise
  const page = await doc.getPage(1)
  const viewport = page.getViewport({ scale: 1 / page.userUnit })
  const canvas = Object.assign(document.createElement('canvas'), { width: 600, height: 800 })
  await page.render({ canvas, viewport }).promise
  if (!bare) page.render = () => ({ promise: Promise.reject(new Error('not painted')), cancel() {} }) as never
  const slot = document.createElement('div')
  document.body.replaceChildren(slot)
  const heard: ((e: object) => void)[] = []
  let lang = 'fr'
  /** what lies over the page, one picture in another's place */
  let has = ''
  const cover = async (): Promise<void> => {
    const next = one.cover(1)
    if (!next || next.key === has) return
    const el = await next.over({ signal: new AbortController().signal, over: !!has })
    if (!el) return
    slot.replaceChildren(el)
    has = next.key
    for (const f of [...heard]) f({ n: 1, seen: [0, 0, 600, 800] })
    void cover()
  }
  const stack = {
    pages: 1,
    inView: () => true,
    main: () => 1,
    stands: () => true,
    page: () => slot,
    viewport: () => viewport,
    showing: () => 'original',
    pixels: () => canvas,
    covering: () => has || null,
    turn: async (_n: number, _key: string, _signal: AbortSignal, f: () => unknown) => f(),
    on: (type: string, f: (e: object) => void) => {
      if (type === 'area') heard.push(f)
      return () => heard.splice(heard.indexOf(f) >>> 0, 1)
    },
    refresh: cover,
  }
  const lay: Lay = (part, rows) => {
    const members = (part.flows as unknown as Member[][]).flat().flatMap((m, ord) => {
      const row = rows.get(m.text)
      if (!row?.ok) return []
      const marks = row.content.flatMap((x) => ('style' in x ? `[${x.style}]` : []))
      const at = m.lines.filter((l) => !l[9]).map(([, , x0 = 0, x1 = 0, base = 0]) => [x0, x1, base] as const)
      const [x0, x1, last] = at.at(-1) as [number, number, number]
      const stop = at.length > 1 ? (m.room?.runs?.at(-1)?.[1] ?? 12 * 8) : 0
      const more = Array.from({ length: 7 }, (_, k) => [x0, x1, last - 12 * (k + 1)] as const)
      const crops = (m.els ?? []).flatMap(([, e]) => (e.keep ? [] : e.ink.map((src) => ({ src, s: e.copy, k: 1 }))))
      const lines = [...at, ...more.filter(([, , base]) => last - base + 2 < stop)].map(([x0, x1, base], i) => [
        base,
        x0,
        x1,
        [
          { s: `${lang}${marks} `, face: '400 10px f', size: 10, x: x0 },
          ...(i ? [] : crops.map((c, k) => ({ ...c, x: x0 + 60 + 40 * k }))),
        ],
      ])
      return [{ ord, state: 'laid', off: m.label ? 5 : 1, lines }]
    })
    return { page: part.page, wait: { rows: [], faces: [] }, members, links: [] } as unknown as Page
  }
  const deps = {
    root: document.createElement('div'),
    stack: stack as unknown as Stack,
    doc: () => doc,
    ops: OPS,
    kit: { viewer: { TextLayerBuilder } } as never,
    served: {
      faces: { ready: async () => {}, classOf: () => 'f', familyOf: () => 'serif', fontOf: () => '100px serif' },
    } as never,
    lay: async () => lay,
    ask: async (units) => units.map((u) => ({ id: u.id, ok: true, content: u.content, by: 'mt' }) as never),
    lang: () => lang,
    classes: () => null,
    may: () => true,
    final: () => true,
    stayMs: 0,
  } satisfies GlanceDeps
  const settled = async () => {
    for (let i = 0; i < 20; i++) await new Promise((f) => setTimeout(f))
  }
  const one = glance(deps)
  one.run(true)
  await settled()
  return {
    /** the page in another language */
    async to(next: string) {
      lang = next
      one.asked()
      await settled()
    },
    /** what is set on each of those lines: the language, and the marks of the translation it is of */
    said: () => [...slot.querySelectorAll('svg text > tspan:first-child')].map((t) => t.textContent?.trim()),
    /** all its reader selects of it and copies */
    copied: () => slot.querySelector('.textLayer')?.textContent,
    /** where the reader's selection is painted over a box of the page as they see it, from the top: the page's own viewport, as the
     *  highlight has it (highlight.ts), of the box the layer states */
    painted: (box: [number, number, number, number]) => {
      const text = layerText(slot.querySelector('.textLayer') as Element)
      const [x0, y0, x1, y1] = text?.onto?.(box) ?? box
      return [viewport.convertToViewportPoint(x0, y0), viewport.convertToViewportPoint(x1, y1)].flat().map(Math.round)
    },
    /** the baselines of the translations' lines, from the top */
    lines: () =>
      [...slot.querySelectorAll('svg text > tspan:first-child')].map((t) => 800 - Number(t.getAttribute('y'))),
    /** (`drawing` measures every letter as half its size high) how much of what arXiv's page has in this box, of quite another colour than `ground`, is still seen: its letters under the
     *  covers, those of the translations aside */
    left: ([x0 = 0, y0 = 0, x1 = 0, y1 = 0]: number[], ground = [255, 255, 255]) => {
      const covers = [...slot.querySelectorAll<HTMLCanvasElement>('canvas')]
      const inked = (rgb: number[]) => ground.some((c, i) => Math.abs(c - (rgb[i] as number)) > 40)
      let [all, seen] = [0, 0]
      for (let x = x0; x < x1; x++)
        for (let y = y0; y < y1; y++) {
          const own = sees.at(canvas, x, 800 - y)
          const over = covers.map((c) => sees.at(c, (x * c.width) / 600, ((800 - y) * c.height) / 800))
          all += inked(own) ? 1 : 0
          seen += inked(over.findLast((p) => p[3] === 255) ?? own) ? 1 : 0
        }
      return seen / all
    },
  }
}

it('leaves a text in white the original’s where its ground cannot be had, and translates the black ones about it', async () => {
  const [BLUE, box] = [
    [26, 51, 153],
    [72, 589, 320, 594],
  ]
  const page = `0.1 0.2 0.6 rg 60 560 300 40 re f 0 g ${text(72, 760, '1 Methods and Materials', 'B')}${text(72, 700, 'Groups of adults.', 'B')}${text(160, 700, LINE.slice(0, 33))}${text(72, 688, NEXT)} 1 g ${text(72, 588, LINE)}${text(72, 576, NEXT)} 0 g ${text(72, 500, LINE)}${text(72, 488, NEXT)}`
  const without = await opened(page, false)
  expect(without.lines()).toEqual(expect.arrayContaining([760, 700, 500]))
  expect(without.lines()).not.toContain(588)
  // (white letters on their blue, as arXiv has them)
  expect(without.left(box, BLUE)).toBe(1)
  const on = await opened(page)
  expect(on.lines()).toContain(588)
  expect(on.left(box, BLUE)).toBeLessThan(0.1)
})

it('covers an item’s number with its text, and leaves the formula between two of its lines as it stands', async () => {
  const page = `${text(72, 700, `3. ${LINE}`)}${text(180, 676, 'x = y + z', 'M')}${text(87, 652, NEXT)}${text(87, 640, NEXT)}`
  const [number, formula, words] = [
    [70, 701, 82, 706],
    [178, 672, 230, 686],
    [87, 701, 330, 706],
  ]
  const p = await opened(page)
  expect(p.lines()).toContain(652)
  expect(p.left(number)).toBeLessThan(0.1)
  expect(p.left(words)).toBeLessThan(0.1)
  expect(p.left(formula)).toBe(1)
})

it.each<[string, Way]>([
  ['turned a quarter', { turn: 90 }],
  ['turned upside down', { turn: 180 }],
  ['turned three quarters', { turn: 270 }],
  ['its box elsewhere on its sheet', { turn: 0, at: [72, 72] }],
  ['turned, its box elsewhere, its points of another size', { turn: 90, at: [72, 36], unit: 1.5 }],
])('is the same to its reader whichever way the file sets the page: %s', async (_, way) => {
  const [BLUE, box] = [
    [26, 51, 153],
    [72, 589, 320, 594],
  ]
  // (an item and the formula between its lines; white words on a ground of their own, which is painted under their translation)
  const page = `${text(72, 700, `3. ${LINE}`)}${text(180, 676, 'x = y + z', 'M')}${text(87, 652, NEXT)}${text(87, 640, NEXT)} 0.1 0.2 0.6 rg 60 560 300 40 re f 1 g ${text(72, 588, LINE)}${text(72, 576, NEXT)}`
  const seen = async (way: Way) => {
    const p = await opened(page, true, way)
    const left = [
      [70, 701, 82, 706],
      [178, 672, 230, 686],
      [87, 701, 330, 706],
    ].map((b) => p.left(b))
    const [x0, y0, x1, y1] = p.painted([87, 640, 330, 652]) as [number, number, number, number]
    const painted = [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]
    return { lines: p.lines(), said: p.said(), left: [...left, p.left(box, BLUE)], copied: p.copied(), painted }
  }
  const level = await seen(LEVEL)
  expect(level.lines).toEqual(expect.arrayContaining([700, 652, 588]))
  expect(level.copied).toContain('fr')
  expect(level.painted).toEqual([87, 800 - 652, 330, 800 - 640])
  expect(await seen(way)).toEqual(level)
})

it('leaves the words its reader sees turned the original’s, on a page the file turns too', async () => {
  // (the file's own level words on a page it turns)
  const p = await opened(`${text(72, 700, LINE)}${text(72, 688, NEXT)} 0 1 -1 0 400 100 cm ${text(0, 0, LINE)}`, true, {
    turn: 90,
  })
  expect(p.lines().slice(0, 2)).toEqual([700, 688])
  expect([p.left([72, 701, 320, 706]), p.left([392, 101, 399, 330])]).toEqual([0, 1])
})

it('sets no line of a translation over the picture under its original, nor in the next language asked', async () => {
  const p = await opened(`0.9 0.2 0.1 rg 60 560 300 90 re f 0 g ${text(72, 700, LINE)}${text(72, 688, NEXT)}`)
  const over = () => p.lines().filter((base) => base > 560 && base < 650)
  expect([p.lines().slice(0, 2), over()]).toEqual([[700, 688], []])
  await p.to('de')
  expect([p.lines().slice(0, 2), over()]).toEqual([[700, 688], []])
})

it.each([
  ['in bold, then in a colour', [text(72, 700, 'The signal', 'B'), `1 0 0 rg ${text(72, 600, 'The signal')} 0 g `]],
  ['in a colour, then in bold', [`1 0 0 rg ${text(72, 700, 'The signal')} 0 g `, text(72, 600, 'The signal', 'B')]],
])('gives two blocks of the same words each its own translation, by what of it is set apart: %s', async (_, leads) => {
  const p = await opened(leads.map((lead, i) => lead + text(127, 700 - 100 * i, LINE)).join(''))
  const marks = leads.map((lead) => (lead.includes('/B') ? 'fr[bold]' : 'fr[colour]'))
  expect([p.lines(), p.said()]).toEqual([[700, 600], marks])
})

describe('the words its reader copies', () => {
  // (each line of a translation is its language's name here: read as one, however many there is room for)
  it('are those drawn, each once and in the page’s order: a translation in its original’s place and none of what it covers, a line that stays as arXiv has it, a display between the lines it stands between', async () => {
    const page = `${text(72, 760, '7.1')}${text(300, 760, '9.4')}${text(72, 700, LINE)}${text(72, 688, NEXT)}${text(180, 664, 'x = y + z', 'M')}${text(72, 640, NEXT)}${text(72, 628, NEXT)}${text(290, 40, '12')}`
    const p = await opened(page)
    expect(p.lines()).toEqual(expect.arrayContaining([700, 688, 640, 628]))
    // (a table's numbers, side by side, on one line; the page's own after it)
    expect(p.copied()?.replace(/(fr )+/g, 'fr ')).toBe('7.1 9.4\nfr \nx = y + z\nfr \n12\n')
  })

  it('hold a formula’s signs where it is drawn, and no word that stands beside it on the page, though set in its face', async () => {
    const page = `${text(72, 700, LINE)}${text(72, 688, 'for each of the two groups of adults and')}${text(255, 688, 'x', 'M')}${text(260, 688, '=2')}${text(273, 688, 'groups')}${text(72, 676, NEXT)}`
    const p = await opened(page)
    expect(p.lines()).toEqual(expect.arrayContaining([700, 688, 676]))
    expect(p.copied()?.replace(/(fr )+/g, 'fr ')).toBe('fr x=2 fr ')
  })

  it('are made anew with the next language’s', async () => {
    const p = await opened(`${text(72, 700, LINE)}${text(72, 688, NEXT)}`)
    expect(p.copied()).toMatch(/^(fr )+$/)
    await p.to('de')
    expect(p.copied()).toMatch(/^(de )+$/)
  })
})
