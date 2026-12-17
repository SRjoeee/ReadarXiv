// The glance's page read (glance/read.ts), its names: a heading that is one of babel's names and stands alone on its line is
// no unit (a translator given the one word "Abstract" answers with any sense of it) but a name of the part, which the
// typesetter sets in the target's own word, as the final page does. Pages stated as PDF.js gives their text: each item its
// string, its place and size, its face.
import type { Placed } from '@readarxiv/format'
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
      style: { size: 12 },
    })
    // (set in the text face, whatever the page's weight: a glance waits for no bold face)
    expect(name.style).not.toHaveProperty('bold')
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
