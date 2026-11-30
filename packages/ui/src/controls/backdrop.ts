// A sheet's dismissing tap, the one rule of every sheet (the kit's menus' in Popover.tsx, a host's link previews'): a module
// of its own, free of React, so that a page that draws no menu (the reader's previews alone) takes the rule without the kit's
// Popover and React with it

/** A click on the sheet's backdrop, which the dialog takes (the click is the dialog's, the pointer's place outside its box:
 *  Modern Web Guidance's light-dismiss-a-dialog fallback), runs `close`, and nothing under it hears the tap (the page is
 *  inert under a modal dialog). Never `closedby="any"`: Chromium, Firefox and WebKit close the dialog on the pointer's
 *  release, before the click, which then lands on what is under it (PDF-READER §6.7; the harness: a tap over a link opened
 *  its preview) */
export const closeOnBackdrop = (dialog: HTMLDialogElement, close: () => void, signal: AbortSignal): void =>
  dialog.addEventListener(
    'click',
    (e) => {
      if (e.target !== dialog) return
      const r = dialog.getBoundingClientRect()
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
    },
    { signal },
  )
