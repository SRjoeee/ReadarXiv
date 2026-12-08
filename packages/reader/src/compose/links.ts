// A laid page's links (on a laid page the text layer and the links are ours, PDF.js's own would offer the hidden
// original at its old places): `Page.links`, each an `<a href>` over its box, reached by Tab in the page's reading order, named
// by the text drawn under it, followed by a click or Enter. The link layer (docs/PDF-READER.md §11.9): a box of the page's frame
// in shares, so that a zoom moves nothing; a name set as an attribute, never parsed; a link out of the paper through the host
// alone, an address of the allowed schemes only; a link inside it followed by the reader; the PDF's border where it gives one
// (as PDF.js draws a link on the left).
//
// What each link is drawn with, the reader reads here: the name is the text the page's text layer holds under the link (what
// is drawn there: the translation over a moved link, the original's text over one at its place, a crop's text), and
// a link with none is named by the host's words by where it goes (UI.md S-R-25); the order is the text's (the first item of
// the page's text content under it); the border is the one Page.links states, its own annotation's on A (Link.border, which the
// typesetter carries onto each link it draws of it, moved or not), drawn as stated: a link with none on A draws none.
import type { PageViewport } from 'pdfjs-dist'
import { noPointer } from '../click.ts'
import type { Box, Page } from './page.ts'
import type { TextContent } from './text.ts'

/** the schemes a link out of the paper may have (layer-proto/links.mjs LINK_SCHEMES) */
export const LINK_SCHEMES = ['http:', 'https:', 'mailto:']
export const urlAllowed = (url: string): boolean => {
  try {
    return LINK_SCHEMES.includes(new URL(url).protocol)
  } catch {
    return false
  }
}
/** a link out of the paper made as the page's are, wherever the reader draws one (a laid page's, a reference's own in its card,
 *  docs/PDF-READER.md §20.7): its address, a new tab, no opener and no referrer, the address its title; the click is the
 *  caller's, through the host's opener (never the browser's own navigation) */
export function asLinkOut(a: HTMLAnchorElement, url: string): void {
  a.href = url
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  a.title = url
}
/** the characters of a link's name at most (more is no link a page has); unmeasured */
const NAME_MAX = 2000
/** the widest link border drawn, px whatever the zoom; unmeasured */
const BORDER_MAX = 20
const pct = (v: number) => `${Math.round(v * 1e4) / 1e4}%`
const hashOf = (dest: string) => `#${encodeURIComponent(dest)}`

export interface LinkHooks {
  open(url: string): void
  /** a link inside the paper followed: `origin` the link's page and its box as drawn there (the reader's one jump) */
  follow(dest: string | unknown[], how: { keyboard: boolean; origin: { side: 'right'; page: number; box: Box } }): void
  /** the name of a link with no text under it, by where it goes (UI.md S-R-25: the host's words) */
  unnamed(to: { url: string } | { internal: true }): string
  /** not read: a link's text is the page's text layer's under it (kept for a caller written before) */
  textUnder?(box: Box): string
}

/** a destination as the page carries it: a name, or an explicit one written as JSON */
function destOf(dest: string): string | unknown[] {
  if (dest.startsWith('[')) {
    try {
      const d = JSON.parse(dest)
      if (Array.isArray(d)) return d
    } catch {
      /* a name */
    }
  }
  return dest.startsWith('"') && dest.endsWith('"') ? dest.slice(1, -1) : dest
}

type TextItem = Extract<TextContent['items'][number], { str: string }>
const isText = (e: TextContent['items'][number]): e is TextItem => typeof (e as TextItem).str === 'string'
/**
 * What is drawn under a box, by the page's text content (the text layer's: the original's text where it stays, the translation
 * and the crops' text where they are drawn): each character whose place's centre (an equal advance across its item, as
 * layer-proto/textlayer.mjs `pointsOf` estimates) lies in the box, a space where two items stand apart, white space collapsed.
 * Its first item's index too (the link's place in the reading order), -1 with none
 */
export function textUnder(content: TextContent | null, box: Box): { name: string; at: number } {
  if (!content) return { name: '', at: -1 }
  let name = '',
    at = -1,
    last: TextItem | null = null
  const items = content.items
  for (let i = 0; i < items.length; i++) {
    const it = items[i] as TextContent['items'][number]
    if (!isText(it) || !it.str) continue
    const [a, b, , d, e, f] = it.transform as number[]
    // (upright items only: a turned one is the left's alone)
    if (b !== 0) continue
    const size = Math.abs(d as number) || Math.abs(a as number) || 1
    const y = (f as number) + 0.3 * size
    if (y < box[1] || y > box[3]) continue
    const chars = [...it.str],
      step = it.width / Math.max(1, chars.length)
    let took = ''
    chars.forEach((ch, k) => {
      const x = (e as number) + (k + 0.5) * step
      if (x >= box[0] && x <= box[2]) took += ch
    })
    if (!took) continue
    if (at < 0) at = i
    if (last && name && !/\s$/.test(name)) {
      const [, , , , le, lf] = last.transform as number[]
      const apart =
        Math.abs((lf as number) - (f as number)) > 0.5 * size ||
        (e as number) - ((le as number) + last.width) > 0.15 * size
      if (apart) name += ' '
    }
    name += took
    last = it
  }
  return { name: name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX), at }
}

/** where a link over no text stands in the reading order: before the first item of the page's text content at or below its
 *  foot in its column (its boxes' reach across), else after them all */
function placeOf(content: TextContent | null, box: Box): number {
  if (!content) return Number.POSITIVE_INFINITY
  const items = content.items
  for (let i = 0; i < items.length; i++) {
    const it = items[i] as TextContent['items'][number]
    if (!isText(it) || !it.str.trim()) continue
    const [, , , , e, f] = it.transform as number[]
    if ((f as number) <= box[1] && (e as number) < box[2] && (e as number) + it.width > box[0]) return i - 0.5
  }
  return Number.POSITIVE_INFINITY
}

/**
 * How far a link's hit area may reach past its box on each side (PDF units; Infinity where nothing limits it), a narrow screen
 * widening it (styles.ts) by at most that: every other link of the page limits the side it stands on, at the midpoint between
 * the two, on the axis along which they stand the farther apart (beside it on its line: across; over or under it: up or down;
 * diagonally, on the next line: whichever of the two gaps is the larger). Two boxes apart stand apart on that axis, so neither's
 * area passes the midpoint into the other's, at any zoom
 */
function hitLimits(b: Box, boxes: readonly Box[]): Record<'l' | 'r' | 't' | 'b', number> {
  const lim = { l: Infinity, r: Infinity, t: Infinity, b: Infinity }
  for (const c of boxes) {
    if (c === b) continue
    const gx = Math.max(c[0] - b[2], b[0] - c[2]),
      gy = Math.max(c[1] - b[3], b[1] - c[3])
    if (gx >= gy) {
      if (c[0] >= (b[0] + b[2]) / 2) lim.r = Math.min(lim.r, Math.max(0, gx / 2))
      else lim.l = Math.min(lim.l, Math.max(0, gx / 2))
    } else if (c[1] >= (b[1] + b[3]) / 2) lim.t = Math.min(lim.t, Math.max(0, gy / 2))
    else lim.b = Math.min(lim.b, Math.max(0, gy / 2))
  }
  return lim
}

/** the page's links in one element, or null where it has none. `content`: the page's text layer content (the names, the order) */
export function linkLayer(
  page: Page,
  vp: PageViewport,
  hooks: LinkHooks,
  content: TextContent | null = null,
): HTMLElement | null {
  // (`k` its index in Page.links; `at` its place in the reading order, the first text item's under it)
  const list = page.links
    .map(([box, to, , border], k) => ({ box, to, border, k }))
    .filter(({ box: b, to }) => b[2] > b[0] && b[3] > b[1] && ('url' in to ? urlAllowed(to.url) : !!to.dest))
    .map((x, i) => ({ ...x, i, ...textUnder(content, x.box) }))
  if (!list.length) return null
  const layer = document.createElement('div')
  layer.className = 'axt-links'
  // (in the page's reading order: the text's, where a link is over text; else top to bottom, then left to right)
  for (const x of list) if (x.at < 0) x.at = placeOf(content, x.box)
  list.sort((a, b) => a.at - b.at || b.box[3] - a.box[3] || a.box[0] - b.box[0] || a.i - b.i)

  list.forEach(({ box, to, border, name, k }, i) => {
    const [ax, ay] = vp.convertToViewportPoint(box[0], box[3]) as [number, number],
      [bx, by] = vp.convertToViewportPoint(box[2], box[1]) as [number, number]
    const left = Math.min(ax, bx),
      top = Math.min(ay, by),
      w = Math.abs(bx - ax),
      h = Math.abs(by - ay)
    const a = document.createElement('a')
    a.className = 'axt-link'
    a.dataset.axtLink = String(i)
    // (its place in Page.links: the previews read its owner and piece there, the numbers of one citation one bracket)
    a.dataset.axtAt = String(k)
    // (the name as an attribute's text: never markup, whatever characters it holds)
    a.setAttribute('aria-label', name || hooks.unnamed('url' in to ? { url: to.url } : { internal: true }))
    if ('url' in to) asLinkOut(a, to.url)
    else a.href = hashOf(to.dest)
    Object.assign(a.style, {
      left: pct((left / vp.width) * 100),
      top: pct((top / vp.height) * 100),
      width: pct((w / vp.width) * 100),
      height: pct((h / vp.height) * 100),
    })
    // (its width as PDF.js draws it, CSS px whatever the zoom, at most BORDER_MAX; its colour 0xRRGGBB)
    if (border) {
      const [width, c, style] = border
      a.dataset.axtBorder = style ?? 'solid'
      a.style.setProperty('--axt-link-border', `${Math.min(BORDER_MAX, width)}px`)
      a.style.setProperty('--axt-link-colour', `rgb(${(c >> 16) & 255} ${(c >> 8) & 255} ${c & 255})`)
    }
    const s = document.createElement('span')
    s.className = 'axt-link-box'
    Object.assign(s.style, { left: '0%', top: '0%', width: '100%', height: '100%' })
    a.append(s)
    layer.append(a)
  })
  // (a narrow screen widens each link's hit area (styles.ts), never over a neighbour's: hitLimits, PDF units at the page's
  // scale, where it has a neighbour there)
  const boxes = list.map((x) => x.box)
  layer.querySelectorAll<HTMLElement>('a.axt-link').forEach((a, i) => {
    const b = boxes[i]
    if (!b) return
    for (const [k, v] of Object.entries(hitLimits(b, boxes)))
      if (Number.isFinite(v))
        a.style.setProperty(`--axt-hit-${k}`, `calc(var(--total-scale-factor, 1) * ${Math.round(v * 1e3) / 1e3}px)`)
  })
  const shown = list.map((x) => x.to)
  const indexOf = (e: Event) => {
    const a = (e.target as Element | null)?.closest?.('a.axt-link') as HTMLElement | null
    return a && layer.contains(a) ? Number(a.dataset.axtLink) : -1
  }
  const toOf = (e: Event) => shown[indexOf(e)] ?? null
  layer.addEventListener('click', (e) => {
    const i = indexOf(e)
    const to = shown[i]
    if (!to) return
    // (never the browser's own navigation: the reader's frame would leave the reader, a hash would move its address)
    e.preventDefault()
    if ('url' in to) hooks.open(to.url)
    // (a click a pointer did not make: Enter, or an assistive technology's)
    else
      hooks.follow(destOf(to.dest), {
        keyboard: noPointer(e as MouseEvent),
        origin: { side: 'right', page: page.page, box: boxes[i] as Box },
      })
  })
  layer.addEventListener('auxclick', (e) => {
    const to = toOf(e)
    if (!to || (e as MouseEvent).button !== 1) return
    e.preventDefault()
    if ('url' in to) hooks.open(to.url)
  })
  return layer
}
