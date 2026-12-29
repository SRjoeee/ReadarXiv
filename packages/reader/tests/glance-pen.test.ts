// The glance's walk of a page's text (glance/glyphs.ts) held to PDF.js's own drawing of it: pages at random, of faces at random,
// drawn by the real PDF.js on a canvas that says where each letter's ink came to lie; the walk has the same letters at the same
// places, or all of a step's are left as the page has them, for a reason of its own. Nothing here says where a letter should be
// but PDF.js.
import { createRequire } from 'node:module'
import type { PageViewport } from 'pdfjs-dist'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { type Box, glyphsOf } from '../src/glance/glyphs.ts'
import { pdf } from './export/pdf-build.ts'

const { createCanvas } = createRequire(createRequire(import.meta.url).resolve('pdfjs-dist'))('@napi-rs/canvas') as {
  createCanvas(w: number, h: number): HTMLCanvasElement
}

/** what a canvas tells of a character in a font of `px`: a width and a box of its own, a blank's empty (no face of the machine's
 *  has a word in it) */
const told = (char: string, px: number) => {
  const k = char.trim() ? (px / 100) * (1 + (char.charCodeAt(0) % 7) / 10) : 0
  return {
    width: 45 * k,
    actualBoundingBoxLeft: -4 * k,
    actualBoundingBoxRight: 41 * k,
    actualBoundingBoxAscent: 60 * k,
    actualBoundingBoxDescent: 15 * k,
  }
}
const sizeOf = (font: string) => Number(/([\d.]+)px/.exec(font)?.[1])
beforeAll(() => {
  const pen = { font: '', measureText: (char: string) => told(char, sizeOf(pen.font)) }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(pen as never)
})
/** PDF.js's small canvases: the one it asks whether text is smoothed says it is, as a reader's does */
class Smooth {
  create(w: number, h: number) {
    const canvas = createCanvas(w, h)
    const context = canvas.getContext('2d') as CanvasRenderingContext2D
    context.getImageData = () => ({ data: new Uint8ClampedArray(400).fill(128) }) as unknown as ImageData
    return { canvas, context }
  }
  destroy() {}
}

/** numbers at random, the same ones for a seed */
const dice = (seed: number) => {
  let a = seed * 0x9e3779b9
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const from = (lo: number, hi: number) => Number((lo + (hi - lo) * next()).toFixed(5))
  return {
    from,
    once: (n: number) => next() < 1 / n,
    one: <T>(of: readonly T[]) => of[Math.floor(next() * of.length)] as T,
  }
}
type Dice = ReturnType<typeof dice>

/** the faces a page has, by name: four of pictures (Type 3), each with a space of its own, turned, slanted, mirrored or set off;
 *  one of the machine's, one in another's place, and one that is set down the page */
const PICTURES = ['T0', 'T1', 'T2', 'T3']
const FACES = [...PICTURES, 'F', 'G', 'V']
/** the letters of every face: of pictures, `a` states its box, `b` leaves it to its face, `c` has no program, and `d` and the
 *  blank have one that draws nothing. Of the others, `b` is `a` with an accent, and `c` is not in a file that is there */
const LETTERS = ['a', 'b', 'c', 'd', ' ']
const ACCENT = { fontChar: '\u00b4', offset: { x: 0.21, y: 0.33 } }

const face = (d: Dice, at: number) => {
  const [turn, k] = [d.once(2) ? d.from(-3, 3) : 0, d.from(0.0006, 0.0014)]
  const [c, s, lean] = [Math.cos(turn) * k, Math.sin(turn) * k, d.once(3) ? d.from(-0.5, 0.5) : 0]
  const off = () => (d.once(2) ? d.from(-0.6, 0.6) : 0)
  const matrix = [c, s, (d.once(3) ? 1 : -1) * s + lean * c, c, off(), off()].map((v) => v.toFixed(7)).join(' ')
  // (whole numbers: PDF.js keeps a face's box in those)
  const box = () => {
    const [x, y] = [d.from(-100, 200), d.from(-200, 100)]
    return [x, y, x + d.from(100, 700), y + d.from(80, 700)].map(Math.round)
  }
  const [a, b] = [box(), box()]
  const rect = ([x0 = 0, y0 = 0, x1 = 0, y1 = 0]: number[]) => `${x0} ${y0} ${x1 - x0} ${y1 - y0} re f`
  const widths = LETTERS.map(() => d.from(150, 900))
  const codes = Array.from({ length: 69 }, (_, i) => widths[LETTERS.indexOf(String.fromCharCode(32 + i))] ?? 0)
  return [
    `<< /Type /Font /Subtype /Type3 /FontBBox [${b.join(' ')}] /FontMatrix [${matrix}] /FirstChar 32 /LastChar 100 /Widths [${codes.join(' ')}] /Encoding << /Differences [32 /space 97 /a /b /c /d] >> /CharProcs << /a ${at + 1} 0 R /b ${at + 2} 0 R /d ${at + 3} 0 R /space ${at + 3} 0 R >> /Resources << >> >>`,
    { dict: '', data: `${widths[0]} 0 ${a.join(' ')} d1 ${rect(a)}` },
    { dict: '', data: `${widths[1]} 0 d0 ${rect(b)}` },
    { dict: '', data: `${widths[3]} 0 0 0 300 300 d1` },
  ]
}

/** a sheet no line of the page runs off (PDF.js paints no picture off it) */
const SHEET = [-4000, -2000, 4000, 2000]
const HIGH = 4000

/** what a reader has of a step that shows text: null for one that is not upright in a colour of the page's; else whether it is slanted,
 *  and what the page puts between two letters */
type Read = { slanted: boolean; gap: number } | null
/** a page of text at random, and of each step that shows some what a reader has */
function page(d: Dice) {
  const widths = Array.from({ length: 69 }, () => d.from(250, 900)).join(' ')
  const faces = PICTURES.flatMap((_, i) => face(d, 20 + 4 * i))
  const read: Read[] = []
  let content = ''
  for (let block = 0; block < 12; block++) {
    // (the state at the block's begin, and what of it is changed between two of its texts)
    const is = {
      font: 'F',
      size: 10,
      tc: 0,
      tw: 0,
      tz: 100,
      ts: 0,
      tr: 0,
      gs: 'Full',
      fill: 'black',
      line: 'black',
      wide: 1,
    }
    const put = (name: 'tc' | 'tw' | 'tz' | 'ts' | 'tr', as: string, v: number) => {
      is[name] = v
      return `${v} ${as}`
    }
    // (a pattern named before the page has a colour: PDF.js fills with nothing from there to the page's first)
    const colour = (of: 'fill' | 'line', [none, set]: [string, string]) => {
      const nothing = d.once(3)
      if (!nothing) is[of] = 'set'
      else if (is[of] === 'black') is[of] = 'none'
      return nothing ? none : set
    }
    const set = {
      font: () => {
        is.font = d.one(FACES)
        is.size = d.once(12) ? 0 : d.from(2, 30) * (d.once(5) ? -1 : 1)
        return `/${is.font} ${is.size} Tf`
      },
      tc: () => put('tc', 'Tc', d.from(-1, 3)),
      tw: () => put('tw', 'Tw', d.from(-2, 6)),
      tz: () => put('tz', 'Tz', d.from(50, 150) * (d.once(5) ? -1 : 1)),
      ts: () => put('ts', 'Ts', d.from(-5, 5)),
      tr: () => put('tr', 'Tr', d.once(2) ? 0 : d.one([0, 1, 2, 3])),
      gs: () => {
        is.gs = d.once(4) ? 'None' : 'Full'
        return `/${is.gs} gs`
      },
      fill: () => colour('fill', ['/None scn', '0 g']),
      line: () => colour('line', ['/None SCN', '0 G']),
    }
    const at = () => `${d.from(150, 400)} ${d.from(200, 600)}`
    let upright = true
    let slanted = false
    const begin = () => {
      const lean = d.once(3) ? d.from(-0.4, 0.4) : 0
      // (a hair off level is level still)
      const off = d.once(4) ? d.from(-0.0009, 0.0009) : 0
      slanted = lean !== 0 || off !== 0
      const [x, y] = [d.from(0.5, 1.5) * (d.once(6) ? -1 : 1), d.from(0.5, 1.5) * (d.once(9) ? -1 : 1)]
      const turned = d.once(9)
      upright = !turned && y > 0
      is.wide = x
      return turned ? `0 ${x} ${-y} 0 ${at()} Tm` : `${x} ${off} ${lean * y} ${y} ${at()} Tm`
    }
    const hidden = d.once(8)
    content += `q ${hidden ? '/OC /Hidden BDC ' : d.once(3) ? '/OC /Seen BDC ' : '/P BMC '}${Object.values(set)
      .map((f) => f())
      .join(' ')} BT ${begin()}\n`
    for (let n = 0; n < 9; n++) {
      for (const f of Object.values(set)) if (d.once(4)) content += `${f()} `
      if (d.once(6)) content += `${begin()} `
      if (d.once(6)) content += `${d.from(-20, 20)} ${d.from(-20, 20)} ${d.one(['Td', 'TD'])} `
      const said = () => {
        // (a letter with ink at its end: where the pen stands after the step is where that one ends)
        const s = [...Array.from({ length: Math.floor(d.from(0, 5)) }, () => d.one(LETTERS)), d.one(['a', 'b'])]
        return is.font === 'V' ? `<${s.map((c) => `00${c.charCodeAt(0).toString(16)}`).join('')}>` : `(${s.join('')})`
      }
      content += `[${said()} ${d.from(-400, 400)} ${said()}] TJ\n`
      const wide = (is.wide * is.tz) / 100
      read.push(
        upright &&
          wide > 0 &&
          is.size > 0 &&
          is.font !== 'V' &&
          is.tr < 3 &&
          is.gs === 'Full' &&
          is[is.tr === 1 ? 'line' : 'fill'] !== 'none' &&
          !hidden
          ? { slanted, gap: is.tc * wide }
          : null,
      )
    }
    content += 'ET EMC Q\n'
  }
  const file = pdf([
    '<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [12 0 R 13 0 R] /D << /OFF [12 0 R] >> >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [${SHEET.join(' ')}] /Contents 4 0 R /Resources << /Font << ${PICTURES.map((f, i) => `/${f} ${20 + 4 * i} 0 R`).join(' ')} /F 5 0 R /G 6 0 R /V 7 0 R >> /ExtGState << /None << /ca 0 >> /Full << /ca 1 >> >> /Properties << /Hidden 12 0 R /Seen 13 0 R >> >> >>`,
    { dict: '', data: content },
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /FirstChar 32 /LastChar 100 /Widths [${widths}] >>`,
    `<< /Type /Font /Subtype /TrueType /BaseFont /Foo /FirstChar 32 /LastChar 100 /Widths [${widths}] /FontDescriptor 9 0 R >>`,
    '<< /Type /Font /Subtype /Type0 /BaseFont /Bar /Encoding /Identity-V /DescendantFonts [8 0 R] >>',
    '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Bar /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 800 /DW2 [880 -700] /FontDescriptor 10 0 R >>',
    '<< /Type /FontDescriptor /FontName /Foo /Flags 32 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>',
    '<< /Type /FontDescriptor /FontName /Bar /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>',
    'null',
    '<< /Type /OCG /Name (hidden) >>',
    '<< /Type /OCG /Name (seen) >>',
    ...Array.from({ length: 6 }, () => 'null'),
    ...faces,
  ])
  return { file, read }
}

const SCALE = 0.1
/** the range of the corners of a box as `m` sets it on the canvas, in points of the page as it is seen: from its lower left corner,
 *  wherever the file's box begins */
const range = (m: DOMMatrix, [x0, y0, x1, y1]: Box): Box => {
  const at = [x0, x1].flatMap((x) => [y0, y1].map((y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f] as const))
  const [xs, ys] = [at.map(([x]) => x / SCALE), at.map(([, y]) => HIGH - y / SCALE)]
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}
type Ink = { box: Box; m: DOMMatrix }

type Said = { unicode: string; isInFont: boolean; operatorListId?: string } | number

/** the page drawn by PDF.js: by each step that shows text, the ink of each letter it painted, the space it painted it in, and
 *  where its pen stood after the step */
async function drawnBy(seed: number) {
  const { file, read } = page(dice(seed))
  const task = getDocument({ data: file, verbosity: 0, disableFontFace: false, CanvasFactory: Smooth })
  const doc = await task.promise
  const sheet = await doc.getPage(1)
  const viewport: PageViewport = sheet.getViewport({ scale: SCALE })
  const steps = new Map<number, Ink[]>()
  const pens = new Map<number, Box>()
  let step = 0
  let filled = ''
  const draw = async () => {
    steps.clear()
    const canvas = createCanvas(viewport.width, viewport.height)
    const cx = canvas.getContext('2d') as CanvasRenderingContext2D
    const put = (box: Box, x = 0, y = 0) => {
      if (!steps.has(step)) steps.set(step, [])
      const m = cx.getTransform()
      steps.get(step)?.push({ box: range(m, box), m: m.translate(x, y) })
    }
    cx.measureText = (char) => told(char, sizeOf(cx.font)) as TextMetrics
    cx.fillText = (char, x, y) => {
      filled = char
      const m = cx.measureText(char)
      if (!char.trim()) return
      const last = steps.get(step)?.at(-1)
      const box: Box = [
        x - m.actualBoundingBoxLeft,
        y - m.actualBoundingBoxAscent,
        x + m.actualBoundingBoxRight,
        y + m.actualBoundingBoxDescent,
      ]
      if (char !== ACCENT.fontChar || !last) return put(box, x, y)
      const over = range(cx.getTransform(), box)
      last.box = last.box.map((v, i) => (i < 2 ? Math.min : Math.max)(v, over[i] as number)) as Box
    }
    // (a letter's outline over its fill is no other letter)
    cx.strokeText = (char, x, y) => {
      if (filled !== char) cx.fillText(char, x, y)
      filled = ''
    }
    cx.fill = ((path: { getBounds(): Box }) => put(path.getBounds())) as never
    await sheet.render({
      canvas: null,
      canvasContext: cx,
      viewport,
      operationsFilter: (i: number) => {
        const [{ gfx }] = [...[...sheet._intentStates.values()][0].renderTasks]
        const { textMatrix, x, y, textRise } = gfx.current
        cx.save()
        if (textMatrix) cx.transform(...(textMatrix as [number, number, number, number, number, number]))
        pens.set(step, range(cx.getTransform(), [x, y + textRise, x, y + textRise]))
        cx.restore()
        step = i
        filled = ''
        return true
      },
    }).promise
  }
  await draw()
  // (what no file this small brings: a face that is there and lacks a letter, and a letter of two characters)
  const { fnArray, argsArray } = [...sheet._intentStates.values()][0].operatorList as {
    fnArray: number[]
    argsArray: unknown[][]
  }
  const shows = fnArray.flatMap((f, i) => (f === OPS.showText ? [i] : []))
  const saidAt = (i: number) => argsArray[i]?.[0] as Said[]
  for (const i of shows)
    for (const g of saidAt(i))
      if (typeof g !== 'number' && !g.operatorListId) {
        if (g.unicode === 'b') Object.assign(g, { fontChar: 'a', accent: ACCENT })
        g.isInFont = g.unicode !== 'c'
      }
  const faceAt = (i: number) => sheet.commonObjs.get(String(argsArray[fnArray.lastIndexOf(OPS.setFont, i)]?.[0]))
  for (const f of new Set(shows.map(faceAt)))
    if (!f.isType3Font) Object.defineProperty(f, 'missingFile', { value: false })
  await draw()
  const ours = glyphsOf(sheet, OPS, await doc.getOptionalContentConfig())
  if (typeof ours === 'string') throw new Error(`no ${ours}`)
  // (each letter with where it begins, its picture's own space undone, but one drawn in another's place, which is moved for it;
  // whether the page shows the next right after it; and where the pen stood after it, the last of its step)
  const theirs = shows.flatMap((i, k) => {
    const { isType3Font, remeasure, fontMatrix } = faceAt(i)
    const own = isType3Font ? new DOMMatrix(fontMatrix).invertSelf() : new DOMMatrix()
    const said = saidAt(i)
    const painted = said.flatMap((g, j) =>
      typeof g !== 'number' && (isType3Font ? 'ab' : 'abd').includes(g.unicode) ? [j] : [],
    )
    const inks = steps.get(i) ?? []
    if (inks.length && inks.length !== painted.length) throw new Error(`step ${i}: ${inks.length} of ${painted.length}`)
    return inks.map(({ box, m }, j) => ({
      s: (said[painted[j] as number] as Exclude<Said, number>).unicode,
      box,
      start: remeasure ? null : range(m, [own.e, own.f, own.e, own.f]),
      next: painted[j + 1] === (painted[j] as number) + 1,
      pen: painted[j] === said.length - 1 ? pens.get(i) : undefined,
      step: i,
      ...(read[k] ?? { slanted: false, gap: Number.NaN }),
    }))
  })
  await task.destroy()
  return {
    steps: shows.filter((i, k) => read[k] && steps.has(i)),
    theirs: theirs.filter((g) => !Number.isNaN(g.gap)),
    ours,
  }
}

const SEEDS = Array.from({ length: 60 }, (_, i) => i + 1)

describe('a page’s letters are where PDF.js draws them', () => {
  it('on pages at random: each letter that is read is one it painted, its ink and its beginning where it put them, and the next as far on; of a step, all it painted or none, and none only where they are turned, mirrored, set down the page, or in no colour', async () => {
    const wrong: string[] = []
    let letters = 0
    for (const seed of SEEDS) {
      const { steps, theirs, ours } = await drawnBy(seed)
      if (String([...ours.texts]) !== String(steps)) wrong.push(`${seed}: other steps read`)
      if (ours.glyphs.length !== theirs.length) wrong.push(`${seed}: ${ours.glyphs.length} read of ${theirs.length}`)
      letters += theirs.length
      theirs.forEach(({ s, box, start, next, pen, step, slanted, gap }, k) => {
        const g = ours.glyphs[k]
        if (!g) return
        // (what is no number is off too)
        const say = (what: string, off: number) =>
          off <= 0.02 || wrong.push(`${seed}: step ${step}, ${g.s}: ${what} ${off.toFixed(2)} off`)
        if (g.s !== s) wrong.push(`${seed}: step ${step}: ${g.s} for ${s}`)
        if (![g.x0, g.x1, g.base, g.size, ...g.ink].every(Number.isFinite))
          wrong.push(`${seed}: step ${step}: no number`)
        // (over by what a slant adds to the box of a box; never short)
        const over = box.map((v, j) => (j < 2 ? 1 : -1) * (v - (g.ink[j] as number)))
        say('ink', Math.max(...over.map((v) => (slanted ? -v : Math.abs(v)))))
        if (start) say('begins', Math.hypot(start[0] - g.x0, start[1] - g.base))
        const after = next ? theirs[k + 1]?.start : pen
        if (after) say('ends', Math.abs(after[0] - gap - g.x1))
      })
    }
    expect(wrong.slice(0, 12)).toEqual([])
    expect(letters).toBeGreaterThan(2000)
  }, 30_000)
})
