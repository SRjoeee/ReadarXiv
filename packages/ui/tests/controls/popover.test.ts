import { act, createElement, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Popover, PopoverSheet, reveal, shut, usePopover } from '../../src/index.ts'
import { mountElement } from '../render-hook.ts'
import { isOpen, stubPopovers } from '../popover-stub.ts'

let restore = () => {}
beforeEach(() => {
  restore = stubPopovers()
})
afterEach(() => {
  restore()
  document.body.innerHTML = ''
})

function Harness() {
  const pop = usePopover('menu')
  const [closedCount, setClosed] = useState(0)
  return createElement(
    'div',
    null,
    createElement('button', { type: 'button', ...pop.trigger, 'data-trigger': '' }, 'open'),
    createElement(
      Popover,
      { ...pop.popover, role: 'menu', label: 'Zoom', onClosed: () => setClosed((n) => n + 1) },
      createElement('button', { type: 'button', 'data-inside': '', 'data-autofocus': '' }, 'item'),
    ),
    createElement('output', null, String(closedCount)),
  )
}

/** the focus moving from inside the popover to `to`, as a Tab does: the browser's focusout, with where it goes. The
 *  focus is put there first: the stub's toggle runs at once, where the browser's is queued and finds the focus moved */
const leave = (pop: HTMLElement, to: HTMLElement | null) =>
  act(async () => {
    to?.focus()
    pop.querySelector('[data-inside]')!.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: to }))
  })

describe("the reader's popover (the reader's design, §6.7)", () => {
  it('is a light-dismiss popover its button opens, the button saying whether it is open', async () => {
    const { container } = await mountElement(createElement(Harness))
    const trigger = container.querySelector<HTMLButtonElement>('[data-trigger]')!,
      pop = container.querySelector<HTMLElement>('[popover]')!
    expect([pop.getAttribute('popover'), trigger.getAttribute('popovertarget'), pop.id]).toEqual([
      'auto',
      pop.id,
      pop.id,
    ])
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    await act(async () => {
      pop.showPopover()
    })
    expect([isOpen(pop), trigger.getAttribute('aria-expanded')]).toEqual([true, 'true'])
  })

  it("takes no role for a menu or a list, whose own element has it, and keeps a dialog's with its name (the final review)", async () => {
    const { container } = await mountElement(createElement(Harness))
    expect(container.querySelector('[popover]')!.getAttribute('role')).toBeNull()
    const dialog = await mountElement(
      createElement(Popover, {
        id: 'pop-d',
        anchor: '--pop-d',
        onOpenChange: () => {},
        role: 'dialog',
        label: 'Options',
      }),
    )
    const el = dialog.container.querySelector('[popover]')!
    expect([el.getAttribute('role'), el.getAttribute('aria-label')]).toEqual(['dialog', 'Options'])
  })

  it('draws its contents before it opens, so that it never shows empty, and puts the focus in them when it opens (Task 19)', async () => {
    const { container } = await mountElement(createElement(Harness))
    const pop = container.querySelector<HTMLElement>('[popover]')!
    expect(pop.querySelector('[data-inside]')).not.toBeNull()
    await act(async () => {
      pop.showPopover()
    })
    expect(document.activeElement).toBe(pop.querySelector('[data-inside]'))
  })

  it('closes when the focus leaves it for another control, as a Tab out of a menu does, and leaves the focus there (APG; the interface review)', async () => {
    const { container } = await mountElement(
      createElement(
        'div',
        null,
        createElement(Harness),
        createElement('button', { type: 'button', 'data-next': '' }, 'next'),
      ),
    )
    const pop = container.querySelector<HTMLElement>('[popover]')!,
      next = container.querySelector<HTMLElement>('[data-next]')!
    await act(async () => {
      pop.showPopover()
    })
    await leave(pop, next)
    expect([isOpen(pop), document.activeElement]).toEqual([false, next])
  })

  it('leaves a press on its own button to the button, whose click closes it: closed on the press, the click opened it again (the branch review)', async () => {
    const { container } = await mountElement(createElement(Harness))
    const trigger = container.querySelector<HTMLElement>('[data-trigger]')!,
      pop = container.querySelector<HTMLElement>('[popover]')!
    await act(async () => {
      pop.showPopover()
    })
    // the press lands on the button's icon; the focus goes to the button on mousedown, before the click
    const icon = trigger.appendChild(document.createElement('span'))
    icon.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await leave(pop, trigger)
    expect(isOpen(pop)).toBe(true)
  })

  it('closes when Shift+Tab goes back to its button, no pointer pressing (APG)', async () => {
    const { container } = await mountElement(createElement(Harness))
    const trigger = container.querySelector<HTMLElement>('[data-trigger]')!,
      pop = container.querySelector<HTMLElement>('[popover]')!
    await act(async () => {
      pop.showPopover()
    })
    trigger.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    trigger.dispatchEvent(new Event('pointerup', { bubbles: true }))
    await leave(pop, trigger)
    expect(isOpen(pop)).toBe(false)
  })

  it('keeps a focus already inside it as it opens: the choose-language action puts it in the menu it holds', async () => {
    const dialog = await mountElement(
      createElement(
        Popover,
        { id: 'pop-d', anchor: '--pop-d', onOpenChange: () => {}, role: 'dialog', label: 'Options' },
        createElement('button', { type: 'button', 'data-first': '' }, 'download'),
        createElement('button', { type: 'button', 'data-language': '' }, 'language'),
      ),
    )
    const pop = dialog.container.querySelector<HTMLElement>('[popover]')!
    const language = pop.querySelector<HTMLElement>('[data-language]')!
    language.focus()
    await act(async () => {
      pop.showPopover()
    })
    expect(document.activeElement).toBe(language)
  })

  it('stays open when the focus goes nowhere, a press on its own words (the interface review)', async () => {
    const { container } = await mountElement(createElement(Harness))
    const pop = container.querySelector<HTMLElement>('[popover]')!
    await act(async () => {
      pop.showPopover()
    })
    await leave(pop, null)
    expect(isOpen(pop)).toBe(true)
  })

  it("puts the focus on a dialog's first control that shows when it opens, a dialog having no autofocus of its own (APG; the interface review)", async () => {
    const dialog = await mountElement(
      createElement(
        Popover,
        { id: 'pop-d', anchor: '--pop-d', onOpenChange: () => {}, role: 'dialog', label: 'Options' },
        createElement('div', { hidden: true }, createElement('button', { type: 'button' }, 'hidden')),
        createElement('button', { type: 'button', 'data-first': '' }, 'first'),
      ),
    )
    const pop = dialog.container.querySelector<HTMLElement>('[popover]')!
    await act(async () => {
      pop.showPopover()
    })
    expect(document.activeElement).toBe(pop.querySelector('[data-first]'))
  })

  it('takes its own first control, not one inside a popover it holds (the reading options hold the language menu)', async () => {
    const dialog = await mountElement(
      createElement(
        Popover,
        { id: 'pop-d', anchor: '--pop-d', onOpenChange: () => {}, role: 'dialog', label: 'Options' },
        createElement('button', { type: 'button', 'data-first': '' }, 'language'),
        createElement('div', { popover: 'auto' }, createElement('input', { 'data-autofocus': '' })),
      ),
    )
    const pop = dialog.container.querySelector<HTMLElement>('[popover]')!
    await act(async () => {
      pop.showPopover()
    })
    expect(document.activeElement).toBe(pop.querySelector('[data-first]'))
  })

  it('gives the focus back to its button when it closes with the focus inside', async () => {
    const { container } = await mountElement(createElement(Harness))
    const trigger = container.querySelector<HTMLButtonElement>('[data-trigger]')!,
      pop = container.querySelector<HTMLElement>('[popover]')!
    await act(async () => {
      pop.showPopover()
    })
    container.querySelector<HTMLButtonElement>('[data-inside]')!.focus()
    await act(async () => {
      pop.hidePopover()
    })
    expect(document.activeElement).toBe(trigger)
    expect(container.querySelector('output')!.textContent).toBe('1')
  })
})

describe("under a finger, where its host has a sheet: the one sheet at the thumb (the reader's design, §6.7)", () => {
  /** the primary pointer as `coarse` says; a host's sheet (its class and the element it is put in) */
  const finger = (coarse: boolean) =>
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: coarse && q === '(pointer: coarse)',
      media: q,
      addEventListener() {},
      removeEventListener() {},
    }))
  /** each row's roots, unmounted after it: a sheet's listeners are its document's, and the rows' menus share their ids */
  const roots: { unmount(): Promise<void> }[] = []
  afterEach(async () => {
    for (const r of roots.splice(0)) await r.unmount()
    vi.unstubAllGlobals()
  })

  function Menu({ name, label }: { name: string; label: string }): ReturnType<typeof createElement> {
    const pop = usePopover('menu', name)
    return createElement(
      'span',
      null,
      createElement('button', { type: 'button', ...pop.trigger, 'data-trigger': name }, label),
      createElement(
        Popover,
        { ...pop.popover, role: 'menu', label },
        createElement('button', { type: 'button', 'data-inside': name, 'data-autofocus': '' }, 'item'),
        // (a menu inside it, as the reading options hold the language list)
        name === 'outer' ? createElement(Menu, { name: 'inner', label: 'Inner' }) : null,
      ),
    )
  }
  const withSheet = (container: HTMLElement) =>
    createElement(
      PopoverSheet.Provider,
      { value: { className: 'axt-sheet', container } },
      createElement(Menu, { name: 'outer', label: 'Outer' }),
    )
  const mountSheet = async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const m = await mountElement(withSheet(host))
    roots.push(m)
    return { ...m, host }
  }
  const tap = (el: Element) =>
    act(async () => {
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    })

  it("is a native dialog put in the host's element, named, wearing its sheet's class over the menus' own; its button opens it modally", async () => {
    finger(true)
    const { container, host } = await mountSheet()
    const trigger = container.querySelector<HTMLButtonElement>('[data-trigger="outer"]')!
    const sheet = host.querySelector<HTMLDialogElement>('dialog#pop-outer')!
    expect(container.querySelector('[popover]')).toBeNull()
    expect([
      sheet.className.split(' ').slice(0, 3),
      sheet.getAttribute('aria-label'),
      sheet.hasAttribute('closedby'),
    ]).toEqual([['pop', 'axt-sheet', 'chrome'], 'Outer', false])
    const modal = vi.spyOn(sheet, 'showModal')
    await tap(trigger)
    expect([modal.mock.calls.length, sheet.open, trigger.getAttribute('aria-expanded')]).toEqual([1, true, 'true'])
    expect(document.activeElement).toBe(sheet.querySelector('[data-inside="outer"]'))
  })

  it("closes by a click on its backdrop, which it takes itself: the click is the dialog's, outside its box (the harness shows it reaches nothing under it)", async () => {
    finger(true)
    const { container, host } = await mountSheet()
    await tap(container.querySelector('[data-trigger="outer"]')!)
    const sheet = host.querySelector<HTMLDialogElement>('#pop-outer')!
    sheet.getBoundingClientRect = () => new DOMRect(0, 400, 393, 259)
    // (inside its box, on its padding: it stays)
    await act(async () => {
      sheet.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 20, clientY: 410 }))
    })
    expect(sheet.open).toBe(true)
    await act(async () => {
      sheet.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 200, clientY: 100 }))
    })
    expect(sheet.open).toBe(false)
  })

  it("takes the focus itself when a pointer opens it (the kit's modality mark), so that no control of it is ringed or tipped for a tap; a key's opening puts it on its control", async () => {
    finger(true)
    const { container, host } = await mountSheet()
    const trigger = container.querySelector<HTMLButtonElement>('[data-trigger="outer"]')!
    const sheet = host.querySelector<HTMLDialogElement>('#pop-outer')!
    document.documentElement.setAttribute('data-axt-pointer', '')
    try {
      await tap(trigger)
      expect([document.activeElement === sheet, sheet.tabIndex]).toEqual([true, -1])
    } finally {
      document.documentElement.removeAttribute('data-axt-pointer')
    }
    await act(async () => shut('pop-outer'))
    await tap(trigger)
    expect(document.activeElement).toBe(sheet.querySelector('[data-inside="outer"]'))
  })

  it("closes by the kit's `shut` as a popover does, the focus back on its button", async () => {
    finger(true)
    const { container, host } = await mountSheet()
    const trigger = container.querySelector<HTMLButtonElement>('[data-trigger="outer"]')!
    await tap(trigger)
    await act(async () => shut('pop-outer'))
    expect([host.querySelector<HTMLDialogElement>('#pop-outer')!.open, trigger.getAttribute('aria-expanded')]).toEqual([
      false,
      'false',
    ])
    expect(document.activeElement).toBe(trigger)
  })

  it("is one sheet at a time: a menu opened from inside it replaces it, and closing that one gives the focus to the first one's button", async () => {
    finger(true)
    const { container, host } = await mountSheet()
    await tap(container.querySelector('[data-trigger="outer"]')!)
    await tap(host.querySelector('[data-trigger="inner"]')!)
    const open = [...host.querySelectorAll('dialog')].filter((d) => d.open).map((d) => d.id)
    expect(open).toEqual(['pop-inner'])
    await act(async () => shut('pop-inner'))
    expect(document.activeElement).toBe(container.querySelector('[data-trigger="outer"]'))
  })

  it("opens by the kit's `reveal` as its button opens it (the capsule's choose-language action), and a popover by it as before", async () => {
    finger(true)
    const { host } = await mountSheet()
    await act(async () => reveal('pop-outer'))
    expect(host.querySelector<HTMLDialogElement>('#pop-outer')!.open).toBe(true)
  })

  it("is today's popover on a fine pointer, and wherever its host has no sheet, a finger's or not", async () => {
    for (const [coarse, sheet] of [
      [false, true],
      [true, false],
    ] as const) {
      finger(coarse)
      const host = document.createElement('div')
      document.body.append(host)
      const { container } = await mountElement(
        sheet ? withSheet(host) : createElement(Menu, { name: 'outer', label: 'Outer' }),
      )
      expect([
        document.querySelectorAll('dialog').length,
        container.querySelector('[popover]')?.getAttribute('popover'),
      ]).toEqual([0, 'auto'])
      document.body.innerHTML = ''
    }
  })
})
