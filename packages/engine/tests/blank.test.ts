// The blank pictures a full pass is given in the paper's PNGs' place (compile/blank.ts): what TeX asks of a PNG's file for its size,
// its pixels and its density, as the picture states them, read back here with no reader of the engine's own; and what is left alone.
import { randomBytes } from 'node:crypto'
import { deflateSync, inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { blankPictures, blankPng } from '../src/compile/blank.ts'
import { inMemory } from '../src/source/latex-front.ts'
import { chunksOf, png } from './helpers/png.ts'

const deflate = (b: Uint8Array) => new Uint8Array(deflateSync(b))
const blank = (b: Uint8Array) => blankPng(b, deflate)

describe('a blank picture', () => {
  it('has the size in pixels and the density of the PNG it stands for, one bit a pixel, and nothing else of it', () => {
    const made = chunksOf(blank(png({ width: 301, height: 203, type: 6, density: [11811, 5906] }))!)
    expect(made.map((c) => c.type)).toEqual(['IHDR', 'pHYs', 'IDAT', 'IEND'])
    // (width, height, one bit, grey, deflate, the one filter method, not interlaced)
    expect([...made[0]!.data]).toEqual([0, 0, 1, 45, 0, 0, 0, 203, 1, 0, 0, 0, 0])
    // (pixels a metre across and down, and the unit)
    expect([...made[1]!.data]).toEqual([0, 0, 46, 35, 0, 0, 23, 18, 1])
    expect(inflateSync(made[2]!.data)).toHaveLength((1 + 38) * 203)
  })
  it('states no density where the PNG states none: TeX takes its own', () => {
    expect(chunksOf(blank(png({ width: 40, height: 40, type: 2 }))!).map((c) => c.type)).toEqual([
      'IHDR',
      'IDAT',
      'IEND',
    ])
  })
  it('reads the density before the pixels alone, as libpng reads it for TeX', () => {
    const late = png({ width: 40, height: 40, type: 2, density: [11811, 11811], late: true })
    expect(chunksOf(blank(late)!).map((c) => c.type)).toEqual(['IHDR', 'IDAT', 'IEND'])
  })
  it('takes no more of a density than its nine bytes: one stated otherwise is none to libpng', () => {
    const p = png({ width: 200, height: 200, type: 2, pixels: new Uint8Array(randomBytes(9000)) }),
      long = new Uint8Array(p.length + 8000)
    // (a density of 7,988 bytes between the size and the pixels)
    long.set(p.subarray(0, 33))
    long.set([0, 0, 0x1f, 0x34, ...new TextEncoder().encode('pHYs')], 33)
    long.set(p.subarray(33), 33 + 8000)
    expect(chunksOf(blank(long)!).map((c) => c.type)).toEqual(['IHDR', 'IDAT', 'IEND'])
  })
  it('is made of a PNG that is a view into a larger buffer', () => {
    const p = png({ width: 60, height: 50, type: 2 }),
      held = new Uint8Array(p.length + 9)
    held.set(p, 7)
    expect(blank(held.subarray(7, 7 + p.length))).toEqual(blank(p))
  })
  it('is none for what is no PNG, for one cut short, for one of no pixels or of more than TeX could want, for one as small', () => {
    const p = png({ width: 60, height: 50, type: 2 })
    expect(blank(new TextEncoder().encode('%PDF-1.5\n%a figure under the name of a picture'))).toBeNull()
    expect(blank(Uint8Array.of(0xff, 0xd8, 0xff, 0xe0))).toBeNull()
    expect(blank(p.subarray(0, 20))).toBeNull()
    expect(blank(png({ width: 0, height: 50, type: 2 }))).toBeNull()
    expect(blank(png({ width: 2 ** 30, height: 2 ** 30, type: 2, pixels: new Uint8Array(400) }))).toBeNull()
    expect(blank(png({ width: 1, height: 1, type: 0 }))).toBeNull()
  })
})

describe("the paper's pictures", () => {
  it('each PNG by its bytes, whatever its name; the other files are not named', () => {
    const p = png({ width: 60, height: 50, type: 2 }),
      text = new TextEncoder().encode('\\documentclass{article}')
    const made = blankPictures(
      inMemory(
        new Map([
          ['main.tex', text],
          ['fig/a.png', p],
          ['b.jpg', p],
          ['c.png', text],
        ]),
      ),
      deflate,
    )
    expect([...made.keys()]).toEqual(['fig/a.png', 'b.jpg'])
    expect(made.get('b.jpg')).toEqual(blank(p))
  })
  it('1,000 of them at most, so that a request stays within what a host carries; past them, the paper as it is', () => {
    const p = png({ width: 60, height: 50, type: 2 })
    const paper = new Map(Array.from({ length: 1200 }, (_, i) => [`fig/${i}.png`, p]))
    expect(blankPictures(inMemory(paper), deflate).size).toBe(1000)
  })
})
