// The bar's title and its arXiv link (the reader's design, §6.1) as a host that gives no part for the link draws them: the
// extension, and any host on a paper it has no surface for. Their DOM is pinned here whole, ids aside (React makes them),
// so that nothing a host can add to the link reaches a host that adds nothing
import { act, createElement } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLocale } from '@readarxiv/ui'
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

/** the title's box drawn in the bar for this paper, under these parts' slots */
const titleOf = async (paper: { id: string; title: string }, slots = {}) => {
  const fake = fakeController({ paper })
  const m = await mountElement(
    withParts(createElement(Toolbar, { controller: fake.controller, contents: false, onContents: () => {} }), {
      slots,
    }),
  )
  return { ...m, ...fake, box: m.container.querySelector<HTMLElement>('.paper-title')! }
}

/** an element's markup with each id React made (`useId`'s, whole or inside an id, a reference or a tip's anchor name)
 *  named by its order of appearance, so that the markup is compared and not React's counter */
const markup = (el: Element) => {
  const seen = new Map<string, string>()
  return el.outerHTML.replace(/_r_[0-9a-z]+_|«r[0-9a-z]+»|:r[0-9a-z]+:/g, (id) => {
    if (!seen.has(id)) seen.set(id, `<id${seen.size + 1}>`)
    return seen.get(id) as string
  })
}

describe("the bar's arXiv link with no host's part (the reader's design, §6.1)", () => {
  it("is drawn as before: the link, what it does, and the kit's tooltip after them, nothing else", async () => {
    const { box } = await titleOf({ id: '2608.02163', title: 'Large N' })
    expect(markup(box)).toMatchInlineSnapshot(
      `"<div class="paper-title flex min-w-0 items-baseline gap-2 ps-1.5"><h1 data-title="true" lang="en" class="m-0 min-w-0 truncate text-[13px] font-semibold" style="anchor-name: --tip-<id1>;">Large N</h1><div popover="hint" aria-hidden="true" class="tip" data-side="bottom" style="position-anchor: --tip-<id1>;"><span>Large N</span></div><a id="<id2>-id" data-arxiv="true" href="https://arxiv.org/abs/2608.02163" target="_blank" rel="noopener noreferrer" class="arxiv-id" aria-labelledby="<id2>-id <id2>-does" style="anchor-name: --tip-<id3>;">arXiv:2608.02163<svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h10v10"></path><path d="M7 17 17 7"></path></svg></a><span id="<id2>-does" hidden="">Open the abstract on arXiv</span><div popover="hint" aria-hidden="true" class="tip" data-side="bottom" style="position-anchor: --tip-<id3>;"><span>Large N</span><kbd>Open the abstract on arXiv</kbd></div></div>"`,
    )
  })

  it('with no title known: the heading said and not drawn, the link and its tooltip as before', async () => {
    const { box } = await titleOf({ id: '2608.02163', title: '' })
    expect(markup(box)).toMatchInlineSnapshot(
      `"<div class="paper-title flex min-w-0 items-baseline gap-2 ps-1.5"><h1 class="sr-only">Read arXiv</h1><a id="<id1>-id" data-arxiv="true" href="https://arxiv.org/abs/2608.02163" target="_blank" rel="noopener noreferrer" class="arxiv-id" aria-labelledby="<id1>-id <id1>-does" style="anchor-name: --tip-<id2>;">arXiv:2608.02163<svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h10v10"></path><path d="M7 17 17 7"></path></svg></a><span id="<id1>-does" hidden="">Open the abstract on arXiv</span><div popover="hint" aria-hidden="true" class="tip" data-side="bottom" style="position-anchor: --tip-<id2>;"><span>Open the abstract on arXiv</span></div></div>"`,
    )
  })

  it("opens the kit's tooltip on the keyboard's focus, as before", async () => {
    const { box } = await titleOf({ id: '2608.02163', title: 'Large N' })
    const link = box.querySelector<HTMLElement>('a[data-arxiv]')!
    const tip = box.querySelector('a[data-arxiv] ~ .tip')!
    // happy-dom matches no :focus-visible: the focus is the keyboard's here
    const matches = link.matches.bind(link)
    vi.spyOn(link, 'matches').mockImplementation((s: string) => s === ':focus-visible' || matches(s))
    await act(async () => link.focus())
    expect(tip.hasAttribute('data-open')).toBe(true)
  })
})
