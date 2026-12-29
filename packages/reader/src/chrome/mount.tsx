// The chrome mounted in a host's page: its React root, StrictMode as the extension's pages have it. The host keeps the root
// for as long as the page lives (a reader's page is one reader). Its menus, and a host's own in its slots, have the reader's
// sheet under a finger (the kit's PopoverSheet: the previews' `.axt-sheet`, styles.ts), put in the chrome's own element.
// Over a reader that reads no finger (the controller's `fingers`: the extension's way back) the chrome is the fine
// pointer's at every pointer: no sheet, and `data-axt-no-fingers` on the page's root, which reader.css's and the kit's finger
// blocks read (PDF-READER §5); both go with the way back
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PopoverSheet } from '@readarxiv/ui'
import { App, narrowAt } from './App.tsx'
import type { ReaderController } from './model.ts'
import type { Parts } from './parts.tsx'

export function mountChrome(root: HTMLElement, o: { controller: ReaderController; parts: Parts }): () => void {
  const fingers = o.controller.fingers !== false
  const html = root.ownerDocument.documentElement
  html.toggleAttribute('data-axt-no-fingers', !fingers)
  const r = createRoot(root)
  // (a narrow window known before anything is drawn: the switch stands where it is to stay from the first frame, and a glance is
  // begun by the display shown. Every width after it is the document area's to tell, App.tsx)
  if (root.clientWidth) o.controller.setNarrow(narrowAt(root.clientWidth, fingers))
  r.render(
    <StrictMode>
      <PopoverSheet.Provider value={fingers ? { className: 'axt-sheet', container: root } : null}>
        <App controller={o.controller} parts={o.parts} />
      </PopoverSheet.Provider>
    </StrictMode>,
  )
  return () => {
    r.unmount()
    html.removeAttribute('data-axt-no-fingers')
  }
}
