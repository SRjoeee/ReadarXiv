// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { docker } from './helpers/tex'
import { placedHolding, type Prepared, prepareWhole } from './helpers/whole-prepare'

// A unit of the source whose text TeX sets as several paragraphs: a macro ends one inside it, with no blank line. What TeX states at
// the unit's end is its last paragraph's alone, and what stands between two of its paragraphs on lines of its own is no word of
// either. Every paper is ours, TeX runs in the pinned image, and arXiv's PDF is the paper's own compile

const RESULTS = 'Our results hold across many independent measurements using the original protocol. '
const FINAL = 'The final statement follows from the argument above and the remaining assumptions. '
const made = (m: Prepared) => {
  if (!('ok' in m.end) || !m.end.ok) throw new Error(JSON.stringify(m.end).slice(0, 300))
  return m
}
const doc = (body: string, packages = 'relsize') => ({
  'main.tex': `\\documentclass{article}\n\\usepackage{${packages}}\n\\begin{document}\n${body}\n\\end{document}\n`,
})
/** the one member that holds `words`, and the distances between its lines' baselines on arXiv's page */
const memberOf = (m: Prepared, words: string) => {
  const [[, x] = []] = placedHolding(made(m), words)
  if (!x) throw new Error(`nothing placed holds: ${words}`)
  return { x, steps: x.lines.slice(1).map((l, i) => Number(((x.lines[i]![4] as number) - (l[4] as number)).toFixed(2))) }
}

describe.skipIf(!docker)("a unit of several paragraphs: its lines' leading is the page's, not the last paragraph's", () => {
  it.concurrent.each([1, 2])('a heading and small text end a paragraph set wide (%i sentences of it)', async (n) => {
    const m = await prepareWhole(doc(`\\setlength{\\baselineskip}{19pt}${RESULTS.repeat(3)}\\textscale{1.25}{\\par Separate heading\\par}\\footnotesize ${FINAL.repeat(n)}

\\normalsize A paragraph of its own follows here, and its words go on for a second line of the page as any paragraph's do.`))
    const { x, steps } = memberOf(m, 'Our results hold')
    // (TeX sets the first paragraph at the leading in force where it ends, inside the heading's group)
    expect(steps.slice(0, 2)).toEqual([13.95, 13.95])
    expect(x.lead).toBeCloseTo(13.95, 1)
  }, 300_000)

  it.concurrent("a unit of one paragraph keeps TeX's own word for it", async () => {
    const m = await prepareWhole(doc(`\\setlength{\\baselineskip}{19pt}${RESULTS.repeat(3)}

A paragraph of its own follows here.`))
    expect(memberOf(m, 'Our results hold').x.lead).toBeCloseTo(19 * (72 / 72.27), 1)
  }, 300_000)
})

describe.skipIf(!docker)('what stands between two paragraphs of a unit, on lines of its own, stays where TeX set it', () => {
  const before = 'The method can be written as follows.'
  const after = 'The first row of the table shows the results from the previous task.'
  it.concurrent('a table with its caption', async () => {
    const caption =
      'This caption of the table is extremely long because the second data point requires a detailed explanation invoking the changes we observed across three independent trials.'
    const m = await prepareWhole(doc(`${before}
\\textscale{.75}{\\begin{longtable}{ll}
One & Two\\\\
First & Last\\\\
\\caption{${caption}}
\\end{longtable}}
${after}`, 'relsize,longtable'))
    const { x } = memberOf(m, before)
    expect(x.els?.map(([, e]) => e.kind)).toEqual(['display'])
    expect(x.lead).toBeCloseTo(11.955, 1)
  }, 300_000)

  // (a line's natural break after it is no paragraph's end: the formula and the words after it are one sentence)
  it.concurrent.each([12, 15])('a formula the line breaks after goes with its sentence (%i letters)', async (n) => {
    const m = await prepareWhole(doc(`\\hyphenpenalty=10000\\exhyphenpenalty=10000\\raggedright
The next paragraph reports the estimator.
\\textscale{.9}{\\par Brief introduction\\par}
$\\mathrm{${'abcd'.repeat(n)}}$ unambiguously identifies the selected parameter in the report.`))
    // (the small paragraph stands on its own; the formula, the unit's last element, does not)
    expect(memberOf(m, 'unambiguously identifies').x.els?.map(([, e]) => e.kind).slice(-2)).toEqual(['display', 'other'])
  }, 300_000)
})
