// A tap draws no keyboard cue (the phone review's finding 11, WebKit after a tap): the preview sheet's go-to button takes its
// ring from the keyboard alone, guarded as the chrome's rings are (data-axt-pointer on <html>, @readarxiv/ui modality.ts)
import { describe, expect, it } from 'vitest'
import { READER_CSS } from '../src/styles.ts'

describe('the reader’s sheet after a tap', () => {
  it('rings the sheet’s go-to on the keyboard’s focus alone', () => {
    const rules = [...READER_CSS.matchAll(/([^{}]*\.axt-sheet-go:focus-visible[^{}]*)\{/g)].map((m) =>
      (m[1] as string).replace(/\/\*[\s\S]*?\*\//g, '').trim(),
    )
    expect(rules.length).toBeGreaterThan(0)
    for (const r of rules) expect(r).toMatch(/^html:not\(\[data-axt-pointer\]\) /)
  })
})
