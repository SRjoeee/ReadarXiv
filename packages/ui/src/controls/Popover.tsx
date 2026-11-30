// Popovers (the reader's design, §6.7; every surface's): anchored under their button, 6 px
// below it, kept within the window (position-try); they grow from the button. The browser's own light-dismiss popover:
// its button opens and closes it (popovertarget), Escape and a press outside close it; the focus comes back to the
// button when it closes with the focus inside, and closes when the focus leaves it for another control, as a Tab out of
// a menu does (APG; else a menu stays open behind the focus, and no tooltip shows while it does) —
// but not for a press on its own button, which takes the focus on mousedown, before the click that closes it: closed
// then, the click would open it again. Its contents are drawn from the start, so that it never
// shows empty for a frame and a key pressed as it opens is not lost; opening puts the focus on its [data-autofocus]
// element, or a dialog's first control that shows, and a menu's contents start afresh after each close (their key,
// `generation`).
// Under a finger (the primary pointer coarse), where its host has a sheet (`PopoverSheet`: the reader's chrome, whose link
// previews are one), it is that sheet instead: a native modal dialog at the thumb, its backdrop taking the dismissing tap so
// that it acts on nothing under it (a popover's light dismiss lets the tap act on what is under it: PDF-READER §6.7),
// Escape and the system's back closing it, the focus held in it and given back to its button. One
// sheet at a time: a sheet opened while another is open replaces it (the reading options' language row), and the focus goes
// back to the first one's button
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { createPortal } from 'react-dom'
import { coarsePointer } from '../coarse.ts'

/** a popover's own elements matching `selector`: not those of a popover it holds (the reading options hold menus) */
const own = (el: HTMLElement, selector: string) =>
  [...el.querySelectorAll<HTMLElement>(selector)].filter((e) => e.parentElement?.closest('[popover], dialog') === el)
/** a dialog's first control that shows: its rows for a narrow window are there, hidden in a wide one (reader.css) */
const firstShown = (el: HTMLElement) =>
  own(el, 'button, a[href], input').find((e) => !e.closest('[hidden]') && (e.checkVisibility?.() ?? true))

/** the primary pointer's changes, so that a reading follows them: a tablet given a trackpad, a laptop folded into a
 *  tablet, answers at the next render */
const onPointerChange = (changed: () => void) => {
  const query = globalThis.matchMedia?.('(pointer: coarse)')
  query?.addEventListener('change', changed)
  return () => query?.removeEventListener('change', changed)
}
/** whether the primary pointer is a finger, followed as it changes (the one reading, `coarsePointer`) */
export const useCoarsePointer = (): boolean => useSyncExternalStore(onPointerChange, coarsePointer, () => false)

/** a host's sheet for its menus under a finger: the class the sheet wears (its look is the host's, the one its previews
 *  wear) and the element it is put in, out of any other menu's, so that one sheet may replace the one it was opened from */
export const PopoverSheet = createContext<{ className: string; container: HTMLElement } | null>(null)

/** the sheets drawn now, by id: how each opens (its button's press, the kit's `reveal`) */
const sheets = new Map<string, () => void>()
/** where the focus goes back to as a sheet closes: its button, or the button of the sheet it replaced */
const returnTo = new WeakMap<HTMLDialogElement, HTMLElement | null>()
/** sheets closed to give way to another: their close gives no focus back */
const replaced = new WeakSet<HTMLDialogElement>()

/** `name`: a fixed id for a popover another part of the page opens (the capsule's choose-language action); one per page */
export function usePopover(kind: 'menu' | 'listbox' | 'dialog', name?: string) {
  const auto = useId()
  const raw = name ?? auto.replace(/[^\w-]/g, '')
  const id = `pop-${raw}`,
    anchor = `--pop-${raw}`
  const [open, setOpen] = useState(false)
  /** counts the closes: a key for contents that start afresh each time (a search, the active item) */
  const [generation, setGeneration] = useState(0)
  const onOpenChange = useCallback((now: boolean) => {
    setOpen(now)
    if (!now) setGeneration((g) => g + 1)
  }, [])
  return {
    open,
    anchor,
    generation,
    trigger: { popoverTarget: id, 'aria-haspopup': kind, 'aria-expanded': open } as const,
    popover: { id, anchor, onOpenChange },
  }
}

/** The popover `id` closed, as a pick closes it: through the browser's popover, whose `toggle` then runs the closing
 *  every opener relies on (`onOpenChange`, `onClosed`, the focus back to its button); a sheet through its dialog's close */
export const shut = (id: string): void => {
  const el = document.getElementById(id)
  if (el instanceof HTMLDialogElement) {
    if (el.open) el.close()
  } else el?.hidePopover()
}

/** A sheet's dismissing tap, the one rule of every sheet (the kit's menus', a host's link previews'): a click on its
 *  backdrop, which the dialog takes (the click is the dialog's, the pointer's place outside its box: Modern Web Guidance's
 *  light-dismiss-a-dialog fallback), runs `close`, and nothing under it hears the tap (the page is inert under a modal
 *  dialog). Never `closedby="any"`: Chromium, Firefox and WebKit close the dialog on the pointer's release, before the
 *  click, which then lands on what is under it (PDF-READER §6.7; the harness: a tap over a link opened its preview) */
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

/** The popover `id` opened by another part of the page than its button (the capsule's choose-language action): a sheet
 *  as its button opens it, else the browser's popover */
export const reveal = (id: string): void => {
  const sheet = sheets.get(id)
  if (sheet) sheet()
  else document.getElementById(id)?.showPopover()
}

export function Popover({
  id,
  anchor,
  onOpenChange,
  role,
  label,
  onClosed,
  className = '',
  children,
}: {
  id: string
  anchor: string
  onOpenChange: (open: boolean) => void
  role: 'menu' | 'listbox' | 'dialog'
  label: string
  onClosed?: () => void
  className?: string
  children?: ReactNode
}) {
  const host = useContext(PopoverSheet)
  const finger = useCoarsePointer()
  const sheet = host !== null && finger
  const ref = useRef<HTMLDivElement & HTMLDialogElement>(null)
  // the element to focus carries the HTML autofocus attribute, which the browser's popover honours as it shows, in the
  // same step: a key pressed at once goes to it (React's autoFocus writes no attribute). Set again as contents start afresh
  useLayoutEffect(() => {
    if (ref.current)
      for (const el of own(ref.current, '[data-autofocus]:not([autofocus])')) el.setAttribute('autofocus', '')
  })
  useEffect(() => {
    const el = ref.current
    if (!el || sheet) return
    const onToggle = (e: Event) => {
      const now = (e as Event & { newState?: string }).newState === 'open'
      onOpenChange(now)
      if (now) {
        // where the browser did not already (a popover shown by script in a test page)
        // a focus already inside stays: the browser's autofocus put it there, or the choose-language action did
        const target = own(el, '[data-autofocus]')[0] ?? (role === 'dialog' ? firstShown(el) : undefined)
        if (target && !el.contains(document.activeElement)) target.focus()
        return
      }
      if (el.contains(document.activeElement) || document.activeElement === document.body)
        document.querySelector<HTMLElement>(`[popovertarget="${id}"]`)?.focus()
      onClosed?.()
    }
    // what the pointer is pressing, if anything: the press on this popover's own button is that button's to answer
    let pressing: EventTarget | null = null
    const onPress = (e: Event) => {
      pressing = e.type === 'pointerdown' ? e.target : null
    }
    // the focus gone to a control outside: a press on nothing that takes the focus, or on its own words, leaves it open
    const onFocusOut = (e: FocusEvent) => {
      const to = e.relatedTarget as Node | null
      if (!to || el.contains(to)) return
      const invoker = document.querySelector(`[popovertarget="${id}"]`)
      if (invoker?.contains(to) && pressing instanceof Node && invoker.contains(pressing)) return
      el.hidePopover()
    }
    el.addEventListener('toggle', onToggle)
    el.addEventListener('focusout', onFocusOut)
    for (const type of ['pointerdown', 'pointerup', 'pointercancel']) document.addEventListener(type, onPress, true)
    return () => {
      el.removeEventListener('toggle', onToggle)
      el.removeEventListener('focusout', onFocusOut)
      for (const type of ['pointerdown', 'pointerup', 'pointercancel'])
        document.removeEventListener(type, onPress, true)
    }
  }, [id, role, onOpenChange, onClosed, sheet])
  // the sheet: opened by its button's press (whose popovertarget names no popover here, so the browser does nothing) or by
  // `reveal`, modal; closed by Escape and the system's back (a modal dialog's own close requests), `shut`, and a tap on its
  // backdrop, which acts on nothing under it (`closeOnBackdrop`)
  useEffect(() => {
    const el = ref.current
    if (!el || !sheet) return
    const open = () => {
      if (el.open) return
      let back = document.querySelector<HTMLElement>(`[popovertarget="${id}"]`)
      for (const other of document.querySelectorAll<HTMLDialogElement>('dialog.pop[open]')) {
        if (other === el) continue
        back = returnTo.get(other) ?? back
        replaced.add(other)
        other.close()
      }
      returnTo.set(el, back)
      el.showModal()
      onOpenChange(true)
      // the focus in it: opened by a pointer (the kit's modality mark), the sheet itself, named, Tab going on into it, so
      // that no control of it is ringed or its tooltip shown for a tap; opened by a key, its control as a popover's
      const byPointer = document.documentElement.hasAttribute('data-axt-pointer')
      const target = byPointer
        ? el
        : (own(el, '[data-autofocus]')[0] ?? (role === 'dialog' ? firstShown(el) : undefined))
      if (target && document.activeElement !== target) target.focus()
    }
    const onClick = (e: MouseEvent) => {
      const at = e.target as Element | null
      if (!at?.closest?.(`[popovertarget="${id}"]`)) return
      e.preventDefault()
      open()
    }
    const onClose = () => {
      onOpenChange(false)
      const back = returnTo.get(el)
      returnTo.delete(el)
      if (replaced.has(el)) replaced.delete(el)
      else if (
        el.contains(document.activeElement) ||
        document.activeElement === document.body ||
        !document.activeElement
      )
        back?.focus()
      onClosed?.()
    }
    const backdrop = new AbortController()
    sheets.set(id, open)
    document.addEventListener('click', onClick, true)
    el.addEventListener('close', onClose)
    closeOnBackdrop(el, () => el.close(), backdrop.signal)
    return () => {
      if (sheets.get(id) === open) sheets.delete(id)
      document.removeEventListener('click', onClick, true)
      el.removeEventListener('close', onClose)
      backdrop.abort()
      if (el.open) el.close()
    }
  }, [id, role, onOpenChange, onClosed, sheet])
  if (sheet)
    return createPortal(
      <dialog
        ref={ref}
        id={id}
        aria-label={label}
        tabIndex={-1}
        data-sheet=""
        className={`pop ${host.className} chrome ${className}`}
      >
        {children}
      </dialog>,
      host.container,
    )
  // a dialog is the popover itself; a menu or a list is the element inside it, which carries the role and the name, so
  // that there is one menu and not a menu in a menu
  const dialog = role === 'dialog'
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: a dialog, named by its label; nothing for a menu or a list
    <div
      ref={ref}
      id={id}
      popover="auto"
      role={dialog ? 'dialog' : undefined}
      aria-label={dialog ? label : undefined}
      className={`pop chrome ${className}`}
      style={{ positionAnchor: anchor } as React.CSSProperties}
    >
      {children}
    </div>
  )
}
