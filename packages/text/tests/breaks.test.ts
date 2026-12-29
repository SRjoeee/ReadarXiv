import { describe, expect, it } from 'vitest'
import { wordBreak } from '../src/index.ts'

describe('the hyphen a line ends in', () => {
  const at = (line: string, more: { source?: string; first?: boolean; own?: boolean; never?: boolean } = {}) => {
    const [before = '', after = ''] = line.split('-|')
    return wordBreak({ before, after, first: true, own: false, ...more })
  }

  it('is TeX’s own in a word it breaks, and the word’s where TeX breaks none', () => {
    expect(at('transla-|tion')).toBe('drop')
    // (a capital after it, capitals alone before it, too few letters on a side)
    for (const word of ['Lee-|Thorp', 'SWE-|bench', 'a-|priori', 'hep-|th', 'three-|']) expect(at(word)).toBe('join')
    expect(at('extreme-|mass', { own: true })).toBe('join')
    expect(at('article-|pdf', { first: false })).toBe('join')
    expect(at('verba-|tim', { never: true })).toBe('join')
  })

  it('is what the source says where it writes the word one way elsewhere, and TeX’s rules’ where it writes both', () => {
    expect(at('skill-|augmented', { source: 'a skill-augmented agent' })).toBe('join')
    expect(at('Tensor-|Cast', { source: 'TensorCast is one' })).toBe('drop')
    expect(at('re-|sign', { source: 'to resign or to re-sign' })).toBe('drop')
  })
})
