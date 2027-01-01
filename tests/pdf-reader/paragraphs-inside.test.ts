// @vitest-environment node
import { LINE_FLAG } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { docker } from './helpers/tex'
import { laidBack, placedHolding, type Prepared, prepareWhole } from './helpers/whole-prepare'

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
  const caption =
    'This caption of the table is extremely long because the second data point requires a detailed explanation invoking the changes we observed across three independent trials.'
  it.concurrent('a table with its caption', async () => {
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

  it.concurrent('the translation is laid before and after the table, on none of its rows and from its own left edge', async () => {
    const m = await prepareWhole(doc(`${before} ${RESULTS.repeat(2)}
\\textscale{.75}{\\setlength{\\LTpre}{0pt}\\setlength{\\LTpost}{0pt}\\setlength{\\LTleft}{-12pt}\\setlength{\\LTright}{\\fill}\\begin{longtable}{ll}
One & Two\\\\
First & Last\\\\
\\caption{${caption}}
\\end{longtable}}
${after} ${FINAL.repeat(2)}`, 'relsize,longtable'))
    const { x } = memberOf(m, before)
    const table = x.lines.filter((l) => l[9] & LINE_FLAG.KEPT)
    const text = x.lines.filter((l) => !(l[9] & LINE_FLAG.KEPT))
    const left = (ls: typeof table) => Math.min(...ls.map((l) => l[2]))
    expect(left(table)).toBeLessThan(left(text) - 5)
    const laid = laidBack(m, 1).members.find((y) => y.ord === x.ord)!
    expect(laid.state).toBe('laid')
    const ys = laid.lines.map((l) => l[0])
    expect(ys.filter((y) => y > Math.max(...table.map((l) => l[5]))).length).toBeGreaterThan(1)
    expect(ys.filter((y) => y < Math.min(...table.map((l) => l[6]))).length).toBeGreaterThan(1)
    // (each line's ink clear of the table's, from its lowest row's foot to its first one's head)
    for (const [, foot, , head] of laid.lit.right.flat())
      expect(foot > Math.max(...table.map((l) => l[5])) || head < Math.min(...table.map((l) => l[6]))).toBe(true)
    for (const [, x0] of laid.lines) expect(x0).toBeGreaterThanOrEqual(left(text) - 0.01)
  }, 300_000)

  // (a line's natural break after it is no paragraph's end: the formula and the words after it are one sentence)
  it.concurrent.each([12, 15])('a formula the line breaks after goes with its sentence (%i letters)', async (n) => {
    // (each setting on its own line: two on one are read as a number and its unit, the second's value as text, and the paragraph
    // stays the original's)
    const m = await prepareWhole(doc(`\\hyphenpenalty=10000
\\exhyphenpenalty=10000
\\raggedright
The next paragraph reports the estimator.
\\textscale{.9}{\\par Brief introduction\\par}
$\\mathrm{${'abcd'.repeat(n)}}$ unambiguously identifies the selected parameter in the report.`))
    // (the small paragraph stands on its own; the formula, the unit's last element, does not)
    expect(memberOf(m, 'unambiguously identifies').x.els?.map(([, e]) => e.kind).slice(-2)).toEqual(['display', 'other'])
  }, 300_000)
})
