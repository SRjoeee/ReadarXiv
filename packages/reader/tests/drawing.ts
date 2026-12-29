// Canvases that draw, for happy-dom's, which have no context: each stands on one of Skia's (@napi-rs/canvas, pdfjs-dist's optional
// dependency, which PDF.js itself draws with outside a browser), so that a test reads what a reader would see and not the calls
// that were made for it.
import { createRequire } from 'node:module'
import { vi } from 'vitest'

const require = createRequire(createRequire(import.meta.url).resolve('pdfjs-dist'))
const { createCanvas } = require('@napi-rs/canvas') as { createCanvas(w: number, h: number): HTMLCanvasElement }

/** what every canvas of the document draws on from here, until it is let go; the reads of its pixels by the code under test
 *  counted (`at` below reads the canvas behind it) */
export function drawing() {
  const behind = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>()
  const counted = { reads: 0 }
  const of = (c: HTMLCanvasElement) => {
    let one = behind.get(c)
    // (a side set anew empties it, as a browser's)
    if (!one || one.width !== c.width || one.height !== c.height) {
      one = createCanvas(c.width, c.height)
      const cx = one.getContext('2d') as CanvasRenderingContext2D
      const [draw, get] = [cx.drawImage.bind(cx) as (...a: unknown[]) => void, cx.getImageData.bind(cx)]
      cx.drawImage = ((c: HTMLCanvasElement, ...a: number[]) => c.width && c.height && draw(of(c), ...a)) as never
      cx.getImageData = (...a) => {
        counted.reads++
        return get(...a)
      }
      // (a letter's ink is the machine's fonts' word, and one with no font has none: every letter has some here, a blank none)
      cx.measureText = (said) => {
        const to = said.trim() ? 50 : 0
        return {
          width: 50,
          actualBoundingBoxLeft: 0,
          actualBoundingBoxRight: to,
          actualBoundingBoxAscent: to,
          actualBoundingBoxDescent: 0,
        } as TextMetrics
      }
      // (and so its letters are drawn: each a block on the baseline, half its size wide)
      cx.fillText = (said, x, y) => {
        const size = Number.parseFloat(/([\d.]+)px/.exec(cx.font)?.[1] ?? '10')
        if (said.trim()) cx.fillRect(x, y - 0.7 * size, 0.45 * size, 0.7 * size)
      }
      pixels.set(one, get)
      behind.set(c, one)
    }
    return one
  }
  const pixels = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D['getImageData']>()
  const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return of(this).getContext('2d')
  } as never)
  return {
    counted,
    /** the canvas behind one of the document's, its context the one it draws with */
    of,
    /** a canvas's pixel at x, y: red, green, blue, and how much of it there is */
    at: (c: HTMLCanvasElement, x: number, y: number) => {
      const one = of(c)
      return [...((pixels.get(one) as CanvasRenderingContext2D['getImageData'])(x, y, 1, 1).data as Uint8ClampedArray)]
    },
    end: () => spy.mockRestore(),
  }
}
