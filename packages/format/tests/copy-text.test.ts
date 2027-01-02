// What an element prints, for a title to be shown with (copyTextOf; docs/PDF-READER.md §6.3): a forced break a space, else the text
// of its glyphs, else its source's plain text; nothing for one that states neither.
import { describe, expect, it } from 'vitest'
import { copyTextOf, type El } from '../src/index.ts'

const el = (o: Partial<El>): El => ({ kind: 'other', ink: [], ...o })

describe('copyTextOf', () => {
  it('the text of its glyphs, where TeX set any or none', () => {
    expect(copyTextOf(el({ text: '(5)', copy: 'eq:one' }))).toBe('(5)')
    expect(copyTextOf(el({ text: '', copy: 'eq:one' }))).toBe('')
  })
  it('else its source’s plain text, else nothing', () => {
    expect(copyTextOf(el({ copy: 'P ≫ N' }))).toBe('P ≫ N')
    expect(copyTextOf(el({}))).toBe('')
  })
  it('a forced break a space', () => {
    expect(copyTextOf(el({ brk: 1, text: '' }))).toBe(' ')
  })
})
