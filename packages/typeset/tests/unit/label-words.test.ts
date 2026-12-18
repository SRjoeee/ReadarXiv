// The rule set's labels as a reader writes them (data/rules/types.ts): a word for every name of every target, each trimmed,
// spaced with U+0020 alone and in its composed form, and no space a locale file set inside a word to widen a heading. A
// script that writes no space between its words (ScriptRules.spaced false: Chinese, Japanese) holds none in a label; Korean
// writes one between two words and none inside a word, so its labels are stated one by one. Each is held twice: in the data
// files' tables, and in what the package hands a host for a target (rulesFor(tag).labels), the words a page is drawn with.
// The words are written as escapes, as the data files write them.
import { describe, expect, it } from 'vitest'
import { LANGUAGES, SCRIPTS } from '../../src/data/rules/index.ts'
import { rulesFor, scriptOf } from '../../src/rules-for.ts'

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
type Labels = Readonly<Record<string, string>>
const TAGS = Object.keys(LANGUAGES)
/** the targets whose script writes no space between its words, by the rule set's own statement (ScriptRules.spaced) */
const UNSPACED = TAGS.filter((tag) => SCRIPTS[scriptOf(tag)]?.spaced === false)
/** every label of every target that `bad` finds fault with, as `target.name` */
const faulty = (labelsOf: (tag: string) => Labels, bad: (word: string) => boolean, tags: readonly string[] = TAGS) =>
  tags.flatMap((tag) => KEYS.filter((k) => bad(labelsOf(tag)[k] ?? '')).map((k) => `${tag}.${k}`))

describe.each<[string, (tag: string) => Labels]>([
  ['the data files', (tag) => LANGUAGES[tag]?.labels ?? {}],
  ['rulesFor(tag).labels', (tag) => rulesFor(tag).labels ?? {}],
])("the rule set's labels, the words a reader writes, in %s", (_where, labelsOf) => {
  it('names each of the thirteen in every target: no word is empty', () => {
    for (const tag of TAGS) expect(Object.keys(labelsOf(tag)).sort(), tag).toEqual([...KEYS].sort())
    expect(faulty(labelsOf, (w) => !w.trim())).toEqual([])
  })

  it('holds no white space at a word\u2019s start or end and no two spaces in a row', () => {
    expect(faulty(labelsOf, (w) => w !== w.trim() || / {2}/.test(w))).toEqual([])
  })

  it('holds no white space but U+0020: no en quad, no-break or ideographic space', () => {
    expect(faulty(labelsOf, (w) => /[^\S ]/u.test(w))).toEqual([])
  })

  it('holds each word in its composed form and its compatibility form (NFC, NFKC)', () => {
    expect(faulty(labelsOf, (w) => w !== w.normalize('NFC') || w !== w.normalize('NFKC'))).toEqual([])
  })

  it('holds no white space in a word of a script that writes none between its words (ScriptRules.spaced false)', () => {
    // (read from the rule set, so a target added in such a script is held too; Chinese and Japanese are of them today)
    expect(UNSPACED).toEqual(expect.arrayContaining(['zh', 'zh-TW', 'ja']))
    expect(faulty(labelsOf, (w) => /\s/u.test(w), UNSPACED)).toEqual([])
  })

  it("writes zh-TW's words as babel's zh-Hant names them, less the space inside a word, and polyglossia's where babel names none", () => {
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
