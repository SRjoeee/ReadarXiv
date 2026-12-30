// Where a page's every glyph stands: the text state walked over the list of what PDF.js drew of the page, as its canvas walks
// it (CanvasGraphics.setFont, showText and showType3Text, PDF.js 6.3.289), nothing drawn: glance-pen.test.ts holds the walk to
// PDF.js's own drawing, and tells at an upgrade where the two part. PDF.js's own reading of a page's text (getTextContent)
// states a place at an item's two ends alone, and has the worker parse the page anew: a page of a large figure held the next
// page's drawing up by 170 ms.
import { bareFontName, readFontName } from '@readarxiv/text'
import type { OPS, PageViewport, PDFPageProxy } from 'pdfjs-dist'
import { dropCanvas } from '../compose/paint.ts'
import type { OptionalContentConfig } from '../stack/stack.ts'

/** a glyph: the text it stands for, where it begins on its baseline and where the next would, and its size, in the page's units;
 *  `ink`, the box of its ink; `apart`, whether the page sets a blank before it; its face's name, whether that is bold, and
 *  whether it is of mathematics (a face not in yet has no name, and may be; and a letter that is an outline alone, whatever its
 *  face: no translation is set so, and what is cut from the page is) */
export type Glyph = {
  s: string
  x0: number
  x1: number
  base: number
  size: number
  ink: Box
  apart: boolean
  font: string
  fam: ReturnType<typeof readFontName>['fam']
  bold: boolean
  italic: boolean
  math: boolean
  /** the colour it is drawn in, `#rrggbb` */
  fill: string
}
type Matrix = readonly number[]
export type Box = [x0: number, y0: number, x1: number, y1: number]
/** the one box round these */
export const round = (all: readonly Box[]) =>
  all.reduce<Box>(
    (b, c) => [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[2]), Math.max(b[3], c[3])],
    [Infinity, Infinity, -Infinity, -Infinity],
  )
type Path = [fn: number, unknown, box: Box | null]
type List = { fnArray: number[]; argsArray: unknown[]; lastChunk: boolean }
/** a step of the list, by what stands beside it, which its name tells: a method's type, for its argument to be told so */
type Step = { of(args: unknown, i: number): unknown }['of']
type Drawn =
  | {
      originalCharCode: number
      unicode: string
      fontChar: string
      accent: { fontChar: string; offset: { x: number; y: number } } | null
      operatorListId?: string
      width: number
      vmetric?: number[]
      isSpace: boolean
      isInFont: boolean
    }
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
/** a box as matrix `m` sets it, whatever that turns, mirrors or slants: the range of its four corners */
const boxOf = (m: Matrix, [x0 = 0, y0 = 0, x1 = 0, y1 = 0]: readonly number[]): Box => {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = by(m, [x1 - x0, 0, 0, y1 - y0, x0, y0])
  return [
    e + Math.min(0, a) + Math.min(0, c),
    f + Math.min(0, b) + Math.min(0, d),
    e + Math.max(0, a) + Math.max(0, c),
    f + Math.max(0, b) + Math.max(0, d),
  ]
}
/** a page as its reader sees it, at `scale`: as large as the file's page however that is turned, its points counted level from its lower
 *  left corner. All a glance reads, lays and draws of a page is told in these points, and nothing past here knows that a page is turned
 *  or where its box begins */
export const seenAt = (page: PDFPageProxy, scale: number): PageViewport => {
  const own = page.getViewport({ scale: 1 / page.userUnit })
  const Viewport = own.constructor as new (o: object) => PageViewport
  return new Viewport({ viewBox: [0, 0, own.width, own.height], userUnit: page.userUnit, scale, rotation: 0 })
}
/** where a place of the file's page is in them: its place in the page's own viewport, which is as large, y turned up again (a page that
 *  is not turned, its box from 0: where it is) */
const seenFrom = (page: PDFPageProxy): Matrix => {
  const scale = 1 / page.userUnit
  return by(seenAt(page, scale).transform, page.getViewport({ scale }).transform)
}
/** where a box of the page as its reader sees it is in the file's own points (a page that is not turned, its box from 0: where it is) */
export function onFile(page: PDFPageProxy): (box: Box) => Box {
  const own = page.getViewport({ scale: 1 / page.userUnit })
  const at = (x: number, y: number) => own.convertToPdfPoint(x, own.height - y) as [number, number]
  return ([x0, y0, x1, y1]) => {
    const [[a, b], [c, d]] = [at(x0, y0), at(x1, y1)]
    return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)]
  }
}
const START = {
  at: ONE,
  text: ONE,
  x: 0,
  y: 0,
  lineX: 0,
  lineY: 0,
  size: 0,
  tall: 1,
  face: { font: '', fam: 'math' as Glyph['fam'], bold: false, italic: false, math: true },
  of: {} as { vertical?: boolean; isType3Font?: boolean; fontMatrix?: Matrix },
  char: 0,
  word: 0,
  wide: 1,
  lead: 0,
  rise: 0,
  mode: 0,
  alpha: 1,
  fill: '#000000',
  stroke: '#000000',
  shown: [-Infinity, -Infinity, Infinity, Infinity] as Box,
}

const inks = new WeakMap<object, Map<number, Box | null>>()
let pen: CanvasRenderingContext2D | null = null
/** the ink of a glyph of a face, y up, its size one; null for one that is known to have none: PDF.js draws nothing of it, or it
 *  is a blank. The browser's measure of the character PDF.js draws, in the face and by the font it draws it in
 *  (CanvasGraphics.setFont): over 4.2 million glyphs of 652 papers within 0.02 of its pixels for 99.99 in 100 in Chromium, and in
 *  Firefox; WebKit's holds the glyph's own place on the line besides (from where it begins to where the next would, on the
 *  baseline), and in no engine is ink left out of it. A Type 3 face has no such font: its glyph states its own box, or the face
 *  one for all. A letter whose box says nothing (no height or no width, or none there) is a letter still, in a box of its size:
 *  a minus lost is a number gone wrong */
// biome-ignore lint/suspicious/noExplicitAny: PDF.js's own font, which its types do not tell
function inkOf(face: any, g: Exclude<Drawn, number>, ops: typeof OPS): Box | null {
  const known = inks.get(face) ?? new Map<number, Box | null>()
  inks.set(face, known)
  const had = known.get(g.originalCharCode)
  if (had !== undefined) return had
  // (PDF.js moves on over a picture that has no program, and draws nothing)
  const own = face.charProcOperatorList?.get(g.operatorListId)
  const says = [ops.setCharWidth, ops.setCharWidthAndBounds]
  // (a picture that draws nothing may state a box, or draw a path of no points: a blank's, or a letter's of a text laid over a
  // figure whose words are drawn as lines, for a reader to select)
  const marks = (fn: number, i: number) => (fn === ops.constructPath ? own.argsArray[i][2] : !says.includes(fn))
  let ink: Box | null = null
  if (face.isType3Font ? own?.fnArray.some(marks) : g.isInFont || face.missingFile) {
    if (own)
      ink = boxOf(face.fontMatrix, own.fnArray[0] === ops.setCharWidthAndBounds ? own.argsArray[0].slice(2) : face.bbox)
    else {
      pen ??= document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D
      const family = face.systemFontInfo?.css ?? `"${face.loadedName}", ${face.fallbackName}`
      pen.font = `${face.italic ? 'italic' : 'normal'} ${face.black ? 900 : face.bold ? 'bold' : 'normal'} 100px ${family}`
      const of = (m: TextMetrics, { x, y } = { x: 0, y: 0 }): Box => [
        x - m.actualBoundingBoxLeft / 100,
        y - m.actualBoundingBoxDescent / 100,
        x + m.actualBoundingBoxRight / 100,
        y + m.actualBoundingBoxAscent / 100,
      ]
      const m = pen.measureText(g.fontChar)
      ink = of(m)
      // (a letter and its accent may be two characters, the second set off from the first)
      const over = g.accent && of(pen.measureText(g.accent.fontChar), g.accent.offset)
      if (over) ink = ink.map((v, i) => (i < 2 ? Math.min : Math.max)(v, over[i] as number)) as Box
      // (a face in another's place is drawn narrower where it is the wider, and else in the middle of the glyph's own place)
      const wide = m.width * 10
      if (face.remeasure && g.width > 0)
        ink = boxOf(g.width < wide ? [g.width / wide] : [1, 0, 0, 1, (g.width - wide) / 2000], ink)
    }
    if (!(ink[2] > ink[0] && ink[3] > ink[1])) ink = own || g.unicode.trim() ? [0, 0, 1, 1] : null
  }
  known.set(g.originalCharCode, ink)
  return ink
}

/** the text a glyph stands for: a ligature's letters, a unit's sign the letter it is (micro, ohm); one with ink and no
 *  character (TeX's large bars, angles and braces, at a tab's code or a return's) a private sign */
const told = (s: string) => (!s.trim() ? '\ue000' : /[\u00b5\u2126\ufb00-\ufb06]/.test(s) ? s.normalize('NFKC') : s)
/** a text as a reader copies it: a private sign is no character */
export const copyOf = (s: string) => s.replaceAll('\ue000', '')

/** the most of a page that is walked, of its text (its steps and its glyphs together), of its level lines and of what else it
 *  draws, each by itself: 10 ms of the main thread at a quarter of its speed. Four of 1,302 pages of papers have more (figures of
 *  40,000 marks and up, each with its transform) */
const WALKED = 25_000

/** the list PDF.js drew the page from on the screen, whole; none where it is still coming, or was let go with the page or with
 *  a drawing cancelled. The one place that reads a field of PDF.js's own (`_intentStates`: the page's lists by what they are
 *  for, a drawing's with its `displayReadyCapability`). Its public word, `getOperatorList`, has the worker make the list
 *  anew, its images decoded again, and hand it over whole: over the ten pages of the most paths in 599 papers that held the
 *  main thread 158 to 942 ms at a quarter of its speed and put the next page's drawing off by up to 267 ms, where this list
 *  is read in 4 to 10. At an upgrade of PDF.js: that the field is there and so made (glance-glyphs.test.ts draws a page with
 *  the real one) */
function drawnList(page: PDFPageProxy): (List & { flags: number }) | undefined {
  const states: Map<string, { displayReadyCapability?: unknown; operatorList?: List }> | undefined = page._intentStates
  for (const [key, { displayReadyCapability, operatorList }] of states ?? [])
    if (displayReadyCapability && operatorList?.lastChunk) return { ...operatorList, flags: Number.parseInt(key, 10) }
  return undefined
}

/** a box of the page, as its reader sees it, in the pixels of a drawing of it */
export const onto = (vp: PageViewport, [x0, y0, x1, y1]: Box) =>
  [...vp.convertToViewportPoint(x0, y1), ...vp.convertToViewportPoint(x1, y0)] as Box

/** a page that is drawn, drawn once more as `how` says, from the list it was drawn from: asked for by the flags of the key that
 *  is held by (64 no annotation, 16 their forms apart), for by others the worker makes a list of its own, its pictures decoded
 *  again; by the page's own viewport at the scale of `how`'s, whose pixels are those of the page as it is seen. It throws where the list
 *  is gone */
export function redrawn(page: PDFPageProxy, how: Parameters<PDFPageProxy['render']>[0]) {
  const list = drawnList(page)
  if (!list) throw new Error('glance: list gone')
  const viewport = page.getViewport({ scale: how.viewport.scale })
  return page.render({ ...how, viewport, annotationMode: list.flags & 64 ? 0 : list.flags & 16 ? 2 : 1 })
}
/** the pixels a point of a page painted without its text, whatever the screen's */
export const BARE_SCALE = 2
/** a page that is drawn, painted once more without the steps `gone` of its list (glyphsOf): its lines, its pictures and its
 *  colours, given to `use` once they are, and emptied after it, whatever came of them. Nothing of it is read back. It throws
 *  where the page could not be painted: its list gone, or the painting given up (`signal`) */
export async function bareOf(
  page: PDFPageProxy,
  gone: ReadonlySet<number>,
  signal: AbortSignal,
  use: (page: HTMLCanvasElement) => void,
): Promise<void> {
  const viewport = page.getViewport({ scale: BARE_SCALE })
  const canvas = document.createElement('canvas')
  canvas.width = viewport.width
  canvas.height = viewport.height
  try {
    const task = redrawn(page, { canvas, viewport, operationsFilter: (i) => !gone.has(i) })
    signal.addEventListener('abort', () => task.cancel())
    await task.promise
    signal.throwIfAborted()
    use(canvas)
  } finally {
    dropCanvas(canvas)
  }
}

/** whether a colour (0xRRGGBB, none black: a block's as it is laid) can be read on another, white where none is said: at 3 to 1 or
 *  more, the least contrast WCAG 2.2 has for any text (1.4.3, the large text's; relative luminance as it defines it). One that
 *  white does not show was chosen for a ground of its own */
export function legible(fill = 0, ground = 0xffffff): boolean {
  const [low = 0, high = 0] = [fill, ground]
    .map((colour) => {
      const [r = 0, g = 0, b = 0] = [16, 8, 0]
        .map((at) => ((colour >> at) & 255) / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05
    })
    .sort((a, b) => a - b)
  return high / low >= 3
}
/** what a page draws that is no text it reads: its place, the ground it lays under what is written there, a fill's colour or
 *  `picture` (a stroke alone lays none), and whether it is `white` all of it, which shows on no paper */
export type Shape = { box: Box; ground?: string | undefined; white?: boolean }
/** whether a box is a line's: a level one's (a fraction's, a root's, a bar over a letter), or an upright one's (a table's) */
const level = ([x0, y0, x1, y1]: Box) => y1 - y0 < 0.1 * (x1 - x0)
const erect = ([x0, y0, x1, y1]: Box) => x1 - x0 < 0.1 * (y1 - y0)
/** whether a path is drawn, and a line */
const ruled = ([fn, , box]: Path, ops: typeof OPS) => fn !== ops.endPath && !!box && (level(box) || erect(box))
/** a picture's place: one of the space it is drawn in */
const UNIT: Box = [0, 0, 1, 1]

/** the upright glyphs of a page that is drawn, as its reader sees it (`seenAt`), in the order they were, its blanks aside, and its
 *  level lines (`bars`), by their steps in the list; `texts`, the steps the glyphs are of; `walls`, its upright lines, and the ink of the text it sets turned,
 *  mirrored or vertical. A glyph is one the page paints for a reader to see (modes 0 to 2: filled, an outline, or both, a face
 *  made bold by its own outline; not wholly transparent), and in the box of the form it is of (`within`): one set aside to clip
 *  by, drawn by nothing over a picture of it, or cut off with the rest of a figure is none, and stays in the page as it is. A
 *  turned, a mirrored or a vertical one is left out, one of a layer the document hides (`layers`), and what comes after the WALKED steps:
 *  always all a step shows, so that none is wiped from the page with another. Else what is not there: the `list`, or
 *  a `face` of it (let go with the page, as the list is, or not in yet).
 *
 *  `shapes`: the boxes of all else the page draws, by their steps: its lines, its fills, its pictures, and the text that is left
 *  out, each cut to what is shown of it (a clip's box and a form's), and one whose own box is not told all that is shown there.
 *  No `shapes`, and no `bars`, where the page draws more than are walked: what stands where is not known then, and its text is
 *  read still */
export function glyphsOf(
  page: PDFPageProxy,
  ops: typeof OPS,
  layers: Pick<OptionalContentConfig, 'isVisible'>,
):
  | {
      glyphs: Glyph[]
      bars: Map<number, Box> | null
      walls: Box[]
      shapes: Map<number, Shape> | null
      texts: Set<number>
    }
  | 'list'
  | 'face' {
  const list = drawnList(page)
  if (!list) return 'list'
  let faces = true
  const out: Glyph[] = []
  const bars = new Map<number, Box>()
  const walls: Box[] = []
  const shapes = new Map<number, Shape>()
  const texts = new Set<number>()
  let s = { ...START, at: seenFrom(page) }
  let apart = false
  /** the marked contents the step is in: whether each is shown */
  const shown: boolean[] = []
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
    const name = bareFontName(face.name ?? '')
    const { bold, fam, italic } = readFontName(name)
    s.face = { font: name, fam, bold, italic, math: !name || fam === 'math' }
    s.of = face
    // (a face of pictures, set at a size of one or less, states its size in its box alone)
    const box = face.isType3Font && size <= 1 ? boxOf(face.fontMatrix, face.bbox) : null
    s.tall = box ? box[3] - box[1] || 1 : 1
  }
  /** a form shows what is in its box alone, and in the box of the form it stands in: a figure cut from a larger one holds all of
   *  that one's words still, and no reader sees them. PDF.js states the box with the form, or with the group it is */
  const within = (m: Matrix | null, box: Box | null) => {
    if (!box) return
    const [x0, y0, x1, y1] = boxOf(by(s.at, m ?? ONE), box)
    const [left, low, right, high] = s.shown
    s.shown = [Math.max(left, x0), Math.max(low, y0), Math.min(right, x1), Math.min(high, y1)]
  }
  const bar = (box: Box, i: number) => {
    // (one that slants is no rule; which way one lies is told of it as it is seen, however its file sets it)
    if (((s.at[1] || s.at[2]) && (s.at[0] || s.at[3])) || shown.includes(false)) return
    const set = boxOf(s.at, box)
    if (erect(set)) walls.push(set)
    // (dvips's upright rule, its one dot, may be a formula's bracket: among the bars too)
    if (!erect(set) || box === UNIT) bars.set(i, set)
  }
  /** what step i draws in this box of the page, with what it drew before */
  const shape = ([x0, y0, x1, y1]: Box, i: number, ground?: string, white = false) => {
    const [left, low, right, high] = s.shown
    if (shown.includes(false) || x1 < left || x0 > right || y1 < low || y0 > high) return
    const box: Box = [Math.max(left, x0), Math.max(low, y0), Math.min(right, x1), Math.min(high, y1)]
    shapes.set(i, { box: round([box, shapes.get(i)?.box ?? box]), ground, white })
  }
  const picture = (_: unknown, i: number) => shape(boxOf(s.at, UNIT), i, 'picture')
  const somewhere = (_: unknown, i: number) => shape(s.shown, i, 'picture')
  /** (the path a clip is told by is the next one, which may be painted too) */
  let clips = false
  const clip = () => (clips = true)
  const lined = Object.entries(ops).flatMap(([name, fn]) => (/stroke$/i.test(name) ? [fn] : []))
  /** the steps that draw a shape or a picture */
  const draws: Record<number, Step> = {
    [ops.constructPath]: (path: Path, i) => {
      const [fn, , box] = path
      const [line, only] = [lined.includes(fn), fn === ops.stroke || fn === ops.closeStroke]
      const inks = only ? [s.stroke] : line ? [s.fill, s.stroke] : [s.fill]
      // (a fill let through is of no colour a text has)
      const ground = only ? undefined : s.fill && s.alpha === 1 ? s.fill : `${s.fill} ${s.alpha}`
      const white = inks.every((c) => c === '#ffffff')
      if (box && fn !== ops.endPath) shape(boxOf(s.at, box), i, ground, white)
      if (box && ruled(path, ops)) bar(box, i)
      if (clips) within(null, box)
      clips = false
    },
    // (a rule of dvips's: a picture of one dot, stretched)
    [ops.paintSolidColorImageMask]: (_, i) => {
      picture(_, i)
      bar(UNIT, i)
    },
    [ops.paintImageXObject]: picture,
    [ops.paintInlineImageXObject]: picture,
    [ops.paintImageMaskXObject]: picture,
    [ops.paintImageXObjectRepeat]: somewhere,
    [ops.paintInlineImageXObjectGroup]: somewhere,
    [ops.paintImageMaskXObjectGroup]: somewhere,
    [ops.paintImageMaskXObjectRepeat]: somewhere,
    [ops.shadingFill]: somewhere,
  }
  const on: Record<number, Step> = {
    ...draws,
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
    [ops.clip]: clip,
    [ops.eoClip]: clip,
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
    [ops.setFillTransparent]: () => (s.fill = ''),
    // (a pattern is no colour a text is set in: what it fills stays the page's)
    [ops.setFillColorN]: () => (s.fill = ''),
    [ops.setStrokeRGBColor]: ([hex]: [string]) => (s.stroke = hex),
    [ops.setStrokeTransparent]: () => (s.stroke = ''),
    [ops.setStrokeColorN]: () => (s.stroke = ''),
    [ops.setCharSpacing]: ([v]: [number]) => (s.char = v),
    [ops.setWordSpacing]: ([v]: [number]) => (s.word = v),
    [ops.setHScale]: ([v]: [number]) => (s.wide = v / 100),
    [ops.setTextRise]: ([v]: [number]) => (s.rise = v),
    [ops.setTextRenderingMode]: ([v]: [number]) => (s.mode = v),
    [ops.showText]: ([glyphs]: [Drawn[]], i) => {
      const { vertical, isType3Font, fontMatrix } = s.of
      // (PDF.js's pen stays where it is then)
      if (!s.size || (isType3Font && s.mode === 3)) return
      const text = by(s.at, s.text)
      const [a = 1, b = 0, c = 0, d = 1] = text
      const upright = s.size > 0 && !vertical && a * s.wide > 0 && Math.abs(b) < 1e-3 && Math.abs(c) < 0.5 * d
      const outline = s.mode === 1
      const fill = outline ? s.stroke : s.fill
      const painted = faces && s.mode < 3 && s.alpha > 0 && fill && !shown.includes(false)
      // (a size below nothing turns the line about, but not the spacing of a face of pictures; and only such a face's own space
      // may begin off its corner)
      const turn = Math.sign(s.size)
      const [em = 0.001, , , , off = 0] = fontMatrix ?? []
      const here = () => by(text, [s.size * s.wide, 0, 0, s.size, s.x, s.y + s.rise])
      const go = (by: number) => {
        if (vertical) s.y += by * turn
        else s.x += by * s.wide
      }
      for (const g of glyphs) {
        if (typeof g === 'number') go((-g / 1000) * s.size)
        else {
          const ink = painted ? inkOf(s.of, g, ops) : null
          const from = here()
          // (one of a vertical text hangs from the pen by its middle)
          const [, half = g.width / 2, up = 880] = g.vmetric ?? []
          const box = ink && boxOf(vertical ? by(from, [1, 0, 0, 1, -half * em, -up * em]) : from, ink)
          const [left, bottom, right, top] = s.shown
          const inked = !!box && box[2] > left && box[3] > bottom && box[0] < right && box[1] < top
          go(((vertical ? (g.vmetric?.[0] ?? 0) : g.width) * em + (isType3Font ? off : 0)) * s.size)
          if (inked && !upright) {
            walls.push(box)
            shape(box, i)
          }
          if (inked && upright) {
            texts.add(i)
            out.push({
              s: told(g.unicode),
              x0: from[4] as number,
              x1: here()[4] as number,
              base: from[5] as number,
              size: d * s.size * s.tall,
              ink: box,
              apart,
              fill,
              ...s.face,
              math: outline || s.face.math,
            })
          }
          apart = !inked || !upright
          go((s.char + (g.isSpace ? s.word : 0)) * (isType3Font ? turn : 1))
        }
      }
    },
  }
  // (a step waits for a text to need it, and is dropped with the state it was in: a figure keeps its state, moves, draws a line
  // and takes the state back, a hundred thousand times over)
  const { fnArray, argsArray } = list
  const wait: number[] = []
  const saves: number[] = []
  const spent = { text: 0, line: 0, shape: 0 }
  let [held, saved] = [0, 0]
  for (let i = 0; i < fnArray.length && spent.text + out.length < WALKED; i++) {
    const op = fnArray[i] ?? -1
    if (op === ops.endMarkedContent) shown.pop()
    if (op === ops.beginMarkedContent || op === ops.beginMarkedContentProps) {
      const [tag, layer] = argsArray[i] as [string, unknown]
      shown.push(tag !== 'OC' || layers.isVisible(layer))
    }
    if (!on[op]) continue
    const path = op === ops.constructPath ? (argsArray[i] as Path) : undefined
    const line = path ? ruled(path, ops) : op === ops.paintSolidColorImageMask
    const kind =
      op === ops.showText ? 'text' : line ? 'line' : draws[op] && path?.[0] !== ops.endPath ? 'shape' : undefined
    // (a figure is passed over past what is walked of it, but for a path a clip is told by)
    if (kind && kind !== 'text' && spent[kind] >= WALKED) {
      spent[kind] = Infinity
      const before = fnArray[wait[held - 1] ?? -1]
      if (before !== ops.clip && before !== ops.eoClip) continue
    }
    if (op === ops.restore && saved) {
      held = saves[--saved] ?? 0
      continue
    }
    if (op === ops.save) saves[saved++] = held
    wait[held++] = i
    if (!kind) continue
    for (let k = 0; k < held; k++) {
      const j = wait[k] ?? 0
      on[fnArray[j] ?? -1]?.(argsArray[j], j)
      // (an outline's colour moves no text, which many a page sets one with each word of)
      if (fnArray[j] !== ops.setStrokeRGBColor) spent[kind]++
    }
    held = saved = 0
  }
  if (!faces) return 'face'
  const all = spent.text + out.length < WALKED && spent.line + spent.shape < Infinity
  return { glyphs: out, bars: spent.line < Infinity ? bars : null, shapes: all ? shapes : null, walls, texts }
}
