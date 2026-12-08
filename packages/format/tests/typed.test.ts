// What TeX's text font makes of the marks typed in its source (src/typed.ts): the double and single quotes, the en and em dash
// and the inverted marks, as the Computer Modern roman's ligature table (OT1 cmr10, T1 ecrm1000) and its glyphs set them; a
// reply that only echoes TeX's source reads the ligatures alone. Words of our own.
import { describe, expect, it } from 'vitest'
import { TYPEWRITER, texTyped } from '../src/index.ts'

describe('texTyped', () => {
  it('reads TeX’s source as its roman font sets it: the quotes, the dashes, the inverted marks, in one pass', () => {
    expect(texTyped("A. Writer, ``A title,'' pp. 12--34 --- a `quoted' word, don't !`Hola! ?`Qué?", true)).toBe(
      'A. Writer, “A title,” pp. 12–34 — a ‘quoted’ word, don’t ¡Hola! ¿Qué?',
    )
  })
  it('takes the longest at each place, left to right, as TeX’s ligatures chain', () => {
    expect(texTyped('----', true)).toBe('—-')
    expect(texTyped('------', true)).toBe('——')
    expect(texTyped('-----', true)).toBe('—–')
    expect(texTyped('```', true)).toBe('“‘')
    expect(texTyped("'''", true)).toBe('”’')
    expect(texTyped('!``', true)).toBe('¡‘')
  })
  it('in a reply, the ligatures alone: a single quote mark or a backtick stays as typed', () => {
    expect(texTyped("``A title,'' 12--34 --- `q' don't !`", false)).toBe("“A title,” 12–34 — `q' don't ¡")
  })
  it('leaves what the roman fonts of both encodings do not set otherwise: a straight double quote, T1’s guillemets and low quote', () => {
    expect(texTyped('"x" <<y>> ,,z a - b', true)).toBe('"x" <<y>> ,,z a - b')
  })
  it('names the typewriter commands: a group they open is set in the typewriter face', () => {
    for (const s of ['\\texttt{', '\\ttfamily', '\\tt', '\\url{', '\\path{', '\\code{', '\\lstinline{'])
      expect(TYPEWRITER.test(s)).toBe(true)
    for (const s of ['\\textit{', '\\ttl{', '\\textbf{', '{']) expect(TYPEWRITER.test(s)).toBe(false)
  })
})
