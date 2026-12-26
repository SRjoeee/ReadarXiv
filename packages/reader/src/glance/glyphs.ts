// Where a page's every glyph stands: the text state walked over the list of what PDF.js drew of the page, as its canvas walks
// it (CanvasGraphics.showText and showType3Text, PDF.js 6.3.289), nothing drawn. PDF.js's own reading of a
// page's text (getTextContent) states a place at an item's two ends alone, and has the worker parse the page anew: a page of a
// large figure held the next page's drawing up by 170 ms.
import { bareFontName, readFontName } from '@readarxiv/text'
import type { OPS, PageViewport, PDFPageProxy } from 'pdfjs-dist'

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
  /** the colour it is drawn in, `#rrggbb` */
  fill: string
}
type Matrix = readonly number[]
export type Box = [x0: number, y0: number, x1: number, y1: number]
type Path = [fn: number, unknown, box: Box | null]
type List = { fnArray: number[]; argsArray: unknown[]; lastChunk: boolean }
/** a step of the list, by what stands beside it, which its name tells: a method's type, for its argument to be told so */
type Step = { of(args: unknown, i: number): unknown }['of']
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
  of: {} as object,
  char: 0,
  word: 0,
  wide: 1,
  lead: 0,
  rise: 0,
  mode: 0,
  alpha: 1,
  fill: '#000000',
  shown: [-Infinity, -Infinity, Infinity, Infinity] as Box,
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
  // (a picture that draws nothing may state a box, or draw a path of no points: a blank's, or a letter's of a text laid over a
  // figure whose words are drawn as lines, for a reader to select)
  const marks = (fn: number, i: number) => (fn === ops.constructPath ? own.argsArray[i][2] : !says.includes(fn))
  if (face.isType3Font ? !own?.fnArray.some(marks) : !g.isInFont && !face.missingFile) {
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
const told = (s: string) => (!s.trim() ? '\ue000' : /[\u00b5\u2126\ufb00-\ufb06]/.test(s) ? s.normalize('NFKC') : s)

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
function drawnList(page: PDFPageProxy): (List & { flags: number }) | undefined {
  const states: Map<string, { displayReadyCapability?: unknown; operatorList?: List }> | undefined = page._intentStates
  for (const [key, { displayReadyCapability, operatorList }] of states ?? [])
    if (displayReadyCapability && operatorList?.lastChunk) return { ...operatorList, flags: Number.parseInt(key, 10) }
  return undefined
}

/** a box of the page in the pixels of a drawing of it */
export const onto = (vp: PageViewport, [x0, y0, x1, y1]: Box) =>
  [...vp.convertToViewportPoint(x0, y1), ...vp.convertToViewportPoint(x1, y0)] as Box

/** the pixels a point of a page painted without its text, whatever the screen's */
export const BARE_SCALE = 2
/** a page that is drawn, painted once more without the steps `gone` of its list (glyphsOf): its lines, its pictures and its
 *  colours, given to `use` once they are, and emptied after it, whatever came of them. It asks for the list by the flags of the
 *  key it is held by (64 no annotation, 16 their forms apart): by others the worker makes a list of its own, its pictures
 *  decoded again. Nothing of it is read back. It throws where the page could not be painted: its list gone, or the painting
 *  given up (`signal`) */
export async function bareOf(
  page: PDFPageProxy,
  gone: ReadonlySet<number>,
  signal: AbortSignal,
  use: (page: HTMLCanvasElement) => void,
): Promise<void> {
  const list = drawnList(page)
  if (!list) throw new Error('glance: list gone')
  const viewport = page.getViewport({ scale: BARE_SCALE })
  const canvas = document.createElement('canvas')
  canvas.width = viewport.width
  canvas.height = viewport.height
  const annotationMode = list.flags & 64 ? 0 : list.flags & 16 ? 2 : 1
  const task = page.render({ canvas, viewport, annotationMode, operationsFilter: (i) => !gone.has(i) })
  signal.addEventListener('abort', () => task.cancel())
  try {
    await task.promise
    signal.throwIfAborted()
    use(canvas)
  } finally {
    canvas.width = 0
  }
}

/** whether a path is a level line that is drawn: a fraction's, a root's, a bar over a letter */
const level = ([fn, , box]: Path, ops: typeof OPS) => {
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = box ?? []
  return fn !== ops.endPath && y1 - y0 < 0.1 * (x1 - x0)
}

/** the upright glyphs of a page that is drawn, in the order they were, its blanks aside, and its level lines (`bars`), by their
 *  steps in the list; `texts`, the steps the glyphs are of. A glyph is one the page paints in its fill for a reader to see, as a
 *  translation is painted (modes 0 and 2, the second a face made bold by its own outline; not wholly transparent), and in the box
 *  of the form it is of (`within`): one stroked alone, set aside to clip by, drawn by nothing over a picture of it, or cut off
 *  with the rest of a figure is none, and stays in the page as it is. A turned, a
 *  mirrored or a vertical one is left out, and what comes after the WALKED steps. Else what is not there: the `list`, or
 *  a `face` of it (let go with the page, as the list is, or not in yet) */
export function glyphsOf(
  page: PDFPageProxy,
  ops: typeof OPS,
): { glyphs: Glyph[]; bars: Map<number, Box>; texts: Set<number> } | 'list' | 'face' {
  const list = drawnList(page)
  if (!list) return 'list'
  let faces = true
  const out: Glyph[] = []
  const bars = new Map<number, Box>()
  const texts = new Set<number>()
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
  /** a form shows what is in its box alone, and in the box of the form it stands in: a figure cut from a larger one holds all of
   *  that one's words still, and no reader sees them. PDF.js states the box with the form, or with the group it is */
  const within = (m: Matrix | null, box: Box | null) => {
    if (!box) return
    const [x0, y0, x1, y1] = box
    const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = by(by(s.at, m ?? ONE), [x1 - x0, 0, 0, y1 - y0, x0, y0])
    const [left, low, right, high] = s.shown
    s.shown = [
      Math.max(left, e + Math.min(0, a) + Math.min(0, c)),
      Math.max(low, f + Math.min(0, b) + Math.min(0, d)),
      Math.min(right, e + Math.max(0, a) + Math.max(0, c)),
      Math.min(high, f + Math.max(0, b) + Math.max(0, d)),
    ]
  }
  const bar = ([x0, y0, x1, y1]: Box, i: number) => {
    const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = s.at
    if (!b && !c) bars.set(i, [a * x0 + e, Math.min(d * y0, d * y1) + f, a * x1 + e, Math.max(d * y0, d * y1) + f])
  }
  const on: Record<number, Step> = {
    [ops.save]: save,
    [ops.restore]: restore,
    [ops.transform]: (m: Matrix) => (s.at = by(s.at, m)),
    [ops.beginGroup]: ([{ matrix, bbox }]: [{ matrix: Matrix | null; bbox: Box | null }]) => {
      save()
      within(matrix, bbox)
    },
    [ops.endGroup]: restore,
    [ops.paintFormXObjectBegin]: ([m, box]: [Matrix | null, Box | null]) => {
      save()
      within(m, box)
      if (m) s.at = by(s.at, m)
    },
    [ops.paintFormXObjectEnd]: restore,
    [ops.constructPath]: ([, , box]: [number, unknown, Box], i) => bar(box, i),
    // (a rule of dvips's: a picture of one dot, stretched)
    [ops.paintSolidColorImageMask]: (_, i) => bar([0, 0, 1, 1], i),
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
    [ops.setGState]: ([states]: [[string, unknown][]]) => {
      for (const [key, value] of states)
        if (key === 'Font') font(...(value as [string, number]))
        else if (key === 'ca') s.alpha = value as number
    },
    [ops.setFillRGBColor]: ([hex]: [string]) => (s.fill = hex),
    [ops.setCharSpacing]: ([v]: [number]) => (s.char = v),
    [ops.setWordSpacing]: ([v]: [number]) => (s.word = v),
    [ops.setHScale]: ([v]: [number]) => (s.wide = v / 100),
    [ops.setTextRise]: ([v]: [number]) => (s.rise = v),
    [ops.setTextRenderingMode]: ([v]: [number]) => (s.mode = v),
    [ops.showText]: ([glyphs]: [Drawn[]], i) => {
      const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = by(s.at, s.text)
      const upright =
        s.upright && [0, 2].includes(s.mode) && s.alpha > 0 && a > 0 && Math.abs(b) < 1e-3 && Math.abs(c) < 0.5 * d
      const base = d * (s.y + s.rise) + f
      const at = c * (s.y + s.rise) + e
      for (const g of glyphs) {
        if (typeof g === 'number') s.x -= (g / 1000) * s.size * s.wide
        else {
          const x = s.x + g.width * s.em * s.wide
          const ink = upright && faces ? inkOf(s.of, g, ops) : null
          // (a slanted page's ink goes to the right with its height)
          const [x0, y0, x1, y1] = ink ?? [0, 0, 0, 0]
          const [low, high] = [y0 * d * s.size, y1 * d * s.size]
          const [across, lean] = [a * s.size * s.wide, c / d]
          const box: Box = [
            a * s.x + at + x0 * across + Math.min(lean * low, lean * high),
            base + low,
            a * s.x + at + x1 * across + Math.max(lean * low, lean * high),
            base + high,
          ]
          const [left, bottom, right, top] = s.shown
          const inked = !!ink && box[2] > left && box[3] > bottom && box[0] < right && box[1] < top
          if (inked) {
            texts.add(i)
            out.push({
              s: told(g.unicode),
              x0: a * s.x + at,
              x1: a * x + at,
              base,
              size: d * s.size * s.tall,
              ink: box,
              apart,
              fill: s.fill,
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
    if (!on[op] || (op === ops.constructPath && !level(argsArray[i] as Path, ops))) continue
    if (op === ops.restore && saved) {
      held = saves[--saved] ?? 0
      continue
    }
    if (op === ops.save) saves[saved++] = held
    wait[held++] = i
    if (op !== ops.showText && op !== ops.constructPath && op !== ops.paintSolidColorImageMask) continue
    for (const j of wait.slice(0, held)) on[fnArray[j] ?? -1]?.(argsArray[j], j)
    walked += held
    held = saved = 0
  }
  return faces ? { glyphs: out, bars, texts } : 'face'
}
