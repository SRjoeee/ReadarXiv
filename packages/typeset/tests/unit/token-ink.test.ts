// A text token's ink is read once a lay (breaker/measure.ts tokenInk100): a line's extent (break.ts lineExtent) reads its tokens'
// ink at every state the fit tries, and the measure keeps each token's answer for its own life. It is read again where the token's
// text is cut in place (unit/marks.ts trims a trailing mark off a token's `s`) or the token is set in another face, and never
// shared between two measures (two lays, whose hosts may answer otherwise). The host's ink here grows with the text's length and
// the face's weight, so a stale answer shows.
import { describe, expect, it } from 'vitest'
import { lineExtent } from '../../src/breaker/break.ts'
import { fitMeasure } from '../../src/breaker/measure.ts'
import type { Face, Token } from '../../src/breaker/tokens.ts'
import type { LaidItem } from '../../src/fit/types.ts'
import type { Metrics } from '../../src/types.ts'

const face = (weight: number): Face => ({
  family: 'serif',
  weight,
  style: 'normal',
  oblique: 0,
  stand: 'normal',
  caps: false,
  size: 1,
})
const REGULAR = face(400),
  BOLD = face(700)
/** a host whose ink over the baseline is the text's length in points at 100 px (and 10 more in bold), under it 1 */
const hostOf = (scale = 1) => {
  const asked: string[] = []
  const metrics: Metrics = {
    ready: () => true,
    advance: (_f, size, t) => (size * [...t].length) / 2,
    ink: (f, size, t) => {
      asked.push(t)
      return [(([...t].length + (f.startsWith('bold') ? 10 : 0)) * scale * size) / 100, size / 100, 0]
    },
  }
  return { metrics, asked }
}
const token = (s: string, f = REGULAR): Token => ({ s, face: f, w100: 0 }) as Token
const lineOf = (...ts: Token[]) => ({ items: ts.map((t) => ({ t, w: 1, shift: 0 }) as unknown as LaidItem) })
// (at 100 pt and scale 1 an extent is the host's ink as it is: a's ink a text's length)
const extentOf = (line: ReturnType<typeof lineOf>, m: ReturnType<typeof fitMeasure>) => lineExtent(line, 100, 1, m).a

describe('a text token ink, read once a lay', () => {
  it('asks the host once for each token, however many states measure its line', () => {
    const { metrics, asked } = hostOf()
    const m = fitMeasure(metrics)
    const line = lineOf(token('abc'), token('de'))
    for (let i = 0; i < 5; i++) expect(extentOf(line, m)).toBe(3)
    expect(asked).toEqual(['abc', 'de'])
  })
  it('reads a token again whose text was cut in place', () => {
    const m = fitMeasure(hostOf().metrics)
    const t = token('abcdef')
    const line = lineOf(t)
    expect(extentOf(line, m)).toBe(6)
    t.s = 'abc'
    expect(extentOf(line, m)).toBe(3)
  })
  it('reads a token again that is set in another face', () => {
    const m = fitMeasure(hostOf().metrics)
    const t = token('ab')
    const line = lineOf(t)
    expect(extentOf(line, m)).toBe(2)
    t.face = BOLD
    expect(extentOf(line, m)).toBe(12)
  })
  it('keeps no answer from one measure for another', () => {
    const t = token('abcd')
    const line = lineOf(t)
    expect(extentOf(line, fitMeasure(hostOf(1).metrics))).toBe(4)
    expect(extentOf(line, fitMeasure(hostOf(2).metrics))).toBe(8)
  })
})
