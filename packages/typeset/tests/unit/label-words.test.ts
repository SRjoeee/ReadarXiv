// The rule set's labels as a reader writes them (data/rules/types.ts): a word for every name of every target, and no space a
// locale file set inside a word to widen a heading. Chinese and Japanese write no space between their characters, so a label
// of theirs holds none; Korean writes one between two words and none inside a word, so its labels are stated one by one.
// The words are written as escapes, as the data files write them.
import { describe, expect, it } from 'vitest'
import { LANGUAGES } from '../../src/data/rules/index.ts'

const KEYS = [
  'figure',
  'table',
  'abstract',
  'ref',
  'bib',
  'contents',
  'listfigure',
  'listtable',
  'appendix',
  'index',
  'proof',
  'preface',
  'glossary',
]
const labelsOf = (tag: string) => LANGUAGES[tag]?.labels ?? {}

describe("the rule set's labels, the words a reader writes", () => {
  it('names each of the thirteen in every target: no word is empty', () => {
    const empty: string[] = []
    for (const [tag, l] of Object.entries(LANGUAGES)) {
      expect(Object.keys(l.labels ?? {}).sort(), tag).toEqual([...KEYS].sort())
      for (const k of KEYS) if (!labelsOf(tag)[k]?.trim()) empty.push(`${tag}.${k}`)
    }
    expect(empty).toEqual([])
  })

  it('holds no white space in a word of Chinese or Japanese, which write none between their characters', () => {
    const spaced: string[] = []
    for (const tag of ['zh', 'zh-TW', 'ja'])
      for (const k of KEYS) if (/\s/u.test(labelsOf(tag)[k] ?? '')) spaced.push(`${tag}.${k}`)
    expect(spaced).toEqual([])
  })

  it("writes zh-TW's words as babel's zh-Hant names them, less the ties, and polyglossia's where babel names none", () => {
    expect(labelsOf('zh-TW')).toEqual({
      figure: '\u5716',
      table: '\u8868',
      abstract: '\u6458\u8981',
      ref: '\u53c3\u8003\u8cc7\u6599',
      bib: '\u6587\u737b',
      contents: '\u76ee\u9304',
      listfigure: '\u5716\u76ee\u9304',
      listtable: '\u8868\u76ee\u9304',
      appendix: '\u9644\u9304',
      index: '\u7d22\u5f15',
      // (polyglossia's \captions@chinese@traditional: babel's zh-Hant names none of the three)
      proof: '\u8b49\u660e',
      preface: '\u524d\u8a00',
      glossary: '\u8a5e\u5f59\u8868',
    })
  })

  it("writes zh's preface and glossary, which babel's zh-Hans leaves empty, as polyglossia's", () => {
    expect(labelsOf('zh').preface).toBe('\u524d\u8a00')
    expect(labelsOf('zh').glossary).toBe('\u8bcd\u6c47\u8868')
  })

  it("keeps Korean's space between two words and sets none inside a word", () => {
    const ko = labelsOf('ko')
    // (one word each: babel's file spaces their two syllables apart)
    expect(ko.abstract).toBe('\uc694\uc57d')
    expect(ko.contents).toBe('\ucc28\ub840')
    // (two words each, the space Korean writes between them)
    expect(ko.ref).toBe('\ucc38\uace0 \ubb38\ud5cc')
    expect(ko.bib).toBe('\ucc38\uace0 \ubb38\ud5cc')
    expect(ko.listfigure).toBe('\uadf8\ub9bc \ucc28\ub840')
    expect(ko.listtable).toBe('\ud45c \ucc28\ub840')
    // (and no other word of Korean's holds a space)
    for (const k of KEYS.filter((k) => !['ref', 'bib', 'listfigure', 'listtable'].includes(k)))
      expect(ko[k], k).not.toMatch(/\s/u)
  })
})
