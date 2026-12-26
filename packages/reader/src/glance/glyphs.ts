// Where a page's every glyph stands: the text state walked over the list of what PDF.js drew of the page, as its canvas walks
// it (CanvasGraphics.showText and showType3Text, PDF.js 6.3.289), nothing drawn. PDF.js's own reading of a
// page's text (getTextContent) states a place at an item's two ends alone, and has the worker parse the page anew: a page of a
// large figure held the next page's drawing up by 170 ms.
import { bareFontName, readFontName } from '@readarxiv/text'
import type { OPS, PDFPageProxy } from 'pdfjs-dist'

/** a glyph: the text it stands for, where it begins on its baseline and where the next would, and its size, in the page's units;
 *  `ink`, the box of its ink; `apart`, whether the page sets a blank before it; its face's name, whether that is bold, and
 *  whether it is of mathematics (a face not in yet has no name, and may be) */
export type Glyph = {
  s: string
  x0: number
  x1: number
  base: number
  size: number
  ink: Box
  apart: boolean
  font: string
  bold: boolean
  math: boolean
}
type Matrix = readonly number[]
export type Box = [x0: number, y0: number, x1: number, y1: number]
type List = { fnArray: number[]; argsArray: unknown[]; lastChunk: boolean }
/** a step of the list, by what stands beside it, which its name tells: a method's type, for its argument to be told so */
type Step = { of(args: unknown): unknown }['of']
type Drawn =
  | { unicode: string; fontChar: string; operatorListId?: string; width: number; isSpace: boolean; isInFont: boolean }
  | number
const ONE: Matrix = [1, 0, 0, 1, 0, 0]
const by = ([a = 1, b = 0, c = 0, d = 1, e = 0, f = 0]: Matrix, [p = 1, q = 0, r = 0, s = 1, t = 0, u = 0]: Matrix) => [
  a * p + c * q,
  b * p + d * q,
  a * r + c * s,
  b * r + d * s,
  a * t + c * u + e,
  b * t + d * u + f,
]
const START = {
  at: ONE,
  text: ONE,
  x: 0,
  y: 0,
  lineX: 0,
  lineY: 0,
  em: 0,
  size: 0,
  upright: false,
  tall: 1,
  face: { font: '', bold: false, math: true },
  // biome-ignore lint/suspicious/noExplicitAny: PDF.js's own font, which its types do not tell
  of: {} as any,
  char: 0,
  word: 0,
  wide: 1,
  lead: 0,
  rise: 0,
}

const inks = new WeakMap<object, Map<string, Box | null>>()
let pen: CanvasRenderingContext2D | null = null
/** the ink of a glyph of a face, y up, its size one; null for one that has none. The browser's measure of the character PDF.js
 *  draws, in the face and by the font it draws it in (CanvasGraphics.setFont): over 4.2 million glyphs of 652 papers within
 *  0.02 of its pixels for 99.99 in 100 in Chromium, and in Firefox; WebKit's holds the glyph's own place on the line besides
 *  (from where it begins to where the next would, on the baseline), and in no engine is ink left out of it. A Type 3 face has
 *  no such font: its glyph states its own box, or the face one for all */
// biome-ignore lint/suspicious/noExplicitAny: PDF.js's own font, which its types do not tell
function inkOf(face: any, g: Exclude<Drawn, number>, ops: typeof OPS): Box | null {
  const known = inks.get(face) ?? new Map<string, Box | null>()
  inks.set(face, known)
  const key = g.operatorListId ?? g.fontChar
  const had = known.get(key)
  if (had !== undefined) return had
  let [left, bottom, right, top] = [0, 0, 0, 0]
  const own = face.charProcOperatorList?.get(key)
  const says = [ops.setCharWidth, ops.setCharWidthAndBounds]
  // (a picture of a blank may state a box, or draw a path of no points)
  const marks = (fn: number, i: number) => (fn === ops.constructPath ? own.argsArray[i][2] : !says.includes(fn))
  const blank = !g.unicode.trim() && !own?.fnArray.some(marks)
  if (face.isType3Font ? !own || blank : !g.isInFont && !face.missingFile) {
    // (nothing is drawn)
  } else if (face.isType3Font) {
    const box: number[] = own.fnArray[0] === ops.setCharWidthAndBounds ? own.argsArray[0].slice(2) : face.bbox
    // (its space may have its y down)
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = box.map((v, i) => v * face.fontMatrix[i % 2 ? 3 : 0])
    ;[left, bottom, right, top] = [x0, Math.min(y0, y1), x1, Math.max(y0, y1)]
  } else {
    pen ??= document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D
    const family = face.systemFontInfo?.css ?? `"${face.loadedName}", ${face.fallbackName}`
    pen.font = `${face.italic ? 'italic' : 'normal'} ${face.black ? 900 : face.bold ? 'bold' : 'normal'} 100px ${family}`
    const m = pen.measureText(g.fontChar)
    left = -m.actualBoundingBoxLeft / 100
    bottom = -m.actualBoundingBoxDescent / 100
    right = m.actualBoundingBoxRight / 100
    top = m.actualBoundingBoxAscent / 100
  }
  const ink: Box | null = top > bottom ? [left, bottom, right, top] : null
  known.set(key, ink)
  return ink
}

/** the text a glyph stands for: a ligature's letters, a unit's sign the letter it is (micro, ohm); one with ink and no
 *  character (TeX's large bars, angles and braces, at a tab's code or a return's) a private sign */
const told = (s: string, ink: Box | null) =>
  s.trim() ? (/[\u00b5\u2126\ufb00-\ufb06]/.test(s) ? s.normalize('NFKC') : s) : ink ? '\ue000' : ''

/** the most of a page that is walked, its list's steps that move text and its glyphs together: 10 ms of the main thread at a
 *  quarter of its speed. Four of 1,302 pages of papers have more (figures of 40,000 marks and up, each with its transform) */
const WALKED = 25_000

/** the list PDF.js drew the page from on the screen, whole; none where it is still coming, or was let go with the page or with
 *  a drawing cancelled. The one place that reads a field of PDF.js's own (`_intentStates`: the page's lists by what they are
 *  for, a drawing's with its `displayReadyCapability`). Its public word, `getOperatorList`, has the worker make the list
 *  anew, its images decoded again, and hand it over whole: over the ten pages of the most paths in 599 papers that held the
 *  main thread 158 to 942 ms at a quarter of its speed and put the next page's drawing off by up to 267 ms, where this list
 *  is read in 4 to 10. At an upgrade of PDF.js: that the field is there and so made (glance-glyphs.test.ts draws a page with
 *  the real one), and that showText and showType3Text still move the pen as `glyphsOf` does */
function drawnList(page: PDFPageProxy): List | undefined {
  const states: Map<string, { displayReadyCapability?: unknown; operatorList?: List }> | undefined = page._intentStates
  return [...(states?.values() ?? [])].find((s) => s.displayReadyCapability && s.operatorList?.lastChunk)?.operatorList
}

/** whether a path is a level line that is drawn: a fraction's, a root's, a bar over a letter */
const level = ([fn, , box]: [number, unknown, number[] | null], ops: typeof OPS) => {
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = box ?? []
  return fn !== ops.endPath && y1 - y0 < 0.1 * (x1 - x0)
}

/** the upright glyphs of a page that is drawn, in the order they were, its blanks aside, and its level lines (`bars`); a turned,
 *  a mirrored or a vertical one is left out, and so is what comes after the WALKED steps. Else what is not there: the `list`,
 *  or a `face` of it (let go with the page, as the list is, or not in yet) */
export function glyphsOf(page: PDFPageProxy, ops: typeof OPS): { glyphs: Glyph[]; bars: Box[] } | 'list' | 'face' {
  const list = drawnList(page)
  if (!list) return 'list'
  let faces = true
  const out: Glyph[] = []
  const bars: Box[] = []
  let s = { ...START }
  let apart = false
  const states: (typeof s)[] = []
  const save = () => states.push({ ...s })
  const restore = () => {
    s = states.pop() ?? s
  }
  const line = (text: Matrix) => {
    s.text = text
    s.x = s.y = s.lineX = s.lineY = 0
  }
  const move = (x: number, y: number) => {
    s.x = s.lineX += x
    s.y = s.lineY += y
  }
  const font = (id: string, size: number) => {
    faces &&= page.commonObjs.has(id)
    const face = faces ? page.commonObjs.get(id) : {}
    s.size = size
    s.em = size * (face.fontMatrix?.[0] ?? 0.001)
    s.upright = size > 0 && !face.vertical
    const name = bareFontName(face.name ?? '')
    const { bold, fam } = readFontName(name)
    s.face = { font: name, bold, math: !name || fam === 'math' }
    s.of = face
    // (a face of pictures, set at a size of one or less, states its size in its box alone)
    s.tall = face.isType3Font && size <= 1 ? Math.abs((face.bbox[3] - face.bbox[1]) * face.fontMatrix[3]) || 1 : 1
  }
  const on: Record<number, Step> = {
    [ops.save]: save,
    [ops.restore]: restore,
    [ops.transform]: (m: Matrix) => (s.at = by(s.at, m)),
    [ops.paintFormXObjectBegin]: ([m]: [Matrix | null]) => {
      save()
      if (m) s.at = by(s.at, m)
    },
    [ops.paintFormXObjectEnd]: restore,
    [ops.constructPath]: ([, , [x0, y0, x1, y1]]: [number, unknown, Box]) => {
      const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = s.at
      if (!b && !c) bars.push([a * x0 + e, Math.min(d * y0, d * y1) + f, a * x1 + e, Math.max(d * y0, d * y1) + f])
    },
    [ops.beginText]: () => line(ONE),
    [ops.setTextMatrix]: ([m]: [Matrix]) => line(m),
    [ops.moveText]: ([x, y]: [number, number]) => move(x, y),
    [ops.setLeadingMoveText]: ([x, y]: [number, number]) => {
      s.lead = y
      move(x, y)
    },
    [ops.nextLine]: () => move(0, s.lead),
    [ops.setLeading]: ([v]: [number]) => (s.lead = -v),
    [ops.setFont]: ([name, size]: [string, number]) => font(name, size),
    [ops.setGState]: ([states]: [[string, [string, number]][]]) => {
      for (const g of states) if (g[0] === 'Font') font(...g[1])
    },
    [ops.setCharSpacing]: ([v]: [number]) => (s.char = v),
    [ops.setWordSpacing]: ([v]: [number]) => (s.word = v),
    [ops.setHScale]: ([v]: [number]) => (s.wide = v / 100),
    [ops.setTextRise]: ([v]: [number]) => (s.rise = v),
    [ops.showText]: ([glyphs]: [Drawn[]]) => {
      const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = by(s.at, s.text)
      const upright = s.upright && a > 0 && Math.abs(b) < 1e-3 && Math.abs(c) < 0.5 * d
      const base = d * (s.y + s.rise) + f
      const at = c * (s.y + s.rise) + e
      for (const g of glyphs) {
        if (typeof g === 'number') s.x -= (g / 1000) * s.size * s.wide
        else {
          const x = s.x + g.width * s.em * s.wide
          const ink = upright && faces ? inkOf(s.of, g, ops) : null
          const said = upright ? told(g.unicode, ink) : ''
          const inked = said !== ''
          if (inked) {
            // (a slanted page's ink goes to the right with its height)
            const [x0, y0, x1, y1] = ink ?? [0, 0, 0, 0]
            const [low, high] = [y0 * d * s.size, y1 * d * s.size]
            const [across, lean] = [a * s.size * s.wide, c / d]
            out.push({
              s: said,
              x0: a * s.x + at,
              x1: a * x + at,
              base,
              size: d * s.size * s.tall,
              ink: [
                a * s.x + at + x0 * across + Math.min(lean * low, lean * high),
                base + low,
                a * s.x + at + x1 * across + Math.max(lean * low, lean * high),
                base + high,
              ],
              apart,
              ...s.face,
            })
          }
          apart = !inked
          s.x = x + (s.char + (g.isSpace ? s.word : 0)) * s.wide
        }
      }
    },
  }
  // (a step waits for a text to need it, and is dropped with the state it was in: a figure keeps its state, moves, draws a line
  // and takes the state back, a hundred thousand times over)
  const { fnArray, argsArray } = list
  const wait: number[] = []
  const saves: number[] = []
  let [held, saved, walked] = [0, 0, 0]
  for (let i = 0; i < fnArray.length && walked + out.length < WALKED; i++) {
    const op = fnArray[i] ?? -1
    if (!on[op] || (op === ops.constructPath && !level(argsArray[i] as never, ops))) continue
    if (op === ops.restore && saved) {
      held = saves[--saved] ?? 0
      continue
    }
    if (op === ops.save) saves[saved++] = held
    wait[held++] = i
    if (op !== ops.showText && op !== ops.constructPath) continue
    for (const j of wait.slice(0, held)) on[fnArray[j] ?? -1]?.(argsArray[j])
    walked += held
    held = saved = 0
  }
  return faces ? { glyphs: out, bars } : 'face'
}
