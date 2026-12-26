// Where a page's every glyph stands: the text state walked over the list of what PDF.js drew of the page, as its canvas walks
// it (CanvasGraphics.showText and showType3Text, PDF.js 6.3.289), nothing drawn. PDF.js's text items state a place at their
// two ends alone, and a line may be one item.
import type { OPS, PDFPageProxy } from 'pdfjs-dist'

/** a glyph: the text it stands for, where it begins on its baseline, where the next would, and its size, in the page's units;
 *  `lean`, how far right it goes for its height where the page slants an upright face */
export type Glyph = { s: string; x0: number; x1: number; y: number; size: number; lean: number }
type Matrix = readonly number[]
type List = { fnArray: number[]; argsArray: unknown[]; lastChunk: boolean }
/** a step of the list, by what stands beside it, which its name tells: a method's type, for its argument to be told so */
type Step = { of(args: unknown): unknown }['of']
type Drawn = { unicode: string; width: number; isSpace: boolean } | number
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
  char: 0,
  word: 0,
  wide: 1,
  lead: 0,
  rise: 0,
}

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

/** the upright glyphs of a page that is drawn, in the order they were; a turned, a mirrored or a vertical one is left out, and
 *  so is what comes after the WALKED steps. Else what is not there: the `list`, or a `face` of it not in yet */
export function glyphsOf(page: PDFPageProxy, ops: typeof OPS): Glyph[] | 'list' | 'face' {
  const list = drawnList(page)
  if (!list) return 'list'
  const out: Glyph[] = []
  let s = { ...START }
  let late = false
  const saved: (typeof s)[] = []
  const save = () => saved.push({ ...s })
  const restore = () => {
    s = saved.pop() ?? s
  }
  const line = (text: Matrix) => {
    s.text = text
    s.x = s.y = s.lineX = s.lineY = 0
  }
  const move = (x: number, y: number) => {
    s.x = s.lineX += x
    s.y = s.lineY += y
  }
  const font = (name: string, size: number) => {
    late ||= !page.commonObjs.has(name)
    if (late) return
    const face = page.commonObjs.get(name)
    s.size = size
    s.em = size * (face.fontMatrix?.[0] ?? 0.001)
    s.upright = size > 0 && !face.vertical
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
      const y = d * (s.y + s.rise) + f
      const at = c * (s.y + s.rise) + e
      for (const g of glyphs) {
        if (typeof g === 'number') s.x -= (g / 1000) * s.size * s.wide
        else {
          const x = s.x + g.width * s.em * s.wide
          if (upright) out.push({ s: g.unicode, x0: a * s.x + at, x1: a * x + at, y, size: d * s.size, lean: c / d })
          s.x = x + (s.char + (g.isSpace ? s.word : 0)) * s.wide
        }
      }
    },
  }
  // (by its place in both arrays, and nothing read of a step that moves no text: a page of figures has half a million)
  const { fnArray, argsArray } = list
  let steps = 0
  for (let i = 0; i < fnArray.length; i++) {
    const step = on[fnArray[i] ?? -1]
    if (!step) continue
    step(argsArray[i])
    if (late) return 'face'
    if (++steps + out.length >= WALKED) break
  }
  return out
}
