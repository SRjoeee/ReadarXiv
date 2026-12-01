// A click no pointer made: Enter on a link or a button, Space on a button, an assistive technology's (PDF-READER §11.9,
// "Followed": a jump made from the keyboard takes the focus with it). Read by the pointer the click names: a click is a
// PointerEvent, and one no pointing device made names none, its `pointerType` empty, in Chromium, Firefox and WebKit alike; a
// mouse's, a finger's and a pen's name theirs. Not by its count (`detail` 0), read before: Firefox counts the click Enter
// fires on a link, detail 1, where Chromium and WebKit give 0, and there Enter on a link jumped and left the focus on the link
// (measured 2026-12-01: Firefox 155, Chromium 153, WebKit 26.6). A browser whose click is still a MouseEvent, which names no
// pointer, is read by its count, as before

/** whether no pointer made this click */
export const noPointer = (e: MouseEvent): boolean =>
  'pointerType' in e ? (e as PointerEvent).pointerType === '' : e.detail === 0
