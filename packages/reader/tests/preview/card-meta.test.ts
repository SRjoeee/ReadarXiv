// A citation's card with its cited paper (preview/card.ts; link previews' §3.3-3.5, phase 2: docs/PDF-READER.md §20.8): the
// title, the card's one link, ending in its glyph, where it has an address (a plain text where the cite names neither id); the
// quiet line, authors · year · the identifier, the authors giving way and the year and the identifier never cut, a double click
// selecting the identifier whole; the whole abstract in the scroller of phase 1, as the text it is (TeX's text escapes its
// characters, a formula and every other command as written, nothing read as markup, a long unbroken token wrapping). A cite
// with no abstract is its head alone. No cite: phase 1's card, unchanged. Cites of our own.
import type { Cite } from '@readarxiv/format/cites'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cardOf, metaOf, paperHref, quietOf } from '../../src/preview/card.ts'
import { READER_CSS } from '../../src/styles.ts'

const words = {
  keep: (l: string) => l,
  close: (l: string) => l,
  reset: 'Reset size',
  go: 'Go to',
  search: 'Search for this paper',
  read: 'Read the paper',
}
const cite = (o: Partial<Cite> = {}): Cite => ({
  unit: 'a'.repeat(64),
  title: 'Layer normalization of quiet rooms',
  authors: ['Ba', 'Kiros', 'Hinton'],
  count: 3,
  year: 2016,
  arxiv: '1607.06450',
  doi: null,
  abstract: 'Training "deep" rooms is costly. We say it\'s quieter with a normalization of our own.',
  from: ['s2', 's2', 's2', 's2'],
  by: 'id',
  ...o,
})
const REF = 'J. Ba, R. Kiros, and G. Hinton. Layer normalization of quiet rooms. arXiv:1607.06450, 2016.'
const card = (
  c: Cite | null,
  o: { open?: (url: string) => void; sheet?: boolean; address?: (id: string) => string } = {},
) => {
  const x = cardOf({
    text: REF,
    search: 'https://example.org/search?q=x',
    meta: c ? metaOf(c, o.address) : null,
    words,
    ...(o.open ? { open: o.open } : {}),
    ...(o.sheet ? { sheet: true } : {}),
  })
  document.body.append(x.el)
  return x
}
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('the card with its cited paper', () => {
  it('a cite with an abstract: title link, quiet line, abstract in the scroller, no search link, no reference text', () => {
    const c = card(cite())
    const links = c.el.querySelectorAll('a')
    expect(links).toHaveLength(1)
    const title = links[0]!
    expect(title.classList.contains('axt-pv-title')).toBe(true)
    expect(title.getAttribute('href')).toBe('https://arxiv.org/abs/1607.06450')
    expect(title.textContent).toBe('Layer normalization of quiet rooms')
    expect(title.querySelector('svg.axt-pv-ne')?.getAttribute('aria-hidden')).toBe('true')
    expect(c.el.querySelector('.axt-pv-au')?.textContent).toBe('Ba, Kiros, Hinton')
    expect(c.el.querySelector('.axt-pv-rest')?.textContent).toBe(' · 2016 · arXiv:1607.06450')
    expect(c.el.querySelector('.axt-pv-rest .axt-pv-aid')?.textContent).toBe('arXiv:1607.06450')
    const abs = c.el.querySelector('.axt-pv-text p.axt-pv-abs')
    expect(abs?.textContent).toBe(
      'Training “deep” rooms is costly. We say it’s quieter with a normalization of our own.',
    )
    expect(c.el.textContent).not.toContain('J. Ba, R. Kiros')
    expect(c.described).toBe(abs)
    expect(c.el.querySelector<HTMLElement>('.axt-pv-head')?.hidden).toBe(false)
  })
  it('a cite with no abstract: the head alone, no scroller', () => {
    const c = card(cite({ abstract: null, from: ['s2', 's2', 's2', null] }))
    expect(c.el.querySelector('.axt-pv-text')).toBeNull()
    expect(c.el.querySelector('.axt-pv-title')).not.toBeNull()
    expect(c.described).toBe(c.el.querySelector('.axt-pv-by'))
    expect(c.el.textContent).not.toContain('J. Ba, R. Kiros')
  })
  it('a cite with neither id: the title is text, no ↗, no link; the quiet line authors · year', () => {
    const c = card(cite({ arxiv: null, doi: null, authors: ['Pearl'], count: 1, year: 2009, by: 'title' }))
    expect(c.el.querySelector('a')).toBeNull()
    expect(c.el.querySelector('.axt-pv-title')?.tagName).toBe('P')
    expect(c.el.querySelector('svg')).toBeNull()
    expect(c.el.querySelector('.axt-pv-by')?.textContent).toBe('Pearl · 2009')
    expect(c.el.querySelector('.axt-pv-aid')).toBeNull()
  })
  it('the quiet line: three surnames then +N; the year and the identifier never cut (the approved forms)', () => {
    expect(quietOf(cite())).toMatchObject({ authors: 'Ba, Kiros, Hinton', rest: ' · 2016 · arXiv:1607.06450' })
    expect(
      quietOf(cite({ authors: ['Vaswani', 'Shazeer', 'Parmar'], count: 8, year: 2017, arxiv: '1706.03762' })),
    ).toEqual({
      authors: 'Vaswani, Shazeer, Parmar +5',
      rest: ' · 2017 · arXiv:1706.03762',
      id: 'arXiv:1706.03762',
    })
    expect(
      quietOf(cite({ authors: ['LeCun', 'Bengio', 'Hinton'], year: 2015, arxiv: null, doi: '10.1038/nature14539' })),
    ).toEqual({
      authors: 'LeCun, Bengio, Hinton',
      rest: ' · 2015 · doi:10.1038/nature14539',
      id: 'doi:10.1038/nature14539',
    })
    expect(quietOf(cite({ authors: ['Pearl'], count: 1, year: 2009, arxiv: null }))).toEqual({
      authors: 'Pearl',
      rest: ' · 2009',
      id: null,
    })
    expect(quietOf(cite({ year: null }))).toMatchObject({ rest: ' · arXiv:1607.06450' })
    expect(quietOf(cite({ year: null, arxiv: null }))).toEqual({ authors: 'Ba, Kiros, Hinton', rest: '', id: null })
    // (an arXiv id and a DOI: the arXiv id, the paper's own identifier there)
    expect(quietOf(cite({ doi: '10.1000/x' })).id).toBe('arXiv:1607.06450')
    // (one line; the authors' side gives way with an ellipsis; the year and the identifier never: the harness's
    // `cites:` checks measure it in a browser)
    const css = READER_CSS.replace(/\s+/g, ' ')
    expect(css).toMatch(/\.axt-pv-by \{[^}]*display: flex;[^}]*white-space: nowrap;/)
    expect(css).toMatch(/\.axt-pv-au \{[^}]*min-width: 0;[^}]*overflow: hidden;[^}]*text-overflow: ellipsis;/)
    expect(css).toMatch(/\.axt-pv-rest \{[^}]*flex: none;[^}]*white-space: pre;/)
    expect(css).toMatch(/\.axt-pv-by \{[^}]*font-variant-numeric: tabular-nums;/)
  })
  it('an arXiv id’s title goes to the host’s reader, else to arXiv’s abstract page', () => {
    expect(paperHref(cite(), (id) => `https://example.org/abs/${id}`)).toBe('https://example.org/abs/1607.06450')
    expect(paperHref(cite())).toBe('https://arxiv.org/abs/1607.06450')
    expect(paperHref(cite({ arxiv: 'hep-th/9901001' }))).toBe('https://arxiv.org/abs/hep-th/9901001')
    expect(card(cite(), { address: (id) => `https://example.org/abs/${id}` }).el.querySelector('a')?.href).toBe(
      'https://example.org/abs/1607.06450',
    )
  })
  it('a DOI’s to doi.org, its segments encoded', () => {
    expect(paperHref(cite({ arxiv: null, doi: '10.1145/3292500.3330701' }))).toBe(
      'https://doi.org/10.1145/3292500.3330701',
    )
    expect(paperHref(cite({ arxiv: null, doi: '10.1000/a b;c#d?e' }))).toBe('https://doi.org/10.1000/a%20b%3Bc%23d%3Fe')
    expect(paperHref(cite({ arxiv: null, doi: null }))).toBeNull()
  })
  it('the title opens through the opener, a middle click too, and never navigates the reader’s page', () => {
    const open = vi.fn()
    const a = card(cite(), { open }).el.querySelector('a')!
    expect([a.target, a.rel]).toEqual(['_blank', 'noopener noreferrer'])
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    a.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
    expect(open).toHaveBeenLastCalledWith('https://arxiv.org/abs/1607.06450')
    const middle = new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 })
    a.dispatchEvent(middle)
    expect(middle.defaultPrevented).toBe(true)
    expect(open).toHaveBeenCalledTimes(2)
  })
  it('the title, the quiet line and the abstract are lang en', () => {
    const c = card(cite())
    for (const s of ['.axt-pv-title', '.axt-pv-by', '.axt-pv-abs'])
      expect([s, c.el.querySelector<HTMLElement>(s)?.lang]).toEqual([s, 'en'])
  })
  it('the abstract’s quotes are curly and it has no hyphenation', () => {
    const css = READER_CSS.replace(/\s+/g, ' ')
    expect(css).toMatch(/\.axt-pv-abs[^{]*\{[^}]*hyphens: none;/)
    expect(card(cite()).el.querySelector('.axt-pv-abs')?.textContent).toContain('“deep”')
  })
  it('an abstract’s TeX is the text it is: nothing read as markup, a long unbroken token wraps', () => {
    const tex = 'We bound it by $\\mathcal{O}(n^2)$ <b>bold</b> \\begin{equation}x\\end{equation} ' + 'x'.repeat(300)
    const c = card(cite({ abstract: tex, from: ['arxiv', 'arxiv', 'arxiv', 'arxiv'] }))
    const abs = c.el.querySelector('.axt-pv-abs')!
    expect(abs.textContent).toBe(tex)
    expect(abs.querySelector('b')).toBeNull()
    expect(abs.children).toHaveLength(0)
    const css = READER_CSS.replace(/\s+/g, ' ')
    expect(css).toMatch(/\.axt-pv-abs[^{]*\{[^}]*overflow-wrap: anywhere;/)
    expect(css).toMatch(/\.axt-pv-title \{[^}]*overflow-wrap: anywhere;/)
  })
  it('an abstract’s text escapes are its characters, a formula’s and every command’s stand as written', () => {
    const c = card(cite({ abstract: 'It is faster and 50\\% cheaper on $\\{1\\}$ by \\textbf{9}\\%.' }))
    expect(c.el.querySelector('.axt-pv-abs')?.textContent).toBe(
      'It is faster and 50% cheaper on $\\{1\\}$ by \\textbf{9}%.',
    )
  })
  it('a double click on the identifier selects it whole', () => {
    const c = card(cite())
    const id = c.el.querySelector('.axt-pv-aid')!
    id.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    expect(document.getSelection()?.toString()).toBe('arXiv:1607.06450')
  })
  it('a title past two lines is cut before its glyph (three in the sheet), its whole title its accessible name', () => {
    const long = 'A long title of a made-up paper that runs on over many words of quiet rooms and lattices and halls'
    // (happy-dom lays nothing out: a title's height, 18.2 px a line, by its text's length at 40 characters a line)
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('axt-pv-title') ? Math.ceil((this.textContent ?? '').length / 40) * 18.2 : 0
    })
    const c = card(cite({ title: long }))
    c.fit(400)
    const t = c.el.querySelector<HTMLElement>('.axt-pv-title')!
    expect(t.textContent!.length).toBeLessThanOrEqual(80)
    expect(t.textContent!.endsWith('…')).toBe(true)
    expect(t.lastElementChild?.lastElementChild?.tagName.toLowerCase()).toBe('svg')
    expect(t.getAttribute('aria-label')).toBe(long)
    const s = card(cite({ title: long }), { sheet: true })
    s.fit(400)
    const st = s.el.querySelector<HTMLElement>('.axt-pv-title')!
    expect(st.tagName).toBe('P')
    expect(st.textContent!.length).toBeGreaterThan(80)
    expect(st.textContent!.length).toBeLessThanOrEqual(120)
    // (a title that fits is whole, and names itself)
    const short = card(cite())
    short.fit(400)
    expect(short.el.querySelector('.axt-pv-title')?.textContent).toBe('Layer normalization of quiet rooms')
    expect(short.el.querySelector('.axt-pv-title')?.hasAttribute('aria-label')).toBe(false)
  })
  it('an arXiv id is a link to arXiv’s abstract page where the title goes to the host’s reader; text where the title goes there itself; a DOI is text', () => {
    const address = (id: string) => `https://example.org/abs/${id}`
    const c = card(cite(), { address })
    const id = c.el.querySelector('.axt-pv-rest .axt-pv-aid')!
    expect(id).toBeInstanceOf(HTMLAnchorElement)
    expect([id.getAttribute('href'), id.getAttribute('target'), id.getAttribute('rel')]).toEqual([
      'https://arxiv.org/abs/1607.06450',
      '_blank',
      'noopener noreferrer',
    ])
    // (named by what is seen: no label, no tooltip, no glyph; the line's text as it was)
    expect(id.textContent).toBe('arXiv:1607.06450')
    expect(['aria-label', 'title', 'aria-labelledby'].filter((a) => id.hasAttribute(a))).toEqual([])
    expect(id.querySelector('svg')).toBeNull()
    expect(c.el.querySelector('.axt-pv-by')?.textContent).toBe('Ba, Kiros, Hinton · 2016 · arXiv:1607.06450')
    // (after the title, in the document's order: the keyboard's order)
    expect([...c.el.querySelectorAll('a')].map((a) => a.className)).toEqual(['axt-pv-title', 'axt-pv-aid'])
    expect(metaOf(cite({ arxiv: 'hep-th/9901001' }), address).idHref).toBe('https://arxiv.org/abs/hep-th/9901001')
    // (no host's reader: the title is the abstract page's link, and the identifier text beside it)
    expect(metaOf(cite()).idHref).toBeNull()
    expect(card(cite()).el.querySelector('.axt-pv-aid')?.tagName).toBe('SPAN')
    // (a DOI: the title already goes to its page)
    expect(metaOf(cite({ arxiv: null, doi: '10.1038/nature14539' }), address).idHref).toBeNull()
    expect(
      card(cite({ arxiv: null, doi: '10.1038/nature14539' }), { address }).el.querySelector('.axt-pv-aid')?.tagName,
    ).toBe('SPAN')
    // (the sheet: the title is text there and its button opens the paper; the identifier the same link)
    const s = card(cite(), { address, sheet: true })
    expect(s.el.querySelector('.axt-pv-title')?.tagName).toBe('P')
    expect(s.el.querySelector('.axt-pv-aid')?.getAttribute('href')).toBe('https://arxiv.org/abs/1607.06450')
  })
  it('the identifier opens through the opener, a middle click too, a double click once, and never navigates the reader’s page', () => {
    const open = vi.fn()
    const c = card(cite(), { open, address: (id) => `https://example.org/abs/${id}` })
    const id = c.el.querySelector<HTMLAnchorElement>('a.axt-pv-aid')!
    const click = (detail: number) => {
      const e = new MouseEvent('click', { bubbles: true, cancelable: true, detail })
      id.dispatchEvent(e)
      return e.defaultPrevented
    }
    expect(click(1)).toBe(true)
    expect(open).toHaveBeenLastCalledWith('https://arxiv.org/abs/1607.06450')
    const middle = new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 })
    id.dispatchEvent(middle)
    expect(middle.defaultPrevented).toBe(true)
    expect(open).toHaveBeenCalledTimes(2)
    // (a double click: click, click, dblclick; the second click opens nothing and does not navigate, the double click selects
    // nothing of the card's own)
    document.getSelection()?.removeAllRanges()
    expect(click(1)).toBe(true)
    expect(click(2)).toBe(true)
    id.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, detail: 2 }))
    expect(open).toHaveBeenCalledTimes(3)
    expect(document.getSelection()?.toString()).toBe('')
    // (Enter on a link is its click with no pointer: detail 0)
    expect(click(0)).toBe(true)
    expect(open).toHaveBeenCalledTimes(4)
    // (the title's double click alike: one open)
    const title = c.el.querySelector<HTMLAnchorElement>('a.axt-pv-title')!
    for (const detail of [1, 2])
      title.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }))
    expect(open).toHaveBeenCalledTimes(5)
    expect(open).toHaveBeenLastCalledWith('https://example.org/abs/1607.06450')
  })
  it('a double click on a text identifier selects it whole: an arXiv id with no host’s reader, a DOI', () => {
    const doi = card(cite({ arxiv: null, doi: '10.1038/nature14539' }), {
      address: (id) => `https://example.org/abs/${id}`,
    })
    doi.el.querySelector('.axt-pv-aid')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    expect(document.getSelection()?.toString()).toBe('doi:10.1038/nature14539')
  })
  it('the identifier’s link at rest is the line’s text; under the pointer and the focus it answers as the card’s links do; a finger’s target in the sheet', () => {
    const css = READER_CSS.replace(/\s+/g, ' ')
    // (at rest: the line's ink, no underline, the link's cursor)
    expect(css).toMatch(/\.axt-reader a\.axt-pv-aid \{ color: inherit; text-decoration: none; cursor: pointer; [^}]*\}/)
    // (the line clips across alone, past its end by the ring's reach, its content box where it was)
    expect(css).toMatch(
      /\.axt-pv-by \{[^}]*margin: 2px 0 0; margin-inline-end: -4px; padding-inline-end: 4px;[^}]*overflow: clip visible;[^}]*\}/,
    )
    // (the shared hover rule; the card's ink under the pointer and the focus, as the bar's link takes its ink)
    expect(css).toMatch(
      /@media \(hover: hover\) \{[^@]*\.axt-reader a\.axt-pv-aid:hover[, ][^}]*text-decoration: underline;/,
    )
    expect(css).toMatch(/\.axt-reader a\.axt-pv-aid:hover \{ color: var\(--axt-pv-ink\); \}/)
    expect(css).toMatch(
      /\.axt-reader a\.axt-pv-aid:focus-visible \{ color: var\(--axt-pv-ink\); outline: 2px solid var\(--axt-pv-focus\); outline-offset: 2px; border-radius: 3px; \}/,
    )
    // (the sheet: 24 px tall for a finger, its ink unmoved)
    expect(css).toMatch(/\.axt-reader \.axt-sheet a\.axt-pv-aid \{ position: relative; \}/)
    expect(css).toMatch(
      /\.axt-reader \.axt-sheet a\.axt-pv-aid::before \{ content: ""; position: absolute; inset-block: calc\(50% - 12px\); inset-inline: 0; \}/,
    )
  })
  it('the markup of a card whose identifier is text is the one it was (pinned before the identifier became a link)', () => {
    const address = (id: string) => `https://example.org/abs/${id}`
    // (an arXiv id with no host's reader: the title goes to arXiv's abstract page itself)
    expect(card(cite()).el.querySelector('.axt-pv-head')?.outerHTML).toMatchInlineSnapshot(
      `"<div class="axt-pv-head"><a class="axt-pv-title" lang="en" href="https://arxiv.org/abs/1607.06450" target="_blank" rel="noopener noreferrer">Layer normalization of quiet <span class="axt-pv-tail">rooms<svg viewBox="0 0 10 10" aria-hidden="true" class="axt-pv-ne"><path d="M1.6 8.4 8.4 1.6M2.9 1.6h5.5v5.5"></path></svg></span></a><p class="axt-pv-by" lang="en"><span class="axt-pv-au">Ba, Kiros, Hinton</span><span class="axt-pv-rest"> · 2016 · <span class="axt-pv-aid">arXiv:1607.06450</span></span></p></div>"`,
    )
    // (a DOI alone, with a host's reader: the title goes to the DOI's page)
    expect(
      card(cite({ arxiv: null, doi: '10.1038/nature14539', abstract: null }), { address }).el.outerHTML,
    ).toMatchInlineSnapshot(
      `"<div class="axt-pv-card"><div class="axt-pv-head"><a class="axt-pv-title" lang="en" href="https://doi.org/10.1038/nature14539" target="_blank" rel="noopener noreferrer">Layer normalization of quiet <span class="axt-pv-tail">rooms<svg viewBox="0 0 10 10" aria-hidden="true" class="axt-pv-ne"><path d="M1.6 8.4 8.4 1.6M2.9 1.6h5.5v5.5"></path></svg></span></a><p class="axt-pv-by" lang="en"><span class="axt-pv-au">Ba, Kiros, Hinton</span><span class="axt-pv-rest"> · 2016 · <span class="axt-pv-aid">doi:10.1038/nature14539</span></span></p></div></div>"`,
    )
    // (neither id)
    expect(
      card(cite({ arxiv: null, doi: null, abstract: null }), { address }).el.querySelector('.axt-pv-by')?.outerHTML,
    ).toMatchInlineSnapshot(
      `"<p class="axt-pv-by" lang="en"><span class="axt-pv-au">Ba, Kiros, Hinton</span><span class="axt-pv-rest"> · 2016</span></p>"`,
    )
  })
  it('no cite: phase 1’s card, unchanged', () => {
    const c = card(null)
    expect(c.el.querySelector<HTMLElement>('.axt-pv-head')?.hidden).toBe(true)
    expect(c.el.querySelector('.axt-pv-ref')?.textContent).toBe(REF)
    expect(c.el.querySelector('.axt-pv-title, .axt-pv-by')).toBeNull()
    expect(c.described).toBe(c.el.querySelector('.axt-pv-ref'))
  })
})
