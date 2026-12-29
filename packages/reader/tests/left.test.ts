// The pages of the original read ahead of their drawing (panes/left.ts readPages): PDF.js's own bounds, and a page that cannot be
// read holds no other back.
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { describe, expect, it } from 'vitest'
import { readPages } from '../src/panes/left.ts'

/** a document of `numPages` pages, each its number, and the pages asked of it */
function docOf(numPages: number, bad: readonly number[] = []) {
  const asked: number[] = []
  const doc = {
    numPages,
    getPage: async (n: number) => {
      asked.push(n)
      if (bad.includes(n)) throw new Error('a range refused')
      return n
    },
  } as unknown as PDFDocumentProxy
  return { doc, asked }
}
const from2 = (to: number) => Array.from({ length: to - 1 }, (_, i) => i + 2)

describe('readPages', () => {
  it('gives every page after the first, 250 at a time, each batch at once', async () => {
    const { doc, asked } = docOf(600)
    const sets: number[][] = []
    await readPages(
      doc,
      () => true,
      (pages) => {
        for (const [n, page] of pages) expect(page).toBe(n)
        sets.push(pages.map(([n]) => n).sort((a, b) => a - b))
      },
    )
    expect(sets.map((s) => s.length)).toEqual([250, 250, 99])
    expect(sets.flat()).toEqual(from2(600))
    expect(asked).toEqual(from2(600))
  })

  it('leaves out a page that cannot be read, and gives the others', async () => {
    const sets: number[][] = []
    await readPages(
      docOf(5, [3]).doc,
      () => true,
      (pages) => sets.push(pages.map(([n]) => n)),
    )
    expect(sets).toEqual([[2, 4, 5]])
  })

  it('stops once its document is let go, and reads none of one past 5,000 pages', async () => {
    const gone = docOf(600)
    let on = true
    const sets: number[] = []
    await readPages(
      gone.doc,
      () => on,
      (pages) => {
        sets.push(pages.length)
        on = false
      },
    )
    expect(sets).toEqual([250])
    expect(gone.asked).toHaveLength(500)
    const long = docOf(5001)
    await readPages(
      long.doc,
      () => true,
      () => expect.unreachable(),
    )
    expect(long.asked).toEqual([])
  })
})
