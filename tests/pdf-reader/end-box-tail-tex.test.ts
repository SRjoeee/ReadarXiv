// @vitest-environment node
// The marks a class sets after a unit's text (Placed.tail: amsthm's ")." after a theorem's note) are its marks after the unit's
// last letter, digit or element on the page. An element may set no glyph: a paper's own end mark drawn as a rule, a frame's four
// rules, an image. Read by the glyphs alone, the sentence's own stop before such a mark was the class's, and the translation set
// it twice, before the mark and after it. A paper of our own with each kind of end mark, and with a class's marks and no end
// mark, runs through the whole prepare in the pinned TeX Live image, offline, its own compile standing for arXiv's PDF; each
// unit is laid with its own words for its translation, and the end of its last line read. Docker and the image are needed:
// without them the cases are skipped.
import { beforeAll, describe, expect, it } from 'vitest'
import { BLANK_PNG } from '../../packages/engine/src/compile/live.ts'
import { docker } from './helpers/tex'
import { laidBack, placedHolding, type Prepared, prepareWhole } from './helpers/whole-prepare'

const PAPER = String.raw`\documentclass{article}
\usepackage{amsthm,amssymb,graphicx}
\newtheorem{theorem}{Theorem}
\newcommand{\solidmark}{\hspace*{\fill}$\rule{0.17cm}{0.17cm}$}
\newcommand{\hollowmark}{\hspace*{\fill}{\fboxsep=0pt\framebox{\rule{0pt}{0.17cm}\hspace{0.17cm}}}}
\newcommand{\signmark}{\hspace*{\fill}\ensuremath{\blacksquare}}
\begin{document}
Our first paragraph of words of our own runs on past the end of its line and ends in a rule set as a square of ours, which
closes the solid argument. \solidmark

Our second paragraph of words of our own runs on past the end of its line and ends in a frame drawn as four rules, which
closes the hollow argument. \hollowmark

Our third paragraph of words of our own runs on past the end of its line and ends in a picture of ours set as a formula, which
closes the pictured argument. \hspace*{\fill}$\includegraphics[width=0.17cm]{square}$

Our fourth paragraph of words of our own runs on past the end of its line and ends in a character of a font of signs, which
closes the lettered argument. \signmark

\begin{theorem}[a note of our own words]
Our fifth paragraph of words of our own stands under a note and closes with no mark of its own.
\end{theorem}
\end{document}
`
/** a PNG of two black pixels by two, of three colours: a bitmap a full pass writes a blank pixel for (live.ts BLANK_BITMAPS) */
const SQUARE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAC0lEQVR42mNgQAYAAA4AATo1BFYAAAAASUVORK5CYII=', 'base64')

describe.skipIf(!docker)("the sentence's own stop before an end mark is set once", () => {
  let made: Prepared
  beforeAll(async () => {
    made = await prepareWhole({ 'main.tex': PAPER, 'square.png': SQUARE })
  }, 900_000)
  /** the end of the last line a reader gets of the unit that holds `words`: its letters, an ink drawn as a crop as `#` */
  const endOf = (words: string) => {
    const [page, unit] = placedHolding(made, words)[0]!
    const lines = laidBack(made, page).members.flatMap((m) => (m.ord === unit.ord && m.state === 'laid' ? m.lines : []))
    return lines
      .at(-1)![3]
      .map((i) => ('src' in i && i.src ? '#' : i.s))
      .join('')
      .replace(/\s/g, '')
  }

  it('a rule set as a square', () => expect(endOf('solid argument')).toMatch(/solidargument\.#$/))
  it('a frame of four rules', () => expect(endOf('hollow argument')).toMatch(/hollowargument\.#$/))
  it('a picture, its box its own where a full pass of our compile holds a blank pixel in its place', () => {
    expect(made.asked.filter((q) => q.overrides.has(BLANK_PNG[0]))).not.toHaveLength(0)
    expect(endOf('pictured argument')).toMatch(/picturedargument\.#$/)
    const [, unit] = placedHolding(made, 'pictured argument')[0]!
    const [[, x0, y0, x1, y1]] = unit.els.flatMap(([, el]) => el.ink) as [[number, number, number, number, number]]
    // (0.17 cm in points)
    for (const side of [x1 - x0, y1 - y0]) expect(side).toBeCloseTo((0.17 * 72) / 2.54, 1)
  })
  it('a character of a font', () => expect(endOf('lettered argument')).toMatch(/letteredargument\.[^.]$/))
  it("no end mark: the class's own marks after a theorem's note stay", () =>
    expect(endOf('a note of our own words')).toMatch(/anoteofourownwords\)\.$/))
})
