import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { trackModality } from '../../src/index.ts'

let stop = () => {}
afterEach(() => {
  stop()
  document.documentElement.removeAttribute('data-axt-pointer')
})

const pointer = () => document.dispatchEvent(new Event('pointerdown', { bubbles: true }))
const key = (k: string) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))
const marked = () => document.documentElement.hasAttribute('data-axt-pointer')

describe('how the reader is being worked, for its focus rings (better-accessibility; the maintainer, 2026-09-26)', () => {
  it("marks the pointer's turn on a press, and the keyboard's on a key that moves or acts", () => {
    stop = trackModality(document)
    pointer()
    expect(marked()).toBe(true)
    for (const k of ['Tab', 'ArrowDown', 'Enter', 'Escape']) {
      pointer()
      key(k)
      expect([k, marked()]).toEqual([k, false])
    }
  })

  it("leaves typing to the pointer's turn: a search typed into after a click keeps its ring off", () => {
    stop = trackModality(document)
    pointer()
    for (const k of ['f', 'r', 'a', 'Backspace', ' ']) key(k)
    expect(marked()).toBe(true)
  })

  it("guards every ring a menu's active row takes, as its search's: a tap draws none (WebKit rang the checked row after one)", () => {
    const css = readFileSync(join(__dirname, '../../src/controls.css'), 'utf8')
    const rings = [...css.matchAll(/([^{}]*\.item\[data-active\][^{}]*)\{[^}]*outline:\s*2px/g)].flatMap((m) =>
      (m[1] as string)
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split(/,(?![^(]*\))/)
        .map((x) => x.trim()),
    )
    expect(rings.length).toBeGreaterThan(1)
    for (const r of rings) expect(r).toMatch(/^html:not\(\[data-axt-pointer\]\) /)
  })

  it('lets go of the page when stopped', () => {
    trackModality(document)()
    pointer()
    expect(marked()).toBe(false)
  })
})
