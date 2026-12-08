// A host's part for the bar's arXiv link (parts.tsx `Slots.arxivLink`, the reader's design §6.1): a host's own surface in
// place of the kit's tooltip, the link's own attributes kept. With no part given the link is drawn as before
// (paper-title.test.ts pins it); a part that answers nothing for a paper leaves that drawing as it is
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, createElement, useState } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLocale } from '@readarxiv/ui'
import type { LinkSurface, Slots } from '../../src/chrome/parts.tsx'
import { Toolbar } from '../../src/chrome/Toolbar.tsx'
import { stubPopovers } from '../popover-stub.ts'
import { mountElement } from '../render-hook.ts'
import { fakeController } from './fake-controller.ts'
import { withParts } from './parts.ts'

let restore = () => {}
beforeAll(() => setLocale('en'))
beforeEach(() => {
  restore = stubPopovers()
})
afterEach(() => {
  restore()
  document.body.innerHTML = ''
})

const PAPER = { id: '2608.02163', title: 'Large N' }

/** the title's box drawn in the bar for this paper, under these slots */
const titleOf = async (paper: { id: string; title: string }, slots: Slots = {}) => {
  const fake = fakeController({ paper })
  const m = await mountElement(
    withParts(createElement(Toolbar, { controller: fake.controller, contents: false, onContents: () => {} }), {
      slots,
    }),
  )
  const box = () => m.container.querySelector<HTMLElement>('.paper-title')!
  return { ...m, ...fake, box, link: () => box().querySelector<HTMLAnchorElement>('a[data-arxiv]')! }
}

/** an element's markup with React's ids named by their order of appearance (as paper-title.test.ts names them) */
const markup = (el: Element) => {
  const seen = new Map<string, string>()
  return el.outerHTML.replace(/_r_[0-9a-z]+_|«r[0-9a-z]+»|:r[0-9a-z]+:/g, (id) => {
    if (!seen.has(id)) seen.set(id, `<id${seen.size + 1}>`)
    return seen.get(id) as string
  })
}

/** a host's card: a surface of its own (not the kit's hint), which takes no room in the bar while closed */
const card = (paper: { id: string }) => createElement('div', { popover: 'manual', 'data-card': paper.id }, 'card')

describe("a host's part for the bar's arXiv link (parts.tsx Slots.arxivLink)", () => {
  it("a part that answers a surface: its attributes and handlers on the link, its node where the tip was, no kit's tip for the link", async () => {
    const onKeyDown = vi.fn()
    const onFocus = vi.fn()
    const onPointerEnter = vi.fn()
    const { box, link } = await titleOf(PAPER, {
      arxivLink: (paper) => ({
        props: { 'aria-describedby': 'card-of-link', onKeyDown, onFocus, onPointerEnter, style: { color: 'red' } },
        node: card(paper),
      }),
    })
    const a = link()
    expect(a.getAttribute('aria-describedby')).toBe('card-of-link')
    expect(a.style.color).toBe('red')
    await act(async () => {
      a.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
      a.focus()
      a.dispatchEvent(
        new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse', relatedTarget: document.body }),
      )
    })
    expect([onKeyDown.mock.calls.length, onFocus.mock.calls.length, onPointerEnter.mock.calls.length]).toEqual([
      1, 1, 1,
    ])
    // the link, the hidden words of what it does, the host's node: next in the tab order after the link, nothing after it
    const words = a.nextElementSibling!
    expect([words.tagName, words.hasAttribute('hidden')]).toEqual(['SPAN', true])
    expect(words.nextElementSibling?.getAttribute('data-card')).toBe('2608.02163')
    expect(words.nextElementSibling?.nextElementSibling).toBeNull()
    // the title's tooltip stays; the link's is not drawn
    expect([...box().querySelectorAll('.tip')].map((t) => t.previousElementSibling?.tagName)).toEqual(['H1'])
    expect(a.style.getPropertyValue('anchor-name')).toBe('')
  })

  it('a part that answers nothing for the paper leaves the link and its tooltip drawn as with no part', async () => {
    const own = markup((await titleOf(PAPER)).box())
    document.body.innerHTML = ''
    const part = vi.fn(() => null)
    const given = markup((await titleOf(PAPER, { arxivLink: part })).box())
    expect(given).toBe(own)
    expect(part).toHaveBeenCalledWith({ id: '2608.02163', title: 'Large N' })
  })

  it("keeps the link's own: its address, target, rel, id, name, data-arxiv and class, whatever a host gives", async () => {
    const own = await titleOf(PAPER)
    const attributes = (a: HTMLAnchorElement) =>
      ['href', 'target', 'rel', 'id', 'aria-labelledby', 'data-arxiv', 'class'].map((n) => a.getAttribute(n))
    const expected = attributes(own.link()).map((v) => v?.replace(/_r_[0-9a-z]+_/g, '<id>'))
    document.body.innerHTML = ''
    const hostile = {
      href: 'https://example.com/',
      target: '_self',
      rel: 'opener',
      id: 'mine',
      'aria-labelledby': 'mine',
      'data-arxiv': 'no',
      className: 'mine',
    }
    // the type refuses them; a host that passes them anyway does not move them either
    const { link } = await titleOf(PAPER, {
      arxivLink: () => ({ props: hostile as unknown as LinkSurface['props'], node: null }),
    })
    expect(attributes(link()).map((v) => v?.replace(/_r_[0-9a-z]+_/g, '<id>'))).toEqual(expected)
    // @ts-expect-error the address is the package's
    const refused: LinkSurface['props'] = { href: 'https://example.com/' }
    expect(refused).toBeDefined()
  })

  it('lets the part hold state: a part with hooks that answers nothing for one paper and a surface for another', async () => {
    const useCard = (paper: { id: string; title: string }): LinkSurface | null => {
      const [open, setOpen] = useState(false)
      if (paper.id !== '2608.02163') return null
      return { props: { onFocus: () => setOpen(true), 'data-axt-lit': open }, node: open ? card(paper) : null }
    }
    const { box, link, set } = await titleOf({ id: '2601.00001', title: 'Other' }, { arxivLink: useCard })
    expect(box().querySelectorAll('.tip').length).toBe(2)
    await act(async () => set({ paper: PAPER }))
    expect(link().getAttribute('data-axt-lit')).toBe('false')
    await act(async () => link().focus())
    expect(link().getAttribute('data-axt-lit')).toBe('true')
    expect(box().querySelector('[data-card]')).not.toBeNull()
    await act(async () => set({ paper: { id: '2601.00001', title: 'Other' } }))
    expect([box().querySelectorAll('.tip').length, link().hasAttribute('data-axt-lit')]).toEqual([2, false])
  })

  it("gives the tooltip back whole when the part answers nothing again: a tip open as a surface took over is not left open in the hook's state", async () => {
    let answer: (surface: boolean) => void = () => {}
    const part = (): LinkSurface | null => {
      const [surface, setSurface] = useState(false)
      answer = setSurface
      return surface ? { props: {}, node: null } : null
    }
    const { box, link } = await titleOf(PAPER, { arxivLink: part })
    // happy-dom matches no :focus-visible: each focus here is the keyboard's
    const keyboard = (a: HTMLAnchorElement) => {
      const matches = a.matches.bind(a)
      vi.spyOn(a, 'matches').mockImplementation((s: string) => s === ':focus-visible' || matches(s))
    }
    const tip = () => box().querySelector('a[data-arxiv] ~ .tip')
    keyboard(link())
    await act(async () => link().focus())
    expect(tip()?.hasAttribute('data-open')).toBe(true)
    await act(async () => answer(true))
    expect(tip()).toBeNull()
    await act(async () => link().blur())
    await act(async () => answer(false))
    keyboard(link())
    await act(async () => link().focus())
    expect(tip()?.hasAttribute('data-open')).toBe(true)
  })

  it("keeps the id's measuring on the link as drawn: a link drawn anew as a surface takes over, and as it gives the tooltip back, is observed, the one it replaced no longer", async () => {
    const watched = new Set<Element>()
    const Real = globalThis.ResizeObserver
    globalThis.ResizeObserver = class {
      observe(el: Element) {
        watched.add(el)
      }
      unobserve(el: Element) {
        watched.delete(el)
      }
      disconnect() {
        watched.clear()
      }
    } as unknown as typeof ResizeObserver
    try {
      let answer: (surface: boolean) => void = () => {}
      const part = (): LinkSurface | null => {
        const [surface, setSurface] = useState(false)
        answer = setSurface
        return surface ? { props: {}, node: null } : null
      }
      const { link } = await titleOf(PAPER, { arxivLink: part })
      const tipped = link()
      expect(watched.has(tipped)).toBe(true)
      await act(async () => answer(true))
      const hosted = link()
      expect([hosted !== tipped, watched.has(hosted), watched.has(tipped)]).toEqual([true, true, false])
      await act(async () => answer(false))
      expect([link() !== hosted, watched.has(link()), watched.has(hosted)]).toEqual([true, true, false])
    } finally {
      globalThis.ResizeObserver = Real
    }
  })

  it('gives the tooltip back whole after a hover that was pending as a surface took over: its wait ends on nothing, and the next focus shows the tip', async () => {
    let answer: (surface: boolean) => void = () => {}
    const part = (): LinkSurface | null => {
      const [surface, setSurface] = useState(false)
      answer = setSurface
      return surface ? { props: {}, node: null } : null
    }
    const { box, link } = await titleOf(PAPER, { arxivLink: part })
    const tip = () => box().querySelector('a[data-arxiv] ~ .tip')
    // the timers faked after mounting: mountElement settles React on a real timer
    vi.useFakeTimers()
    try {
      // a mouse's hover arms the tip's 500 ms wait; the part answers a surface before it ends, and the wait ends after
      await act(async () => {
        link().dispatchEvent(
          new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse', relatedTarget: document.body }),
        )
      })
      await act(async () => answer(true))
      await act(async () => vi.advanceTimersByTime(600))
      expect(tip()).toBeNull()
      await act(async () => answer(false))
      expect(tip()?.hasAttribute('data-open')).toBe(false)
      const a = link()
      const matches = a.matches.bind(a)
      vi.spyOn(a, 'matches').mockImplementation((s: string) => s === ':focus-visible' || matches(s))
      await act(async () => a.focus())
      expect(tip()?.hasAttribute('data-open')).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("the link lit while a host's surface is open (reader.css)", () => {
  const css = readFileSync(join(import.meta.dirname, '../../src/chrome/reader.css'), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  )
  /** every rule's selectors and declarations, whatever at-rule it sits in */
  const rules = [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: (m[1] as string).split(',').map((s) => s.trim()),
    body: (m[2] as string)
      .split(';')
      .map((d) => d.trim().replace(/\s+/g, ' '))
      .filter(Boolean)
      .sort(),
  }))
  const ruleOf = (selector: string) => rules.filter((r) => r.selectors.includes(selector))

  it("gives the link marked lit the hover's look, from the rules the focus's look is in: one selector list each, nothing declared twice", () => {
    for (const [lit, focus, hover] of [
      ['.arxiv-id[data-axt-lit="true"]', '.arxiv-id:focus-visible', '.arxiv-id:hover'],
      ['.arxiv-id[data-axt-lit="true"] svg', '.arxiv-id:focus-visible svg', '.arxiv-id:hover svg'],
    ] as const) {
      const [rule, ...more] = ruleOf(lit)
      expect(more).toEqual([])
      expect(rule?.selectors).toContain(focus)
      expect(rule?.body).toEqual(ruleOf(hover)[0]?.body)
    }
  })

  it('matches the mark a host sets while its surface is open, and not the mark it leaves while closed', async () => {
    const { link } = await titleOf(PAPER, { arxivLink: () => ({ props: { 'data-axt-lit': true }, node: null }) })
    expect(link().matches('.arxiv-id[data-axt-lit="true"]')).toBe(true)
    document.body.innerHTML = ''
    const closed = await titleOf(PAPER, { arxivLink: () => ({ props: { 'data-axt-lit': false }, node: null }) })
    expect(closed.link().matches('.arxiv-id[data-axt-lit="true"]')).toBe(false)
  })
})
