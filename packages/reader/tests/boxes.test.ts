// The boxes of a document's pages (panes/boxes.ts): a page read, by whomever, has its own box alone, waiting for no other; pages
// as large as they stand move nothing; and what uses a place inside a page is made once the page's own box is known, or not at
// all.
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs'
import { describe, expect, it } from 'vitest'
import { createBoxes } from '../src/panes/boxes.ts'
import type { OwnedClock } from '../src/stack/clock.ts'

interface Page {
  n: number
  w: number
  getViewport(o: { scale: number }): { width: number; height: number }
}
/** a page view as PDF.js's: laid at page 1's size until its page is set on it */
class View {
  pdfPage?: Page
  viewport = { scale: 1, width: 600, height: 800 }
  setPdfPage(page: Page) {
    this.pdfPage = page
    this.viewport = { scale: 1, ...page.getViewport({ scale: 1 }) }
  }
}
/** every microtask under way run */
const settled = () => new Promise((r) => setTimeout(r, 0))

/** the boxes of a document of `sizes` pages (each one's width; 600 is page 1's), its reads held where `slow` names the page */
function openOf(sizes: number[], slow: number[] = [], bad: number[] = []) {
  const views = sizes.map(() => new View())
  const page = (n: number): Page => ({
    n,
    w: sizes[n - 1] as number,
    getViewport: () => ({ width: sizes[n - 1] as number, height: 800 }),
  })
  views[0]?.setPdfPage(page(1))
  const asked: number[] = []
  const waiting = new Map<number, () => void>()
  const doc = {
    numPages: sizes.length,
    getPage(n: number) {
      asked.push(n)
      if (bad.includes(n)) return Promise.reject(new Error('a range refused'))
      if (!slow.includes(n)) return Promise.resolve(page(n))
      return new Promise((r) => waiting.set(n, () => r(page(n))))
    },
  } as unknown as PDFDocumentProxy
  let frames: { id: number; f: () => void }[] = [],
    ids = 0,
    held = false
  const clock = {
    frame: (f: () => void) => {
      frames.push({ id: ++ids, f })
      return ids
    },
    cancel: (id: number) => {
      frames = frames.filter((x) => x.id !== id)
    },
  } as unknown as OwnedClock
  /** the pages framed, by the relayout they came in; a page that moved nothing alone, as its number */
  const laid: (number | number[])[] = []
  let group: number[] | null = null
  const boxes = createBoxes({
    viewer: { pagesCount: views.length, getPageView: (i: number) => views[i] } as unknown as PDFViewer,
    doc,
    clock,
    held: () => held,
    framed: (n) => (group ?? laid).push(n),
    still(set) {
      group = []
      set()
      laid.push(group)
      group = null
    },
  })
  return {
    boxes,
    views,
    page,
    asked,
    laid,
    hold: (on: boolean) => {
      held = on
    },
    /** a slow page's read ended */
    async come(n: number) {
      waiting.get(n)?.()
      await settled()
    },
    /** one frame */
    frame() {
      const now = frames
      frames = []
      for (const x of now) x.f()
    },
  }
}
const sizes = (n: number, wide: number[] = []) =>
  Array.from({ length: n }, (_, i) => (wide.includes(i + 1) ? 900 : 600))

describe('every page read', () => {
  it('sets up a page as large as it stands as it comes, and relays nothing', async () => {
    const t = openOf(sizes(4))
    await t.boxes.readAll()
    expect(t.laid).toEqual([2, 3, 4])
    expect(t.views.map((v) => v.pdfPage?.n)).toEqual([1, 2, 3, 4])
  })

  it('gives pages of other sizes their boxes in one relayout a frame, none waiting for a page still to come', async () => {
    const t = openOf(sizes(6, [2, 4, 5]), [3, 5])
    void t.boxes.readAll()
    await settled()
    expect(t.laid).toEqual([6])
    t.frame()
    expect(t.laid).toEqual([6, [2, 4]])
    expect(t.views.map((v) => v.viewport.width)).toEqual([600, 900, 600, 900, 600, 600])
    await t.come(5)
    t.frame()
    expect(t.laid).toEqual([6, [2, 4], [5]])
  })

  it('leaves the boxes as they stand under a zoom gesture, and sets them once it is over', async () => {
    const t = openOf(sizes(3, [2]))
    t.hold(true)
    await t.boxes.readAll()
    t.frame()
    t.frame()
    expect(t.laid).toEqual([3])
    t.hold(false)
    t.frame()
    expect(t.laid).toEqual([3, [2]])
  })

  it('asks 250 at a time, once, leaves out a page that cannot be read, and reads none of a document past 5,000 pages', async () => {
    const t = openOf(sizes(600), [], [3])
    const all = t.boxes.readAll()
    expect(t.asked).toHaveLength(250)
    await Promise.all([all, t.boxes.readAll()])
    expect(t.asked).toEqual(Array.from({ length: 599 }, (_, i) => i + 2))
    expect(t.laid).toHaveLength(598)
    const long = openOf(sizes(5001))
    await long.boxes.readAll()
    expect(long.asked).toEqual([])
  })

  it('takes nothing more, and asks nothing more, once its document is let go', async () => {
    const t = openOf(sizes(600, [2]), [251])
    void t.boxes.readAll()
    await settled()
    t.boxes.close()
    const before = t.laid.length
    t.frame()
    await t.come(251)
    expect(t.laid).toHaveLength(before)
    expect(t.asked).toHaveLength(250)
  })
})

describe('a page PDF.js reads to draw it', () => {
  it('has its own box as it is taken, with those that came before it', async () => {
    const t = openOf(sizes(4, [2, 4]), [3, 4])
    void t.boxes.readAll()
    await settled()
    t.views[3]?.setPdfPage(t.page(4))
    expect(t.laid).toEqual([[2, 4]])
    expect(t.views[3]?.viewport.width).toBe(900)
    await t.come(4)
    t.frame()
    expect(t.laid).toEqual([[2, 4]])
  })

  it('read late of a document let go, is the old view its own', () => {
    const t = openOf(sizes(2, [2]))
    t.boxes.close()
    t.views[1]?.setPdfPage(t.page(2))
    expect(t.views[1]?.pdfPage?.n).toBe(2)
    expect(t.laid).toEqual([])
  })
})

describe('a place inside a page', () => {
  it('is gone to at once where the page has its box, one that came this frame included', async () => {
    const t = openOf(sizes(3, [2]))
    await t.boxes.readAll()
    let at = 0
    t.boxes.ready(2, () => {
      at = t.views[1]?.viewport.width ?? 0
    })
    expect(at).toBe(900)
    expect(t.boxes.known(3)).toBe(true)
  })

  it('waits for its page alone', async () => {
    const t = openOf(sizes(3, [2]), [2, 3])
    const at: number[] = []
    t.boxes.ready(2, () => at.push(t.views[1]?.viewport.width ?? 0))
    await settled()
    expect(at).toEqual([])
    await t.come(2)
    expect(at).toEqual([900])
  })

  it('is not gone to where the reader moved, went elsewhere or let the document go by then', async () => {
    const gone: string[] = []
    const one = openOf(sizes(3, [2]), [2, 3])
    one.boxes.ready(2, () => gone.push('scrolled'))
    one.boxes.moved()
    await one.come(2)
    one.boxes.ready(3, () => gone.push('kept'))
    await one.come(3)
    const two = openOf(sizes(3), [2, 3])
    two.boxes.ready(2, () => gone.push('left for another'))
    two.boxes.ready(3, () => gone.push('the other'))
    await two.come(2)
    await two.come(3)
    const three = openOf(sizes(2), [2])
    three.boxes.ready(2, () => gone.push('let go'))
    three.boxes.close()
    await three.come(2)
    expect(gone).toEqual(['kept', 'the other'])
  })

  it('is gone to in the box the page stands in where the page cannot be read', async () => {
    const t = openOf(sizes(2), [], [2])
    let went = false
    t.boxes.ready(2, () => {
      went = true
    })
    await settled()
    expect(went).toBe(true)
  })
})
