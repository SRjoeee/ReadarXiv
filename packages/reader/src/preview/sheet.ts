// A preview as a sheet (PDF-READER §20.7; Modern Web Guidance's guides `light-dismiss-a-dialog` and `dialog`): where the
// device has no hover, or the pane is narrower than the card with its margins, a tap on a link
// with a target opens its preview from the bottom as a native modal dialog (showModal: the focus held in it, the page inert, the
// system's back gesture and Esc close it; closedby="any" for a tap outside where the browser has it, the guide's pointer-position
// fallback elsewhere), over an 8 % dim (30 % in the dark), at most 80 % of the window. The same content and type, selectable;
// the head never giving way to the scroller. Here, and only here, actions stand as buttons, one row, 46 px: for a citation the
// cited paper's (UI.md S-R-35: filled, first, where its cite has an address) or else the search (S-R-31: filled, only where the
// card's search is set), then the go-to button (S-R-30: quiet, always last); the go-to button alone for a float, a display, a
// section or a note; the paper's alone for an arXiv address in the reference list (it has no place in the paper to go to), whose
// tap opens the address itself where it has no card (the tap was the sheet's). A tap whose sheet has nothing to show does what
// its link does: a link inside the paper jumps as the go-to button would, a link out opens its address; never a dead link.
// Named by its target's label (never by the bibliography's word for a citation's).
import type { Target } from '@readarxiv/format'
import type { Side } from '../panes/panes.ts'
import { keepZoomFromPage } from '../zoom-gesture.ts'
import type { PreviewContent, PreviewLink, PreviewWords, SheetHost } from './previews.ts'

/** the sheet's going out, ms (the capsules' tempo, 160, and the element let go just after) */
const OUT_MS = 170

export function createSheet(o: {
  root: HTMLElement
  words(): PreviewWords
  content(x: {
    link: PreviewLink
    target: Target
    sheet: boolean
    max: { width: number; height: number }
    signal: AbortSignal
  }): Promise<PreviewContent | null>
  jump(j: {
    side: Side
    dest: string
    keyboard: boolean
    origin: { side: Side; page: number; box: [number, number, number, number] } | null
  }): void
  open(url: string): void
  /** a citation's search address where SEARCH_URL is set, else null */
  search(target: Target, link: PreviewLink): string | null
}): SheetHost {
  let current: { dialog: HTMLDialogElement; ac: AbortController } | null = null
  function close() {
    const c = current
    if (!c) return
    current = null
    c.ac.abort()
    if (c.dialog.open) c.dialog.close()
    c.dialog.setAttribute('data-axt-out', '')
    setTimeout(() => c.dialog.remove(), OUT_MS)
  }
  return {
    open(link, target, keyboard) {
      close()
      const ac = new AbortController()
      const dialog = document.createElement('dialog')
      dialog.className = 'axt-sheet'
      dialog.setAttribute('closedby', 'any')
      // (a zoom gesture over the sheet: never the page's)
      keepZoomFromPage(dialog, ac.signal)
      current = { dialog, ac }
      const mine = current
      const w = window.innerWidth || 390,
        h = window.innerHeight || 844
      void o
        .content({ link, target, sheet: true, max: { width: w - 32 - 24, height: h * 0.52 }, signal: ac.signal })
        .then((c) => {
          if (current !== mine || !c) {
            // (nothing to show for a tap still standing: a link out opens its address, as a link out's tap does; a link inside
            // the paper jumps as the go-to button does; never a dead link; Enter's jump takes the focus with it, as Enter on a
            // link does where no sheet stands)
            if (current === mine) {
              current = null
              if (link.url) o.open(link.url)
              else o.jump({ side: link.side, dest: link.dest, keyboard, origin: null })
            }
            return
          }
          dialog.setAttribute('aria-label', c.label)
          const body = document.createElement('div')
          body.className = 'axt-sheet-body'
          body.append(c.el)
          const acts = document.createElement('div')
          acts.className = 'axt-sheet-acts'
          const button = (text: string, primary: boolean, f: (e: MouseEvent) => void) => {
            const b = document.createElement('button')
            b.type = 'button'
            b.className = 'axt-sheet-go'
            if (primary) b.dataset.axtPrimary = ''
            b.textContent = text
            b.addEventListener('click', f, { signal: ac.signal })
            acts.append(b)
          }
          const words = o.words()
          const read = c.href
          const url = read === undefined && target[1] === 'reference' ? o.search(target, link) : null
          if (read)
            button(words.read, true, () => {
              close()
              o.open(read)
            })
          else if (url)
            button(words.search, true, () => {
              close()
              o.open(url)
            })
          // (pressed by Enter or Space, or an assistive technology's click: the jump takes the focus to the page jumped to, as a
          // keyboard's jump does from a link; the dialog's close gives it back to the link first)
          if (!link.url)
            button(words.go, false, (e) => {
              close()
              o.jump({ side: link.side, dest: link.dest, keyboard: e.detail === 0, origin: null })
            })
          dialog.append(body, acts)
          o.root.append(dialog)
          dialog.addEventListener('close', () => {
            if (current === mine) close()
          })
          // (a tap outside where the browser has no closedby: the guide's fallback, by the pointer's place)
          if (!('closedBy' in HTMLDialogElement.prototype))
            dialog.addEventListener(
              'click',
              (e) => {
                if (e.target !== dialog) return
                const r = dialog.getBoundingClientRect()
                const inside =
                  r.top <= e.clientY && e.clientY <= r.bottom && r.left <= e.clientX && e.clientX <= r.right
                if (!inside) close()
              },
              { signal: ac.signal },
            )
          dialog.showModal()
          c.fit?.(Math.max(0, h * 0.8 - 16 - 16 - 46 - 16))
        })
    },
    dispose() {
      close()
    },
  }
}
