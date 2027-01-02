// @vitest-environment node
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { openPaper, originalFiles } from '../../packages/engine/src/compile/live.ts'
import { markedOfPaper } from '../../packages/engine/src/compile/paper.ts'
import { instrumentOf } from '../../packages/engine/src/instrument/instrument.ts'
import { LAYOUT_CLASSES } from '../../packages/engine/src/marks/marks.ts'
import { DOCUMENT_OPTIONS } from './helpers/ocg-pdfs'
import { docker, hostOf, runPdflatex, type TexRun } from './helpers/tex'
import { paragraphPlaced, prepareWhole } from './helpers/whole-prepare'

// The marks survive what a class or a package does with a text before it sets it, and never reach a file TeX writes. A gated
// mark of ours (LAYOUT_TEX's \axthmark, \axtpma, \axtpmm, \axtpm, \axthpk, \axttg, \axtcolour, CARRY_TEX's \axtpmd) is
// expanded by every \edef LaTeX makes of the text it stands in. Two of them store a text by LaTeX's \protected@edef before
// they set it: REVTeX 4.0's \section, through the textcase it carries (\MakeTextUppercase: a \protected@edef, then
// \uppercase), and thmtools' proof (thm-patch.sty: the optional title through a \protected@edef). LaTeX's \protected@write,
// the one path of the contents lines, the lists' entries, the labels and the index entries, expands its text the same way,
// with the same \protect. Each case here: our own content, the marked original as the prepare makes it (markedOfPaper: the
// probe, its answers, the marked compile) or written by hand around the marked original's head, in the pinned TeX Live image,
// offline. Asked: the heading's two points set once each, by the names the marking wrote, its alignment stated (AXT-ALIGN);
// every text item where the paper's own compile sets it; and no gated mark in any file TeX wrote

/** the marks LaTeX's \protected@write must never write (a gated mark's name, its control word) */
const GATED = /\\axt(?:pma|pmm|pmd|pm|hpk|tg|hmark|colour)(?![A-Za-z@])/
type Compiled = Omit<TexRun, 'written'> & { written: Map<string, string> }
/** every file a compile wrote but the paper's `files`, its PDF and its log, as text */
const writtenOf = (run: TexRun, files: ReadonlyMap<string, Uint8Array>) =>
  new Map([...run.written].filter(([f]) => !files.has(f)).map(([f, b]) => [f, Buffer.from(b).toString('latin1')]))
/** a compile in the image: the files given, pdflatex three times; every file it wrote but its PDF and log */
async function compileIn(files: ReadonlyMap<string, Uint8Array>): Promise<Compiled> {
  const run = await runPdflatex(files)
  return { ...run, written: writtenOf(run, files) }
}
/** every text item of a PDF, its text and its place, by page */
const itemsOf = async (pdf: Uint8Array) => {
  const doc = await getDocument({ data: pdf.slice(), verbosity: 0 }).promise
  const out: string[] = []
  for (let n = 1; n <= doc.numPages; n++)
    for (const it of (await (await doc.getPage(n)).getTextContent()).items as { str: string; transform: number[] }[])
      if (it.str.trim()) out.push(`${n} ${it.transform[4]?.toFixed(2)} ${it.transform[5]?.toFixed(2)} ${it.str}`)
  await doc.loadingTask.destroy()
  return out
}
/** the points (`/axt-<name> ri`) a PDF sets, each name with the times it is set */
const pointsOf = async (pdf: Uint8Array) => {
  const doc = await getDocument({ data: pdf.slice(), verbosity: 0 }).promise
  const out = new Map<string, number>()
  for (let n = 1; n <= doc.numPages; n++) {
    const ops = await (await doc.getPage(n)).getOperatorList()
    ops.fnArray.forEach((f, j) => {
      const name = (ops.argsArray[j]?.[0] as { name?: string } | undefined)?.name
      if (f === OPS.setRenderingIntent && typeof name === 'string' && name.startsWith('axt-')) out.set(name.slice(4), (out.get(name.slice(4)) ?? 0) + 1)
    })
  }
  await doc.loadingTask.destroy()
  return out
}
/** a document as the prepare marks it (markedOfPaper), the files its last pass wrote, the paper's own compile, and its units */
async function prepared(tex: string) {
  const files = new Map([['main.tex', new TextEncoder().encode(tex)]])
  const paper = openPaper(files)
  const { runs, compile } = hostOf(files)
  const made = await markedOfPaper(paper, { compile })
  if (!('pdf' in made)) throw new Error(`no marked original: ${made.why}`)
  const own = await compileIn(files)
  const { pdf, log, options, probeLog } = made
  return { paper, pdf, log, written: writtenOf(runs.at(-1)!, files), own: own.pdf!, ownLog: own.log, options, probeLog }
}
/** the heading units' indices, in order */
const headingsOf = (paper: ReturnType<typeof openPaper>) =>
  paper.units.flatMap((u, i) => (u.kind === 'heading' ? [i] : []))
/** the written files that hold a gated mark: [file, the line] */
const strays = (written: ReadonlyMap<string, string>) =>
  [...written].flatMap(([f, t]) => t.split('\n').filter((l) => GATED.test(l)).slice(0, 1).map((l) => [f, l]))

describe.skipIf(!docker)("a heading's marks through what a class does with its text before it sets it", () => {
  it("a \\protected@edef, then \\uppercase, over a section's title (textcase's form, of no class): both points set once, by the names written, the alignment stated", async () => {
    const r = await prepared(
      [
        '\\documentclass{article}',
        '\\makeatletter',
        '\\DeclareRobustCommand\\UpCase[1]{{\\protected@edef\\reserved@a{#1}\\expandafter\\uppercase\\expandafter{\\reserved@a}}}',
        '\\let\\oursect\\@sect',
        '\\def\\@sect#1#2#3#4#5#6[#7]#8{\\oursect{#1}{#2}{#3}{#4}{#5}{#6}[#7]{\\UpCase{#8}}}',
        '\\makeatother',
        '\\begin{document}',
        '\\tableofcontents',
        '\\section{Introduction to the test}',
        'Our own first paragraph, long enough to be a unit of its own.',
        '\\section{Results of ours with $x$ in them}',
        'Our own last paragraph, long enough to be a unit of its own.',
        '\\end{document}',
        '',
      ].join('\n'),
    )
    const points = await pointsOf(r.pdf)
    const heads = headingsOf(r.paper)
    expect(heads).toHaveLength(2)
    for (const h of heads) {
      expect([points.get(`h${h}s`), points.get(`h${h}e`)], `heading ${h}`).toEqual([1, 1])
      expect(r.log, `heading ${h}`).toContain(`AXT-ALIGN h${h} `)
    }
    // (no point named in capitals: the case change reaches no mark's name)
    expect([...points.keys()].filter((n) => /[A-Z]/.test(n))).toEqual([])
    expect(await itemsOf(r.pdf)).toEqual(await itemsOf(r.own))
    expect(strays(r.written)).toEqual([])
  }, 900_000)
  it("a \\protected@edef over a proof's optional title (thm-patch.sty's form, of no package): both points set once", async () => {
    const r = await prepared(
      [
        '\\documentclass{article}',
        '\\usepackage{amsthm}',
        '\\newtheorem{theorem}{Theorem}',
        '\\makeatletter',
        '\\expandafter\\let\\expandafter\\ourproof\\csname\\string\\proof\\endcsname',
        '\\expandafter\\def\\csname\\string\\proof\\endcsname[#1]{\\protected@edef\\tmp@args{[#1]}\\expandafter\\ourproof\\tmp@args}',
        '\\makeatother',
        '\\begin{document}',
        '\\begin{theorem}\\label{t}Our own statement of a theorem.\\end{theorem}',
        '\\begin{proof}[Proof of Theorem \\ref{t} with $x$]',
        'Our own last paragraph, long enough to be a unit of its own.',
        '\\end{proof}',
        '\\end{document}',
        '',
      ].join('\n'),
    )
    const points = await pointsOf(r.pdf)
    const heads = headingsOf(r.paper)
    expect(heads).toHaveLength(1)
    expect([points.get(`h${heads[0]}s`), points.get(`h${heads[0]}e`)]).toEqual([1, 1])
    expect(await itemsOf(r.pdf)).toEqual(await itemsOf(r.own))
    expect(strays(r.written)).toEqual([])
  }, 900_000)
  it("REVTeX 4.0's \\section and thmtools' proof, the packages themselves: every heading's two points set once", async () => {
    for (const tex of [
      '\\documentclass[aps]{revtex4}\n\\begin{document}\n\\title{A title of our own words}\n\\maketitle\n\\section{Introduction to $x$ and the test}\nOur own first paragraph, long enough to be a unit of its own.\n\\subsection{A part of ours}\nOur own last paragraph, long enough to be a unit of its own.\n\\end{document}\n',
      '\\documentclass{article}\n\\usepackage{amsthm}\n\\usepackage{thmtools}\n\\newtheorem{theorem}{Theorem}\n\\begin{document}\n\\begin{theorem}\\label{t}Our own statement of a theorem.\\end{theorem}\n\\begin{proof}[Proof of Theorem \\ref{t} with $x$]\nOur own last paragraph, long enough to be a unit of its own.\n\\end{proof}\n\\end{document}\n',
    ]) {
      const r = await prepared(tex)
      const points = await pointsOf(r.pdf)
      const heads = headingsOf(r.paper)
      expect(heads.length).toBeGreaterThan(0)
      // (a title's start point is set by neither: its first mark stands in vertical mode, where \axt@hm sets none by design,
      // and the unit is located by its end)
      const title = (h: number) => JSON.stringify(r.paper.units[h]).includes('A title of our own words')
      for (const h of heads)
        expect([points.get(`h${h}s`) ?? 0, points.get(`h${h}e`) ?? 0], `${tex.slice(0, 40)} heading ${h}`).toEqual([title(h) ? 0 : 1, 1])
      expect(await itemsOf(r.pdf)).toEqual(await itemsOf(r.own))
      expect(strays(r.written)).toEqual([])
    }
  }, 1_800_000)
})

describe.skipIf(!docker)('the compile these tests read', () => {
  it('a final pass that dies is said, with its number and TeX\'s exit code: an earlier pass\'s PDF is not taken for it', async () => {
    // (a document of our own that counts its passes in a file of its own and stops TeX at its third: the second pass's PDF
    // must not stand for the run)
    const tex = String.raw`\documentclass{article}
\newread\axtcnt \openin\axtcnt=passes.txt \ifeof\axtcnt \def\axtn{0}\else \read\axtcnt to\axtn \fi \closein\axtcnt
\newwrite\axtout \immediate\openout\axtout=passes.txt \immediate\write\axtout{\the\numexpr\axtn+1\relax}\immediate\closeout\axtout
\begin{document}
Our own words.\ifnum\axtn>1 \batchmode\read-1 to\axtx\fi
\end{document}
`
    await expect(compileIn(new Map([['main.tex', new TextEncoder().encode(tex)]]))).rejects.toThrow('pdflatex, pass 3 of 3: exit 1')
  }, 300_000)
})

describe.skipIf(!docker)('no mark of ours in a file TeX writes and reads back', () => {
  it("minitoc's part contents, read back with no \\@starttoc: no gated mark in any file, each heading's points set once", async () => {
    const r = await prepared(
      [
        '\\documentclass{article}',
        '\\usepackage{minitoc}',
        '\\doparttoc',
        '\\begin{document}',
        '\\tableofcontents',
        '\\part{The first part}',
        '\\parttoc',
        '\\section{Introduction to $x$ and the test}',
        'Our own first paragraph, long enough to be a unit of its own.',
        '\\section{Results of ours}',
        'Our own last paragraph, long enough to be a unit of its own.',
        '\\end{document}',
        '',
      ].join('\n'),
    )
    expect([...r.written.keys()].some((f) => /\.ptc\d*$/.test(f))).toBe(true)
    expect(strays(r.written)).toEqual([])
    const points = await pointsOf(r.pdf)
    for (const h of headingsOf(r.paper)) expect(points.get(`h${h}e`) ?? 0, `heading ${h}`).toBeLessThanOrEqual(1)
    expect(await itemsOf(r.pdf)).toEqual(await itemsOf(r.own))
  }, 900_000)
  it('a contents line, an index entry, a label\'s text, a caption\'s list entry and a stored text written through LaTeX\'s writes: none of the gated marks in any file', async () => {
    // (the marks written by hand into what LaTeX writes, after the marked original's head: each gated mark, raw and stored
    // first by a \protected@edef, as a class stores a title)
    const tex = '\\documentclass{article}\n\\usepackage{makeidx}\n\\makeindex\n\\begin{document}\n\\tableofcontents\n\\listoffigures\nOur own first paragraph, long enough to be a unit of its own.\n\\end{document}\n'
    const files = originalFiles(openPaper(new Map([['main.tex', new TextEncoder().encode(tex)]])), { layout: LAYOUT_CLASSES })
    const marked = new TextDecoder('latin1').decode(files.get('main.tex'))
    const hand = [
      '\\section{\\axthmark{h90s}A heading by hand\\axthmark{h90e}}',
      // (an index entry of a term a macro of the paper's sets and indexes: \\index reads its own argument verbatim, by
      // \\@sanitize, and writes it as the source has it, but the macro's argument comes to it as tokens, expanded in the write)
      '\\newcommand\\term[1]{#1\\index{#1}}\\term{\\axtpma{p91.1a}an entry\\axtpm{p91.1b}}',
      '\\addcontentsline{toc}{section}{\\axthpk{p92.1a}a line\\axttg{p92.1g}}',
      '\\makeatletter\\protected@edef\\@currentlabel{\\axtpmm{p93.1a}7\\axtcolour{c93.1}}\\makeatother\\label{hand}',
      '\\begin{figure}[h]\\caption{\\axthmark{h94s}A caption\\axtpm{p94.1b}}\\end{figure}',
      '\\makeatletter\\protected@edef\\axtstored{\\axthmark{h95s}stored\\axthmark{h95e}}\\addtocontents{toc}{\\axtstored}\\makeatother',
      'See \\ref{hand}.',
    ].join('\n')
    const c = await compileIn(new Map([['main.tex', new TextEncoder().encode(marked.replace('\\end{document}', `${hand}\n\\end{document}`))]]))
    expect(c.ok).toBe(true)
    expect([...c.written.keys()].sort()).toEqual(expect.arrayContaining(['main.aux', 'main.idx', 'main.lof', 'main.toc']))
    expect(strays(c.written)).toEqual([])
    // (and what LaTeX set of them: the heading, the entry and the caption with their own text)
    expect(c.written.get('main.toc')).toContain('A heading by hand')
    expect(c.written.get('main.idx')).toContain('an entry')
    expect(c.written.get('main.lof')).toContain('A caption')
  }, 900_000)
})

/** the points a PDF sets, by page: each name with the pages it is set on */
const pointPagesOf = async (pdf: Uint8Array) => {
  const doc = await getDocument({ data: pdf.slice(), verbosity: 0 }).promise
  const out = new Map<string, number[]>()
  for (let n = 1; n <= doc.numPages; n++) {
    const ops = await (await doc.getPage(n)).getOperatorList()
    ops.fnArray.forEach((f, j) => {
      const name = (ops.argsArray[j]?.[0] as { name?: string } | undefined)?.name
      if (f === OPS.setRenderingIntent && typeof name === 'string' && name.startsWith('axt-')) out.set(name.slice(4), [...(out.get(name.slice(4)) ?? []), n])
    })
  }
  await doc.loadingTask.destroy()
  return out
}
/** what the ownership (own/own.ts ownOf, as the instrument calls it) reads for a unit: null where it owns it, else why not; and
 *  the pages it owns it on */
async function ownedOf(r: Awaited<ReturnType<typeof prepared>>, id: number) {
  const pdfjs = { getDocument, OPS } as never
  const { today } = await instrumentOf({
    paper: r.paper as never,
    finalPdf: r.pdf,
    options: r.options,
    log: r.log,
    probeLog: r.probeLog,
    pdfjs,
    documentOptions: DOCUMENT_OPTIONS,
    made: { compiler: 'pdflatex', tree: '2025', front: 'today' },
  })
  const u = today.own.units.get(id)
  return { unhidden: u ? u.unhidden : 'no unit', pages: [...(u?.pages ?? [])].sort() }
}
/** a section of several pages of our own words, so that its running head stands on the pages after its own */
const PAGES = Array.from({ length: 14 }, (_, i) => `Our own paragraph number ${i + 1} of the section, ${'with words of ours that fill the line out and go on to the next one, '.repeat(6)}and an end.`).join('\n\n')

describe.skipIf(!docker)("what the marks do where LaTeX stores a heading and sets it again without writing it", () => {
  it("a running head (\\markboth under the headings style, and fancyhdr's \\leftmark and \\rightmark, two-sided): no point of the heading's set there, the heading located once, every head's words where the paper's own compile sets them", async () => {
    for (const pre of [
      '\\documentclass[twoside]{article}\n\\pagestyle{headings}',
      '\\documentclass[twoside]{article}\n\\usepackage{fancyhdr}\n\\pagestyle{fancy}\n\\fancyhead[LE]{\\leftmark}\\fancyhead[RO]{\\rightmark}',
    ]) {
      const r = await prepared(`${pre}\n\\begin{document}\n\\section{Introduction to the test}\n${PAGES}\n\\subsection{A part of ours with $x$ in it}\n${PAGES}\n\\end{document}\n`)
      const items = await itemsOf(r.pdf)
      // (the running heads stand on the pages after the headings' own: the case the test is about)
      expect(items.some((i) => /^[2-9] .* (?:1 )?INTRODUCTION/.test(i) || /^[2-9] .*Introduction to the test/.test(i)), pre).toBe(true)
      expect(items, pre).toEqual(await itemsOf(r.own))
      const points = await pointPagesOf(r.pdf)
      for (const h of headingsOf(r.paper)) {
        const s = points.get(`h${h}s`) ?? [],
          e = points.get(`h${h}e`) ?? []
        expect([s.length, e.length], `${pre} heading ${h}`).toEqual([1, 1])
        expect(await ownedOf(r, h), `${pre} heading ${h}`).toEqual({ unhidden: null, pages: [e[0]] })
      }
      expect(strays(r.written)).toEqual([])
    }
  }, 1_800_000)
  it("hyperref's PDF strings (bookmarks of a numbered, a starred and a \\texorpdfstring heading, the title and the author in the document's information): each string the paper's own compile writes, and no warning of a token not allowed in one but the paper's own", async () => {
    const r = await prepared(
      [
        '\\documentclass{article}',
        '\\usepackage[pdfusetitle,bookmarks=true]{hyperref}',
        '\\title{A title of our own words with $x$}',
        '\\author{Ann Lee}',
        '\\begin{document}',
        '\\maketitle',
        '\\section{Introduction to $x$ and the test}',
        'Our own first paragraph, long enough to be a unit of its own.',
        '\\section*{A starred heading of ours}',
        '\\addcontentsline{toc}{section}{A starred heading of ours}',
        'Our own second paragraph, long enough to be a unit of its own.',
        '\\section{Results \\texorpdfstring{with $y$}{with y} of ours}',
        'Our own last paragraph, long enough to be a unit of its own.',
        '\\end{document}',
        '',
      ].join('\n'),
    )
    const stringsOf = async (pdf: Uint8Array) => {
      const doc = await getDocument({ data: pdf.slice(), verbosity: 0 }).promise
      const titles: string[] = []
      const walk = (o: { title: string; items?: unknown[] }[] | null) => {
        for (const x of o ?? []) {
          titles.push(x.title)
          walk((x.items ?? []) as never)
        }
      }
      walk((await doc.getOutline()) as never)
      const info = (await doc.getMetadata()).info as Record<string, unknown>
      await doc.loadingTask.destroy()
      return { titles, title: info.Title, author: info.Author }
    }
    const marked = await stringsOf(r.pdf),
      own = await stringsOf(r.own)
    expect(marked.titles.length).toBeGreaterThanOrEqual(3)
    expect(marked).toEqual(own)
    expect(marked.titles.join('\n')).not.toMatch(/axt|[hp]\d+[se.]/)
    const warnings = (log: string) => (log.match(/Token not allowed in a PDF string/g) ?? []).length
    expect(warnings(r.log)).toBe(warnings(r.ownLog))
    expect(strays(r.written)).toEqual([])
  }, 900_000)
})

describe.skipIf(!docker)("a class that keeps a heading's number by its title (\\csname sec:#1\\endcsname)", () => {
  // (TeX takes characters alone in a control sequence's name: a mark's command there ended it with an error, and the paragraphs after
  // it had no place on the page. A title stored by a plain \edef first has lost its mark's gate by then, and brings the command behind it)
  const kept = (key: string) => `\\expandafter\\xdef\\csname sec:${key}\\endcsname{\\thesection}`
  const BARE = ['\\ours', '$x+y$', '\\theirs']
  const KEPT: [string, string, string[]][] = [
    ['the argument itself, titles with a formula and a command in them', `\\oldsection{#1}${kept('#1')}`, ['Growth of \\ours{} here', 'Results for $n=2$', 'A plain title']],
    ['the argument stored by a plain \\edef, titles of a command or a formula alone', `\\oldsection{#1}\\edef\\cached{#1}${kept('\\cached')}`, BARE],
    // (and a name read in the heading's own style, before the title: where the heading's skips wait for its mark, GAPS_TEX)
    ['the same, and read in the style its title is set in', `\\edef\\cached{#1}\\csname @startsection\\endcsname{section}{1}{0pt}{-3.5ex}{2.3ex}{\\normalfont\\Large\\bfseries\\badged}{#1}${kept('\\cached')}`, BARE],
  ]
  for (const [what, section, titles] of KEPT) {
    it(`by ${what}: no error of TeX's, every paragraph placed, each heading's number stated and the class's own right`, async () => {
      const words = (n: number) => [`Our own paragraph number ${n} stands`, `and it ends after words enough, as the one of number ${n}.`] as const
      const para = (n: number, more = '') => `${words(n)[0]} among the headings of ours${more}, ${words(n)[1]}`
      const made = await prepareWhole({
        'main.tex': [
          '\\documentclass{article}',
          '\\newcommand{\\ours}{Experiment Tern}\\newcommand{\\theirs}{Experiment Auk}',
          '\\newcommand{\\numof}[1]{\\csname sec:#1\\endcsname}\\newcommand{\\badged}[1]{\\leavevmode\\csname badge:\\cached\\endcsname#1}',
          '\\let\\oldsection\\section',
          `\\renewcommand{\\section}[1]{${section}}`,
          '\\begin{document}',
          para(0),
          ...titles.flatMap((t, n) => ['', `\\section{${t}}`, para(n + 1, n === 2 ? ` after section \\numof{${t}}` : '')]),
          '\\end{document}',
          '',
        ].join('\n'),
      })
      const last = made.runs.at(-1)!
      expect({
        errors: last.log.match(/^!.*$/gm) ?? [],
        unplaced: [0, 1, 2, 3].filter((n) => !paragraphPlaced(made, ...words(n))),
        numbers: made.head?.numbers?.map(([, n]) => n),
      }).toEqual({ errors: [], unplaced: [], numbers: ['1', '2', '3'] })
      expect(await itemsOf(last.pdf!)).toEqual(await itemsOf(made.A))
    }, 900_000)
  }
})

describe.skipIf(!docker)('a gated mark expands where TeX scans past it as it did', () => {
  it("a paragraph TeX resumes after a display (\\[ \\], $$ $$, equation, align): the space after the display skipped, every word where the paper's own compile sets it", async () => {
    // (a placeholder's closing mark right after a display must expand to nothing on the empty list TeX resumes the paragraph
    // with, so that TeX's skip of the space after the display sees past it: a step that does not expand stops the skip, and
    // the line after the display begins with a space)
    const r = await prepared(
      [
        '\\documentclass{article}',
        '\\usepackage{amsmath}',
        '\\begin{document}',
        'Our own first paragraph sets a formula, \\[ a = b + c \\]',
        'where the words go on after it and fill a line of our own.',
        '',
        'Our own paragraph sets one as plain TeX does,',
        '$$',
        'g(p) = f(b) \\, .',
        '$$',
        'where $x$ solves it and the words go on after it.',
        '',
        'Our own second paragraph numbers one,',
        '\\begin{equation} f(x) = x^2 \\end{equation}',
        'or, equivalently, the words go on after it again.',
        '',
        'Our own third paragraph aligns two,',
        '\\begin{align} u &= v \\\\ w &= z \\end{align}',
        'and hence the words go on after them too.',
        '\\end{document}',
        '',
      ].join('\n'),
    )
    expect(await itemsOf(r.pdf)).toEqual(await itemsOf(r.own))
  }, 900_000)
})

/** the glyphs TeX shows between a piece's two points (`p<u>.<k>a`, `p<u>.<k>b`) on the page holding the first, in the content
 *  stream's order: a count of the text-showing operations between them; null where either point is not set on that page */
const shownBetween = async (pdf: Uint8Array, a: string, b: string): Promise<number | null> => {
  const doc = await getDocument({ data: pdf.slice(), verbosity: 0 }).promise
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const ops = await (await doc.getPage(n)).getOperatorList()
      let at = -1,
        shown = 0
      for (let j = 0; j < ops.fnArray.length; j++) {
        const f = ops.fnArray[j]
        const name = (ops.argsArray[j]?.[0] as { name?: string } | undefined)?.name
        if (f === OPS.setRenderingIntent && name === `axt-${a}`) at = j
        else if (f === OPS.setRenderingIntent && name === `axt-${b}` && at >= 0) return shown
        else if (at >= 0 && (f === OPS.showText || f === OPS.showSpacedText)) shown++
      }
      if (at >= 0) return null
    }
    return null
  } finally {
    await doc.loadingTask.destroy()
  }
}
/** the name of the placeholder whose source begins so, in the first unit holding one: `p<u>.<k>` */
const pieceName = (paper: ReturnType<typeof openPaper>, begins: string) => {
  for (const [i, u] of paper.units.entries()) {
    const k = u.pieces.findIndex((p) => p.t === 'ph' && (p.src ?? '').startsWith(begins))
    if (k >= 0) return `p${i}.${k}`
  }
  throw new Error(`no placeholder ${begins}`)
}

describe.skipIf(!docker)('a piece’s opening point where its glyphs begin', () => {
  it('a piece first in a box of its own (\\mbox{\\texttt{…}}): its opening point is set before its glyphs, on the box’s empty list', async () => {
    const r = await prepared(
      [
        '\\documentclass{article}',
        '\\begin{document}',
        'Our own paragraph holds a name set whole \\mbox{\\texttt{ourname}} in a box and goes on with words of ours.',
        '\\end{document}',
        '',
      ].join('\n'),
    )
    const p = pieceName(r.paper, '\\texttt')
    expect(await shownBetween(r.pdf, `${p}a`, `${p}b`)).toBeGreaterThan(0)
    expect(await itemsOf(r.pdf)).toEqual(await itemsOf(r.own))
  }, 900_000)
  it('a formula that begins a centred line after a forced break: its two points around its glyphs, the paragraph begun as TeX begins it', async () => {
    const r = await prepared(
      [
        '\\documentclass{article}',
        '\\begin{document}',
        '\\begin{center}',
        'A centred line of our own words\\\\',
        '$x+y$ and more centred words of ours',
        '\\end{center}',
        '\\end{document}',
        '',
      ].join('\n'),
    )
    const p = pieceName(r.paper, '$x+y$')
    expect(await shownBetween(r.pdf, `${p}a`, `${p}b`)).toBeGreaterThan(0)
    expect(await itemsOf(r.pdf)).toEqual(await itemsOf(r.own))
  }, 900_000)
  it('a pended opening mark before what begins no paragraph (\\noindent, \\vspace, a display, \\par) stays pended: every word where the paper’s own compile sets it', async () => {
    const r = await prepared(
      [
        '\\documentclass{article}',
        '\\begin{document}',
        '\\begin{center}',
        'A centred line of our own words\\\\',
        '\\noindent$x$ and more centred words of ours\\\\',
        '\\vspace{2pt}$y$ and words of ours again\\\\',
        '\\[ z = 1 \\]',
        '$w$ and the last centred words of ours',
        '\\end{center}',
        'Our own paragraph after it, with a formula $v$ in it.',
        '\\end{document}',
        '',
      ].join('\n'),
    )
    expect(await itemsOf(r.pdf)).toEqual(await itemsOf(r.own))
  }, 900_000)
  it('a plain display ($$…$$) that begins a centred line after a forced break: its math shift begins the paragraph as TeX’s does, every word and the display where the paper’s own compile sets them', async () => {
    // (the first $ in vertical mode begins the paragraph, as it does with no mark; the display's spacing is TeX's reading of
    // the line before it, the paragraph's indentation box, which the mark's point beside it does not widen)
    const r = await prepared(
      [
        '\\documentclass{article}',
        '\\begin{document}',
        '\\begin{center}',
        'A centred line of our own words\\\\',
        '$$x+y=z$$',
        'and more centred words of ours\\\\',
        '$$u = v$$ and the last centred words of ours',
        '\\end{center}',
        'Our own paragraph after it.',
        '$$w = 1$$',
        'Our own words after its display.',
        '\\end{document}',
        '',
      ].join('\n'),
    )
    expect(await itemsOf(r.pdf)).toEqual(await itemsOf(r.own))
    // (the display's opening mark was set where its math shift began the paragraph: its point is on the page)
    const p = pieceName(r.paper, '$$x+y=z$$')
    expect(await pointSet(r.pdf, `${p}a`)).toBe(true)
  }, 900_000)
})

/** whether a point (`p<u>.<k>a`) is set on any page of the PDF */
const pointSet = async (pdf: Uint8Array, a: string): Promise<boolean> => {
  const doc = await getDocument({ data: pdf.slice(), verbosity: 0 }).promise
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const ops = await (await doc.getPage(n)).getOperatorList()
      for (let j = 0; j < ops.fnArray.length; j++)
        if (
          ops.fnArray[j] === OPS.setRenderingIntent &&
          (ops.argsArray[j]?.[0] as { name?: string } | undefined)?.name === `axt-${a}`
        )
          return true
    }
    return false
  } finally {
    await doc.loadingTask.destroy()
  }
}
