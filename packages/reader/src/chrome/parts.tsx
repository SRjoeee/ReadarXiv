// What a host gives the chrome besides its session (its slots): its own controls in their approved places, and the words
// that are its own. The extension's service menu goes before the reading options, its download, settings
// and way back after them (in the bar, and as the reading options' first rows in a narrow window); its "open the settings"
// stands under a failure's card. The target languages are named by the host's own tables (the extension's are its own and
// stay in it), and a failure's reason is worded by the host, which knows whether its translator has a key.
import { createContext, type HTMLAttributes, type ReactNode, useContext } from 'react'
import { LOCALES, localeInUse, type ProviderErrorKind } from '@readarxiv/ui'
import { DEFAULTS, type Prefs } from '../prefs.ts'
import type { ReaderController, Session, Stopped } from './model.ts'

export interface LanguageItem {
  id: string
  name: string
  keywords: string
  selected: boolean
}
export interface Languages {
  /** a target as the reader names it wherever it shows one: by its own name */
  name(target: string): string
  /** the tag its name is written in */
  tag(target: string): string
  /** the menu's rows, `current` selected */
  items(current: string): readonly LanguageItem[]
}
export interface Slots {
  /** first in the bar's lead, before the contents' button: the website's way home */
  lead?: ReactNode
  /** last in the bar's lead, right after the paper's title (its next sibling): the website's short link to arXiv, which its
   *  sheet shows where the lead cannot hold the id */
  afterTitle?: ReactNode
  /** the bar's arXiv link's surface, in place of the kit's tooltip (a host's card of the paper; the reader's design §6.1):
   *  called as a hook, with the paper's id and title, in a component of the package's own that draws the link, once on each
   *  of its renders, wherever the part is given and the bar draws the id; so it may use hooks, and holds them across papers.
   *  It is one hook for the reader's lifetime: its identity may change between renders (an arrow written inline), its hooks
   *  may not (React's rule for a hook). Answers a surface, or null: the kit's tooltip, as with no part (a paper with no card),
   *  drawn afresh each time the part answers null after a surface */
  arxivLink?: (paper: { id: string; title: string }) => LinkSurface | null
  beforeOptions?: (at: 'bar' | 'options') => ReactNode
  afterOptions?: (at: 'bar' | 'options') => ReactNode
  /** the reading options' last rows: the website's interface language */
  options?: ReactNode
  /** the action under a failure's card whose remedy is the host's (a key: its settings) */
  card?: (action: 'settings') => ReactNode
}
/** what the reader waits for (`StateWords.wait`; events.ts waitOf), by the pages in view. `first`: none of them can be read yet in the
 *  display and the language chosen; `rest`: some can, and the final pages are on their way. `progress`: how far the whole of the work
 *  has come, 1 to 99 percent, whole, and 100 as the final pages are in place; each language has its own, which only grows. Or why
 *  nothing moves (`offline`, `failed`) */
export type Wait = { stage: 'first' | 'rest'; progress: number } | Stopped
/** a host's surface for the bar's arXiv link (`Slots.arxivLink`) */
export interface LinkSurface {
  /** what the link carries besides its own: handlers (pointer, focus, keys, a press), `aria-*` (`aria-describedby`, the
   *  card's), a `style` (an anchor's name), and `data-axt-lit`, true while the surface is open (the link drawn as under the
   *  pointer, reader.css). The link's own stay the package's, written after these whatever a host gives: its address,
   *  `target` and `rel`, its `id` and its name (`aria-labelledby`), `data-arxiv` and its class; the type has none of them
   *  and no attribute of a link's (a `download`, a `ping`). The package puts no handler of its own on the link while a
   *  surface is given (the tooltip's go with the tooltip, its state too), so each handler given here is the link's, and runs */
  props: Omit<
    HTMLAttributes<HTMLAnchorElement>,
    'id' | 'className' | 'aria-labelledby' | 'children' | 'dangerouslySetInnerHTML'
  > & {
    'data-axt-lit'?: boolean
  }
  /** drawn where the tooltip is: after the link and the hidden words of what it does, so the next in the tab order. It takes
   *  no room in the title's box (a popover, or out of the flow), which is measured for the id (PaperTitle) */
  node: ReactNode
}
/**
 * A host's words for the states the status capsule and the failure cards show, each in place of the catalogue's (the
 * website's own sentences): one override typed by state, never a second catalogue; a state the host does
 * not word keeps the catalogue's. A run under way (queued, translating, reconnecting) has no sentence of the
 * catalogue's (the progress line under the bar shows it, the extension's approved look): where a host words it, the capsule
 * says it too, with the spinner. A function is given what the state holds (a place in the queue, a count, the time a retry
 * is due, ms since the epoch) and is asked again as it changes
 */
export interface StateWords {
  /** what the reader waits for, in the host's words, its number drawn as a part of its own: the capsule says it from the open to the
   *  final pages, one capsule whose words change in place, instead of the run's three stages below, `rate` and `network`. Asked
   *  again each time it changes; a failure is asked for only while there is a quick translation to read, else its own words below
   *  say it. Given, the line at the bar's foot is drawn from the same number, and a narrow window whose rule is `shown` has the
   *  original chosen until a page of the translation is before the reader: a paper made in this visit keeps it so until they
   *  choose. None: the stages, the line's own length (status.ts lineOf) */
  wait?: (now: Wait) => string
  /** the paper waiting its turn: our server at capacity (a `busy` refusal of the open, status.ts `causeOf`), which the reader asks
   *  again by itself at our server's time for as long as it answers so (the website's "waiting in line"); none: the refusal's
   *  words (`busy`, else `limited`) with its retry, the extension's */
  queued?: string
  /** the translation the reader waits for: the paragraphs translated so far of the paper's, the count drawn as a part of its own
   *  where it stands in the sentence. `chip`: `showTranslation` stands beside it (the website's says the bare stage there in a
   *  window too narrow for both). `first`: the paper's first making (its layer being made, the first time anyone opens it, or
   *  made this visit and its count not known yet: status.ts `firstOf`), whose words hold no count (the website's say the time
   *  a first one takes). The making itself is never said: the reader waits for the translation (PDF-READER §6.6) */
  translating?: (got: number, total: number, chip?: boolean, first?: boolean) => string
  /** our server's document followed, its stream lost and asked again */
  reconnecting?: string
  /** the run's chip that shows the translation (the reader's own choice of a display), where the translation is not on screen
   *  and some of it is there to be read: the original's display, or the original held while the paper is made (the
   *  website's "show translation"); none, no chip */
  showTranslation?: string
  /** the paper cannot be had as a bilingual PDF (R.status.noPdf) */
  noPdf?: string
  /** the link offered beside a bilingual version not to be had, given arXiv's HTML version of the paper with the hash that
   *  translates it: its address and its words (the website's: arXiv's HTML version where the extension is on the page, its
   *  store page where it is not), or null for none (a phone, where the extension cannot be had); none:
   *  the HTML version, R.status.useHtml */
  htmlLink?: (href: string) => { href: string; label: string } | null
  /** the paper too large to prepare (R.status.noPdf) */
  tooLarge?: string
  /** our server out of reach for now (R.status.notNow); `retryAt`: the time to say, null for none (the chrome's to decide: while
   *  it is to come, or while the session will ask by itself at it until that ask begins, status.ts capsuleOf) */
  notNow?: (retryAt: number | null) => string
  /** at the limit of new papers (R.status.limited); `retryAt` as `notNow`'s */
  limited?: (retryAt: number | null) => string
  /** the visitor's rate of asks, the reader asking again by itself at its time (R.status.limited) */
  rate?: string
  /** the network itself failed, or the browser is offline, the reader asking again by itself once it is back (R.status.notNow) */
  network?: string
  /** a target the typesetter does not set, named by its own name (R.status.unsupported) */
  unsupported?: (language: string) => string
  /** passages that failed (S.failed.text) */
  failedPassages?: (n: number) => string
  /** the narrow window's translation alone (R.status.narrow) */
  narrow?: string
  /** the settings not read, the defaults in use (R.status.unreadable) */
  unreadable?: string
  /** a write of the settings refused (O.saveFailed) */
  saveFailed?: string
  /** the card of a run that translated nothing, by the chain's kind (the host's `reason`) */
  failed?: (kind: ProviderErrorKind) => string
  /** that card's line under its reason (the website's: when a retry can work, while its time is to come), given the kind and
   *  the time a retry is due (null: none named); none, or null: no line */
  cardLines?: (kind: ProviderErrorKind, retryAt: number | null) => { sub?: string | null }
  /** the card where the original could not be read (the host's `reason` of the network) */
  originalLost?: string
  /** the way to arXiv's PDF of the paper where the original could not be read: given, the loss is the original's pane's card
   *  (the file sign in quiet ink, `originalLost` its words, this its link, in a new tab or this one as the settings say), the
   *  translation's pane left as it is (the website's); none, the translation's pane's card with a retry (the extension's) */
  openOriginal?: string
  /** the card of an address that names no paper (R.status.noPaper) */
  noPaper?: string
}

export interface Parts {
  slots: Slots
  languages: Languages
  /** the host's words for the capsule's and the cards' states; none: the catalogue's */
  words?: StateWords
  /** the narrow window's rule, where side by side shows the translation alone (PDF-READER §5; one of the behaviours the
   *  hosts differ in): `told` (the extension's, the default) keeps side by side chosen on the display switch and
   *  says so in the capsule (S-R-14); `shown` (the website's, PDF-READER §5) shows the translation chosen
   *  with side by side greyed (the stored side by side kept for a wider window), and says so only where a window that showed
   *  the paper side by side was narrowed while reading; and while the paper is made (prepared, translated after its prepare,
   *  or refused for now with nothing laid) it holds the original on screen until the reader chooses a display */
  narrow?: 'told' | 'shown'
  /** the signs the capsule and the cards are drawn with: `plain` (the extension's, the default) the information sign for every
   *  state but a run's spinner and a toast's own, the alert for every card; `by-state` (the website's, PDF-READER §6.6) a
   *  clock while a retry's time is to come and the information sign once it has come, the alert in the danger's
   *  red for a failure, in the capsule as on its card, and a card that waits (our server or the service out of reach for
   *  now, a limit) a clock in quiet ink */
  signs?: 'plain' | 'by-state'
  /** when a retry is offered where its time is named (a refusal for now, a rows' wait): `at-once` (the extension's, the default)
   *  at once, a press before the time asking nothing; `when-due` (the website's) at its time: the capsule's chip absent until
   *  then, the card's greyed (still a stop of the keyboard's, pressing it doing nothing), the chrome drawn again at the time */
  retry?: 'at-once' | 'when-due'
  /** a refusal for now with nothing laid (our server out of reach, busy, a limit): `kept` (the extension's, the default) keeps
   *  the display chosen, arXiv's pages where the translation would be, the switch whole; `original` (the website's) shows the
   *  original alone (held for now, never written) with the translated displays greyed, until the refusal passes */
  refusal?: 'kept' | 'original'
  /** when the sync's switch can be pressed: `side-by-side` (the extension's, the default) wherever both sides are shown;
   *  `located` (the website's) there only once the sides can scroll together (both sides' pages laid out), greyed until then */
  sync?: 'side-by-side' | 'located'
  /** the bar where neither side has anything to show (status.ts `nothingShown`: the original could not be read, and no
   *  translation is to be had now, its layer refused for now or for the paper): `whole` (the extension's, the default) every
   *  control, over the failure's card; `bare` (the website's, PDF-READER §6.6) the lead's
   *  slot and the reading options alone, as its page for a paper arXiv does not have draws its bar: no contents, title,
   *  switch, side-by-side pair, zoom, language, host's own trail or progress line, and the reading options without a paper's
   *  rows (the appearance, the dimming and the host's own last rows) */
  bar?: 'whole' | 'bare'
  /** a failure's reason as a sentence */
  reason(kind: ProviderErrorKind): string
  /** where the host's settings are, for the capsule's way there while they cannot be read (S-R-21); none: no link */
  settingsHref: string | null
  /** the origins besides arXiv's and the page's own that a link the chrome draws from the host's words may lead to, each
   *  `https://host[:port]` (the website's: its extension's store page); none: those two alone (chrome/links.ts) */
  linkOrigins?: readonly string[]
  /** the preferences shown, greyed, until the host's land */
  defaults: Prefs
  /** the host's probe hooks, given the controller and the session once it is open (the extension's `window.__reader`) */
  probe?: (controller: ReaderController, session: Session) => void
}

const own = (t: string) => t
export const PARTS: Parts = {
  slots: {},
  languages: { name: own, tag: own, items: () => [] },
  reason: (kind) => LOCALES[localeInUse()].REASON[kind],
  settingsHref: null,
  defaults: DEFAULTS,
}
const Context = createContext<Parts>(PARTS)
export const PartsProvider = Context.Provider
export const useParts = (): Parts => useContext(Context)
