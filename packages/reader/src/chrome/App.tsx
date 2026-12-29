import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { coarsePointer, localeInUse, onLocale, onPointerChange, reveal } from '@readarxiv/ui'
import { GLANCE } from '../glance/built.ts'
import type { ReaderController, Side } from './model.ts'
import { type Appearance, applyAppearance, dimmed, themeOf, withoutTransitions } from './appearance.ts'
import { FailureCard, OriginalCard } from './FailureCard.tsx'
import { BackCapsule } from './BackCapsule.tsx'
import { Outline } from './Outline.tsx'
import { PagePill } from './PagePill.tsx'
import { ScrollIndicator } from './ScrollIndicator.tsx'
import { useScrollShow } from './scroll-show.ts'
import { usePinch } from './pinch.ts'
import { cardOf, heldOf, originalCardOf, originalCardSide } from './status.ts'
import { StatusCapsule } from './StatusCapsule.tsx'
import { Toolbar } from './Toolbar.tsx'
import { type Parts, PartsProvider, useParts } from './parts.tsx'
import { useReader } from './use-reader.ts'

/**
 * The reader's page (the reader's design, §5): the toolbar, the contents, the document area with its two panes (the
 * engine draws into their scrollers, and owns them), and what floats over them. The panes' ids are the probes' too
 */
export function App({ controller, parts }: { controller: ReaderController; parts: Parts }) {
  // the interface's language is the host's to choose (its `setLocale`: the website's interface language row); the chrome's
  // words are read from the catalogue as each part renders, so a switch draws the whole chrome again, in place (this render
  // of the page renders every part under it)
  useSyncExternalStore(subscribeLocale, localeInUse)
  return (
    <PartsProvider value={parts}>
      <Page controller={controller} />
    </PartsProvider>
  )
}
const subscribeLocale = (told: () => void) => onLocale(() => told())

/**
 * Whether a document area `width` px wide is too narrow for the two panes side by side (the design, §5): the one rule, the
 * pointer read by the kit's one reading. Under a fine pointer under 840 px, where two pages side by side are too small to read
 * and a mouse can widen its window; under a finger (the primary pointer coarse) under 720 px, two panes of 360 px, the
 * narrowest the design serves one pane at: a finger cannot widen its screen, and it has the double tap and the pinch that make
 * a narrow pane readable (§6.8). A reader that reads no finger (the controller's `fingers`: the way back) has neither: its
 * rule is a mouse's at every pointer, as the released extension's
 */
const narrowAt = (width: number, fingers: boolean): boolean => width < (fingers && coarsePointer() ? 720 : 840)

function Page({ controller }: { controller: ReaderController }) {
  const { reason, probe, words } = useParts()
  const left = useRef<HTMLDivElement>(null)
  const right = useRef<HTMLDivElement>(null)
  // what the page itself shows; each part below takes its own (use-reader.ts)
  const state = useReader(controller, (s) => ({
    appearance: s.prefs?.theme,
    dimPages: s.prefs?.dim,
    swapped: s.prefs?.swapped ?? false,
    title: s.paper.title,
    // (the original not read, where the host draws its own card for it, StateWords `openOriginal`: on the original's pane where
    // it is shown, else on the translation's)
    card:
      (cardOf(s, reason, words) !== null && !s.noPaper) ||
      (originalCardOf(s, reason, words) !== null && originalCardSide(s) === 'right'),
    leftCard: originalCardOf(s, reason, words) !== null && originalCardSide(s) === 'left',
    noPaper: s.noPaper,
  }))
  const doc = useRef<HTMLElement>(null)
  usePinch(controller, doc)
  // a document area too narrow for two panes shows the translation alone in side by side (the design, §5; narrowAt); the
  // session applies it. Told as the area is laid out again, and as the primary pointer changes, at the width last laid out
  useEffect(() => {
    const el = doc.current
    if (!el) return
    let width: number | null = null
    const tell = () => {
      if (width !== null) controller.setNarrow(narrowAt(width, controller.fingers !== false))
    }
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      width = entry.contentRect.width
      tell()
    })
    observer.observe(el)
    const off = onPointerChange(tell)
    return () => {
      observer.disconnect()
      off()
    }
  }, [controller])
  useLayoutEffect(() => {
    if (!left.current || !right.current) return
    // a session that cannot open is in the controller's state (a failure); nothing is left to catch here
    void controller.attach({ left: left.current, right: right.current }).then(
      // the probes' hooks (the e2e's and the lab's): the host's, beside its session's own
      (session) => probe?.(controller, session),
      () => {},
    )
    // (the width the observer above will tell, known before the session's first state: a glance is begun by the display shown)
    const width = GLANCE && doc.current?.getBoundingClientRect().width
    if (width) controller.setNarrow(narrowAt(width, controller.fingers !== false))
  }, [controller, probe])
  useAppearance(state.appearance, state.dimPages)
  useHold(controller)
  // the contents sidebar, open or not: this visit's, not a setting. The document area moves with it at once, each side
  // refitted once to its new width, and is drawn sliding there by a transform, on the compositor (reader.css .doc)
  const [contents, setContents] = useState(false)
  // the value last drawn: the area slides only when it changes, never as the page mounts — a first-run flag was spent
  // by StrictMode's second run of this effect, and a development build slid the area in on every load
  const drawn = useRef(contents)
  useLayoutEffect(() => {
    const root = document.documentElement
    root.toggleAttribute('data-axt-contents', contents)
    if (drawn.current === contents) return
    drawn.current = contents
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // (how far the contents move the area: none where they lay over it, a narrow window's, reader.css --push)
    const side = Number.parseFloat(getComputedStyle(root).getPropertyValue('--push')) || 0
    if (!side) return
    doc.current?.animate([{ translate: `${contents ? -side : side}px 0` }, { translate: '0 0' }], {
      duration: 200,
      easing: 'cubic-bezier(0.2, 0, 0, 1)',
    })
  }, [contents])
  /** a menu or popover of the page open (its Escape its own) */
  const menuOpen = () => {
    try {
      return !!document.querySelector('.pop[data-open], .pop:popover-open, dialog.pop[open]')
    } catch {
      return !!document.querySelector('.pop[data-open]')
    }
  }
  /** the contents laid over the document (a window under 720 px, reader.css --push) */
  const overlaid = () => matchMedia('(width < 720px)').matches
  const closeContents = () => {
    setContents(false)
    document.querySelector<HTMLElement>('button[aria-controls="axt-contents"]')?.focus()
  }
  // (laid over the document, they close on Escape wherever the focus is, their button's or the page's included, a menu open
  // over the page taking its own Escape; and as the focus moves into the document they cover, by Tab or a press, so that
  // what holds it is in view)
  useEffect(() => {
    if (!contents) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || !overlaid() || menuOpen()) return
      closeContents()
    }
    const onFocus = (e: FocusEvent) => {
      if (overlaid() && e.target instanceof Node && doc.current?.contains(e.target)) setContents(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('focusin', onFocus)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('focusin', onFocus)
    }
  })
  const swapped = state.swapped
  useEffect(() => {
    document.documentElement.toggleAttribute('data-axt-swapped', swapped)
  }, [swapped])
  // the tab says what is being read; the page's own title (the product's name) stands until one is known, and a paper's, once set, is never put back to it
  useEffect(() => {
    if (state.title) document.title = state.title
  }, [state.title])
  return (
    <>
      <Toolbar controller={controller} contents={contents} onContents={() => setContents((open) => !open)} />
      <Outline
        controller={controller}
        open={contents}
        // (laid over the document, a narrow window's, the contents close on a jump, the heading gone to being under them; the
        // focus goes back to their button, which the reader moves on to the heading's page where it holds a target for it:
        // never left on a row made inert)
        onGone={() => {
          if (!overlaid()) return false
          closeContents()
          return true
        }}
      />
      {/* the page's main landmark, beside the toolbar's banner and the contents' complementary region, so that a screen
          reader reaches each; its layout is the class's */}
      <main className="doc" ref={doc}>
        <Pane controller={controller} side="left" scroller={left} card={state.leftCard} empty={state.noPaper} />
        <Pane controller={controller} side="right" scroller={right} card={state.card} empty={state.noPaper} />
        {/* an address with no paper: its card is the page's, not a pane's (the display may hide the pane) */}
        {state.noPaper && <FailureCard controller={controller} of="page" />}
      </main>
      <BackCapsule controller={controller} />
      <StatusCapsule controller={controller} onChooseLanguage={chooseLanguage} />
    </>
  )
}

/** the capsule's choose-language action: the language menu itself, the toolbar's, or below 900 px the one the reading
 *  options hold (§5), opened in them — its search takes the focus, whatever rows come before it (else, below 500 px, the
 *  focus goes to the download). Under a finger each is a sheet, and the list's replaces the options' (the kit's reveal) */
function chooseLanguage() {
  const inBar = document.querySelector<HTMLElement>('[popovertarget="pop-language"]')
  if (inBar?.offsetParent) {
    reveal('pop-language')
    return
  }
  reveal('pop-options')
  reveal('pop-options-language')
}

/**
 * One pane: the scroller the engine draws into (and owns: it replaces the right one as translations come), and what floats
 * over it, its page pill and its scroll indicator, shown while it scrolls without React rendering on a scroll. `empty`: an
 * address with no paper has nothing in either pane, yet the pill's arrows, though drawn transparent, would be in the Tab
 * order, a "1 / 0" pager that does nothing before the card's link (S-R-20): the pane is inert, as a closed
 * contents sidebar is
 */
function Pane({
  controller,
  side,
  scroller,
  card = false,
  empty = false,
}: {
  controller: ReaderController
  side: Side
  scroller: RefObject<HTMLDivElement | null>
  card?: boolean
  empty?: boolean
}) {
  const section = useRef<HTMLElement>(null)
  const pill = useRef<HTMLDivElement>(null)
  const indicator = useRef<HTMLDivElement>(null)
  const targets = useMemo<[RefObject<HTMLElement | null>, number][]>(
    () => [
      [pill, 2500],
      [indicator, 900],
    ],
    [],
  )
  useScrollShow(section, targets)
  return (
    // data-card: the failure's card covers the pane's scroller (reader.css; no relational selector there, §12)
    <section ref={section} className="pane" data-side={side} data-card={card || undefined} inert={empty}>
      <div className="viewerContainer" id={side} ref={scroller}>
        <div className="pdfViewer" />
      </div>
      <PagePill ref={pill} controller={controller} side={side} />
      <ScrollIndicator ref={indicator} controller={controller} side={side} />
      {side === 'right' && <FailureCard controller={controller} />}
      <OriginalCard controller={controller} side={side} />
    </section>
  )
}

/** the original held on screen by the host's rules (status.ts heldOf), told to the session as it changes: none at first */
function useHold(controller: ReaderController) {
  const { narrow, refusal, slots } = useParts()
  const want = useReader(controller, (s) => heldOf(s, { narrow, refusal, wait: !!slots.wait }))
  const told = useRef(false)
  useEffect(() => {
    if (told.current === want) return
    told.current = want
    controller.hold(want)
  }, [controller, want])
}

/** the appearance the settings ask for, on <html>; changes after the first crossfade, and the system's is followed */
function useAppearance(appearance: Appearance | undefined, dimPages: boolean | undefined) {
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => {
    const query = matchMedia('(prefers-color-scheme: dark)')
    // the system's own flip changes the colours at once: the transitions are held there too (better-ui)
    const on = () => withoutTransitions(document, () => setSystemDark(query.matches))
    query.addEventListener('change', on)
    return () => query.removeEventListener('change', on)
  }, [])
  const first = useRef(true)
  useLayoutEffect(() => {
    if (!appearance) return
    applyAppearance(
      document.documentElement,
      { theme: themeOf(appearance), dim: dimmed(appearance, systemDark, dimPages ?? true) },
      !first.current,
    )
    first.current = false
  }, [appearance, dimPages, systemDark])
}
