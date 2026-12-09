// A citation's card (PDF-READER §20.7, §20.8; a compact card). With no cited paper (phase 1's card): the
// reference's own text, in English, what its entry links to on A a link at its words (preview/entry-links.ts: in its ink,
// the page's links' half band under the pointer, nothing drawn), in a scroller of the abstract's type (12.5 px / 1.5, the
// reading ink, no hyphenation, straight quotes set curly), seven lines in view and the rest scrolling inside the card, each end fading by the scroll's position
// (one fade, --axt-fade: the head fades in as the first line slides under, the foot out as the end nears, neither pops), the
// keyboard's ring drawn by the frame round the scroller (the mask would cut it); a Tab stop only where it scrolls; giving way to
// the room down to three lines. Where SEARCH_URL is set (null until its reach from mainland China is recorded), one quiet link
// at its foot, the search (UI.md S-R-31) and the card's ↗, opened by the reader's opener.
// With the cited paper the rule tied to the reference (phase 2: docs/PDF-READER.md §20.8), its head slot holds the title (14 px /
// 1.3, 600, balanced; a link, ending in the card's one ↗, where the paper has an address; at most two lines, three in the
// sheet, the ellipsis before the ↗) and the quiet line (authors · year · the identifier, one line: the authors give way, the year
// and the identifier never; an arXiv id the card's second link, to arXiv's abstract page, where the title goes to the host's
// reader, in the line's dress at rest; a double click selects an identifier that is text whole), then 7 px, the whole abstract
// in the same scroller, as the text it is (TeX's text escapes its characters, format's abstractText; a formula and every
// other command as written: text, never markup); a paper with no abstract is its head alone. All of it English
// (`lang="en"`), never translated.
import { abstractText, type Cite } from '@readarxiv/format/cites'
import { arxivAbstract } from '../chrome/links.ts'
import { asLinkOut } from '../compose/links.ts'
import type { EntryLink } from './entry-links.ts'
import type { PreviewWords } from './previews.ts'

/** where the card's search goes, by the query: null until the reach of Semantic Scholar's search from mainland China is recorded:
 *  the search held behind this one constant */
export const SEARCH_URL: ((query: string) => string) | null = null
/** the fade's height, px [approved, P5 style.css:56]: 1.6 of the card's lines */
export const FADE_PX = 20
/** the least the card's text gives way to, lines */
const MIN_LINES = 3

/** straight quotes set curly, as the card sets its text [approved, P5 app.js:345] */
export const curly = (t: string): string => t.replace(/(\w)'(\w)/g, '$1’$2').replace(/"([^"]*)"/g, '“$1”')

/** a link of the card opened by the reader's opener in a new tab, a middle click's too: the reader's page never navigates; a
 *  double click opens once (its second click, `detail` 2, opens nothing: every engine sends click, click, dblclick) */
function opens(a: HTMLAnchorElement, href: string, open?: (url: string) => void): void {
  const go = (e: Event) => {
    e.preventDefault()
    if ((e as MouseEvent).detail > 1) return
    open?.(href)
  }
  a.addEventListener('click', go)
  a.addEventListener('auxclick', (e) => {
    if ((e as MouseEvent).button === 1) go(e)
  })
}

const SVG = 'http://www.w3.org/2000/svg'
/** the card's one glyph, "this opens": drawn to the x-height on the baseline [approved, P5 app.js:47] */
function northEast(): SVGSVGElement {
  const s = document.createElementNS(SVG, 'svg')
  s.setAttribute('viewBox', '0 0 10 10')
  s.setAttribute('aria-hidden', 'true')
  s.setAttribute('class', 'axt-pv-ne')
  const p = document.createElementNS(SVG, 'path')
  p.setAttribute('d', 'M1.6 8.4 8.4 1.6M2.9 1.6h5.5v5.5')
  s.append(p)
  return s
}

/** text that scrolls inside a surface, its ends fading by position, its frame drawing the keyboard's ring: `fit` sets its room,
 *  its Tab stop and its ends once laid out */
export function scrollerOf(p: HTMLElement): { frame: HTMLElement; scroller: HTMLElement; fit(room?: number): void } {
  const frame = document.createElement('div')
  frame.className = 'axt-pv-textf'
  const scroller = document.createElement('div')
  scroller.className = 'axt-pv-text'
  scroller.dataset.axtScrolls = ''
  scroller.append(p)
  frame.append(scroller)
  const r3 = (v: number) => String(Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000)
  const ends = () => {
    const rest = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop
    scroller.style.setProperty('--axt-ft', r3(scroller.scrollTop / FADE_PX))
    scroller.style.setProperty('--axt-fb', r3(rest / FADE_PX))
  }
  scroller.addEventListener('scroll', ends, { passive: true })
  scroller.addEventListener('focus', () => {
    let ring = true
    try {
      ring = scroller.matches(':focus-visible')
    } catch {
      /* a browser that cannot tell */
    }
    frame.toggleAttribute('data-axt-ring', ring)
  })
  scroller.addEventListener('blur', () => frame.removeAttribute('data-axt-ring'))
  return {
    frame,
    scroller,
    fit(over = 0) {
      if (over > 0) {
        const lh = Number.parseFloat(getComputedStyle(p).lineHeight) || 18.75
        scroller.style.maxHeight = `${Math.max(MIN_LINES * lh, scroller.clientHeight - over)}px`
      }
      scroller.tabIndex = scroller.scrollHeight > scroller.clientHeight + 1 ? 0 : -1
      ends()
    },
  }
}

/** a cited paper as its card shows it: the title, where it opens (null: no address), the quiet line's authors and
 *  the rest (year and identifier, never cut), the identifier as shown (null: none), where the identifier opens (null: it is
 *  text), the abstract (null: none) */
export interface CardMeta {
  title: string
  href: string | null
  authors: string
  rest: string
  id: string | null
  idHref: string | null
  abstract: string | null
}

/** a cite's quiet line (UI.md S-R-31's forms): `authors` the first three surnames, then " +N" for the rest of its count; `rest`
 *  " · 2016 · arXiv:1607.06450", " · 2015 · doi:10.1038/nature14539" (a DOI alone), " · 2009" (neither id), the year left out
 *  where unknown; `id` the identifier as it stands in `rest`'s end (an arXiv id first, the paper's own there) */
export function quietOf(c: Cite): { authors: string; rest: string; id: string | null } {
  const more = c.count - c.authors.length
  const authors = c.authors.join(', ') + (more > 0 ? ` +${more}` : '')
  const id = c.arxiv ? `arXiv:${c.arxiv}` : c.doi ? `doi:${c.doi}` : null
  const rest = [c.year === null ? null : String(c.year), id]
    .filter((x) => x !== null)
    .map((x) => ` · ${x}`)
    .join('')
  return { authors, rest, id }
}

/** where a cite's title goes (PDF-READER §20.8): an arXiv id to the host's reader of it (`paperAddress`), else arXiv's abstract
 *  page; a DOI alone to its page at doi.org, each segment of its path percent-encoded; neither: null */
export function paperHref(c: Cite, paperAddress?: (id: string) => string): string | null {
  if (c.arxiv) return paperAddress ? paperAddress(c.arxiv) : arxivAbstract(c.arxiv)
  if (c.doi) return `https://doi.org/${c.doi.split('/').map(encodeURIComponent).join('/')}`
  return null
}

/** a cite as its card shows it: its arXiv id a link to arXiv's abstract page wherever the title goes elsewhere (the host's
 *  reader); where the title goes to that page itself, and for a DOI, whose page the title opens, the identifier is text: two
 *  links side by side to one address help nobody */
export function metaOf(c: Cite, paperAddress?: (id: string) => string): CardMeta {
  const href = paperHref(c, paperAddress)
  const abs = c.arxiv ? arxivAbstract(c.arxiv) : null
  return { title: c.title, href, ...quietOf(c), idHref: abs !== href ? abs : null, abstract: c.abstract }
}

/** the title's lines at most [approved, D §3.3]: on the card, and in the sheet */
const TITLE_LINES = { card: 2, sheet: 3 } as const
/** a title's line where the computed style gives none, px: 14 px at 1.3 */
const TITLE_LH = 18.2

/** text ending in the card's glyph: its last word and the glyph never part (P5 app.js:334) */
function tailed(node: HTMLElement, text: string, arrow: boolean): void {
  node.replaceChildren()
  const words = text.trim().split(/\s+/)
  const last = words.pop() ?? ''
  if (words.length) node.append(document.createTextNode(`${words.join(' ')} `))
  const t = document.createElement('span')
  t.className = 'axt-pv-tail'
  t.append(document.createTextNode(last))
  if (arrow) t.append(northEast())
  node.append(t)
}
/** a title held to its lines, cut at a word with the ellipsis before the glyph (CSS line-clamp would cut the glyph: P5
 *  app.js:344); where it is cut, the whole title is the link's name */
function clamp(node: HTMLElement, text: string, lines: number, arrow: boolean): void {
  tailed(node, text, arrow)
  node.removeAttribute('aria-label')
  const lh = Number.parseFloat(getComputedStyle(node).lineHeight) || TITLE_LH
  const max = lh * lines + 2
  if (node.scrollHeight <= max) return
  const words = text.trim().split(/\s+/)
  const cut = (n: number) =>
    `${words
      .slice(0, n)
      .join(' ')
      .replace(/[,.;:]$/, '')}…`
  let lo = 1,
    hi = words.length - 1
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    tailed(node, cut(mid), arrow)
    if (node.scrollHeight <= max) lo = mid
    else hi = mid - 1
  }
  tailed(node, cut(lo), arrow)
  if (node.tagName === 'A') node.setAttribute('aria-label', text)
}

/** the card of a reference: its cited paper's head and abstract where `meta` is given, else its own text, its own links at
 *  their words (`links`, preview/entry-links.ts: made as the page's links out are, opened by the reader's opener), and the
 *  search link where one is given; `sheet`: in the narrow sheet (the title is text there, the sheet's button opens the paper) */
export function cardOf(o: {
  text: string
  links?: readonly EntryLink[]
  search: string | null
  meta?: CardMeta | null
  sheet?: boolean
  words: PreviewWords
  open?(url: string): void
}): {
  el: HTMLElement
  described: HTMLElement
  fit(room: number): void
} {
  const el = document.createElement('div')
  el.className = 'axt-pv-card'
  // (the head: the cited paper's title and quiet line; empty where there is none)
  const head = document.createElement('div')
  head.className = 'axt-pv-head'
  head.hidden = !o.meta
  if (o.meta) return metaCard(el, head, o.meta, o)
  const p = document.createElement('p')
  p.className = 'axt-pv-ref'
  p.lang = 'en'
  // (curly quotes keep every character's place: the links' places in the text hold in what is shown)
  const shown = curly(o.text)
  let k = 0
  for (const l of o.links ?? []) {
    if (l.from < k || l.to > shown.length) continue
    if (l.from > k) p.append(document.createTextNode(shown.slice(k, l.from)))
    const a = document.createElement('a')
    asLinkOut(a, l.url)
    a.textContent = shown.slice(l.from, l.to)
    opens(a, l.url, o.open)
    p.append(a)
    k = l.to
  }
  if (k < shown.length) p.append(document.createTextNode(shown.slice(k)))
  const s = scrollerOf(p)
  el.append(head, s.frame)
  if (o.search) {
    const a = document.createElement('a')
    a.className = 'axt-pv-search'
    a.href = o.search
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    a.append(document.createTextNode(o.words.search), northEast())
    opens(a, o.search, o.open)
    el.append(a)
  }
  return {
    el,
    described: p,
    fit(room: number) {
      s.scroller.style.maxHeight = ''
      const over = el.offsetHeight - room
      s.fit(over)
    },
  }
}

/** the card of a cited paper: its head (the title, the quiet line), then its abstract in the scroller where it has one */
function metaCard(
  el: HTMLElement,
  head: HTMLElement,
  m: CardMeta,
  o: { sheet?: boolean; open?(url: string): void },
): { el: HTMLElement; described: HTMLElement; fit(room: number): void } {
  const href = o.sheet ? null : m.href
  const title = document.createElement(href ? 'a' : 'p')
  title.className = 'axt-pv-title'
  title.lang = 'en'
  const text = curly(m.title)
  tailed(title, text, !!href)
  if (href && title instanceof HTMLAnchorElement) {
    title.href = href
    title.target = '_blank'
    title.rel = 'noopener noreferrer'
    opens(title, href, o.open)
  }
  const by = document.createElement('p')
  by.className = 'axt-pv-by'
  by.lang = 'en'
  const au = document.createElement('span')
  au.className = 'axt-pv-au'
  au.textContent = m.authors
  const rest = document.createElement('span')
  rest.className = 'axt-pv-rest'
  if (m.id && m.rest.endsWith(m.id)) {
    // (a link to arXiv's abstract page where it has one, in the sheet too, its name what it shows; else text)
    const id = document.createElement(m.idHref ? 'a' : 'span')
    id.className = 'axt-pv-aid'
    id.textContent = m.id
    if (m.idHref && id instanceof HTMLAnchorElement) {
      id.href = m.idHref
      id.target = '_blank'
      id.rel = 'noopener noreferrer'
      opens(id, m.idHref, o.open)
    }
    rest.append(document.createTextNode(m.rest.slice(0, m.rest.length - m.id.length)), id)
  } else rest.textContent = m.rest
  by.append(au, rest)
  head.append(title, by)
  el.append(head)
  // (a double click on an identifier that is text selects it whole, arXiv:1607.06450, not the platform's word under the pointer:
  // the prototype's one override of the platform, D §3.4; on an identifier that is a link the first click has opened it, and a
  // drag from beside it selects it)
  el.addEventListener('dblclick', (e) => {
    const id = (e.target as Element | null)?.closest?.('.axt-pv-aid')
    if (!id || id instanceof HTMLAnchorElement) return
    const range = document.createRange()
    range.selectNodeContents(id)
    const sel = document.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)
  })
  let s: ReturnType<typeof scrollerOf> | null = null
  let described: HTMLElement = by
  if (m.abstract) {
    const abs = document.createElement('p')
    abs.className = 'axt-pv-abs'
    abs.lang = 'en'
    abs.textContent = curly(abstractText(m.abstract).replace(/\s+/g, ' ').trim())
    s = scrollerOf(abs)
    el.append(s.frame)
    described = abs
  }
  let clamped = false
  return {
    el,
    described,
    fit(room: number) {
      // (the title held to its lines once laid out: the card's width does not change while it stands)
      if (!clamped) {
        clamped = true
        clamp(title, text, o.sheet ? TITLE_LINES.sheet : TITLE_LINES.card, !!href)
      }
      if (!s) return
      s.scroller.style.maxHeight = ''
      s.fit(el.offsetHeight - room)
    },
  }
}
