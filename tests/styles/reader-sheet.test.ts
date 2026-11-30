// The PDF reader's own style sheet (packages/reader/src/chrome/reader.css, which the extension's page sheet,
// src/entrypoints/pdf-reader/reader.css, imports after Tailwind's), held to a rule the interface review of
// 2026-09-26 brought in: a hover's look only where a pointer can hover — on a touch screen :hover latches after a tap
// and reads as a state stuck on (better-accessibility, hit areas)
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type Rule, ruleOf, rules, sheet } from './css-rules'

/** the reader's sheet and the shared sheets it imports: the tokens (the redesign's design, §2.2) and the controls; and the
 *  extension's page sheet over it. A sheet renamed or gone fails here */
const READER = '../../packages/reader/src/chrome/reader.css'
const PAGE = '../../src/entrypoints/pdf-reader/reader.css'
const SHEET = [PAGE, READER, '../../packages/ui/src/tokens.css', '../../packages/ui/src/controls.css']
  .map(p => join(import.meta.dirname, p))
  .map(p => readFileSync(p, 'utf8'))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '')

const all = rules(SHEET)

describe('the reader\'s style sheet (the interface review, 2026-09-26)', () => {
  it('reads its rules: the toolbar button\'s among them', () => {
    expect(all.some(r => r.selector.startsWith('.tbtn'))).toBe(true)
  })

  it('draws a hover only where a pointer hovers: every :hover rule inside @media (hover: hover)', () => {
    const loose = all.filter(r => r.selector.includes(':hover') && !r.within.some(a => /^@media\s*\(hover:\s*hover\)/.test(a)))
    expect(loose.map(r => r.selector)).toEqual([])
  })

  it('rings the focus in the ink, in every theme: the reader\'s chrome has no hue but danger (the maintainer, 2026-09-26)', () => {
    const focus = [...SHEET.matchAll(/--focus:\s*([^;]+);/g)].map(m => m[1]!.trim())
    expect(focus.length).toBeGreaterThan(0)
    expect([...new Set(focus)]).toEqual(['var(--n-10)'])
  })

  it('marks a chosen swatch with the strong line, a step lighter than the focus\'s ink, so that the two read apart', () => {
    expect(all.some(r => r.body.includes('--line-strong:'))).toBe(true)
    const chosen = all.find(r => r.selector.startsWith('.swatch[aria-pressed="true"]'))
    expect(chosen?.body).toMatch(/outline:[^;]*var\(--line-strong\)/)
  })

  it('holds the language list under its search to eight rows and a half, scrolling in its own box; no other menu\'s list capped, the pages\' five and a half (ui.css) out of its sheet (the owner, 2026-11-03)', () => {
    for (const own of [READER, PAGE]) {
      const reader = readFileSync(join(import.meta.dirname, own), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
      expect(reader, own).not.toMatch(/@import[^;]*ui\.css/)
    }
    expect(all.filter(r => /\[role="(listbox|menu)"\]/.test(r.selector) && /max-height/.test(r.body)).map(r => r.selector)).toEqual(['.pop .search ~ [role="listbox"]', '.pop[data-sheet] .search ~ [role="listbox"]'])
    // 30 px rows (controls.css .pop .item): eight whole and the half that says there is more
    expect(ruleOf(all, '.pop .search ~ [role="listbox"]', ['@layer components'])).toEqual({ 'max-height': `${8.5 * 30}px`, overflow: 'auto', 'overscroll-behavior': 'contain', 'scrollbar-width': 'none' })
    // and in its sheet under a finger, its rows 44 px (PDF-READER §6.7): the same eight and a half
    expect(ruleOf(all, '.pop[data-sheet] .search ~ [role="listbox"]', ['@media (pointer: coarse)'])).toEqual({ 'max-height': 'calc(8.5 * 44px)' })
  })

  it('leaves a text field\'s ring, and the active option\'s beside it, to the keyboard: a click shows the caret', () => {
    const pointerOff = all.filter(r => r.selector.includes('[data-axt-pointer]') && /outline:\s*none/.test(r.body))
    expect(pointerOff.some(r => r.selector.includes('input:focus-visible'))).toBe(true)
    const itemRing = all.filter(r => r.selector.includes('.search:focus-visible') && r.selector.includes('.item[data-active]'))
    expect(itemRing.length).toBeGreaterThan(0)
    expect(itemRing.every(r => r.selector.includes(':not([data-axt-pointer])'))).toBe(true)
  })

  it('places a pane\'s scroller in the reader\'s own sheet, as PDF.js\'s viewer requires: a host\'s page sheet adds none (L11\'s gap 4)', () => {
    const own = rules(sheet(READER))
    expect(ruleOf(own, '.pane .viewerContainer', [])).toMatchObject({ position: 'absolute', inset: '0', overflow: 'auto', 'overflow-anchor': 'none' })
  })

  it('sets the capsule\'s words on a whole 17 px line, so that they sit on its middle (the maintainer, 2026-10-04)', () => {
    expect(all.find(r => r.selector === '.capsule .words')?.body).toMatch(/line-height: 17px;/)
  })

  it('closes the bar\'s zones up in a narrow window: 8 px below 400 px, 6 px below 360 px, the trail\'s dividers gone below 500 px with the controls they grouped (the maintainer, 2026-10-04; the phone review, 2026-11-30)', () => {
    const at = (query: string, selector: string) => all.find(r => r.selector === selector && r.within.includes(query))?.body.trim()
    expect(at('@media (width < 400px)', 'header.bar')).toBe('gap: 8px;')
    expect(at('@media (width < 360px)', 'header.bar')).toBe('gap: 6px;')
    const below500 = all.find(r => r.within.includes('@media (width < 500px)') && r.selector.split(',').map(x => x.trim()).includes('[data-zone="trail"] > .divider'))
    expect(below500?.body.trim()).toBe('display: none;')
    // one specificity, so the cascade is the source's order: the base gap, then 400 px, then 360 px, which must win below it
    const order = (query?: string) => all.findIndex(r => r.selector === 'header.bar' && (query ? r.within.includes(query) : r.within.length === 0))
    const [base, below400, below360] = [order(), order('@media (width < 400px)'), order('@media (width < 360px)')]
    expect(base).toBeGreaterThanOrEqual(0)
    expect(base).toBeLessThan(below400)
    expect(below400).toBeLessThan(below360)
  })

  it('rings the capsule that is a stop of its own as the chrome\'s controls are rung (Codex and Devin on #307)', () => {
    const ring = (selector: string) => all.find(r => r.selector.split(',').map(x => x.trim()).includes(selector))?.body.match(/outline:[^;]+/)?.[0]
    expect(ring('.capsule:focus-visible')).toBe(ring('.chrome :focus-visible'))
  })

  it('shows the pointer over a switch\'s row, which a press on its words turns as a press on the switch does (#299 review; the popup\'s .toggle)', () => {
    const row = all.find(r => r.selector.split(',').map(x => x.trim()).includes('.pop label.row'))
    expect(row?.body).toMatch(/cursor:\s*pointer/)
  })

  it('gives a contents entry a target of at least 24 px tall, its link the whole entry: a title line of 18 px and 4 px above and below (§6.3; WCAG 2.5.8)', () => {
    const px = (v: string) => Number.parseFloat(v)
    const link = all.find(r => r.selector === '.toc-list a')?.body ?? ''
    const title = all.find(r => r.selector === '.toc-list .t')?.body ?? ''
    const pad = px(/padding:\s*([\d.]+)px/.exec(link)?.[1] ?? 'NaN')
    const line = px(/line-height:\s*([\d.]+)px/.exec(title)?.[1] ?? 'NaN')
    expect([pad, line]).toEqual([4, 18])
    expect(2 * pad + line).toBeGreaterThanOrEqual(24)
    expect(all.some(r => /\.fold\b/.test(r.selector))).toBe(false)
  })

  it('presses nothing in by a scale under reduced motion: each press that scales has its rule there, as the toolbar\'s and the card\'s (#299, Part 6; §4.2: a motion is a fade or nothing)', () => {
    const own = rules(sheet(READER, PAGE))
    const reduced = (r: Rule) => r.within.some(a => /prefers-reduced-motion:\s*reduce/.test(a))
    const still = (r: Rule) => ['1', 'none'].includes(/(?:^|;)\s*scale:\s*([^;]+)/.exec(r.body)?.[1]?.trim() ?? '')
    const pressed = own.filter(r => !reduced(r) && r.selector.includes(':active') && /(?:^|;)\s*scale:/.test(r.body) && !still(r))
    expect(pressed.length).toBeGreaterThan(0)
    const held = own.filter(r => reduced(r) && still(r)).flatMap(r => r.selector.split(',').map(x => x.trim()))
    expect(pressed.map(r => r.selector).filter(selector => !held.includes(selector))).toEqual([])
  })
})
