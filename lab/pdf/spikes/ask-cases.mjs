// lab/pdf/spikes/ask-cases.mjs
// The ink probe asked where the document uses a macro (the compile move's F15, PDF-READER §18.80: packages/engine/src/marks/
// marks.ts ASK_TEX, askOf; compile/live.ts askPlan and originalFiles `asks`; read by marks.ts useAnswersOf) under TeX: a small
// paper of our own, opened as the prepare opens one (live.ts openPaper), its marked files written as the loop's first pass is
// given them (originalFiles with the layout marks and the statements), its ink samples (marks.ts inkSamples) asked at their
// first use, compiled in each pinned TeX Live year's image under pdfLaTeX, XeLaTeX, LuaLaTeX and latex as the host makes that
// pass (one draft pass, then BibTeX: the paper ships no .bbl), twice: the marked files alone (`base`) and with the asks (`asks`);
// the same pass once more, not a draft, for its PDF; then the second pass as the host makes it (compile/paper.ts: the marked
// files without the asks, which define no \axtask, and the files the first pass wrote with every ask's wrapper a package
// copied into one taken out, marks.ts withoutAsks), not a draft, which reads the lists of figures and tables and the contents
// the first wrote and makes a PDF (latex's DVI through dvipdfmx).
// Held: (1) the .bbl BibTeX makes, the .aux, the .toc, the .lof, the .lot and hyperref's .out the first pass wrote byte for
// byte the base's, its wrappers taken out (nameref keeps a caption's title as written, the ask with it), none left; and after
// the second pass the same both ways: the asks write nothing, step no counter, cite nothing and move nothing a file records;
// (2) as many TeX errors outside the asks as the base's, in each pass, all run through; (3) every text item of the first pass's
// PDF, and of the second's, where it stands without the asks; (4) each sample asked at most once in the first pass (a caption
// LaTeX measures and sets again asks once), and nothing asked in the second; (5) each sample's answer where the document uses
// it, measured in the mode of its use (a paragraph's sample set as a paragraph at the measure in force), and the text TeX
// states for it where the case names one, its word spaces kept: never another, and stated under one engine at least (a
// listing that holds the marks of a unit the macro's text is, as pdfTeX, XeTeX and LuaTeX set them, or LuaTeX's
// discretionary, states none):
// a macro an environment defines otherwise (elsarticle's `\sep`, empty outside `keyword`, `\unskip, ` in it) sets ink; one
// defined in the body, after the preamble, sets ink; a citation's macro sets ink and writes no citation; a counter's step and
// an empty macro set none (asked at a use in running text, never in a section's title, which the .aux, the .toc and hyperref's
// .out and nameref copy as written: the paper loads hyperref, the title is labelled); a macro in a caption asked there (two
// papers of captions, below: LaTeX's \caption shorter than its line, which \@makecaption measures in a box and sets from it, and
// longer, which it measures and sets again as a paragraph, asked once; a short entry for the list; a table's; a figure* across
// two columns; a float page; the caption package's \caption and \captionof, subcaption's subfigure, \subcaption and
// \subcaptionbox; a label and a reference inside a caption, a sub-reference in one; the lists of figures and tables set;
// hyperref's nameref of every caption named in the text); a macro first used
// in a table's cell asked there; a macro that leaves math open (`$a`) asked, its math closed after it; a skip of no ink
// answered; a command that ends the paragraph or the line where it is used and sets no ink (`\par`, `\\`, `\newline`, a
// keywords environment's `\unskip\par`, as cas-sc's `\sep`, LaTeX's `\medbreak`) is inkless, whatever lines its box holds (the
// paragraph or the line it ends is TeX's own statement, its points), and one that sets a rule after the paragraph it ends inked;
// an `\item` a paper's macro makes, asked between paragraphs and in a paragraph, is inked: the ask goes on into the paragraph the
// document goes on with, where LaTeX sets the label through \everypar; a macro that begins a paragraph between paragraphs
// (`\leavevmode`) is inkless, the paragraph's point of ours in its indent box read as no ink; a macro that reads past its own
// source (an argument the front end does not know it takes) has no answer, never one measured on the ask's own tokens; hyperref's
// anchor between paragraphs, a destination in the vertical list, is no separator (inkless where the driver writes a \pdfdest).
// Each sample asked at most once; a row's rule at a row's
// start not asked (no \noalign misplaced); a paragraph's own \begingroup and \endgroup never asked; two macros of 35 errors
// each in one paragraph asked and the pass run through (the count starts again after each ask). Exit 1 on a failure.
//   pnpm exec tsx lab/pdf/spikes/ask-cases.mjs [--years=2023,2025] [--engines=pdflatex,xelatex,lualatex,latex] [--out=<dir>]
// Docker with the years' pinned images (lab/pdf/compile-images.json); no network.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { completeLog } from '../../../packages/engine/src/compile/guard.ts'
import * as LIVE from '../../../packages/engine/src/compile/live.ts'
import * as MARKS from '../../../packages/engine/src/marks/marks.ts'
import { checkCompileImage, compileImageRef } from './compile-image.mjs'

const arg = (name) => {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`))
  return a ? a.slice(name.length + 3) : null
}
const YEARS = (arg('years') ?? '2023,2025').split(',')
const ENGINES = (arg('engines') ?? 'pdflatex,xelatex,lualatex,latex').split(',')
const OUT = resolve(arg('out') ?? join(tmpdir(), `ask-cases-${process.pid}`))
const DRAFT = { pdflatex: '-draftmode', xelatex: '-no-pdf', lualatex: '--draftmode', latex: '-draftmode' }

const MAIN = String.raw`\documentclass{article}
\usepackage{hyperref}
\newcommand\kw{}
\newenvironment{keys}{\def\kw{\unskip, }}{\par}
\newcommand\stepme{\refstepcounter{equation}}
\newcommand\withcite{see \cite{b}}
\newcommand\nada{}
\newcommand\later{}
\newcommand\wide{\hspace{2.5em}}
\newcommand\capt{}
\newcommand\incell{\textbf{c}}
\newcommand\myrule{\hline}
\newcommand\openmath{$a}
\newcommand\mypar{\par}
\newcommand\mycr{\\}
\newcommand\mynl{\newline}
\newenvironment{kws}{\par\def\ksep{\unskip\par}}{\par}
\newcommand\lead{\leavevmode}
\expandafter\def\csname takeone\endcsname#1{}
\newcommand\twol[1]{}
\newcommand\anchor{\phantomsection}
\newcommand\myitem[1]{\item[#1]}
\newcommand\parrule{\par\noindent\rule{\linewidth}{0.4pt}}
\newcommand\noisyA{\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA\zzA}
\newcommand\noisyB{\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB\zzB}
\begin{document}
\tableofcontents
\section{One \nada}\label{s1}
Text \cite{a} and \withcite{} here, \nada{} and \capt{} in the text.
Here \openmath{} b, in \nameref{s1}.

\begin{keys}alpha \kw beta \kw gamma\end{keys}

\begin{equation}x\label{e1}\end{equation}
Words \stepme{} after.\label{after} A gap \wide{} there.

\begin{table}\begin{tabular}{ll} Name & Value \\ \myrule alpha & beta \incell \\ \end{tabular}\end{table}

\begingroup\small A group of the paragraph's own.\endgroup{} Then two noisy ones \noisyA{} and \noisyB{} in one paragraph.

Words that \mypar{} end here, a line \mycr{} cut, another \mynl{} too.

\begin{kws}alpha \ksep beta \ksep gamma\end{kws}

\lead{} A paragraph a macro begins, and a word \takeone x taken, and \twol{one
two} lines.

\anchor{}
A paragraph after an anchor.

Words that end where \medbreak and words that a rule \parrule{} ends.

\begin{itemize}
\myitem{(A)} An item a macro of the paper's begins between paragraphs, \myitem{(B)} and one it begins in a paragraph.
\end{itemize}

\begin{figure}\caption{A caption \capt}\label{f1}\end{figure}
\renewcommand\later{Late}Then \later{} again.

\bibliographystyle{unsrt}
\bibliography{refs}
\end{document}
`
const BIB = `@misc{a, author = {A. Author}, title = {First}, year = {2020}}
@misc{b, author = {B. Author}, title = {Second}, year = {2021}}
`
/** each sample's answer where the document uses it: `inked` set some ink, `inkless` set none, `kept` answered and not inkless:
 *  a paragraph's or a line's end where a paragraph uses it (two lines there, or a line and a box) */
const WANT = {
  '\\kw': 'inked',
  '\\later{}': 'inked',
  '\\withcite{}': 'inked',
  '\\incell': 'inked',
  // (answered: under XeTeX's and dvipdfmx's drivers hyperref's anchor for the counter is a \\special, which the ink section's
  // reading takes as no inkless node; under pdfTeX and LuaTeX a \\pdfdest, which it does)
  '\\stepme{}': 'answered',
  '\\nada{}': 'inkless',
  '\\capt{}': 'inkless',
  '\\wide{}': 'inkless',
  // (in a section's title alone: not asked there)
  '\\nada': undefined,
  // (in a caption: asked there, an empty macro inkless)
  '\\capt': 'inkless',
  // (a row's rule at a row's start: not asked there, where a token of ours would begin a cell before its \\hline)
  '\\myrule': undefined,
  // (a paragraph's end or a line's where it is used, which sets no ink: inkless, whatever lines its box holds (the coordinator's
  // ruling of 2026-11-16, lane cm-fix: the paragraph or the line it ends is TeX's own statement, the paragraph points))
  '\\mypar{}': 'inkless',
  '\\mycr{}': 'inkless',
  '\\mynl{}': 'inkless',
  '\\ksep': 'inkless',
  '\\medbreak': 'inkless',
  // (one that ends the paragraph and sets a rule after it: its ink)
  '\\parrule{}': 'inked',
  // (an \item a macro of the paper's makes, asked between paragraphs and in a paragraph: the label LaTeX sets at the next
  // paragraph's start, through \everypar, which the ask goes on into: its ink)
  '\\myitem{(A)}': 'inked',
  '\\myitem{(B)}': 'inked',
  // (a paragraph's start where it is used, between paragraphs: a line of no ink, our own point in its indent box)
  '\\lead{}': 'inkless',
  // (a macro that reads past its own source, which the front end does not know takes an argument: what it sets at its use
  // is not measured on the ask's own tokens; no answer)
  '\\takeone': undefined,
  // (a sample whose source spans lines: not asked, so that no line moves)
  '\\twol{one\ntwo}': undefined,
  // (hyperref's anchor between paragraphs: its destination in the vertical list, which takes no place: under pdfTeX and LuaTeX
  // a \\pdfdest, inkless; under XeTeX's and dvipdfmx's drivers a \\special, which the reading does not know: answered)
  '\\anchor{}': { pdflatex: 'inkless', lualatex: 'inkless', xelatex: 'answered', latex: 'answered' },
}

// The captions' cases: a macro of the paper's in a caption is asked there, its answer read once and right, and nothing LaTeX
// copies from a caption (the .aux's label and its nameref title, the .lof's and the .lot's entry, hyperref's .out) or sets from
// those copies (the lists of figures and tables, a \nameref in the text) holds or sets an ask. The macros' texts have no
// ligature (the ask's text is read only where TeX states every glyph as itself), and each is first used in its caption
const CAPTIONS = String.raw`\documentclass[twocolumn]{article}
\usepackage{hyperref}
\newcommand\beveco{Best viewed in color.}
\newcommand\caplong{a macro in a long caption}
\newcommand\capopt{in the long one}
\newcommand\captab{of~a table}
\newcommand\capwide{across both columns}
\newcommand\capfloat{on a page of its own}
\newcommand\capnone{}
\begin{document}
\tableofcontents
\listoffigures
\listoftables
\section{One}\label{s1}
Text that names Figure~\ref{f1}, \nameref{f1}, \nameref{f2}, \nameref{f3}, \nameref{t1}, \nameref{f4}, \nameref{f5} and \nameref{f6}.
\begin{figure}\centering\rule{1cm}{1cm}\caption{Short. \beveco}\label{f1}\end{figure}
\begin{figure}\caption{A caption longer than the line of its column, so that LaTeX sets it as a paragraph after it measured it in a box, with \caplong{} in its middle and more words after it.\capnone}\label{f2}\end{figure}
\begin{figure}\caption[A short entry]{The long caption, \capopt.}\label{f3}\end{figure}
\begin{table}\caption{A table's caption \captab.}\label{t1}\centering\begin{tabular}{l}x\end{tabular}\end{table}
\begin{figure*}\centering\rule{2cm}{1cm}\caption{A wide figure's caption \capwide.}\label{f4}\end{figure*}
\begin{figure}[p]\centering\rule{1cm}{1cm}\caption{A float page's caption \capfloat.}\label{f5}\end{figure}
\begin{figure}\centering\rule{1cm}{1cm}\caption{A caption that holds its own label\label{f6} and names Figure~\ref{f1}.}\end{figure}
More text after the floats.
\end{document}
`
const SUBCAPTIONS = String.raw`\documentclass{article}
\usepackage{caption}
\usepackage{subcaption}
\usepackage{hyperref}
\newcommand\subA{the opening part}
\newcommand\subB{a boxed part}
\newcommand\subE{a part by command}
\newcommand\capD{the whole picture}
\newcommand\capC{a caption outside its box}
\begin{document}
\listoffigures
\section{One}
Text that names \nameref{fa}, \nameref{fb}, \nameref{fe}, \nameref{fd} and \nameref{fc}.
\begin{figure}\centering
\begin{subfigure}{0.3\linewidth}\centering\rule{1cm}{1cm}\caption{Of \subA.}\label{fa}\end{subfigure}
\subcaptionbox{Of \subB.\label{fb}}{\rule{1cm}{1cm}}
\begin{minipage}{0.3\linewidth}\centering\rule{1cm}{1cm}\subcaption{Of \subE.}\label{fe}\end{minipage}
\caption{Of \capD, with \subref{fa}.}\label{fd}
\end{figure}
\begin{center}\rule{1cm}{1cm}\captionof{figure}{Of \capC.}\label{fc}\end{center}
More text.
\end{document}
`
/** the papers: each one's files, the answers and texts its samples must get (a text: what TeX states the sample sets, read
 *  only where it states every glyph as itself, its word spaces kept), the files the base's first pass must write, and the
 *  samples asked that TeX passes over where they stand (asked in the plan, never in the log) */
const PAPERS = [
  { name: 'main', main: MAIN, bib: BIB, want: WANT, texts: {}, wrote: ['main.bbl', 'main.aux', 'main.toc'], passed: ['\\myrule'] },
  {
    name: 'captions',
    main: CAPTIONS,
    want: {
      '\\beveco': 'inked',
      '\\caplong{}': 'inked',
      '\\capnone': 'inkless',
      '\\capopt': 'inked',
      '\\captab': 'inked',
      '\\capwide': 'inked',
      '\\capfloat': 'inked',
    },
    texts: {
      '\\beveco': 'Best viewed in color.',
      '\\caplong{}': 'a macro in a long caption',
      '\\capopt': 'in the long one',
      // (a tie: its penalty and its glue, one space)
      '\\captab': 'of a table',
      '\\capwide': 'across both columns',
      '\\capfloat': 'on a page of its own',
    },
    wrote: ['main.aux', 'main.toc', 'main.lof', 'main.lot'],
    passed: [],
  },
  {
    name: 'subcaptions',
    main: SUBCAPTIONS,
    // (\\subref{fa}: undefined in the first pass, where the ask is read: "??", inked, no text stated)
    want: { '\\subA': 'inked', '\\subB': 'inked', '\\subE': 'inked', '\\capD': 'inked', '\\subref{fa}': 'inked', '\\capC': 'inked' },
    texts: {
      '\\subA': 'the opening part',
      '\\subB': 'a boxed part',
      '\\subE': 'a part by command',
      '\\capD': 'the whole picture',
      '\\capC': 'a caption outside its box',
    },
    wrote: ['main.aux', 'main.lof'],
    passed: [],
  },
].map((p) => {
  const files = new Map([
    ['main.tex', new TextEncoder().encode(p.main)],
    ...(p.bib ? [['refs.bib', new TextEncoder().encode(p.bib)]] : []),
  ])
  const paper = LIVE.openPaper(files)
  const samples = MARKS.inkSamples(paper.units)
  // (the loop's first pass: the marked files, the statements after the layout marks; with the asks where they are known)
  const marked = (asks) => LIVE.originalFiles(paper, { layout: MARKS.LAYOUT_CLASSES, statements: true, asks })
  const asked = LIVE.askPlan ? LIVE.askPlan(paper.project, samples) : { at: new Map(), asked: [] }
  return { ...p, files, asked, sides: { base: marked(null), asks: marked(asked) } }
})
const NM = new URL('../../../node_modules/pdfjs-dist/', import.meta.url).pathname
/** every text item of a PDF, its page, its string and where it stands */
const itemsOf = async (file) => {
  if (!existsSync(file)) return null
  const task = getDocument({ data: new Uint8Array(readFileSync(file)), verbosity: 0, cMapUrl: `${NM}cmaps/`, cMapPacked: true, standardFontDataUrl: `${NM}standard_fonts/`, useSystemFonts: false })
  const doc = await task.promise
  const out = []
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent()
    for (const it of tc.items) if ('str' in it) out.push(`${p}|${it.str}|${it.transform.map((x) => x.toFixed(2)).join(',')}`)
  }
  await task.destroy()
  return out
}

let bad = 0
const FILES = ['main.aux', 'main.toc', 'main.lof', 'main.lot', 'main.out']
const latin1 = (b) => new TextDecoder('latin1').decode(b)
for (const year of YEARS) {
  const image = compileImageRef(process.env, year)
  await checkCompileImage(image, [])
  const dir = join(OUT, year)
  rmSync(dir, { recursive: true, force: true })
  // (each side's pass as the host makes it, and its copy made into a PDF)
  for (const p of PAPERS)
    for (const [side, over] of Object.entries(p.sides))
      for (const e of ENGINES)
        for (const d of [join(dir, p.name, `${side}-${e}`), join(dir, p.name, `${side}-${e}-pdf`)]) {
          mkdirSync(d, { recursive: true })
          for (const [path, b] of [...p.files, ...over]) writeFileSync(join(d, path), b)
        }
  const docker = (script) => {
    writeFileSync(join(dir, 'run.sh'), `${script}\ntrue\n`)
    execFileSync(
      'docker',
      ['run', '--rm', '--network', 'none', '-e', 'SOURCE_DATE_EPOCH=1700000000', '-e', 'FORCE_SOURCE_DATE=1', '-v', `${dir}:/work`, '-w', '/work', image, 'sh', 'run.sh'],
      { stdio: 'ignore', timeout: 1_800_000 },
    )
  }
  const tex = (e, draft) =>
    `timeout 120 ${e} ${draft ? DRAFT[e] : ''} -interaction=nonstopmode main.tex >/dev/null 2>&1${!draft && e === 'latex' ? '; dvipdfmx -q main.dvi >/dev/null 2>&1' : ''}`
  // (the first pass as the host makes it, then BibTeX; its files kept as `1-…`; its copy not a draft)
  const keep = `for f in main.log ${FILES.join(' ')}; do [ -f $f ] && cp $f 1-$f; done`
  docker(
    ENGINES.map((e) => `for d in */base-${e}/ */asks-${e}/; do (cd "$d" && ${tex(e, true)}; bibtex main >/dev/null 2>&1; ${keep}); done\nfor d in */*-${e}-pdf/; do (cd "$d" && ${tex(e, false)}); done`).join('\n'),
  )
  // (the second pass as the host makes it: the marked files without the asks, the files the first pass wrote with every ask's
  // wrapper taken out)
  const unasked = new Map()
  for (const p of PAPERS)
    for (const e of ENGINES) {
      const a = join(dir, p.name, `asks-${e}`)
      const got = { taken: 0, left: 0 }
      for (const f of FILES) {
        if (!existsSync(join(a, f))) continue
        const r = MARKS.withoutAsks(latin1(readFileSync(join(a, f))), p.asked.asked)
        got.taken += r.taken
        got.left += r.left
        writeFileSync(join(a, f), Buffer.from(r.text, 'latin1'))
      }
      unasked.set(`${p.name}|${e}`, got)
      for (const [path, b] of p.sides.base) writeFileSync(join(a, path), b)
    }
  docker(ENGINES.map((e) => `for d in */base-${e}/ */asks-${e}/; do (cd "$d" && ${tex(e, false)}); done`).join('\n'))
  /** each sample's texts stated under any engine, by paper */
  const stated = new Map(PAPERS.map((p) => [p.name, new Set()]))
  for (const p of PAPERS)
    for (const e of ENGINES) {
      const a = join(dir, p.name, `asks-${e}`), b = join(dir, p.name, `base-${e}`)
      const { asked } = p
      const faults = []
      const read = (d, f) => (existsSync(join(d, f)) ? readFileSync(join(d, f), 'latin1') : null)
      for (const f of p.wrote) if (read(b, f === 'main.bbl' ? f : `1-${f}`) === null) faults.push(`the base wrote no ${f}`)
      // (the files the first pass wrote, each ask's wrapper taken out, none left; and after the second pass: the same bytes both
      // ways, or written by neither)
      const { taken, left } = unasked.get(`${p.name}|${e}`)
      if (left) faults.push(`${left} wrappers left in the files the first pass wrote`)
      if (read(a, 'main.bbl') !== read(b, 'main.bbl')) faults.push('main.bbl differs with the asks')
      for (const f of FILES) {
        const x = read(a, `1-${f}`)
        if ((x === null ? null : MARKS.withoutAsks(x, asked.asked).text) !== read(b, `1-${f}`)) faults.push(`1-${f} differs with the asks, its wrappers taken out`)
        if (read(a, f) !== read(b, f)) faults.push(`${f} differs after the second pass`)
      }
      const logs = { 1: [read(a, '1-main.log') ?? '', read(b, '1-main.log') ?? ''], 2: [read(a, 'main.log') ?? '', read(b, 'main.log') ?? ''], '1 (its PDF)': [read(`${a}-pdf`, 'main.log') ?? '', read(`${b}-pdf`, 'main.log') ?? ''] }
      // (the errors TeX met outside the asks' own rows, against the base's: the paper's own, as many; and both ran through)
      const outside = (t) => {
        let inAsk = false
        return t.split('\n').filter((l) => {
          if (/^LAYOUT-PROBE 1 ink-at /.test(l)) inAsk = true
          else if (/^LAYOUT-PROBE 1 ink-end /.test(l)) inAsk = false
          return !inAsk && /^! (?!OK\.)/.test(l)
        })
      }
      for (const [n, [log, baseLog]] of Object.entries(logs)) {
        const errors = outside(log), baseErrors = outside(baseLog)
        if (errors.length !== baseErrors.length) faults.push(`TeX pass ${n}: ${errors.length} errors outside the asks, the base ${baseErrors.length}: ${errors.filter((x) => !baseErrors.includes(x)).slice(0, 3).join(' | ')}`)
        if (!completeLog(log) || !completeLog(baseLog)) faults.push(`pass ${n} did not run through`)
      }
      // (every text item of the first pass's PDF, the asks in it, and of the second's, where it stands without the asks)
      for (const [n, x, y] of [['first', `${a}-pdf`, `${b}-pdf`], ['second', a, b]]) {
        const [ia, ib] = [await itemsOf(join(x, 'main.pdf')), await itemsOf(join(y, 'main.pdf'))]
        if (!ia || !ib) faults.push(`the ${n} pass made no PDF`)
        else if (ia.join('\n') !== ib.join('\n')) {
          const k = ia.findIndex((v, i) => v !== ib[i])
          faults.push(`the ${n} pass's text items differ with the asks (${ia.length} and ${ib.length}; the first at ${k}: ${ia[k]} | ${ib[k]})`)
        }
      }
      const log = logs[1][0]
      const uses = MARKS.useAnswersOf(log, asked.asked)
      const got = Object.fromEntries([...uses.inkless.map((s) => [s, 'inkless']), ...uses.inked.map((s) => [s, 'inked'])])
      for (const [s, wanted] of Object.entries(p.want)) {
        const want = wanted && typeof wanted === 'object' ? wanted[e] : wanted
        if (want === 'answered' ? got[s] === undefined : want === 'kept' ? got[s] !== 'inked' : got[s] !== want)
          faults.push(`${s}: ${got[s] ?? 'no answer'}, not ${want ?? 'no answer'}`)
      }
      // (a text stated is the one the case names, never another; one stated under no engine is a fault of the year's)
      const told = new Map(uses.texts ?? [])
      for (const [s, t] of told) {
        if (s in p.texts && t !== p.texts[s]) faults.push(`${s}: text ${JSON.stringify(t)}, not ${JSON.stringify(p.texts[s])}`)
        if (s in p.texts && t === p.texts[s]) stated.get(p.name).add(s)
      }
      // (a piece that opens or closes the paragraph's own group is never asked: marks.ts askable)
      for (const s of ['\\begingroup', '\\endgroup']) if (asked.asked.includes(s)) faults.push(`${s} asked`)
      // (no line of any file moved by the asks)
      for (const [path, x] of p.sides.asks)
        if (latin1(x).split('\n').length !== latin1(p.sides.base.get(path)).split('\n').length) faults.push(`${path}: the asks moved its lines`)
      const count = (t) => asked.asked.map((_, i) => (t.match(new RegExp(`^LAYOUT-PROBE 1 ink-at ${i}$`, 'gm')) ?? []).length)
      // (at most once each in the first pass: a sample TeX passes over where it stands, between an alignment's rows, is not asked
      // there; a caption LaTeX measures and sets again asks once; nothing in the second, which defines no \axtask)
      const once = count(log), again = count(logs[2][0])
      if (once.some((n) => n > 1)) faults.push(`asked more than once: ${JSON.stringify(once)}`)
      if (again.some((n) => n > 0)) faults.push(`the second pass asked: ${JSON.stringify(again)}`)
      for (const s of p.passed) if (!asked.asked.includes(s) || once[asked.asked.indexOf(s)] !== 0) faults.push(`${s} asked where TeX passes over it`)
      console.log(`${faults.length ? 'FAIL' : 'ok  '} ${year} ${p.name} ${e}: asked ${asked.asked.length} (${asked.asked.join(' ')}); wrappers taken out ${taken}; ${JSON.stringify(got)}; texts ${JSON.stringify(uses.texts ?? [])}${faults.length ? `; ${faults.join('; ')}` : ''}`)
      if (faults.length) bad++
    }
  for (const p of PAPERS)
    for (const s of Object.keys(p.texts))
      if (!stated.get(p.name).has(s)) {
        console.log(`FAIL ${year} ${p.name}: ${s} stated under no engine`)
        bad++
      }
}
console.log(bad ? `${bad} failed` : 'all held')
process.exit(bad ? 1 : 0)
