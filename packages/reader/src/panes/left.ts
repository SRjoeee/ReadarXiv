// The left pane while it is PDF.js's viewer (the stack goes under the left only where it matches what PDFViewer draws;
// where it does not, the left keeps PDFViewer). What the website measured PDFViewer needs, set up in the reader so that
// both hosts run it: `quietRoot` (PDF.js's write of its container's height on the root
// restyled every element of the page, 41 to 54 ms in one task), `readPages` (with autoFetch off PDF.js lays every undrawn page at
// page 1's size: a landscape page in a letter box) and `aheadHeld`, whose hold is now the reader's own (it was a module
// variable). None holds a reader's state; the first and the last patch the document's root and a class, idempotent.
//
// PDF.js private members the left still reads (the contract's list): `_getVisiblePages`, lent by the follower so that the
// viewer draws the pages its compositor transform shows (panes.ts `lend`); nothing else.

import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import type { PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs'

/** what PDF.js writes to the root's inline style that the reader never reads */
const UNREAD = new Set(['--viewer-container-height'])
const quieted = new WeakSet<object>()
/** the root's inline style without PDF.js's writes of what the reader never reads; once a document */
export function quietRoot(style: Pick<CSSStyleDeclaration, 'setProperty'>): void {
  if (quieted.has(style)) return
  quieted.add(style)
  const set = style.setProperty.bind(style)
  style.setProperty = (name: string, value: string | null, priority?: string) => {
    if (!UNREAD.has(name)) set(name, value, priority)
  }
}

/** PDF.js's own bounds on setting a document's pages up ahead (pdf_viewer.mjs PagesCountLimit) */
const FORCE_LAZY_PAGE_INIT = 5000,
  PAUSE_EAGER_PAGE_INIT = 250
/**
 * Every page of `doc` after the first read (its page object, a range the store shares, never its content) and given to `set`,
 * PAUSE_EAGER_PAGE_INIT at a time, as PDF.js sets a document's pages up whose autoFetch is on; while `on()`. A page that cannot
 * be read is left out, and a document past FORCE_LAZY_PAGE_INIT pages to PDF.js, which reads a page as it draws it
 */
export async function readPages(
  doc: PDFDocumentProxy,
  on: () => boolean,
  set: (pages: [n: number, page: PDFPageProxy][]) => void,
): Promise<void> {
  if (doc.numPages > FORCE_LAZY_PAGE_INIT) return
  for (let from = 2; from <= doc.numPages; from += PAUSE_EAGER_PAGE_INIT) {
    const pages: [number, PDFPageProxy][] = []
    const read = async (n: number) => {
      try {
        pages.push([n, await doc.getPage(n)])
      } catch {
        /* left at the size it stands at */
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(PAUSE_EAGER_PAGE_INIT, doc.numPages - from + 1) }, (_, i) => read(from + i)),
    )
    if (!on()) return
    set(pages)
  }
}
/** every page view of the viewer's document handed its page through `take` from now on, PDF.js's own reading of a page it is to
 *  draw with it (a read that ends once another document is laid: the view's own, as before); each view's own way to take it
 *  (PDF.js's setPdfPage), by page less one */
export function takePages(
  viewer: PDFViewer,
  take: (n: number, page: PDFPageProxy) => void,
): ((page: PDFPageProxy) => void)[] {
  return Array.from({ length: viewer.pagesCount }, (_, i) => {
    const view = viewer.getPageView(i) as { setPdfPage(page: PDFPageProxy): void }
    const set = view.setPdfPage.bind(view)
    view.setPdfPage = (page) => (viewer.getPageView(i) === view ? take(i + 1, page) : set(page))
    return set
  })
}
interface QueueLike {
  getHighestPriority(
    visible: { first?: { id: number }; last?: { id: number } },
    ...rest: unknown[]
  ): { id?: number } | null
  renderHighestPriority?(): void
}
// biome-ignore lint/suspicious/noExplicitAny: a class's constructor, whatever it takes (PDF.js's viewer's options)
type ViewerClass = abstract new (...a: any[]) => object

/** a hold of the pages PDF.js draws ahead of the view (its rendering queue's pre-render), one a reader */
export interface AheadHold {
  on: boolean
  viewers: Set<{ renderingQueue?: QueueLike }>
}
/** the hold let go: each viewer draws what it held back */
export function letAheadGo(h: AheadHold): void {
  if (!h.on) return
  h.on = false
  for (const v of [...h.viewers]) {
    try {
      v.renderingQueue?.renderHighestPriority?.()
    } catch {
      /* a viewer let go */
    }
  }
}
/** PDF.js's viewer with its pages ahead of the view held while `hold.on`: only when, never what (as the website's set-up did) */
export function aheadHeld<T extends ViewerClass>(Base: T, hold: AheadHold): T {
  abstract class Held extends Base {
    // biome-ignore lint/suspicious/noExplicitAny: a class's constructor, whatever it takes (PDF.js's viewer's options)
    constructor(...a: any[]) {
      super(...a)
      const self = this as unknown as { renderingQueue?: QueueLike }
      const q = self.renderingQueue
      if (!q || typeof q.getHighestPriority !== 'function') return
      const pick = q.getHighestPriority.bind(q)
      q.getHighestPriority = (visible, ...rest) => {
        const v = pick(visible, ...rest)
        if (!hold.on || !v || typeof v.id !== 'number' || !visible?.first || !visible.last) return v
        return v.id < visible.first.id || v.id > visible.last.id ? null : v
      }
      hold.viewers.add(self)
    }
  }
  return Held as unknown as T
}
