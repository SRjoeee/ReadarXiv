// The chrome mounted in a host's page: its React root, StrictMode as the extension's pages have it. The host keeps the root
// for as long as the page lives (a reader's page is one reader). Its menus, and a host's own in its slots, have the reader's
// sheet under a finger (the kit's PopoverSheet: the previews' `.axt-sheet`, styles.ts), put in the chrome's own element
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PopoverSheet } from '@readarxiv/ui'
import { App } from './App.tsx'
import type { ReaderController } from './model.ts'
import type { Parts } from './parts.tsx'

export function mountChrome(root: HTMLElement, o: { controller: ReaderController; parts: Parts }): () => void {
  const r = createRoot(root)
  r.render(
    <StrictMode>
      <PopoverSheet.Provider value={{ className: 'axt-sheet', container: root }}>
        <App controller={o.controller} parts={o.parts} />
      </PopoverSheet.Provider>
    </StrictMode>,
  )
  return () => r.unmount()
}
