// The glance's page read (glance/read.ts), its names: a heading that is one of babel's names and stands alone on its line is
// no unit (a translator given the one word "Abstract" answers with any sense of it) but a name of the part, which the
// typesetter sets in the target's own word, as the final page does. Pages stated as PDF.js gives their text: each item its
// string, its place and size, its face.
import { type Placed, unitId } from '@readarxiv/format'
import type { PDFPageProxy } from 'pdfjs-dist'
import { describe, expect, it } from 'vitest'
import { blocksOfPage, partOf } from '../src/glance/read.ts'

type Item = [s: string, x: number, base: number, size: number, face?: string]
/** a page of these items, each as wide as its letters at half its size a letter */
const page = (items: Item[], n: number) =>
  ({
    pageNumber: n,
    getTextContent: async () => ({
      items: items.map(([str, x, base, size, face = 'CMR10']) => ({
        str,
        transform: [size, 0, 0, size, x, base],
        width: str.length * size * 0.5,
        fontName: face,
      })),
    }),
    commonObjs: { has: () => true, get: (name: string) => ({ name }) },
  }) as unknown as PDFPageProxy
/** a paragraph of five lines under `top`, each `text` */
const para = (text: string, top: number): Item[] =>
  Array.from({ length: 5 }, (_, i): Item => [text, 72, top - 12 * i, 10])
const PROSE = 'We study the problem of reading a paper in a language that is not its own, and'
const TITLE: Item = ['Reading a Paper in a Language of One’s Own', 110, 700, 17, 'CMBX12']
/** the blocks of a page and its part's members: the first page's under its title (the title's aside), or a later page's */
async function read(items: Item[], n = 1) {
  const { blocks, lines } = await blocksOfPage(page(n === 1 ? [TITLE, ...items] : items, n))
  const members = partOf(n, blocks, lines).flows.map((f) => f[0] as Placed)
  return n === 1 ? { blocks: blocks.slice(1), members: members.slice(1) } : { blocks, members }
}
const isName = (b: object) => 'name' in b

describe('a heading that is a name, alone on its line', () => {
  it('is a name of the part and no unit: nothing of it is asked, and the typesetter is given its key, its place and its column’s room', async () => {
    const { blocks, members } = await read([['Abstract', 240, 600, 12, 'CMBX12'], ...para(PROSE, 580)])
    expect(blocks.map((b) => ('name' in b ? b.name : b.unit.kind))).toEqual(['abstract', 'para'])
    const [name, text] = members as [Placed, Placed]
    expect(name).toMatchObject({
      kind: 'name',
      text: { name: 'abstract' },
      plain: 'Abstract',
      style: { bold: 1, size: 12 },
    })
    // (one line, the heading's own; its column the paragraph's under it, where a longer word of another language has room)
    expect(name.lines).toHaveLength(1)
    expect([name.lines[0]?.[2], name.lines[0]?.[3]]).toEqual([240, 288])
    expect([name.lines[0]?.[7], name.lines[0]?.[8]]).toEqual([text.lines[0]?.[2], text.lines[0]?.[3]])
    expect(name.room.side).toEqual([text.lines[0]?.[2], text.lines[0]?.[3]])
    expect(typeof text.text).toBe('string')
  })

  it('is told whatever its case, a stop or a colon after it aside; in capitals where the page’s is', async () => {
    for (const [said, key, caps] of [
      ['ABSTRACT', 'abstract', true],
      ['Abstract.', 'abstract', false],
      ['References', 'ref', false],
      ['REFERENCES', 'ref', true],
      ['Bibliography', 'bib', false],
      ['Contents', 'contents', false],
      ['List of Figures', 'listfigure', false],
      ['Appendix', 'appendix', false],
    ] as const) {
      const { members } = await read([[said, 72, 600, 12, 'CMBX12'], ...para(PROSE, 580)], 2)
      expect(members[0], said).toMatchObject({ kind: 'name', text: { name: key } })
      expect(((members[0] as Placed).text as { caps?: number }).caps, said).toBe(caps ? 1 : undefined)
    }
  })

  it('is not told of a heading with its number, a name that leads its paragraph, a paragraph that begins with one, nor of the names a class sets as labels', async () => {
    for (const [said, face] of [
      ['1 Introduction', 'CMBX12'],
      ['7 References', 'CMBX12'],
      ['Appendix A', 'CMBX12'],
      ['Abstract—We study the problem of reading a paper in a language', 'CMBX10'],
      ['Abstract interpretation of programs is the subject of this paper, and', 'CMR10'],
    ] as const) {
      const { blocks } = await read([[said, 72, 600, 12, face], ...para(PROSE, 580)], 2)
      expect(isName(blocks[0] as object), said).toBe(false)
      expect((blocks[0] as { unit: { kind: string } }).unit.kind, said).toBe('heading')
    }
    // (a figure's word, a table's, a proof's lead: the original's, as before: under 12 letters and no heading; in bold too)
    for (const said of ['Figure', 'Table', 'Proof', 'Proof.']) {
      const { blocks } = await read([[said, 72, 600, 10, 'CMBX10'], ...para(PROSE, 560)], 2)
      expect(blocks.some(isName), said).toBe(false)
    }
  })

  it('is not told of a name over two lines, nor of body text that is a name’s word', async () => {
    const { blocks } = await read(
      [
        ['List of', 72, 600, 12, 'CMBX12'],
        ['Figures', 72, 586, 12, 'CMBX12'],
        ...para(PROSE, 560),
        ['Contents', 72, 480, 10],
        ...para(PROSE, 450),
      ],
      2,
    )
    expect(blocks.some(isName)).toBe(false)
  })
})

/** the block of `item`, set alone between two paragraphs of body text (size 10) on a later page: `heading` or `para` where
 *  it is a unit, `name:<key>` where it is a name, undefined where the read leaves it the original's */
async function alone(item: Item) {
  const { blocks } = await read([...para(PROSE, 700), item, ...para(PROSE, 560)], 2)
  const b = blocks.find((x) => x.lines[0]?.base === item[2])
  return b && ('name' in b ? `name:${b.name}` : b.unit.kind)
}

// What a heading is (read.ts headingOf): one by its word, one by its number, one by its size, one by its weight. The last
// alone asks for a size too, no smaller than 95 % of the body's: a bold line set smaller is a figure's label or a table's,
// never the paper's heading. The bound is read off the third sample's 57 pages: of the 220 blocks that were headings by
// their weight alone, 171 are set under 0.95 of their page's body (the highest at 0.906) and none of them is a heading of
// the final page; 49 stand between 0.98 and 1.02 (the final page's own bold headings at 0.992); none in between, so any
// bound from 0.95 to 0.98 reads those pages alike, and 1.0 would lose four true headings. The cases below stand on both
// sides of that gap, and at the bound itself. Known, and kept: a paper's own bold heading set under the bound with no
// number and no word of the list (9 pt "Ablation" over a 10 pt body) is left the original's by the glance, and is
// translated when its final page comes.
describe('a heading by its weight alone', () => {
  it('is one where it is set no smaller than the body: under 12 letters a unit still, and a heading by its kind', async () => {
    expect(await alone(['Setup', 72, 620, 9.92, 'CMBX10'])).toBe('heading')
    expect(await alone(['Setup', 72, 620, 10, 'CMBX10'])).toBe('heading')
    expect(await alone(['Evaluation Protocol', 72, 620, 9.92, 'CMBX10'])).toBe('heading')
  })

  it('is one at 95 % of the body’s size and a hair over it, none a hair under: the bound itself', async () => {
    expect(await alone(['Setup', 72, 620, 9.5, 'CMBX10'])).toBe('heading')
    expect(await alone(['Setup', 72, 620, 9.51, 'CMBX10'])).toBe('heading')
    expect(await alone(['Setup', 72, 620, 9.49, 'CMBX10'])).toBeUndefined()
    // (known, and kept: a paper's own bold heading at 9 pt over a 10 pt body, no number and no word of the list, is left
    // the original's until its final page; with its number, or a word of the list, it is a heading at that size too)
    expect(await alone(['Ablation', 72, 620, 9, 'CMBX10'])).toBeUndefined()
    expect(await alone(['3 Ablation', 72, 620, 9, 'CMBX10'])).toBe('heading')
    expect(await alone(['Conclusion', 72, 620, 9, 'CMBX10'])).toBe('heading')
  })

  it('asks for more than 60 % of its letters in bold, the bound itself not enough; and none of a line a tenth over the body’s size, the bound itself: a heading by its size in any weight', async () => {
    // (three letters of five in bold: 60 %, no heading, and under 12 letters no unit)
    const half: Item[] = [
      ['Set', 72, 620, 10, 'CMBX10'],
      ['up', 87, 620, 10, 'CMR10'],
    ]
    const { blocks } = await read([...para(PROSE, 700), ...half, ...para(PROSE, 560)], 2)
    expect(blocks.find((x) => x.lines[0]?.base === 620)).toBeUndefined()
    expect(await alone(['Approach', 72, 620, 11, 'CMR10'])).toBe('heading')
    expect(await alone(['Approach', 72, 620, 10.9, 'CMR10'])).toBeUndefined()
    // (a number makes a heading only before a capital letter: this one, in bold under the bound, stays the original's)
    expect(await alone(['3 ablation', 72, 620, 9, 'CMBX10'])).toBeUndefined()
  })

  it('is none where it is set smaller than the body: a figure’s bold label under 12 letters stays the original’s, a longer one is a paragraph', async () => {
    expect(await alone(['Decoder', 300, 620, 6, 'CMBX10'])).toBeUndefined()
    // (the largest of the 171: 0.906 of the body)
    expect(await alone(['Decoder', 300, 620, 9.06, 'CMBX10'])).toBeUndefined()
    expect(await alone(['Sparse student groups', 300, 620, 6, 'CMBX10'])).toBe('para')
    // (the same words in the body's face and size were never a heading: the original's)
    expect(await alone(['Decoder', 300, 620, 10, 'CMR10'])).toBeUndefined()
  })

  it('leaves a heading by its size, by its word or by its number what it was, whatever its weight and however small', async () => {
    // (by its size, a tenth over the body: no weight asked)
    expect(await alone(['Approach', 72, 620, 11.2, 'CMR10'])).toBe('heading')
    for (const face of ['CMR10', 'CMBX10']) {
      expect(await alone(['Introduction', 72, 620, 6, face]), face).toBe('heading')
      expect(await alone(['Related Work', 72, 620, 6, face]), face).toBe('heading')
      expect(await alone(['2.1 Setup', 72, 620, 6, face]), face).toBe('heading')
      expect(await alone(['IV. Results', 72, 620, 6, face]), face).toBe('heading')
    }
  })

  it('leaves a name that is a heading by its word a name at any size; a name known by its weight alone follows the weight’s rule', async () => {
    for (const face of ['CMR10', 'CMBX10']) {
      expect(await alone(['Abstract', 72, 620, 6, face]), face).toBe('name:abstract')
      expect(await alone(['References', 72, 620, 6, face]), face).toBe('name:ref')
      expect(await alone(['Appendix', 72, 620, 6, face]), face).toBe('name:appendix')
    }
    // ("Contents" is no heading by its word: in bold at the body's size it is the part's name, smaller it is a figure's word)
    expect(await alone(['Contents', 72, 620, 9.92, 'CMBX10'])).toBe('name:contents')
    expect(await alone(['Contents', 300, 620, 6, 'CMBX10'])).toBeUndefined()
  })
})

// What a block's unit is (read.ts blocksOfPage): its words in the page's order, each formula an element where it stands,
// with the ink the glance cuts from the page for it. The unit's id is of its kind and content, which is what the host is
// asked for and what an answer is kept by.
describe('a block’s unit', () => {
  /** the unit of the paragraph that begins with `first` (its items), on a later page */
  async function unitOf(first: Item[], rest = para(PROSE, 588).slice(0, 2)) {
    const { blocks } = await read([...para(PROSE, 700), ...first, ...rest], 2)
    const b = blocks.find((x) => x.lines[0]?.base === first[0]?.[2])
    return b && 'unit' in b ? b : undefined
  }
  const text = (s: string) => ({ t: 'text', s })

  it('holds a formula as an element where it stands in the words, its source the formula’s own characters, and its ink the box of its runs on the line (from under the baseline to the body’s top, the line’s baseline with it)', async () => {
    const b = await unitOf([
      ['We take the value ', 72, 600, 10],
      ['x', 162, 600, 10, 'CMMI10'],
      [' as given, and write no more of it here.', 167, 600, 10],
    ])
    expect(b?.unit.kind).toBe('para')
    expect(b?.unit.content).toEqual([
      text('We take the value '),
      { t: 'el', id: '1', kind: 'math', src: 'x' },
      text(` as given, and write no more of it here. ${PROSE} ${PROSE}`),
    ])
    expect(b?.els).toEqual([['1', { kind: 'other', ink: [[2, 162, 597.6, 167, 607.6, 600]], copy: 'x' }]])
  })

  it('holds two formulas with a mark of punctuation between them as one element, and a script set smaller than its line as a formula of its own', async () => {
    const joined = await unitOf([
      ['We take the values ', 72, 600, 10],
      ['x', 167, 600, 10, 'CMMI10'],
      [', ', 172, 600, 10],
      ['y', 182, 600, 10, 'CMMI10'],
      [' as they are given to us here.', 187, 600, 10],
    ])
    expect(joined?.unit.content.filter((c) => c.t === 'el')).toEqual([{ t: 'el', id: '1', kind: 'math', src: 'x, y' }])
    expect(joined?.els[0]?.[1].ink).toEqual([[2, 167, 597.6, 187, 607.6, 600]])
    // (a figure set at seven tenths of the line's size, in the text's own face: a script, cut from the page as it is)
    const script = await unitOf([
      ['The second of the two values, written ', 72, 600, 10],
      ['2', 262, 597, 7],
      [' under it, is the smaller.', 266, 600, 10],
    ])
    expect(script?.unit.content.filter((c) => c.t === 'el')).toEqual([{ t: 'el', id: '1', kind: 'math', src: '2' }])
  })

  // A formula read in part (its sign, its bracket or its letter set in the text's own face and left among the words) would be
  // translated in halves: the block stays the original's. Each case is the smallest line that shows it.
  describe('with a formula read in part', () => {
    const [MATH, ROMAN] = ['CMMI10', 'CMR10']
    /** the block of a line of these pieces, each set where the one before it ends: a string in the text's face, or a piece
     *  with its face, its size and how far it stands over the line, or how far it is moved back over the piece before it */
    type Piece = string | [s: string, face: string, size?: number, up?: number, back?: number]
    const blockOf = (...pieces: Piece[]) => {
      let x = 72
      return unitOf(
        pieces.map((p): Item => {
          const [s, face, size = 10, up = 0, back = 0] = typeof p === 'string' ? ([p, ROMAN] as const) : p
          const item: Item = [s, x - back, 600 + up, size, face]
          x += s.length * size * 0.5 - back
          return item
        }),
      )
    }
    const formulas = (b: Awaited<ReturnType<typeof blockOf>>) =>
      b?.unit.content.flatMap((c) => (c.t === 'el' && 'src' in c ? [c.src] : []))

    it('stays the original’s where the formula ends or begins with a sign between two parts', async () => {
      expect(await blockOf('We take the value ', ['x =', MATH], ' one half of what was given.')).toBeUndefined()
      expect(await blockOf('We take the value of it ', ['= y', MATH], ' and write no more of it.')).toBeUndefined()
      // (a sign that may open a formula cuts none: a minus before a letter)
      expect(formulas(await blockOf('We take the value ', ['−x', MATH], ' and write no more of it.'))).toEqual(['−x'])
    })

    it('stays the original’s where one side of the formula touches a bracket alone; a pair about it is the text’s', async () => {
      expect(await blockOf('We take the function ', ['f', MATH], '(the one above) and write no more.')).toBeUndefined()
      expect(await blockOf('We take the case (as', ['x', MATH], ') and write no more of it here.')).toBeUndefined()
      expect(await blockOf('We take the case (', ['i', MATH], ') and write no more of it here.')).toBeDefined()
    })

    it('stays the original’s where a sign of mathematics is left among the words', async () => {
      expect(await blockOf('We take the value 2 ∈ the set as it is given to us.')).toBeUndefined()
      // (a keyboard's sign only beside a formula: a program's text has them too)
      expect(await blockOf('We take the option --size=large as it is given to us.')).toBeDefined()
      expect(await blockOf('We take ', ['x', MATH], ' and the size = large of it, as given to us.')).toBeUndefined()
    })

    it('stays the original’s where two runs are printed one over the other, but for an accent on its letter', async () => {
      expect(
        await blockOf('We take the value 721', ['C', ROMAN, 10, 0, 5], ' as it is given to us here.'),
      ).toBeUndefined()
      expect(
        await blockOf('We take the paper of Mu', ['˜', ROMAN], ['noz', ROMAN, 10, 0, 5], ' as it is given.'),
      ).toBeDefined()
    })

    it('stays the original’s where another line stands in one of its own, a fraction’s level; not beside a line on its baseline, a figure’s axis', async () => {
      const words: Item = ['We take the ratio of the two values as it is given', 72, 300, 10]
      const beside = async (item: Item) => {
        const { blocks } = await read([item, ...para(PROSE, 700), words], 2)
        return blocks.some((b) => b.lines[0]?.base === 300)
      }
      expect(await beside(['dt', 320, 296, 10])).toBe(false)
      expect(await beside(['25 50', 320, 300, 10])).toBe(true)
    })

    it('is not begun by a display’s number: the paragraph under it is read without it', async () => {
      const { blocks } = await read([...para(PROSE, 700), ['(6)', 72, 600, 10], ...para(PROSE, 588)], 2)
      expect(blocks.map((b) => b.lines[0]?.base)).toEqual([700, 588])
    })

    it('cuts a script over the line whole, and what is as large as the line at the line’s own band', async () => {
      const top = async (size: number, up: number) =>
        (await blockOf('We take the value ', ['x', MATH], ['n', MATH, size, up], ' as it is given to us here.'))
          ?.els[0]?.[1].ink[0]?.[4]
      expect(await top(7, 6)).toBeCloseTo(600 + 6 + 0.76 * 7)
      expect(await top(10, 6)).toBeCloseTo(600 + 0.9 * 10)
    })
  })

  it('joins a word broken at a line’s end, its hyphen dropped, and sets a blank between two lines otherwise', async () => {
    const b = await unitOf(
      [['The page is read again after its trans-', 72, 600, 10]],
      [
        ['lation has come back, and its lines', 72, 588, 10],
        ['are set once more.', 72, 576, 10],
      ],
    )
    expect(b?.unit.content).toEqual([
      text('The page is read again after its translation has come back, and its lines are set once more.'),
    ])
  })

  it('is none for a block under 12 letters that is no heading, nor for one more than 45 % formula; with 12 letters, or a formula that is a lesser part of it, it is one', async () => {
    expect(await alone(['Abcdefghijk', 72, 620, 10])).toBeUndefined()
    expect(await alone(['Abcdefghijkl', 72, 620, 10])).toBe('para')
    const mostly = (formula: string) =>
      unitOf(
        [
          ['the energy is then ', 72, 600, 10],
          [formula, 167, 600, 10, 'CMMI10'],
        ],
        [],
      )
    expect(await mostly('E=mc2+p2c2+V(x,t)+W')).toBeUndefined()
    expect((await mostly('E=mc2'))?.unit.kind).toBe('para')
  })

  it('is asked and kept by an id of its kind and its content: a heading’s is the heading’s, another than the same words’ as a paragraph', async () => {
    const { blocks } = await read([...para(PROSE, 700), ['2.1 Setup', 72, 620, 10, 'CMBX10'], ...para(PROSE, 560)], 2)
    const units = blocks.flatMap((b) => ('unit' in b ? [b.unit] : []))
    expect(units.map((u) => u.kind)).toEqual(['para', 'heading', 'para'])
    for (const u of units) expect(u.id).toBe(unitId(u.kind, u.content))
    const heading = units[1] as (typeof units)[number]
    expect(heading.id).not.toBe(unitId('para', heading.content))
    // (the same words read on another page are the same unit: its answer is one, whichever page asked it)
    expect(units[0]?.id).toBe(units[2]?.id)
  })
})
