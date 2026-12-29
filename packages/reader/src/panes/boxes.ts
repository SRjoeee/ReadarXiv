// The boxes of a laid document's pages (docs/PDF-READER.md §11.7): each page's size and turn, held by its page view on the
// left and drawn by both panes. A page not read yet stands in page 1's box. Whoever reads a page (all of them read ahead,
// PDF.js for a page it draws, the right's drawing, a jump), it comes in one way (`took`), alone, waiting for no other; and what
// uses a place inside a page asks for the page's own box first (`known`, `ready`). One a document, let go whole with it.
import type { PageViewport, PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import type { PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs'
import type { OwnedClock } from '../stack/clock.ts'

/** PDF.js's own bounds on setting a document's pages up ahead (pdf_viewer.mjs PagesCountLimit) */
const FORCE_LAZY_PAGE_INIT = 5000,
  PAUSE_EAGER_PAGE_INIT = 250
interface View {
  pdfPage?: PDFPageProxy
  viewport: PageViewport
  setPdfPage(page: PDFPageProxy): void
}

export interface Boxes {
  /** every page after the first read (its page object, a range the store shares, never its content), PAUSE_EAGER_PAGE_INIT asked
   *  at a time, as PDF.js reads a document's pages whose autoFetch is on; once. A document past FORCE_LAZY_PAGE_INIT pages is
   *  left to be read as it is drawn, as PDF.js has it */
  readAll(): Promise<void>
  /** page n's own box in place on both panes before it is used: true where it is; else once the page is read, false where the
   *  document is let go by then. A page that cannot be read keeps the box it stands at */
  known(n: number): true | Promise<boolean>
  /** `go`, a move to a place inside page n: at once where the page's own box is known, else once it is, and not at all where the
   *  reader has moved, or the document is let go, by then */
  ready(n: number, go: () => void): void
  /** the reader moved: a move still waiting is not made */
  moved(): void
  /** the document let go */
  close(): void
}

export function createBoxes(o: {
  /** the viewer, `doc` laid out in it */
  viewer: PDFViewer
  doc: PDFDocumentProxy
  clock: OwnedClock
  /** whether the boxes must stand as they are now (a zoom gesture's preview, which reads every one as it begins) */
  held(): boolean
  /** page n given its own box */
  framed(n: number): void
  /** `set`, which changes pages' boxes, run with what the reader sees staying where it is on each pane */
  still(set: () => void): void
}): Boxes {
  const { doc, clock } = o
  const views = Array.from({ length: o.viewer.pagesCount }, (_, i) => o.viewer.getPageView(i) as View)
  /** the pages read whose boxes are other than they stand at: a frame's, set up together */
  const came = new Map<number, PDFPageProxy>()
  let open = true,
    asked = false,
    frame = 0,
    moves = 0
  /** page n's view given its page by PDF.js's own way to take it, from which its box is known: its size, its turn, its unit */
  function give(n: number, page: PDFPageProxy) {
    const view = views[n - 1] as View
    ;(Object.getPrototypeOf(view) as View).setPdfPage.call(view, page)
    if (open) o.framed(n)
  }
  /** page n read: where it is as large as it stands, set up here, moving nothing; else with what comes until the next frame, or
   *  until one of them is needed */
  function took(n: number, page: PDFPageProxy) {
    const { pdfPage, viewport: was } = views[n - 1] as View
    if (pdfPage || !open) return
    const is = page.getViewport({ scale: was.scale })
    if (was.width === is.width && was.height === is.height) return give(n, page)
    came.set(n, page)
    frame ||= clock.frame(step)
  }
  function step() {
    frame = 0
    if (o.held()) frame = clock.frame(step)
    else setUp()
  }
  function setUp() {
    clock.cancel(frame)
    frame = 0
    const pages = [...came]
    came.clear()
    if (pages.length)
      o.still(() => {
        for (const [n, page] of pages) give(n, page)
      })
  }
  // (a page PDF.js reads, it draws at once: its box in place as it is taken. One read late of a document let go is the view's own)
  for (const [i, view] of views.entries())
    view.setPdfPage = (page) => {
      if (!open) return give(i + 1, page)
      took(i + 1, page)
      setUp()
    }
  const boxes: Boxes = {
    async readAll() {
      if (asked || doc.numPages > FORCE_LAZY_PAGE_INIT) return
      asked = true
      const read = (n: number) =>
        doc.getPage(n).then(
          (page) => took(n, page),
          () => {},
        )
      for (let from = 2; from <= doc.numPages && open; from += PAUSE_EAGER_PAGE_INIT) {
        const many = Math.min(PAUSE_EAGER_PAGE_INIT, doc.numPages - from + 1)
        await Promise.all(Array.from({ length: many }, (_, i) => read(from + i)))
      }
    },
    known(n) {
      if (came.has(n)) setUp()
      const view = views[n - 1]
      if (!view || view.pdfPage) return true
      return doc.getPage(n).then(
        (page) => {
          took(n, page)
          setUp()
          return open
        },
        () => open,
      )
    },
    ready(n, go) {
      const at = boxes.known(n)
      if (at === true) return go()
      const mine = ++moves
      void at.then((on) => {
        if (on && moves === mine) go()
      })
    },
    moved: () => void moves++,
    close() {
      open = false
      clock.cancel(frame)
    },
  }
  return boxes
}
