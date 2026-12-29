// The left pane while it is PDF.js's viewer (the stack goes under the left only where it matches what PDFViewer draws;
// where it does not, the left keeps PDFViewer). What the website measured PDFViewer needs, set up in the reader so that
// both hosts run it: `quietRoot` (PDF.js's write of its container's height on the root
// restyled every element of the page, 41 to 54 ms in one task) and `aheadHeld`, whose hold is now the reader's own (it was a module
// variable). Each patches a class or the document's root, idempotent, holding no reader's state. (Its pages' own boxes, which
// PDF.js reads as it draws them where autoFetch is off: boxes.ts.)
//
// PDF.js private members the left still reads (the contract's list): `_getVisiblePages`, lent by the follower so that the
// viewer draws the pages its compositor transform shows (panes.ts `lend`); nothing else.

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
