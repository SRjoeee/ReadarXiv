// Where a page's glyphs stand (glance/glyphs.ts), off the list the real PDF.js drew the page from: a page of a PDF written
// here, drawn on a context that draws nothing (where each stands beside the others, glance-pen.test.ts holds to PDF.js's own
// drawing). Every letter of its face is a half of its size wide, a blank a quarter.
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { bareOf, glyphsOf } from '../src/glance/glyphs.ts'
import { blocksOfPage } from '../src/glance/read.ts'
import { pdf } from './export/pdf-build.ts'

/** the fonts the glance's own canvas is set to, and what it tells of every character but a blank: ink from 0.05 left of where the letter
 *  begins to 0.45 right of it, from 0.2 under the baseline to 0.7 over it */
const fonts = new Set<string>()
const INK = {
  width: 50,
  actualBoundingBoxLeft: 5,
  actualBoundingBoxRight: 45,
  actualBoundingBoxAscent: 70,
  actualBoundingBoxDescent: 20,
}
beforeAll(() => {
  function measureText(this: { font: string }, said: string) {
    fonts.add(this.font)
    return said === ' ' ? { ...INK, actualBoundingBoxAscent: 0, actualBoundingBoxDescent: 0 } : INK
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ font: '', measureText } as never)
})

/** a PDF of one page of these drawing commands: its face /F, a Type 3 face /T whose letter `a` is 600 of its thousand wide
 *  and whose two blanks, 200 wide, are drawn by nothing (one states a box, one a path of no points), nor is its `d`,
 *  a Type 3 face /U whose space has its y down, two whose `a` is a minus (/V, which turns the bar it is; /W, whose box has no
 *  height), two faces as a paper has them (/R, its text's, and /M, its mathematics'), and a form /X, `form` in a space of twice
 *  the page's size */
const paper = (content: string, form = '', of = '/BBox [0 0 600 800]') =>
  pdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R /Resources << /Font << /F 5 0 R /T 6 0 R /U 11 0 R /V 14 0 R /W 16 0 R /R 18 0 R /M 19 0 R >> /XObject << /X 8 0 R >> /ExtGState << /None << /ca 0 >> /Half << /ca .5 >> >> >> >>',
    { dict: '', data: content },
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /FirstChar 32 /LastChar 126 /Widths [250 ${'500 '.repeat(94)}] >>`,
    '<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1000 1000] /FontMatrix [.001 0 0 .001 0 0] /FirstChar 97 /LastChar 100 /Widths [600 200 200 200] /Encoding << /Differences [97 /a /space /nbspace /d] >> /CharProcs << /a 7 0 R /space 9 0 R /nbspace 10 0 R /d 9 0 R >> /Resources << >> >>',
    { dict: '', data: '600 0 0 0 500 500 d1 0 0 500 500 re f' },
    {
      dict: `/Type /XObject /Subtype /Form ${of} /Matrix [2 0 0 2 10 20] /Resources << /Font << /F 5 0 R >> /XObject << /X 13 0 R >> >>`,
      data: form,
    },
    { dict: '', data: '200 0 0 0 200 500 d1' },
    { dict: '', data: '200 0 0 0 0 0 d1 f' },
    '<< /Type /Font /Subtype /Type3 /FontBBox [0 -1000 1000 0] /FontMatrix [.001 0 0 -.001 0 0] /FirstChar 97 /LastChar 97 /Widths [600] /Encoding << /Differences [97 /a] >> /CharProcs << /a 12 0 R >> /Resources << >> >>',
    { dict: '', data: '600 0 0 -500 500 0 d1 0 -500 500 500 re f' },
    {
      dict: '/Type /XObject /Subtype /Form /BBox [0 0 600 800] /Resources << /Font << /F 5 0 R >> >>',
      data: 'BT /F 10 Tf 40 50 Td (abc) Tj ET',
    },
    '<< /Type /Font /Subtype /Type3 /FontBBox [0 0 700 700] /FontMatrix [0 .001 -.001 0 .7 0] /FirstChar 97 /LastChar 97 /Widths [700] /Encoding << /Differences [97 /minus] >> /CharProcs << /minus 15 0 R >> /Resources << >> >>',
    { dict: '', data: '700 0 0 0 700 700 d1 260 0 95 700 re f' },
    '<< /Type /Font /Subtype /Type3 /FontBBox [0 0 700 0] /FontMatrix [.001 0 0 .001 0 0] /FirstChar 97 /LastChar 97 /Widths [700] /Encoding << /Differences [97 /minus] >> /CharProcs << /minus 17 0 R >> /Resources << >> >>',
    { dict: '', data: '700 0 d0 0 260 700 95 re f' },
    ...['CMR10', 'CMMI10'].map(
      (name) =>
        `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /FirstChar 32 /LastChar 126 /Widths [250 ${'500 '.repeat(94)}] >>`,
    ),
  ])

/** a canvas's context that draws nothing */
const blank = () => {
  const canvas = { width: 600, height: 800, style: {}, getContext: () => context }
  const state: Record<string | symbol, unknown> = { canvas }
  const context: object = new Proxy(state, {
    get: (_, key) =>
      key in state
        ? state[key]
        : key === 'measureText'
          ? () => ({ width: 1 })
          : /^get(Current)?Transform$/.test(String(key)) || key === 'currentTransform'
            ? () => new DOMMatrix()
            : () => undefined,
  })
  return context as CanvasRenderingContext2D
}
/** a document that hides no layer */
const ALL = { isVisible: () => true }
const open: { destroy(): Promise<void> }[] = []
afterAll(() => Promise.all(open.map((t) => t.destroy())))
const pageOf = async (content: string, form?: string, of?: string) => {
  const task = getDocument({ data: paper(content, form, of), verbosity: 0 })
  open.push(task)
  return (await task.promise).getPage(1)
}
const draw = (page: Awaited<ReturnType<typeof pageOf>>, scale = 1) =>
  page.render({ canvas: null, canvasContext: blank(), viewport: page.getViewport({ scale }) })
/** the glyphs of a page of these commands once it is drawn: each its letter, its two ends, its baseline and its size */
const glyphs = async (content: string, form?: string, of?: string) => {
  const page = await pageOf(content, form, of)
  await draw(page).promise
  const all = told(page)
  if (typeof all === 'string') throw new Error(`no ${all}`)
  return all
}
/** the ink of a page's glyphs, and its level lines */
const boxes = async (content: string, form?: string) => {
  const page = await pageOf(content, form)
  await draw(page).promise
  const all = glyphsOf(page, OPS, ALL)
  if (typeof all === 'string') throw new Error(`no ${all}`)
  const close = (b: number[]) => b.map((v) => Math.round(v * 1000) / 1000)
  return { ink: all.glyphs.map((g) => close(g.ink)), bars: [...(all.bars?.values() ?? [])].map(close) }
}
const told = (page: Awaited<ReturnType<typeof pageOf>>) => {
  const all = glyphsOf(page, OPS, ALL)
  return typeof all === 'string'
    ? all
    : all.glyphs.map((g) => [g.s, ...[g.x0, g.x1, g.base, g.size].map((v) => Math.round(v * 1000) / 1000)])
}

describe('a page’s glyphs, off the list it was drawn from', () => {
  it('follow the page from line to line, and take its state back where it does', async () => {
    const lines = 'BT /F 10 Tf 100 700 Td (a) Tj 0 -12 TD (b) Tj T* (c) Tj 1 0 0 1 300 400 Tm (d) Tj ET'
    expect((await glyphs(lines)).map((g) => [g[0], g[1], g[3]])).toEqual([
      ['a', 100, 700],
      ['b', 100, 688],
      ['c', 100, 676],
      ['d', 300, 400],
    ])
    // (a line begun by the text's own sign: a step PDF.js tells with nothing beside it)
    expect((await glyphs("BT /F 10 Tf 12 TL 100 700 Td (a) Tj (b) ' ET")).map((g) => [g[0], g[1], g[3]])).toEqual([
      ['a', 100, 700],
      ['b', 100, 688],
    ])
    const saved = '/F 10 Tf q 2 0 0 2 0 0 cm /F 5 Tf BT 50 50 Td (a) Tj ET Q BT 50 50 Td (b) Tj ET'
    expect(await glyphs(saved)).toEqual([
      ['a', 100, 105, 100, 10],
      ['b', 50, 55, 50, 10],
    ])
  })

  it('stand in a form where the form is set, at its scale, and after it where the page is', async () => {
    expect(await glyphs('/X Do BT /F 10 Tf 100 700 Td (b) Tj ET', 'BT /F 10 Tf 40 50 Td (a) Tj ET')).toEqual([
      ['a', 90, 100, 120, 20],
      ['b', 100, 105, 700, 10],
    ])
  })

  it('leave out what is turned or mirrored', async () => {
    expect(await glyphs('BT /F 10 Tf 0 1 -1 0 100 700 Tm (a) Tj -1 0 0 1 100 700 Tm (b) Tj ET')).toEqual([])
  })

  it('have the ink the browser measures in the face PDF.js draws them in, at their size, where they stand; as far over as the page slants them', async () => {
    expect((await boxes('BT /F 10 Tf 100 700 Td (ab) Tj ET')).ink).toEqual([
      [99.5, 698, 104.5, 707],
      [104.5, 698, 109.5, 707],
    ])
    expect([...fonts]).toEqual(['normal normal 100px "Helvetica", sans-serif'])
    expect((await boxes('BT /F 10 Tf 50 Tz 1 0 .25 1 100 700 Tm (a) Tj ET')).ink).toEqual([[99.25, 698, 104, 707]])
    expect((await boxes('/X Do', 'BT /F 10 Tf 40 50 Td (a) Tj ET')).ink).toEqual([[89, 116, 99, 134]])
  })

  it('have the box a glyph drawn as a picture states (Type 3); one that draws nothing is none, whatever letter it says: a text to select, laid over words drawn as lines', async () => {
    expect((await boxes('BT /T 10 Tf 100 700 Td (d) Tj ET')).ink).toEqual([])
    expect((await boxes('BT /T 10 Tf 100 700 Td (a) Tj ET')).ink).toEqual([[100, 700, 105, 705]])
    expect((await boxes('BT /U 10 Tf 100 700 Td (a) Tj ET')).ink).toEqual([[100, 700, 105, 705]])
    expect(await glyphs('BT /U 1 Tf 10 0 0 10 100 700 Tm (a) Tj ET')).toEqual([['a', 100, 106, 700, 10]])
    expect(await glyphs('BT /T 10 Tf 100 700 Td (abaca) Tj ET')).toEqual([
      ['a', 100, 106, 700, 10],
      ['a', 108, 114, 700, 10],
      ['a', 116, 122, 700, 10],
    ])
  })

  it('are never left out for a box that says nothing of them: a minus its face turns has the box as it is turned, one whose face states no height a box of its size', async () => {
    for (const [face, right, top] of [
      ['V', 107, 707],
      ['W', 110, 710],
    ] as const) {
      const page = `BT /${face} 10 Tf 100 700 Td (a) Tj /F 10 Tf 10 0 Td (2) Tj ET`
      expect((await glyphs(page)).map((g) => g[0])).toEqual(['−', '2'])
      expect((await boxes(page)).ink[0]).toEqual([100, 700, right, top])
    }
  })

  it('have the colour the page sets them in, taken back where the page takes its state back; and are none where the page does not draw them (a scan’s text, laid under its picture)', async () => {
    const page = await pageOf(
      'BT /F 10 Tf 100 700 Td (a) Tj 1 0 0 rg (b) Tj ET q 1 1 1 rg BT 100 600 Td (c) Tj ET Q BT 100 500 Td (d) Tj 3 Tr (e) Tj ET',
    )
    await draw(page).promise
    const all = glyphsOf(page, OPS, ALL)
    if (typeof all === 'string') throw new Error(`no ${all}`)
    expect(all.glyphs.map((g) => [g.s, g.fill])).toEqual([
      ['a', '#000000'],
      ['b', '#ff0000'],
      ['c', '#ffffff'],
      ['d', '#ff0000'],
    ])
    // (each told by its own step of the list: what is painted again leaves these out and keeps the last)
    expect(all.texts.size).toBe(4)
  })

  it('are those painted for a reader to see, and no other: not one set aside to clip by, or wholly transparent; each such stays in the page painted without its text', async () => {
    const said = async (as: string) => (await glyphs(`q ${as} BT /F 10 Tf 100 700 Td (a) Tj ET Q`)).length
    const modes = await Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map((mode) => said(`${mode} Tr`)))
    // (filled and stroked too, 2: a face made bold by its own outline)
    expect(modes).toEqual([1, 1, 1, 0, 0, 0, 0, 0])
    expect(await Promise.all(['/None gs', '/Half gs', '/None gs /Half gs'].map(said))).toEqual([0, 1, 1])
  })

  it('are a formula’s where they are outlines alone, whatever their face, in the colour of their outline', async () => {
    const page = await pageOf('BT /F 10 Tf 100 700 Td 1 0 0 rg 0 0 1 RG (a) Tj 1 Tr (b) Tj 2 Tr (c) Tj ET')
    await draw(page).promise
    const all = glyphsOf(page, OPS, ALL)
    if (typeof all === 'string') throw new Error(`no ${all}`)
    expect(all.glyphs.map((g) => [g.s, g.math, g.fill])).toEqual([
      ['a', false, '#ff0000'],
      ['b', true, '#0000ff'],
      ['c', false, '#ff0000'],
    ])
  })

  it('are those of a form that stand in its box and in the box of the form it is in, a group or not: what a figure is cut from is in the file still, and nobody sees it', async () => {
    // (three letters from 40 to 55 at the baseline 50 of the form, and the page's own after it)
    const said = async (of: string, form = 'BT /F 10 Tf 40 50 Td (abc) Tj ET') =>
      (await glyphs('/X Do BT /F 10 Tf 500 700 Td (d) Tj ET', form, of)).map((g) => g[0]).join('')
    const group = '/Group << /S /Transparency >>'
    for (const as of ['', group, `${group.slice(0, -2)} /I true /K true >>`]) {
      expect(await said(`${as} /BBox [0 0 600 800]`)).toBe('abcd')
      expect(await said(`${as} /BBox [0 0 44.5 800]`)).toBe('ad')
      expect(await said(`${as} /BBox [44.5 0 49.5 800]`)).toBe('bd')
      expect(await said(`${as} /BBox [0 60 600 800]`)).toBe('d')
      // (a form of its own in it, whose box holds them all)
      expect(await said(`${as} /BBox [44.5 0 49.5 800]`, '/X Do')).toBe('bd')
    }
    // (cut where a letter stands: the part that is left is seen)
    expect(await said('/BBox [0 52 42 800]')).toBe('ad')
  })

  it('come with the rules dvips draws, each a picture of one dot stretched', async () => {
    const rule = 'q 50 0 0 0.4 100 690 cm BI /W 1 /H 1 /BPC 1 /IM true /D [1 0] ID \x80 EI Q'
    expect((await boxes(`${rule} BT /F 10 Tf 100 700 Td (a) Tj ET`)).bars).toEqual([[100, 690, 150, 690.4]])
  })

  it('come with the level lines the page draws, where they stand; not a path that is none, one it only clips by, one it turns', async () => {
    const text = 'BT /F 10 Tf 100 700 Td (a) Tj ET'
    const bars = async (path: string) => (await boxes(`${path} ${text}`)).bars
    expect(await bars('q 2 0 0 2 10 20 cm 10 50 m 30 50 l S Q')).toHaveLength(1)
    expect((await bars('q 2 0 0 2 10 20 cm 10 50 20 1 re f Q'))[0]).toEqual([30, 120, 70, 122])
    expect(await bars('10 50 m 30 70 l S')).toEqual([])
    expect(await bars('10 50 20 1 re W n')).toEqual([])
    expect(await bars('q 0 1 -1 0 0 0 cm 10 50 20 1 re f Q')).toEqual([])
    // (which way it lies is told of it as it is seen: an upright box the file lays level is one, a slanted one never)
    expect(await bars('q 0 1 -1 0 200 0 cm 10 50 1 20 re f Q')).toEqual([[130, 10, 150, 11]])
    expect(await bars('q 0 -1 1 0 0 200 cm 10 50 1 20 re f Q')).toEqual([[50, 189, 70, 190]])
    expect(await bars('q 1 1 -1 1 200 0 cm 10 50 20 1 re f Q')).toEqual([])
  })

  it('are the same whatever scale the page is drawn at, and drawn again', async () => {
    const page = await pageOf('BT /F 10 Tf 100 700 Td (ab) Tj ET')
    await draw(page, 0.25).promise
    const first = told(page)
    await draw(page, 3).promise
    expect(told(page)).toEqual(first)
    expect(first).toHaveLength(2)
  })

  it('are none of a page not drawn, of one whose drawing was given up, and of one let go; and keep no page from being let go', async () => {
    const page = await pageOf('BT /F 10 Tf 100 700 Td (ab) Tj ET')
    expect(told(page)).toBe('list')
    const given = draw(page)
    given.cancel()
    await given.promise.catch(() => {})
    page.cleanup()
    expect(told(page)).toBe('list')
    await draw(page).promise
    expect(told(page)).toHaveLength(2)
    expect(page.cleanup()).toBe(true)
    expect(told(page)).toBe('list')
  })

  it('are none where a face of theirs is not there', async () => {
    const page = await pageOf('BT /F 10 Tf 100 700 Td (ab) Tj ET')
    await draw(page).promise
    vi.spyOn(page.commonObjs, 'has').mockReturnValue(false)
    expect(glyphsOf(page, OPS, ALL)).toBe('face')
  })

  it('say a ligature by its letters, a unit’s sign by the letter it is, and a sign TeX sets at a blank’s code by a private one; one with no ink is none', async () => {
    const page = await pageOf('BT /F 10 Tf 100 700 Td (ab) Tj ET')
    await draw(page).promise
    const list = [...page._intentStates.values()][0].operatorList
    const show = list.argsArray[list.fnArray.indexOf(OPS.showText)][0]
    const first = (unicode: string, isInFont = true) => {
      show[0] = { ...show[0], originalCharCode: `${unicode}${isInFont}`, unicode, isInFont }
      const all = glyphsOf(page, OPS, ALL)
      return typeof all === 'string' ? undefined : all.glyphs[0]
    }
    const { commonObjs } = page
    const face = commonObjs.get(list.argsArray[list.fnArray.indexOf(OPS.setFont)][0])
    // (a face that is not in the file draws whatever it has; one that is, no glyph it has not)
    vi.spyOn(commonObjs, 'get').mockReturnValue({ ...face, missingFile: false })
    expect(first('\ufb01')?.s).toBe('fi')
    expect(first('\u00b5')?.s).toBe('\u03bc')
    expect(first('\r')?.s).toBe('\ue000')
    expect(first('a')).toMatchObject({ s: 'a', apart: false })
    expect(first('\t', false)).toMatchObject({ s: 'b', apart: true })
  })

  it('are read behind a figure of a hundred thousand steps that no text needs', async () => {
    const figure = 'q 1 0 0 1 5 5 cm 0 0 m 9 9 l S 1 1 m 2 2 l S Q '.repeat(30_000)
    expect(await glyphs(`${figure}BT /F 10 Tf 100 700 Td (a) Tj ET`)).toEqual([['a', 100, 105, 700, 10]])
  })

  it('are read whole behind a figure with more lines, or more shapes, than are walked: what else the page draws is not told then', async () => {
    const of = async (figure: string) => {
      const page = await pageOf(`${figure} BT /F 10 Tf 100 700 Td (a) Tj ET`)
      await draw(page).promise
      const { glyphs, shapes, bars } = glyphsOf(page, OPS, ALL) as Exclude<ReturnType<typeof glyphsOf>, string>
      return [glyphs.length, shapes?.size, bars?.size]
    }
    // (each cut to a box of its own)
    const marks = (n: number, wide: number) => `q 0 0 90 90 re W n 1 0 0 1 9 9 cm 0 0 ${wide} 1 re f Q `.repeat(n)
    expect(await of(marks(20, 13))).toEqual([1, 20, 20])
    expect(await of(marks(8000, 13))).toEqual([1, undefined, undefined])
    expect(await of(`${marks(20, 13)}${marks(8000, 1)}`)).toEqual([1, undefined, 20])
  })

  it('stand among shapes, each with the ground it lays under what is written there: a fill its colour, one let through none a text has, a stroke none; what is white is told so, a ground as any other', async () => {
    const shapes = async (path: string) => {
      const page = await pageOf(path)
      await draw(page).promise
      return [...((glyphsOf(page, OPS, ALL) as Exclude<ReturnType<typeof glyphsOf>, string>).shapes?.values() ?? [])]
    }
    expect(await shapes('q 2 0 0 2 0 0 cm 13 w 10 50 m 30 50 l S Q')).toEqual([
      { box: [20, 100, 60, 100], white: false },
    ])
    expect(await shapes('1 0 0 rg 10 50 20 9 re f')).toEqual([
      { box: [10, 50, 30, 59], ground: '#ff0000', white: false },
    ])
    expect(await shapes('1 0 0 rg /Half gs 10 50 20 9 re f')).toEqual([
      { box: [10, 50, 30, 59], ground: '#ff0000 0.5', white: false },
    ])
    expect(await shapes('1 1 1 rg 10 50 20 9 re f')).toEqual([
      { box: [10, 50, 30, 59], ground: '#ffffff', white: true },
    ])
    expect(await shapes('1 1 1 rg 0 G 10 50 20 9 re B')).toEqual([
      { box: [10, 50, 30, 59], ground: '#ffffff', white: false },
    ])
  })

  it('are read no further than 25,000 steps and glyphs, counted as they are read', async () => {
    const words = (colour = '') => `BT /F 10 Tf 100 700 Td ${`${colour}(aaaaaaaaaa) Tj `.repeat(3000)}ET`
    const n = (await glyphs(words())).length
    expect(n).toBeGreaterThan(22_000)
    expect(n).toBeLessThan(25_000)
    // (the colour of an outline is no such step: a figure of many lines is read as far as one of none)
    expect(await glyphs(words('1 0 0 RG '))).toHaveLength(n)
  })
})

describe('a page painted again without its text', () => {
  /** the page drawn by `annotationMode`, then painted without the text that was read: the page, the letters painted then (their
   *  outlines too), and the lists asked of the worker for each of the two */
  const again = async (content: string, annotationMode: number) => {
    const page = await pageOf(content)
    const asked = vi.spyOn(page._transport.messageHandler, 'sendWithStream')
    await page.render({
      canvas: null,
      canvasContext: blank(),
      viewport: page.getViewport({ scale: 1 }),
      annotationMode,
    }).promise
    const lists = () => asked.mock.calls.filter(([what]) => what === 'GetOperatorList').length
    const first = lists()
    const all = glyphsOf(page, OPS, ALL)
    if (typeof all === 'string') throw new Error(`no ${all}`)
    const painted: string[] = []
    const context = blank() as unknown as Record<string, unknown>
    const canvas = Object.assign(document.createElement('canvas'), { getContext: () => context })
    context.canvas = canvas
    context.fillText = context.strokeText = (s: string) => painted.push(s)
    const made = vi.spyOn(document, 'createElement').mockReturnValueOnce(canvas)
    const used: number[] = []
    await bareOf(page, all.texts, new AbortController().signal, (c) => used.push(c.width))
    made.mockRestore()
    // (given once, whole, and emptied then)
    expect([used, canvas.width]).toEqual([[1200], 0])
    return { page, painted: painted.join(''), first, after: lists() - first }
  }

  it.each([
    ['the left pane’s (its forms apart)', 2],
    ['the right pane’s own, its links with it', 1],
    ['the right pane’s own', 0],
  ])('asks no list of the worker, by whichever drawing brought the one there is: %s', async (_, mode) => {
    expect(await again('BT /F 10 Tf 100 700 Td (ab) Tj ET', mode)).toMatchObject({ painted: '', first: 1, after: 0 })
  })

  it.each([
    ['a turned word’s, which no cover makes way for', '0 1 -1 0 300 300 Tm (cd) Tj'],
    ['a word’s the page fills with nothing to see', '/None gs (cd) Tj'],
  ])('keeps the text that was not read: %s', async (_, unread) => {
    const { painted } = await again(`BT /F 10 Tf 100 700 Td (ab) Tj ${unread} ET`, 0)
    expect(painted).toBe('cd')
  })

  /** a letter set as an outline, as a paper's own macro sets one (TeX's `\pdfliteral`s about a box: its text ended before it and
   *  begun after it, the space moved there and back), then text that goes on at `then` */
  const outline = (face: string, x: number, then: number) =>
    `ET 1 0 0 1 ${x} 700 cm 1 Tr 0.3 w 1 0 0 1 ${-x} -700 cm BT /${face} 10 Tf ${x} 700 Td (a) Tj ET ` +
    `1 0 0 1 ${x + 5} 700 cm 0 Tr 0 w 1 0 0 1 ${-x - 5} -700 cm BT /${face} 10 Tf ${then} 700 Td`

  it('has no letter left of a line whose formula has one set as an outline: that one is the formula’s, cut from the page with it', async () => {
    // (a line of words; `w`, a formula; the outlined `a` before `= w`, the formula it begins)
    const { page, painted } = await again(
      `BT /R 10 Tf 72 700 Td [(A root of the)-333] TJ /M 10 Tf (w) Tj /R 10 Tf [-333 (kind is a)] TJ ${outline('M', 190, 198)} [(=)-318(w)] TJ /R 10 Tf [-333 (and so are the others)] TJ ET`,
      0,
    )
    expect(painted).toBe('')
    const { blocks } = blocksOfPage(page, OPS, ALL)
    expect(blocks).toHaveLength(1)
    const [{ els, unit }] = blocks as [Extract<(typeof blocks)[number], { unit: unknown }>]
    expect(unit.content.map((c) => ('src' in c ? [c.src] : 's' in c ? c.s : ''))).toEqual([
      'A root of the ',
      ['w'],
      ' kind is a ',
      ['a = w'],
      ' and so are the others',
    ])
    const [, x0, y0, x1, y1] = els[1]?.[1].ink[0] ?? []
    expect([x0, y0]).toEqual([expect.closeTo(189.5, 1), expect.closeTo(698 - 0.2, 1)])
    expect([x1, y1]).toEqual([expect.closeTo(211.2, 1), expect.closeTo(707 + 0.2, 1)])
  })

  it('has none left where the outline is a sign in a line’s own face, a formula of its own; a line of outlines alone is not read, and stays', async () => {
    const { page } = await again(
      `BT /R 10 Tf 72 700 Td (It fell to a) Tj ${outline('R', 128, 133)} (20 degrees at midnight) Tj ET BT /R 14 Tf 1 Tr 72 600 Td (A heading of outlines) Tj ET`,
      0,
    )
    const { blocks, lines } = blocksOfPage(page, OPS, ALL)
    expect(lines).toHaveLength(2)
    expect(blocks.map((b) => ('unit' in b ? b.unit.content.filter((c) => c.t === 'el') : []))).toEqual([
      [expect.objectContaining({ src: 'a20' })],
    ])
  })
})
