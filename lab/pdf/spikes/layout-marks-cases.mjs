// lab/pdf/spikes/layout-marks-cases.mjs
// The layout marks under TeX (src/pdf-reader/engine/layout/marks.mjs, LAYOUT_TEX and layoutMarking): small documents
// compiled natively in Docker, each one twice — v0, the marked original as the run makes it today (live.mjs
// originalFiles with lines), and v1, the same with the layout marks of every class — each case one way a mark could move
// a line of a paper, set a mark where the body does not set the text, or change what TeX writes to a file. pdfLaTeX
// unless a case names another engine. Exits non-zero on a failure; a finding (XeTeX's cells) is printed, never failed.
// The stream's own cases (Task 6b): the documents of the stream spike, each with its points and without them, under
// pdfLaTeX and XeLaTeX (and one under LuaLaTeX, a note): every glyph, box and destination where it was, the marks file
// the same but for its new fields, and each named piece's own ink by its points (layout/stream.mjs), checked by its
// characters and rules.
// The names' cases (D1a): babel's named headings marked (marks.mjs NAMES_TEX, literalNames), each under pdfLaTeX and
// XeLaTeX, with hyperref and without: every text item where v0 has it, the log the run reads unchanged, and each name's
// two marks on its glyphs.
// The DVI cases (R1 item 5): a paper arXiv compiles with `latex` (its 00README's compiler), compiled as the host compiles it,
// latex in DVI mode, the DVI made a PDF by dvipdfmx, its marks xdvipdfmx's specials (latex-front.mjs DVI_MARK_DEF, marks.mjs
// DVI_LAYOUT_TEX): the documents that stay, each under latex, every text item where v0 has it and the marks there; the
// stream's under latex, every glyph and box where the compile with no point has it and each piece owning its own ink.
// The wrappers' case: a book whose paper macros end in \chapter or \section, their arguments before the title
// (2106.10165's \strangechapter{$\infty$}{…}), and displays the walker reads as prose or as the paper's own environment
// (2310.20360's eqsplit, \bfm_1): v0 and v1 set with no error in three passes, the contents as v0's.
//   pnpm exec tsx lab/pdf/spikes/layout-marks-cases.mjs            (ONLY=stream: the stream's cases alone; ONLY=names:
//                                                                  the names' alone; ONLY=unmark: \axt@unmark's alone;
//                                                                  ONLY=wrappers: the wrappers' alone; ONLY=lost: the LOST
//                                                                  survey's, an inline formula first after a display, a
//                                                                  piece sure to set something first after one, a
//                                                                  superscript or a box glued to a word, a
//                                                                  display group and a display at a page's foot; ONLY=runin:
//                                                                  the run-in leads' stream case, F; ONLY=dvi: the DVI
//                                                                  cases alone, every document under latex; ONLY=soul:
//                                                                  soul's groups alone, marked by the rebuilt engine;
//                                                                  ONLY=shared: the names shared with the packages alone;
//                                                                  ONLY=front: the front matter environments alone;
//                                                                  CASES=<regex>: of the rebuilt groups, the documents so
//                                                                  named; HYPER=0: none of them with hyperref)
// NATIVE_TEX=1 compiles with this machine's TeX Live in place of Docker's (lab/pdf/spikes/native-tex/: its NATIVE_TEX_BIN,
// NATIVE_TEXMFLOCAL and NATIVE_TEXMFVAR), the jobs one after another as in the container; a compile so is not the image's
// package versions byte for byte
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { lastTexLog, latin1, latin1Bytes } from '../../../src/pdf-reader/engine/source/latex-front.mjs'
import { pageInk, unreadOf } from '@readarxiv/engine'
import { NAME_KEYS } from '../../../src/pdf-reader/engine/layout/names.mjs'
import { classOf, DVI_POINTS_TEX, encodeLayoutMarks, layoutMarking, layoutMarksOf, MARK_CLASSES, POINTS_TEX, probeSamples, readMarkProbe, readNameProbe } from '../../../src/pdf-reader/engine/layout/marks.mjs'
import { OWNED, OWNED_HOW } from '../../../src/pdf-reader/engine/layout/stream.mjs'
import { boxDiff, pageBoxes } from './layout-marks-compare.mjs'
import { openPaper, originalFiles, probeFiles } from '../../../src/pdf-reader/engine/pipeline/live.mjs'
import { checkCompileImage, COMPILE_IMAGE, PLATFORM } from './compile-image.mjs'
import { carrySamples, completeCalled, MARK_CLASSES as REBUILT_CLASSES, probeSamples as rebuiltSamples, readDisplayProbe, readInkAnswers, readMarkProbe as rebuiltSwitches } from '../../../packages/engine/src/marks/marks.ts'
import { openPaper as openRebuilt, originalFiles as rebuiltFiles, probeFiles as rebuiltProbe } from '../../../packages/engine/src/compile/live.ts'

// (the image of the pin or COMPILE_IMAGE, here as the compile cache keys name it)
await checkCompileImage()

let failed = 0
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${detail}`}`) }
/** the run-in leads' stream case alone (F) */
const RUNIN_ONLY = process.env.ONLY === 'runin'
/** the stream's own cases alone (F's alone with RUNIN_ONLY) */
const STREAM_ONLY = process.env.ONLY === 'stream' || RUNIN_ONLY
/** the names' cases alone */
const NAMES_ONLY = process.env.ONLY === 'names'
/** \axt@unmark's case alone */
const UNMARK_ONLY = process.env.ONLY === 'unmark'
/** the wrappers' case alone */
const WRAPPERS_ONLY = process.env.ONLY === 'wrappers'
/** the LOST survey's cases alone */
const LOST_ONLY = process.env.ONLY === 'lost'
/** the DVI cases alone: every document under latex */
const DVI_ONLY = process.env.ONLY === 'dvi'
/** soul's groups alone (SOUL) */
const SOUL_ONLY = process.env.ONLY === 'soul'
/** the names shared with the packages alone (SHARED) */
const SHARED_ONLY = process.env.ONLY === 'shared'
/** the front matter environments alone (FRONT) */
const FRONT_ONLY = process.env.ONLY === 'front'
/** this machine's TeX Live in place of Docker's */
const NATIVE = process.env.NATIVE_TEX === '1'
const dir = mkdtempSync(join(tmpdir(), 'layout-marks-cases-'))

// ---------------------------------------------------------------- the documents
const WORDS = ['we', 'show', 'that', 'the', 'considerably', 'larger', 'model', 'of', 'a', 'results', 'in', 'an', 'experimental', 'setting', 'is']
/** prose of `n` phrases of two to six words, `put(i)` after the i-th: the marks fall at every place of a line, its end among them */
const prose = (n, put) => Array.from({ length: n }, (_, i) => `${Array.from({ length: 2 + (i % 5) }, (_, j) => WORDS[(i * 7 + j * 3) % WORDS.length]).join(' ')}${put(i)}`).join(' ')
const BIB = String.raw`\begin{thebibliography}{9}
\bibitem[Author(2020)]{a} A. Author. A title of a paper. 2020.
\bibitem[Bauthor(2021)]{b} B. Bauthor. Another title. 2021.
\end{thebibliography}`
const doc = (pre, body, cls = '\\documentclass{article}') => `${cls}\n${pre}\n\\begin{document}\n${body}\n\\end{document}\n`
/** each piece first in the paragraph TeX resumes after a display, `\\[ \\]` and amsmath's equation in turn, text after it; then
 *  (`ending`) the last one again, ending its paragraph there */
const afterDisplays = (pieces, ending = true) => `${pieces.map((p, i) => `${prose(5, () => '')} gives\n${i % 2 ? `\\begin{equation} a_{${i}} = b \\end{equation}` : `\\[ a_{${i}} = b \\]`}\n${p} holds ${prose(5, () => '')}`).join('\n')}${ending ? `\n\n${prose(4, () => '')}\n\\[ c = d \\]\n${pieces.at(-1)}\n\n${prose(4, () => '')}` : ''}`
/** each piece ending the paragraph TeX resumes after a display, `\\[ \\]` and amsmath's equation in turn */
const endings = pieces => pieces.map((p, i) => `${prose(5, () => '')} gives\n${i % 2 ? `\\begin{equation} a_{${i}} = b \\end{equation}` : `\\[ a_{${i}} = b \\]`}\n${p}\n\n`).join('') + prose(4, () => '')
/** the engines a case of the carrier runs under (latex is added to every case) */
const ENGINES3 = ['pdflatex', 'xelatex', 'lualatex']

/** the documents whose every text item must stay where it is, each also with hyperref loaded */
const STAY = {
  'cite.sty': doc('\\usepackage{cite}', `${prose(24, i => [' \\cite{a}', '~\\cite{b}', ' \\cite{a,b}.', ' \\cite{a} and'][i % 4])}\n\n${prose(12, i => (i % 2 ? ' \\cite{b},' : ' \\cite{a}'))}\n\n${BIB}`),
  'cite.sty [super]': doc('\\usepackage[super]{cite}', `${prose(24, i => (i % 2 ? ' \\cite{a} and' : '~\\cite{b} we'))}\n\n${BIB}`),
  'a tie before \\ref': doc('\\usepackage{amsmath}', `\\begin{figure}[t]\\centering\\rule{2cm}{1cm}\\caption{A figure.}\\label{f}\\end{figure}\n${prose(24, i => (i % 3 === 0 ? ' Fig.~\\ref{f}' : i % 3 === 1 ? ' see~\\eqref{e}' : ' and Section~\\ref{s}'))}\n\\section{More}\\label{s}\n\\begin{equation}a=b\\label{e}\\end{equation}`),
  '\\xspace after a paper\'s macro': doc('\\usepackage{xspace}\\newcommand\\bert{BERT\\xspace}', `${prose(30, i => [' \\bert words', ' \\bert.', ' \\bert, then', ' with \\bert'][i % 4])}`),
  'a macro reading an optional argument by \\@ifnextchar[ after it': doc('\\makeatletter\\newcommand\\opt{\\@ifnextchar[\\opt@x{\\opt@x[none]}}\\def\\opt@x[#1]{opt(#1)}\\makeatother', `${prose(24, i => (i % 2 ? ' \\opt[a] then' : ' \\opt and'))}`),
  // a caption's text, its start and its end stated by TeX (marks.ts POINTS `ks`, `kz`), the caption a macro of the paper's own sets, in
  // which no piece has a mark: what a node at either end could move, on one line, which the class centres, and on several. `\label`
  // first in the text looks at the space before it; `\xspace` last in it at the token after it (a group's end in a box a class measures
  // its caption in, the third); a box, two spaces, a formula, a line break that stays. A group first in it that holds a
  // conditional, a `\protect` or a `\relax`, which a test of the text may run. And a caption with no text, whose separator
  // caption.sty and AMS's classes leave out, each by a test of its own
  ...Object.fromEntries(Object.entries({
    'LaTeX\'s': [''], 'caption.sty\'s, hung': ['\\usepackage[format=hang,labelsep=period]{caption}\\usepackage{subcaption}'], 'AMS\'s': ['', '\\documentclass{amsart}'],
    'a class\'s': ['\\makeatletter\\def\\@makecaption#1#2{\\setbox\\@tempboxa\\hbox{#1: #2}\\ifdim\\wd\\@tempboxa>\\hsize #1: #2\\par\\else\\hbox to\\hsize{\\hfil\\box\\@tempboxa\\hfil}\\fi}\\makeatother'],
  }).map(([whose, [pre, cls]]) => [`a caption's text to its ends, ${whose}`, { engines: ENGINES3, src: doc(`\\usepackage{xspace}${pre}\\newcommand\\bert{BERT\\xspace}\\newcommand\\panel[1]{\\begin{figure}[h]\\centering\\rule{2cm}{1cm}\\caption{#1}\\end{figure}}`,
    `${['\\bert', 'on \\mbox{a box}', '{on two spaces } ', 'on $x_1$', 'on a break \\\\'].flatMap(end => ['One line of it ', `\\label{a} ${prose(3, () => '')} `].map(t => `\\panel{${t}${end}}`)).join('\n')}\n${['{\\protect\\bf One} line of it', '{\\iftrue One\\else Two\\fi} line of it', '{\\relax One line of it}', '\\protect\\textbf{One} line of it'].map(t => `\\panel{${t}}`).join('\n')}\n\\panel{\\label{b} One line}\n\\panel{}\n${prose(6, () => ' $x$')}`, cls) }])),
  'an inline formula opening a paragraph': doc('', Array.from({ length: 6 }, (_, i) => `$x_${i}$ is ${prose(8, j => (j % 3 ? '' : ` $y_${j}$`))}`).join('\n\n')),
  // two displays in a row: TeX drops the empty paragraph between them, which a mark would keep (2608.20051)
  'two displays in a row': { engines: ENGINES3, src: doc('\\usepackage{amsmath}', `${prose(6, () => '')} define\n\\[ a = b \\]\n\\[ c = d \\]\n\\begin{equation} e = f \\end{equation}\n$$ g = h $$\n${prose(6, () => '')}`) },
  // an inline formula first in the paragraph TeX resumes after a display: its opening mark is set on that empty list
  // (\\axtpmm), which no line is made of and no \\ignorespaces is cut short by: the formula's math-on follows at once
  // (the LOST survey of 2026-10-15: 2608.16117's $\\hat r^\\alpha$ and $(a_1,a_2,a_3)$); a display after a display and
  // then a formula, the display without one
  // (XeLaTeX too: its \special is the same kind of node as pdfTeX's, so the mark on the empty list is as harmless there)
  'an inline formula first after a display': { engines: ['pdflatex', 'xelatex'], src: doc('\\usepackage{amsmath}', `${prose(6, () => '')} define\n\\[ a = b \\]\n$\\hat r^\\alpha$ is ${prose(6, () => '')}\n\\begin{equation} c = d \\end{equation}\n\\( z_0 \\) holds ${prose(6, () => '')}\n\\begin{align} e &= f \\end{align}\n\\begin{equation*} g = h \\end{equation*}\n\\ensuremath{\\theta} and ${prose(6, () => '')}\n\n${prose(4, () => '')} \\[ p = q \\] $x$, and \\[ u = v \\]\n$$ w = 1 $$\n$y$ ${prose(4, () => '')}`) },
  // a superscript or a box glued to a word, whose opening mark LAYOUT_TEX sets in a box of its own (\\axt@boxy): TeX hyphenates
  // no word a box or a formula follows, and kerns no letter with either (an author's affiliations, 2610.21924v1 u1); two
  // columns, so that the glued words stand at many lines' ends
  'a superscript or a box glued to a word': { engines: ['pdflatex', 'xelatex'], src: doc('', `${prose(40, i => ['\\textsuperscript{1}', '\\textsuperscript{2,*} and', '\\mbox{$^3$}', '\\textsuperscript{$\\dagger$},'][i % 4])}\n\n\\begin{center}Ann Author\\textsuperscript{1} \\quad Bo Writer\\textsuperscript{1,2,*}\\end{center}`, '\\documentclass[twocolumn]{article}') },
  // amsmath's \\] ends in \\ignorespaces, which skips a macro that sets nothing and the line end after it; a mark set
  // there would end the skip, and the next line begin with a space (2608.29782's \\delete{…} after a display)
  // every piece but a display that stands first in the paragraph TeX resumes after a display, whatever its class and whether it
  // sets ink: its opening mark \\axtpmd, its point in a carrier (marks.ts CARRY_TEX) the paragraph takes back where the piece set
  // nothing; each form first in a paragraph after `\\[ \\]` and after an equation, then ending its paragraph there. 'a piece first
  // after a display: …': every point stands (the check below); 'a paper's macro first after a display: …': text after each, every
  // point stands; '… ending its paragraph': the points of the pieces that set nothing taken back with their carriers, the empty
  // paragraph TeX drops dropped. Under pdfLaTeX, XeLaTeX, LuaLaTeX and latex, with hyperref and without (2601.06943v2 p5)
  'a piece first after a display: latex.ltx\'s \\cite': { engines: ENGINES3, src: doc('\\usepackage{amsmath}', `${afterDisplays(['\\cite{a}', '\\cite{b,a}', '\\cite{zz}', '\\cite{}'])}\n${BIB}`) },
  'a piece first after a display: cite.sty\'s \\cite': { engines: ENGINES3, src: doc('\\usepackage{amsmath}\\usepackage{cite}', `${afterDisplays(['\\cite{a}', '\\cite{b,a}', '\\cite{zz}'])}\n${BIB}`) },
  'a piece first after a display: cite.sty [super]\'s \\cite': { engines: ENGINES3, src: doc('\\usepackage{amsmath}\\usepackage[super]{cite}', `${afterDisplays(['\\cite{a}', '\\cite{b,a}', '\\cite{zz}'])}\n${BIB}`) },
  'a piece first after a display: natbib\'s citations': { engines: ENGINES3, src: doc('\\usepackage{amsmath}\\usepackage{natbib}', `${afterDisplays(['\\citep{a}', '\\citet{b}', '\\citealp{a}', '\\citealt{b}', '\\Citet{a}', '\\citep*{b}', '\\citeauthor{a}', '\\citep{zz}'])}\n${BIB}`) },
  'a piece first after a display: biblatex\'s citations': { engines: ENGINES3, src: doc('\\usepackage{amsmath}\\usepackage{biblatex}', afterDisplays(['\\parencite{a}', '\\textcite{b}', '\\autocite{a}', '\\cite{b}', '\\Cite{a}', '\\cites{a}{b}', '\\citeauthor{a}'])) },
  'a piece first after a display: a reference': { engines: ENGINES3, src: doc('\\usepackage{amsmath}\\usepackage{hyperref}\\usepackage{cleveref}', `\\label{top}${prose(6, () => '')}\n\\section{Words}\\label{s}\n\\begin{figure}[h]\\centering\\rule{2cm}{1cm}\\caption{A figure.}\\label{f}\\end{figure}\n\\begin{equation} x = y \\label{e} \\end{equation}\n${afterDisplays(['\\ref{f}', '\\ref{top}', '\\nameref{top}', '\\autoref*{top}', '\\autoref{zz}', '\\cref{zz}', '\\autoref{top}', '\\cref{top}', '\\pageref*{s}', '\\cref*{s}', '\\Cref{e}', '\\pageref{f}', '\\cref{f}', '\\autoref{f}'])}`) },
  'a piece first after a display: \\pageref, and \\ref, with no package': { engines: ENGINES3, src: doc('\\usepackage{amsmath}', `\\label{top}${prose(6, () => '')}\n\n\\begin{figure}[h]\\centering\\rule{2cm}{1cm}\\caption{A figure.}\\label{f}\\end{figure}\n\n${afterDisplays(['\\ref{f}', '\\ref{top}', '\\pageref{zz}', '\\pageref{f}'])}`) },
  'a piece first after a display: an equation\'s reference': { engines: ENGINES3, src: doc('\\usepackage{amsmath}', `\\begin{equation} x = y \\label{e} \\end{equation}\n${afterDisplays(['\\eqref{e}', '\\eqref{zz}'])}`) },
  'a piece first after a display: a footnote\'s call': { engines: ENGINES3, src: doc('\\usepackage{amsmath}', afterDisplays(['\\footnote{A note of our own, with words in it.}', '\\footnotemark', '\\footnote{1}'])) },
  'a piece first after a display: a URL and code': { engines: ENGINES3, src: doc('\\usepackage{amsmath}\\usepackage{hyperref}', afterDisplays(['\\url{https://example.org/a/b}', '\\href{https://example.org}{a link}', '\\texttt{code}', '\\url{}', '\\texttt{x_1}'])) },
  // (a carrier and a table's marked cells in one paper: the carrier's TeX takes no name of the cells' statements, \\axt@tec's)
  'a piece first after a display: and a table in the same paper': { engines: ENGINES3, src: doc('\\usepackage{amsmath}', `${afterDisplays(['\\cite{a}', '\\ref{zz}'])}\n\n\\begin{tabular}{ll} a cell of words & another cell of words \\\\ more words here & and the last words \\end{tabular}\n\n${prose(4, () => '')}\n${BIB}`) },
  // (behind a command of no mark: \\noindent, which sets nothing, a \\label's whatsit, a group's brace; the local review's)
  'a piece first after a display: behind a command of no mark': { engines: ENGINES3, src: doc('\\usepackage{amsmath}', `${afterDisplays(['\\noindent\\cite{a}', '\\label{q1}\\cite{b}', '{\\cite{a}}', '\\noindent $x$'])}\n${BIB}`) },
  // (Devin's finding on #667: a second display through a paper's shorthand — \\be … \\ee by \\def or \\newcommand to equation,
  // to \\[ \\], to $$ —, a macro whose body is a display, one nested in another, an environment of the paper's own: never a
  // carrier before one, TeX's display probe or the source reader saying it is a display; text after it, and ending its paragraph)
  'a display of the paper\'s own after a display': { engines: ENGINES3, src: doc('\\usepackage{amsmath}\\def\\be{\\begin{equation}}\\def\\ee{\\end{equation}}\\newcommand\\bs{\\begin{equation*}}\\newcommand\\es{\\end{equation*}}\\newcommand\\bd{\\[}\\newcommand\\ed{\\]}\\def\\bdd{$$}\\def\\edd{$$}\\newcommand\\eqn[1]{\\begin{equation}#1\\end{equation}}\\newcommand\\eqnn[1]{\\eqn{#1}}\\newenvironment{myeq}{\\begin{equation}}{\\end{equation}}', `${afterDisplays(['\\be c = d \\ee', '\\bs c = d \\es', '\\bd c = d \\ed', '\\bdd c = d \\edd', '\\eqn{c = d}', '\\eqnn{c = d}', '\\begin{myeq} c = d \\end{myeq}'])}`) },
  'a piece first after a display: an inline formula': { engines: ENGINES3, src: doc('\\usepackage{amsmath}', afterDisplays(['$x_1$', '\\(y\\)', '\\ensuremath{z}'])) },
  'a piece first after a display: a paper\'s macro that sets ink': { engines: ENGINES3, src: doc('\\usepackage{amsmath}\\newcommand\\name{Name}\\newcommand\\tool[1]{\\textsc{#1}}', afterDisplays(['\\name{}', '\\tool{Tool}', '\\name'])) },
  'a paper\'s macro first after a display: one that sets nothing, text after it': { engines: ENGINES3, src: doc('\\usepackage{amsmath}\\newcommand\\delete[1]{}\\newcommand\\nothing{}', afterDisplays(['\\delete{A passage $x$ set aside.}', '\\nothing', '\\delete{More.}'], false)) },
  'a paper\'s macro first after a display: one that sets a whatsit, glue or a penalty, text after it': { engines: ENGINES3, src: doc('\\usepackage{amsmath}\\makeindex\\newcommand\\lab[1]{\\label{#1}}\\newcommand\\idx[1]{\\index{#1}}\\newcommand\\gap{\\hspace{1em}}\\newcommand\\pen{\\penalty100 }\\newcommand\\nob{\\nobreak}', afterDisplays(['\\lab{l1}', '\\idx{word}', '\\gap', '\\pen', '\\nob'], false)) },
  'a paper\'s macro first after a display: one that reads what stands before it, text after it': { engines: ENGINES3, src: doc('\\usepackage{amsmath}\\usepackage{xspace}\\makeatletter\\newcommand\\us{\\unskip}\\newcommand\\xs{X\\xspace}\\newcommand\\ic{\\/}\\newcommand\\opt{\\@ifnextchar[\\opt@x{\\opt@x[none]}}\\def\\opt@x[#1]{(#1)}\\newcommand\\lb{\\setbox0\\lastbox}\\newcommand\\ls{\\hskip\\lastskip}\\newcommand\\up{\\unpenalty}\\makeatother', afterDisplays(['\\us', '\\xs', '\\ic', '\\opt', '\\opt[a]', '\\lb', '\\ls', '\\up'], false)) },
  'a paper\'s macro first after a display: ending its paragraph': { engines: ENGINES3, src: doc('\\usepackage{amsmath}\\usepackage{xspace}\\makeindex\\makeatletter\\newcommand\\delete[1]{}\\newcommand\\nothing{}\\newcommand\\lab[1]{\\label{#1}}\\newcommand\\idx[1]{\\index{#1}}\\newcommand\\gap{\\hspace{1em}}\\newcommand\\pen{\\penalty100 }\\newcommand\\us{\\unskip}\\newcommand\\xs{X\\xspace}\\newcommand\\ic{\\/}\\newcommand\\lb{\\setbox0\\lastbox}\\newcommand\\ls{\\hskip\\lastskip}\\newcommand\\up{\\unpenalty}\\newcommand\\pp{\\par}\\newcommand\\name{Name}\\makeatother', `${endings(['\\delete{A passage set aside.}', '\\nothing', '\\lab{l2}', '\\idx{other}', '\\gap', '\\pen', '\\us', '\\xs', '\\ic', '\\lb', '\\ls', '\\pp', '\\name', '\\cite{a}', '\\ref{l2}'])}\n${BIB}`) },
  // (a macro that takes the list's last penalty off takes the carrier's outer penalty: the carrier is then known by the penalty
  // inside its box, marks.ts CARRY_TEX; ending its paragraph, the paragraph dropped as the original's)
  'a paper\'s macro first after a display: one that takes the last penalty off, ending its paragraph': { engines: ENGINES3, src: doc('\\usepackage{amsmath}\\newcommand\\up{\\unpenalty}', endings(['\\up', '\\up'])) },
  // (a box of the paper's after the carrier, made, raised, copied raised from a register or unpacked from one with a raised box
  // last: never taken for the carrier's, set as it was; the original has a line there, ours the same)
  'a paper\'s macro first after a display: a box of its own, ending its paragraph': { engines: ENGINES3, src: doc('\\usepackage{amsmath}\\newsavebox\\savedX\\newsavebox\\savedY\\newcommand\\rb{\\raisebox{2pt}{X}}\\newcommand\\rc{\\raise2pt\\copy\\savedX}\\newcommand\\uc{\\unhcopy\\savedY}\\newcommand\\hb{\\hbox{}}', `\\sbox\\savedX{X}\\sbox\\savedY{A\\raisebox{2pt}{Y}}${endings(['\\hb', '\\mbox{}', '\\rb', '\\rc', '\\uc'])}`) },
  'a paper\'s macro first after a display: a box of its own, text after it': { engines: ENGINES3, src: doc('\\usepackage{amsmath}\\newsavebox\\savedX\\newsavebox\\savedY\\newcommand\\rb{\\raisebox{2pt}{X}}\\newcommand\\rc{\\raise2pt\\copy\\savedX}\\newcommand\\uc{\\unhcopy\\savedY}\\newcommand\\hb{\\hbox{}}', `\\sbox\\savedX{X}\\sbox\\savedY{A\\raisebox{2pt}{Y}}${afterDisplays(['\\hb', '\\mbox{}', '\\rb', '\\rc', '\\uc'], false)}`) },
  // (a macro that takes the last penalty off and sets ink; that takes a glue, a penalty and a kern off in a row; and one that
  // takes the carrier itself, \\unpenalty then \\lastbox: its point lost with it, no line moved, the unit read as at the base)
  'a paper\'s macro first after a display: one that takes the last penalty off and more, ending its paragraph': { engines: ENGINES3, src: doc('\\usepackage{amsmath}\\newcommand\\upi{\\unpenalty X}\\newcommand\\uuu{\\unskip\\unpenalty\\unkern}\\newcommand\\ulb{\\unpenalty\\setbox0\\lastbox}', endings(['\\upi', '\\uuu', '\\ulb'])) },
  'a paper\'s macro first after a display: one that takes the last penalty off and more, text after it, ending its paragraph or not': { engines: ENGINES3, src: doc('\\usepackage{amsmath}\\newcommand\\upi{\\unpenalty X}\\newcommand\\uuu{\\unskip\\unpenalty\\unkern}\\newcommand\\ulb{\\unpenalty\\setbox0\\lastbox}', afterDisplays(['\\upi', '\\uuu', '\\ulb'], false)) },
  'a paper\'s macro first after a display: then a display': { engines: ENGINES3, src: doc('\\usepackage{amsmath}\\newcommand\\delete[1]{}\\newcommand\\pp{\\par}', `\\label{top}${prose(6, () => '')} by\n\\[ m = n \\]\n\\ref{top}\n\\[ o = p \\]\n${prose(6, () => '')} by\n\\[ a = b \\]\n\\delete{x}\n\\[ c = d \\]\n${prose(6, () => '')} and\n\\begin{equation} e = f \\end{equation}\n\\delete{y}\n\\begin{equation} g = h \\end{equation}\n${prose(4, () => '')}\n\\[ p = q \\]\n\\pp\n${prose(4, () => '')}`) },
  'a macro that sets nothing after a display': { engines: ENGINES3, src: doc('\\usepackage{amsmath}\\newcommand\\delete[1]{}', `${prose(6, () => '')} by\n\\[ a = b \\]\n\\delete{A passage $x$ set aside.}\n${prose(6, () => '')} and\n\\begin{align*} c = d \\end{align*}\n\\delete{More.}\n${prose(6, () => '')}`) },
  // subequations with a \\label after its align: \\end's skip of the spaces after it ends at a mark (2608.12255)
  'an environment that skips the spaces after it': { engines: ENGINES3, src: doc('\\usepackage{amsmath}', `${prose(8, () => '')} integers $r$\n\t\\begin{subequations}\n\\begin{align} a &= b \\label{eq:a} \\\\ c &= d \\end{align}\n\\label{eq:ab}\n\t\\end{subequations}\n\t${prose(8, () => '')}`) },
  'a display inside a paragraph, and one ending it': { engines: ENGINES3, src: doc('\\usepackage{amsmath}', `${prose(8, () => '')}\n\\[ a = b + c \\]\n${prose(8, i => (i === 3 ? ' $z$' : ''))}\n\\begin{equation} c = d \\end{equation}\n${prose(6, () => '')} \\begin{align} e &= f \\\\ g &= h \\end{align} ${prose(6, () => '')}\n\n${prose(6, () => '')}\n\\[ p = q \\]\n\n${prose(6, () => '')}`) },
  'a footnote\'s call': doc('', `${prose(20, i => (i % 3 ? '' : `\\footnote{A note ${i} with $n_${i}$.}`))}. ${prose(8, i => (i === 4 ? '\\footnote{Last.}.' : ''))}`),
  'a footnote\'s call with footmisc': doc('\\usepackage[hang]{footmisc}', `${prose(20, i => (i % 3 ? '' : `\\footnote{A note ${i}.}`))}. ${prose(8, i => (i === 4 ? '\\footnote{Last.}.' : ''))}`),
  'natbib\'s \\citep[p.~3]{a}': doc('\\usepackage{natbib}', `${prose(24, i => [' \\citep[p.~3]{a}', ' \\citet{b}', ' \\citep{a,b}.', '~\\citep[see][]{a}'][i % 4])}\n\n${BIB}`),
  'a cell in \\resizebox': doc('\\usepackage{graphicx}', `${prose(6, () => '')}\n\n\\begin{table}[h]\\centering\\resizebox{0.5\\linewidth}{!}{\\begin{tabular}{lll}\\hline \\textit{Alpha} cell & Beta $x$ & \\texttt{code} \\\\ \\hline Gamma ray & delta \\cite{a} & epsilon \\\\ \\hline\\end{tabular}}\\caption{A table.}\\end{table}\n${BIB}`),
  // the engine's own cases: a row's commands before a cell (an opening mark there would begin the cell before \\cline's
  // \\noalign, a paper's \\multicolumn's \\omit), a footnote's call right after a macro \\xspace ends, a call that is a control word
  'a table row\'s \\cline, \\rowcolor and a paper\'s \\multicolumn before a cell': doc('\\usepackage[table]{xcolor}\\newcommand\\mc[1]{\\multicolumn{1}{c}{#1}}', `\\begin{tabular}{lc}\\hline\n\\mc{Head $h$} & \\mc{\\cite{a} two} \\\\\n\\cline{1-2}\n\\rowcolor{gray} $x$ cell & Value \\\\\n\\cline{2-2} \\texttt{code} here & $y$ \\\\\\hline\\end{tabular}\n\n${prose(6, () => '')}\n${BIB}`),
  'a footnote\'s call after \\xspace, and \\footnotemark': doc('\\usepackage{xspace}\\newcommand\\bert{BERT\\xspace}', `${prose(12, i => [' \\bert\\footnote{One.}', ' \\bert \\footnote{Two.} then', ' a\\footnotemark{} and', ' b\\footnotemark and'][i % 4])}`),
  'an italic correction before a citation': doc('', `${prose(20, i => (i % 2 ? ' \\textit{word} \\cite{a}' : ' \\emph{f} $x$'))}\n\n${BIB}`),
  // a word glued to a formula or a footnote's call is never hyphenated (TeX's rule: a box or math after it), and a mark
  // between them would make it so (2608.01890's "order$Y_H$" moved a page's lines); narrow columns, long words
  // a control space at a line's end (2608.08350's `.\\` before a blank line): a mark after it would stand on the blank
  // line, and the two paragraphs would be one
  'a control space before a blank line': doc('', `${prose(10, () => '')} \\cite{a}.\\\n\n${prose(10, () => '')} \\cite{b}.\\\n\n${prose(8, () => '')}\n\n${BIB}`),
  // a tabularray table, which the scanner reads as prose: \\SetCell must open its cell (2608.03994)
  'a tabularray row\'s \\SetCell': doc('\\usepackage{tabularray}', `\\begin{tblr}{colspec={lccccc}}\nModel & Size & \\SetCell[c=3]{c} Slopes & & & $\\delta_1$ \\\\\nAlpha & 1.5 & 2 & 3 & 4 & $x$ \\\\\n\\end{tblr}\n\n${prose(6, () => '')}`),
  // the paper's own switch: a package that sets the punctuation after a citation before it (cite.sty's and natbib's
  // super, natmove); there no mark goes on a citation the punctuation follows
  'cite.sty [super], a citation before a full stop or a comma (the switch)': doc('\\usepackage[super]{cite}', `${prose(16, i => [' \\cite{a}.', ' \\cite{b},', ' \\cite{a} and', '~\\cite{b};'][i % 4])}\n\n${BIB}`),
  'natbib [super] with natmove, a citation before a full stop or a comma (the switch)': doc('\\usepackage[super,sort&compress]{natbib}\\usepackage{natmove}', `${prose(16, i => [' \\cite{a}.', ' \\cite{b},', ' \\cite{a} and', ' \\cite{a,b}:'][i % 4])}\n\n${BIB}`),
  // fnpct, in Times, whose "y." kerns: a call keeps its opening mark alone (it looks ahead), and fnpct sets the full stop
  // after a node of its own, which the mark does not part from the word; no switch is needed
  'fnpct in Times, a footnote\'s call before a full stop or a comma': doc('\\usepackage{times}\\usepackage{fnpct}', `${prose(16, i => [` way\\footnote{Note ${i}.}.`, ` day\\footnote{Note ${i}.},`, ' and', ` key\\footnote{Note ${i}.} then`][i % 4])}`),
  // what moves the punctuation after a citation, wherever it comes from (review I2): biblatex's \autocite scans for
  // .,;:!? as a superscript or a footnote, in its own styles and in other packages' (biblatex-chem, biblatex-ext);
  // REVTeX 4.2's superscripts swap it (\super@cite@swap); natbib's super alone
  'biblatex autocite=superscript, \\autocite before ? and !': doc('\\usepackage[autocite=superscript]{biblatex}', `${prose(16, i => [' \\autocite{a}?', ' \\autocite{b}!', ' \\autocite{a} and', ' \\autocite{b}.'][i % 4])}`),
  'biblatex autocite=footnote, \\autocite before ? and !': doc('\\usepackage[autocite=footnote]{biblatex}', `${prose(16, i => [' \\autocite{a}?', ' \\autocite{b}!', ' \\autocite{a} and', ' \\autocite{b},'][i % 4])}`),
  'biblatex style=chem-acs, \\autocite before . and ,': doc('\\usepackage[style=chem-acs]{biblatex}', `${prose(16, i => [' \\autocite{a}.', ' \\autocite{b},', ' \\autocite{a} and', ' \\autocite{b};'][i % 4])}`),
  'biblatex style=ext-verbose, \\autocite before . and ,': doc('\\usepackage[style=ext-verbose]{biblatex}', `${prose(16, i => [' \\autocite{a}.', ' \\autocite{b},', ' \\autocite{a} and', ' \\autocite{b}?'][i % 4])}`),
  'REVTeX 4.2 aip,jcp, \\cite before . and ,': doc('', `${prose(16, i => [' \\cite{a}.', ' \\cite{b},', ' \\cite{a} and', ' \\cite{a,b};'][i % 4])}\n\n${BIB}`, '\\documentclass[aip,jcp,reprint]{revtex4-2}'),
  // REVTeX 4.2's own swap runs under citeautoscript alone: it takes the token after a citation into a \csname, a closing
  // mark there an error (the re-review's I-new: the probe measured the box before)
  'REVTeX 4.2 aip,jcp,citeautoscript, \\cite before !, ? and a word': doc('', `${prose(16, i => [' \\cite{a}!', ' \\cite{b}?', ' \\cite{a} and', ' \\cite{b}.'][i % 4])}\n\n${BIB}`, '\\documentclass[aip,jcp,reprint,citeautoscript]{revtex4-2}'),
  'natbib [super] alone, \\cite before . and ,': doc('\\usepackage[super]{natbib}', `${prose(16, i => [' \\cite{a}.', ' \\cite{b},', ' \\cite{a} and', ' \\citep{b};'][i % 4])}\n\n${BIB}`),
  // footnote calls: one whose note has a letter alone (no unit: a call all the same), and two in a row, the second
  // marked where TeX answers that a mark between them changes nothing; under footmisc's [multiple] too, whose separator
  // comes from a flag the first call sets, not from a look ahead
  'a footnote of one letter, and two calls in a row': doc('', `${prose(16, i => [' word\\footnote{A}', ' more\\footnote{One note.}\\footnote{Two note.} and', ' then\\footnote{B}\\footnote{C}.', ' last'][i % 4])}`),
  'two calls in a row under footmisc [multiple]': doc('\\usepackage[multiple]{footmisc}', `${prose(16, i => [' more\\footnote{One note.}\\footnote{Two note.} and', ' word\\footnote{A}\\footnote{B}', ' then', ' last\\footnote{Three note.}.'][i % 4])}`),
  // a parameter set in a paragraph, a number or a dimension at its end: TeX takes the space after it as the number's end
  // and reads on for a unit or a `plus`, which a closing mark would stop (2608.30640's `.\n\looseness=-1 While`)
  'a number or a dimension set before a word': doc('', `${prose(16, i => ['.\n\\looseness=-1 While', ' \\linepenalty=100 and', ' \\spaceskip=3pt plus 1pt the', ' \\hyphenpenalty 50 we'][i % 4])}`),
  // leaders before a placeholder: a mark taking the glue off and putting it back would put back plain glue, the dots gone
  // (\\dotfill ends in \\kern\\z@, which guards its leaders from an \\unskip)
  'leaders before a formula': doc('', `\\noindent Total\\dotfill{} $0$\n\n\\noindent Total 0\\dotfill{} $0$\n\n\\noindent Sum \\hrulefill\\ $x$ and \\dotfill \\cite{a}\n\n${prose(6, () => '')}\n${BIB}`),
  // a paper's macro looks ahead past its own argument, at what a closing mark would be (review C1): \\xspace, \\@ifnextchar,
  // \\@esphack's \\ignorespaces (todonotes [disable], \\nocite, \\marginpar); the next placeholder's opening mark too
  'a macro with \\xspace after its argument': doc('\\usepackage{xspace}\\newcommand\\code[1]{\\texttt{#1}\\xspace}', `${prose(24, i => [' \\code{X} is', ' \\code{Y}.', ' \\code{Z}, then', ' \\code{a}\\footnote{x} and'][i % 4])}`),
  'a macro reading \\@ifnextchar[ after its argument': doc('\\makeatletter\\newcommand\\opt[1]{\\texttt{#1}\\@ifnextchar[\\opt@x{}}\\def\\opt@x[#1]{(#1)}\\makeatother', `${prose(24, i => (i % 2 ? ' \\opt{a} then' : ' \\opt{b}[c] and'))}`),
  'todonotes [disable], \\nocite and \\marginpar': doc('\\usepackage[disable]{todonotes}', `${prose(24, i => [' more \\todo{x} words', ' see \\nocite{a} then', ' then \\marginpar{note} then', ' and \\todo{y} $z$'][i % 4])}\n\n${BIB}`),
  // LaTeX's \\) reads nothing after it: an inline formula of \\( \\) keeps its closing mark, as one of $ $
  'an inline formula of \\( \\)': doc('', `${prose(24, i => [' \\(x_{' + i + '}\\) is', ' \\(y\\).', ' \\(z\\), then', '~\\(w\\) and'][i % 4])}`),
  'a macro that ends in leaders': doc('\\newcommand\\fillto[1]{#1\\dotfill}', `\\noindent\\fillto{Entry} $3$\n\n\\noindent\\fillto{Other entry} \\cite{a}\n\n${prose(6, () => '')}\n${BIB}`),
  // the probe takes the marks off these calls (fnpct sets the full stop first); the formula keeps the case from being vacuous
  'fnpct, a full stop after a footnote\'s call': doc('\\usepackage{fnpct}', `${prose(16, i => (i % 2 ? ' word\\footnote{One.}. And $x$' : ' more\\footnote{Two.}, then'))}`),
  // what the preamble looked ahead at last is a word of a conditional: \\@let@token, which TeX counts as one in a branch it skips
  // (POINTS' words for \\xspace, the package not loaded: two errors or three, and after an \\if no PDF at all)
  ...Object.fromEntries(Object.entries({ 'an \\else': '\\usepackage{amsthm}\\newtheorem{claim}{Claim}', 'a \\fi': '\\iftrue\\newtheorem{claim}{Claim}\\fi', 'an \\if': '\\newtheorem{claim}{Claim}\\iftrue\\fi' }).map(([what, pre]) => [`a preamble that looked ahead at ${what} last`, { engines: ENGINES3, src: doc(pre, `\\begin{figure}[h]\\centering\\rule{2cm}{1cm}\\caption{A short caption of a few words.}\\end{figure}\n${prose(24, i => (i % 4 ? '' : ` $x_{${i}}$`))}`) }])),
  // an italic word's correction before \\eqref's \\textup, under each engine: XeTeX's word is a whatsit (review I2)
  'an italic word before \\eqref': { engines: ['pdflatex', 'xelatex', 'lualatex'], src: doc('\\usepackage{iftex}\\ifPDFTeX\\else\\usepackage{fontspec}\\fi\\usepackage{amsmath}\\usepackage{amsthm}\\newtheorem{theorem}{Theorem}', `\\begin{equation} x = y \\label{e} \\end{equation}\n\\begin{theorem}${prose(24, i => [' by \\eqref{e}', ' with~\\eqref{e} and', ' of \\ref{e}', ' \\emph{set} by \\eqref{e}'][i % 4])}.\\end{theorem}\n${prose(6, () => '')}`) },
  'a word glued to a formula or a footnote\'s call, never hyphenated': doc('\\usepackage[margin=6.5cm]{geometry}', `${prose(30, i => [' representations$x_{' + i + '}$', ' characterization\\footnote{N.}', ' considerably$y$ is', ' experimentally\\footnotemark{} and'][i % 4])}`),
  // ICML's \\icmltitle, the paper's own command, a front heading the layout compile marks (2610.22195v1): with no running title
  // of its own, it hands the title to the running head (the output routine), to the PDF's title (a PDF string, with hyperref)
  // and measures it in a box it never ships, then sets it in \\twocolumn's block
  'ICML\'s \\icmltitle: the title in the running head, the PDF\'s title and a box never shipped': doc(String.raw`\makeatletter\newbox\titrun
\long\def\icmltitle#1{\ifx\undefined\@icmltitlerunning\gdef\@icmltitlerunning{#1}\fi\ifdefined\hypersetup\hypersetup{pdftitle={#1}}\fi
\global\setbox\titrun=\vbox{\small\bf\@icmltitlerunning}\thispagestyle{plain}{\center\baselineskip 18pt\hrule height1pt\vskip .25in{\Large\bf #1}\vskip .22in\hrule height1pt\vskip .3in}}
\def\ps@icml{\def\@oddhead{\hfil\small\bf\@icmltitlerunning\hfil}\let\@evenhead\@oddhead\def\@oddfoot{\hfil\thepage\hfil}\let\@evenfoot\@oddfoot}\pagestyle{icml}
\makeatother`, `\\twocolumn[\\icmltitle{The Title of a Paper in a Style of Its Own}]\n${Array.from({ length: 8 }, () => prose(30, () => '')).join('\n\n')}`),
}

/**
 * soul's groups (docs/PDF-READER.md §18.51, §18.123): a call of \\hl, \\ul or \\st whose argument soul sets itself is a text group
 * of its unit, and the rebuilt engine (packages/engine) marks it: a formula's two marks inside an \\mbox written round it, a
 * piece inside an \\mbox or \\hbox of the argument marked inside the box, the unit's own marks outside the call. Each document
 * under pdfLaTeX, XeLaTeX and LuaLaTeX (latex added), with hyperref and without; three compiles each: the paper as it stands,
 * v0 (its unit marks) and v1 (every mark): no error in any, every text item and every painted path of v1 where the paper's own
 * compile and v0 set it (latex: its DVI's characters and rules), no mark of ours bare in a soul argument, every boxed formula's
 * two points set. An \\mbox the paper's files define is soul's in the argument (soul meets the token and sets \\hbox{…} of
 * what it holds): a class that lets \\mbox be \\relax in hyperref's bookmark hook (as IEEEtran.cls does), and a preamble that
 * defines \\mbox again as a frame, which would show where the paper's meaning ran. ONLY=soul: these alone
 */
const SOUL_PRE = '\\usepackage{xcolor}\\usepackage{soul}'
/** the formulas a soul call's prose holds at every place of a line, glued to its words and not */
const soulProse = (n, put) => prose(n, i => [` $x_{${i}}$`, ' $y$ and', ` ($z_{${i}}$)`, ` $k$th`, ' -$q$ then', ''][i % 6] + put(i))
/** a class of the paper's own that lets \\mbox be \\relax while hyperref makes a bookmark */
const HOOKED_CLS = '\\NeedsTeXFormat{LaTeX2e}\n\\ProvidesClass{hooked}\n\\LoadClass{article}\n\\@ifundefined{pdfstringdefPreHook}{\\let\\pdfstringdefPreHook\\@empty}{}%\n\\g@addto@macro\\pdfstringdefPreHook{\\let\\mbox\\relax}\n'
/** soul calls holding \\mbox{…} of citations, references and formulas, and \\mbox{…} outside every call */
const MBOX_BODY = [
  `\\section{Method}\\label{s}\n${prose(4, () => '')} \\hl{${prose(25, i => [' \\mbox{\\cite{a}}', ` \\mbox{$x_{${i}}$}`, '~\\mbox{\\cite{b}}.', ' see \\mbox{\\ref{s}} and', ' \\mbox{$y$ and \\cite{a,b}},'][i % 5])}} ${prose(4, () => '')}`,
  `${prose(6, () => '')} \\mbox{boxed words} and \\mbox{$z$} outside every call ${prose(6, () => '')}.`,
  `${prose(4, () => '')} \\ul{${prose(9, i => (i % 3 ? '' : ' \\mbox{$u$}'))}} and \\st{${prose(6, () => '')} \\mbox{\\cite{a}}} ${prose(4, () => '')}.`,
  BIB,
].join('\n\n')
const SOUL = {
  'soul: a ground, an underline and a stroke over lines, formulas at every place': doc(SOUL_PRE, [
    `${prose(6, () => '')} \\hl{${soulProse(40, () => '')}} ${prose(6, () => '')}`,
    `${prose(4, () => '')} \\ul{${soulProse(24, () => '')}} and \\st{${soulProse(18, () => '')}}.`,
    `\\hl{${prose(20, () => '')} a call that is the paragraph's whole text.}`,
    `\\hl{$x$ opens the call} and ${prose(10, () => '')} \\hl{the call ends with $y$}`,
  ].join('\n\n')),
  'soul: boxed citations and references, faces, accents, ties': doc(SOUL_PRE, [
    `\\section{Method}\\label{s}\n${prose(4, () => '')} \\hl{${prose(30, i => [' \\mbox{\\cite{a}}', '~\\mbox{\\cite{b}}.', ' see \\mbox{\\ref{s}} and', ' \\mbox{\\cite{a,b}},'][i % 4])}} ${prose(4, () => '')}`,
    `${prose(4, () => '')} \\hl{${prose(10, () => '')} \\textbf{bold ${prose(6, () => '')} $w$ words} and \\emph{one $v$ two ${prose(4, () => '')}} caf\\'e na\\"ive 50\\% R\\&D ${prose(6, () => '')}} ${prose(4, () => '')}`,
    `${prose(4, () => '')}~\\hl{${prose(8, () => '')}}, (\\ul{${prose(6, () => '')}}) and \\st{\\hbox{$a+b$} ${prose(6, () => '')}}.`,
    BIB,
  ].join('\n\n')),
  // (no call here holds what soul cannot set itself, a bare \cite, nor stands in a heading's title that hyperref makes a
  // bookmark of, which cannot take soul's: the paper's own compile stops there, so no paper on arXiv holds one; the heading's
  // short title is the bookmark's and the contents')
  'soul: calls that stay one element, and calls in a note, a caption, a list and a heading': doc(SOUL_PRE, [
    `\\section[A heading with words]{A heading \\hl{with $k$ words}}\n${prose(4, () => '')} \\hl{guitar}s and \\hl{high}\\hl{lighted} words, \\hl{$k$} alone, \\hl{alpha {grouped} words}, \\hl{alpha \\\\ broken words}, \\so{spaced} ${prose(6, () => '')}.`,
    `${prose(6, () => '')}\\footnote{A note \\hl{with $n$ words} in it.} ${prose(6, () => '')}`,
    `\\begin{figure}[h]\\centering\\rule{2cm}{1cm}\\caption{A caption \\hl{with $c$ words} in it.}\\end{figure}`,
    `\\begin{itemize}\n\\item \\hl{An item of $i$ words.}\n\\item ${prose(4, () => '')} \\ul{under $u$ words} ${prose(4, () => '')}\n\\end{itemize}`,
    `${prose(5, () => '')} gives\n\\[ a = b \\]\n\\hl{$x$ first after a display} holds ${prose(5, () => '')}`,
    BIB,
  ].join('\n\n')),
  'soul: an \\mbox a class of the paper\'s own lets be \\relax in a hook': { src: doc(SOUL_PRE, MBOX_BODY, '\\documentclass{hooked}'), files: { 'hooked.cls': HOOKED_CLS } },
  'soul: an \\mbox the preamble defines again, a frame': doc(`${SOUL_PRE}\n\\renewcommand{\\mbox}[1]{\\leavevmode\\hbox{\\vrule\\,#1\\,\\vrule}}`, MBOX_BODY),
  // (a call inside a box of color.sty's or the kernel's: the box's fill or frame round the call, soul's ground inside it)
  'soul: a call in a \\colorbox, an \\fcolorbox and an \\fbox': doc(SOUL_PRE, [
    `${prose(5, () => '')} \\colorbox{cyan!30}{\\hl{alpha $x$ words here}} ${prose(4, () => '')}`,
    `${prose(5, () => '')} \\fcolorbox{black}{cyan!30}{\\hl{alpha words here}} and \\fbox{\\hl{beta words}} ${prose(4, () => '')}`,
    `${prose(5, () => '')} \\colorbox{yellow}{\\hl{a ground of the panel's colour}} ${prose(4, () => '')}`,
  ].join('\n\n')),
  // (an address in a call's text, which the unit's reading makes a placeholder: the call one placeholder, so that the address
  // breaks at the line's end where the paper's compile breaks it; one in an \mbox of the call stays the paper's box, beside a
  // formula the marking boxes)
  'soul: addresses in a call, broken at the line\'s end': doc(SOUL_PRE, [
    `${prose(5, () => '')} \\hl{the code at https://example.org/a-group-of-words/with-a-long-path-name/and-another-long-part/to-the-code-base-of-the-paper and the data} ${prose(4, () => '')}`,
    `${prose(6, () => '')} \\ul{write to someone-with-a-long-name@an-example-host-of-the-group.example.org or the site www.example-site.org/a-long-path/b-long-path/c-long-path} ${prose(4, () => '')}`,
    `${prose(4, () => '')} \\hl{the code at \\mbox{https://example.org/a-b/c-d} and $x$ ${prose(8, () => '')}} ${prose(4, () => '')}`,
  ].join('\n\n')),
}
/**
 * The names our TeX shares with a paper's packages (docs/PDF-READER.md §18.134): one a package keeps or changes while our head
 * stands before it. calc takes `\/` for the mark of its \maxof and \minof as it loads; varwidth's box puts macros of its own
 * under \pdfliteral and \special and reads its lines back from the vertical list, which a bare whatsit ends; ulem's line has
 * its own \hskip and \penalty, lineno its own \vadjust. And the italic correction's two names, each where the paper alone has
 * made something else of it: `\/` a logician's or, two pages on narrow lines and one where its signs are lost. Compiled and
 * judged as soul's groups are. ONLY=shared: these alone
 */
const varwidth = body => doc('\\usepackage{varwidth}', `${prose(6, () => '')}\n\n\\fbox{\\begin{varwidth}{8cm}${body}\\end{varwidth}}\n\n${prose(6, () => '')} $z$ ${prose(4, () => '')}.`)
const ors = width => doc(`\\renewcommand{\\/}{\\vee}\\setlength{\\textwidth}{${width}}\\setlength{\\textheight}{100pt}`, Array(7).fill('The formula $p \\/ q \\/ r \\/ s \\/ t$ is satisfiable.').join('\n\n'))
const SHARED = {
  "shared: a paper's own \\/, on narrow lines": ors('158pt'),
  "shared: a paper's own \\/, on wide lines": ors('180pt'),
  "shared: a paper's own \\@@italiccorr": doc('\\makeatletter\\def\\@@italiccorr{\\kern3pt\\relax}\\makeatother', `${prose(6, i => (i % 2 ? '' : ` \\textit{of $x_{${i}}$ if}`))} \\textit{f}\\/ ${prose(6, () => '')}.`),
  "shared: calc's \\maxof": doc('\\usepackage{calc}', `${prose(6, () => '')} \\textit{slanted} $x$ ${prose(6, () => '')}.\n\n\\newlength\\h\\newsavebox\\boxA\\newsavebox\\boxB\\sbox\\boxA{aaa}\\sbox\\boxB{bb}\\setlength{\\h}{\\maxof{\\wd\\boxA}{\\wd\\boxB}}\\noindent\\rule{\\h}{1cm} ${prose(6, () => '')}.`),
  "shared: marks inside a paragraph of varwidth's box": varwidth('A short line with $x$ and words.'),
  "shared: marks between the paragraphs of varwidth's box": varwidth('One short line.\n\nAnd a second one.\n\\begin{itemize}\\item one $a$\\item $b$ two\\end{itemize}\n\\[ c = d \\]\nAnd the last.'),
  "shared: a formula and a citation on ulem's line": doc('\\usepackage[normalem]{ulem}', `${prose(4, () => '')} \\uline{${prose(12, i => (i % 3 ? '' : ` $x_{${i}}$\\hspace{3pt}~\\emph{one}`))}} ${prose(6, () => '')}\\cite{a}.\n\n${BIB}`),
  'shared: numbered lines': doc('\\usepackage{lineno}\\linenumbers', `${prose(30, i => (i % 4 ? '' : ` \\emph{one} $x_{${i}}$`))}\\\\[2pt] \\textit{f}\\cite{a} ${prose(9, () => '')}\\pagebreak[1] $y$ ${prose(9, () => '')}.\n\n${BIB}`),
}
/**
 * A front matter environment (the abstract) and the paragraphs TeX builds. A class's abstract may begin a paragraph of its own
 * (\noindent) that the paper's blank line ends with nothing in it: TeX drops such a paragraph whole, and a node of ours at its
 * start makes it a line, every line after it one \baselineskip lower than the paper's (a page more in a paper of twenty); the
 * same for an environment begun in a paragraph that holds nothing yet, or a glue alone (which LaTeX's paragraph end takes off).
 * So the marks set nothing where the environment begins (the point `fm<n>` they set there is gone: a class's own heading over
 * the abstract is named by its text, packages/engine/src/locate/abstract-titles.ts), and these documents hold that none comes
 * back: the shapes of an abstract's opening, each compiled with the prepare's marked compile's statements too (a paragraph's
 * end, a forced break) and judged as soul's groups are, no text item of the marked compile moved. ONLY=front: these alone
 */
const frontBody = (text, open = '\n\n', lead = '') => `${lead}\\begin{abstract}${open}${text}\n\\end{abstract}\n\n${prose(60, i => (i % 9 ? '' : ` $x_{${i}}$`))}.`
const fronted = (pre, text = `${prose(40, () => '')}.`, open = '\n\n', lead = '') => doc(pre, `\\title{A title}\\author{An author}\\maketitle\n${frontBody(text, open, lead)}`)
/** a heading TeX sets as a box of the vertical list, no paragraph of its own */
const SUMMARY = '\\par\\centerline{\\bfseries Summary}\\vspace{6pt}'
const FRONT = {
  // (the shape of the paper that gained a page: \noindent\itshape, then the paper's blank line)
  'front: an environment whose own first paragraph is empty': fronted('\\renewenvironment{abstract}{\\par\\centerline{\\bfseries Summary}\\vspace{6pt}\\noindent\\itshape\\ignorespaces}{\\par}'),
  'front: an environment that begins with its heading': fronted(''),
  'front: an environment begun in a paragraph that has nothing yet': fronted('', undefined, '\n', '\\noindent'),
  'front: a heading of a word of the class before a vertical space': fronted('\\renewenvironment{abstract}{\\begin{center}{\\bfseries\\large Summary\\vspace{-.5em}\\vspace{2pt}}\\end{center}}{\\par}', undefined, '\n'),
  'front: an environment begun inside a paragraph that holds something': fronted('\\renewenvironment{abstract}{{\\bfseries Summary.}\\enspace\\ignorespaces}{\\par}', undefined, '\n', '\\noindent Opening words '),
  // (the class's own \trivlist takes the glue off and ends the paragraph: TeX builds no line for it, nor with the marks)
  'front: an environment begun in a paragraph that holds a glue alone': fronted('', undefined, '\n', '\\noindent\\quad'),
  'front: a first paragraph of a label alone before the heading': fronted('\\renewenvironment{abstract}{\\par\\noindent\\label{abs}\\par\\noindent{\\bfseries Summary}\\par\\noindent\\ignorespaces}{\\par}', undefined, '\n'),
  'front: a first paragraph of a rule alone before the heading': fronted('\\renewenvironment{abstract}{\\par\\noindent\\rule{\\linewidth}{0.4pt}\\par\\noindent{\\bfseries Summary}\\par\\noindent\\ignorespaces}{\\par}', undefined, '\n'),
  // (a list's first paragraph takes its last box off, the indentation's: \noindent leaves it none to take)
  'front: an unindented first paragraph in a list': fronted(`\\renewenvironment{abstract}{${SUMMARY}\\list{}{\\itemindent 2em\\leftmargin 2em\\rightmargin 2em}\\item\\relax\\noindent\\ignorespaces}{\\endlist}`, undefined, '\n'),
  'front: a first paragraph that ends in a raised box': fronted(`\\renewenvironment{abstract}{${SUMMARY}\\noindent\\ignorespaces}{\\par}`, `${prose(12, () => '')} \\raisebox{3pt}{up}%`, '\n'),
  'front: a heading run in with its text': fronted('\\renewenvironment{abstract}{\\par\\noindent{\\bfseries Summary.}\\enspace\\ignorespaces}{\\par}', undefined, '\n'),
  // (a forced break ends the heading's line: the statements' point of it, `kb<n>`)
  'front: a heading and its text in one paragraph, on two lines': fronted('\\renewenvironment{abstract}{\\par\\noindent{\\bfseries Summary}\\\\\\ignorespaces}{\\par}', undefined, '\n'),
  'front: a forced break in a box the class measures, before the heading': fronted('\\renewenvironment{abstract}{\\par\\noindent\\settowidth{\\dimen0}{Summary\\\\Details}{\\bfseries Summary}\\\\\\ignorespaces}{\\par}', undefined, '\n'),
  'front: a spacing macro of the kernel kept in an edef by the class': fronted('\\makeatletter\\renewenvironment{abstract}{\\par\\noindent{\\bfseries Summary\\relax\\edef\\keptsp{\\@bsphack}\\keptsp\\@esphack}\\par\\noindent\\ignorespaces}{\\par}\\makeatother', undefined, '\n'),
  'front: an indented first paragraph under a heading box': fronted(`\\renewenvironment{abstract}{${SUMMARY}}{\\par}`, undefined, '\n'),
  // (classes that set the abstract in a box of their own, or keep it for the title block)
  'front: elsarticle': doc('', `\\begin{frontmatter}\\title{A title}\\author{An author}\n${frontBody(`${prose(40, () => '')}.`, '\n').replace('\\end{abstract}\n', '\\end{abstract}\n\\end{frontmatter}\n')}`, '\\documentclass{elsarticle}'),
  'front: revtex': doc('', `\\title{A title}\\author{An author}\n${frontBody(`${prose(40, () => '')}.`, '\n').replace('\\end{abstract}\n', '\\end{abstract}\n\\maketitle\n')}`, '\\documentclass{revtex4-2}'),
}

// ---------------------------------------------------------------- compiling
/** each job in its own directory, all in one container: `passes` runs of `engine`, the terminal kept. XeLaTeX's own run
 *  calls xdvipdfmx quiet (-q), which then says nothing of a destination set twice: the two steps here, as the TeX page
 *  runs them */
function compileAll(jobs) {
  // a traced job writes TeX's page boxes whole (no line cut at 79 characters)
  // (latex, arXiv's DVI compiler: its DVI made a PDF by dvipdfmx after each pass, as the host's one-pass compile does)
  const pass = j => (j.engine === 'xelatex' && !j.probe ? 'xelatex -no-pdf -interaction=nonstopmode main.tex >> term.txt 2>&1; xdvipdfmx main.xdv >> term.txt 2>&1' : `${j.trace ? 'max_print_line=1000000 ' : ''}${j.engine} -interaction=nonstopmode main.tex >> term.txt 2>&1${j.engine === 'latex' && !j.probe ? '; dvipdfmx main.dvi >> term.txt 2>&1' : ''}`)
  // (a latex job's DVI listed whole, every character and rule TeX set where it set it: dviOf)
  const script = jobs.map(j => `cd ${NATIVE ? dir : '/work'}/${j.name} && for i in ${Array.from({ length: j.passes }, (_, k) => k + 1).join(' ')}; do ${pass(j)}; done${j.engine === 'latex' && !j.probe ? '; dvitype -output-level=4 main.dvi > main.typ 2>&1' : ''}`).join('\n')
  writeFileSync(join(dir, 'run.sh'), `${script}\n`)
  if (NATIVE) {
    if (!process.env.NATIVE_TEXMFLOCAL) throw new Error('NATIVE_TEX=1: NATIVE_TEXMFLOCAL is not set (lab/pdf/spikes/native-tex/docker)')
    const env = { ...process.env, PATH: `${process.env.NATIVE_TEX_BIN ?? join(process.env.HOME ?? '', 'Library/TinyTeX/bin/universal-darwin')}:/usr/bin:/bin`, TEXMFLOCAL: process.env.NATIVE_TEXMFLOCAL, texmf_casefold_search: '0', ...(process.env.NATIVE_TEXMFVAR ? { TEXMFVAR: process.env.NATIVE_TEXMFVAR } : {}) }
    try { execFileSync('sh', [join(dir, 'run.sh')], { cwd: dir, env, stdio: 'ignore', timeout: 1_800_000 }) } catch {}
    return
  }
  try { execFileSync('docker', ['run', ...PLATFORM, '--rm', '--network', 'none', '-v', `${dir}:/work`, '-w', '/work', COMPILE_IMAGE, 'sh', 'run.sh'], { stdio: 'ignore', timeout: 1_800_000 }) } catch {}
}
const jobs = [], queued = []
/** the source as v0 and v1 of a job, queued: written once the mark probes have answered (prepare). `rebuilt`: read, probed and
 *  marked by the rebuilt engine (packages/engine), not today's; `plain` among its variants, the paper's own files alone */
function queue(name, src, { engine = 'pdflatex', passes = 2, variants = ['v0', 'v1'], own = true, trace = false, files = {}, rebuilt = false } = {}) {
  // (a latex paper says so in its 00README, as arXiv writes it: the marks are then the DVI marks)
  if (engine === 'latex') files = { ...files, '00README.json': JSON.stringify({ sources: [{ usage: 'toplevel', filename: 'main.tex' }], process: { compiler: 'latex' } }) }
  const all = new Map([['main.tex', new TextEncoder().encode(src)], ...Object.entries(files).map(([f, t]) => [f, new TextEncoder().encode(t)])])
  const paper = rebuilt ? openRebuilt(all) : openPaper(all)
  if ((SOUL_ONLY && !name.startsWith('soul-')) || (SHARED_ONLY && !name.startsWith('shared-')) || (FRONT_ONLY && !name.startsWith('front-')) || (STREAM_ONLY && !name.startsWith('stream-')) || (RUNIN_ONLY && !name.startsWith('stream-F-')) || (NAMES_ONLY && !name.startsWith('names-')) || (UNMARK_ONLY && !name.startsWith('unmark-')) || (WRAPPERS_ONLY && !name.startsWith('wrappers-')) || (LOST_ONLY && !name.startsWith('stay-an-inline-formula-first-after-a-display') && !name.startsWith('stay-a-piece-first-after-a-display') && !name.startsWith('stay-a-paper-s-macro-first-after-a-display') && !/^stay-(?:a-display-of-the-paper-s-own-after-a-display|two-displays-in-a-row|a-macro-that-sets-nothing-after-a-display|an-environment-that-skips-the-spaces-after-it|a-display-inside-a-paragraph-and-one-ending-it)(?:-|$)/.test(name) && !name.startsWith('stay-a-superscript-or-a-box-glued-to-a-word') && !name.startsWith('stream-E-')) || (DVI_ONLY && !/-latex(?:-hyperref)?$/.test(name))) return paper
  queued.push({ name, paper, engine, passes, variants, own, trace, files: all, rebuilt })
  return paper
}
/** v1 with the paper's own switch as the run gets it: the mark probe compiled first, one pass in the paper's engine (the
 *  font probe's compile, `marks`), its answers read; then every job's files written */
function prepare() {
  const probes = queued.filter(q => q.own && q.variants.includes('v1'))
  for (const q of probes) { const d = join(dir, `${q.name}-probe`); mkdirSync(d, { recursive: true }); for (const [path, bytes] of q.files) writeFileSync(join(d, path), bytes); for (const [path, bytes] of (q.rebuilt ? rebuiltProbe : probeFiles)(q.paper, { marks: true })) writeFileSync(join(d, path), bytes) }
  compileAll(probes.map(q => ({ name: `${q.name}-probe`, engine: q.engine === 'xelatex' ? 'xelatex -no-pdf' : q.engine, passes: 1, probe: true })))
  for (const q of queued) {
    if (q.rebuilt) {
      // (the rebuilt engine's probe read as its prepare reads it, compile/paper.ts: the switches, the macros of no ink and those
      // whose box begins apart, the pieces a carrier stands before, the macros that read nothing past their arguments)
      const log = lastTexLog(read(`${q.name}-probe`, 'log', 'latin1') ?? '')
      const { inkless, apart } = readInkAnswers(log, q.paper.units)
      // (the front matter environments' documents with the statements the prepare's marked compile makes: a paragraph's end
      // and a forced break's point are theirs)
      const marked = { layout: REBUILT_CLASSES, switches: rebuiltSwitches(log, rebuiltSamples(q.paper.units, q.paper.project.complete)), inkless, complete: completeCalled(q.paper.units, q.paper.project.complete), apart, quiet: readDisplayProbe(log, carrySamples(q.paper.units)), ...(q.name.startsWith('front-') ? { statements: true } : {}) }
      for (const v of q.variants) {
        const d = join(dir, `${q.name}-${v}`)
        mkdirSync(d, { recursive: true })
        for (const [path, bytes] of q.files) writeFileSync(join(d, path), bytes)
        if (v !== 'plain') for (const [path, bytes] of rebuiltFiles(q.paper, v === 'v0' ? { transcode: false } : marked)) writeFileSync(join(d, path), bytes)
        jobs.push({ name: `${q.name}-${v}`, engine: q.engine, passes: q.passes, trace: q.trace })
      }
      continue
    }
    const switches = q.own ? readMarkProbe(read(`${q.name}-probe`, 'log', 'latin1') ?? '', probeSamples(q.paper.units)) : null
    q.switches = switches
    // (the display probe's answers, as the run reads them: the pieces a carrier may stand before, marks.ts carrySamples)
    const quiet = q.own ? readDisplayProbe(read(`${q.name}-probe`, 'log', 'latin1') ?? '', carrySamples(q.paper.units)) : null
    q.quiet = quiet
    q.names = q.own ? readNameProbe(read(`${q.name}-probe`, 'log', 'latin1') ?? '') : null
    for (const v of q.variants) {
      const d = join(dir, `${q.name}-${v}`)
      mkdirSync(d, { recursive: true })
      // (the paper's own files first: a style the marks rewrite is written over its own)
      for (const [path, bytes] of q.files) writeFileSync(join(d, path), bytes)
      // v1np: v1 with no points, LAYOUT_TEX as it was before them
      // (under latex, v1np is v1 with no DVI point: POINTS_TEX's own sets nothing in DVI mode)
      for (const [path, bytes] of originalFiles(q.paper, v === 'v0' ? { transcode: false } : { layout: MARK_CLASSES, switches, quiet })) writeFileSync(join(d, path), v === 'v1np' && path === 'main.tex' ? latin1Bytes(latin1(bytes).replace(q.engine === 'latex' ? DVI_POINTS_TEX : POINTS_TEX, '')) : bytes)
      jobs.push({ name: `${q.name}-${v}`, engine: q.engine, passes: q.passes, trace: q.trace })
    }
  }
}
const read = (name, ext, enc) => { const f = join(dir, name, `main.${ext}`); return existsSync(f) ? readFileSync(f, enc) : null }
/** a compiled PDF's text items by page (string, origin, width, size) and its axt- destinations (page 1-based) */
async function pdfOf(name, keep = false) {
  const bytes = read(name, 'pdf')
  if (!bytes?.length) return null
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 })
  const pdf = await task.promise
  const pages = []
  for (let n = 1; n <= pdf.numPages; n++) {
    const items = (await (await pdf.getPage(n)).getTextContent()).items
    pages.push(items.filter(i => i.str?.trim()).map(i => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width, size: Math.hypot(i.transform[0], i.transform[1]) })))
  }
  const dests = new Map()
  for (const [full, d] of await pdf.getDestinations()) if (full.startsWith('axt-')) dests.set(full.slice(4), { page: (await pdf.getPageIndex(d[0])) + 1, x: d[2], y: d[3] })
  if (keep) return { pages, dests, pdf, task }
  await task.destroy()
  return { pages, dests }
}
/** the text items that moved from v0 to v1: by page, each string's places in order, to 0.01 pt */
function moved(a, b) {
  if (a.pages.length !== b.pages.length) return [`${a.pages.length} pages → ${b.pages.length}`]
  const out = []
  const byString = items => { const m = new Map(); for (const it of items) (m.get(it.str) ?? m.set(it.str, []).get(it.str)).push(it); for (const l of m.values()) l.sort((u, v) => v.y - u.y || u.x - v.x); return m }
  a.pages.forEach((pa, p) => {
    const ma = byString(pa), mb = byString(b.pages[p])
    for (const [s, la] of ma) {
      const lb = mb.get(s) ?? []
      if (la.length !== lb.length) { out.push(`page ${p + 1} "${s}" ×${la.length} → ×${lb.length}`); continue }
      la.forEach((u, i) => { const v = lb[i]; if (Math.abs(u.x - v.x) > 0.01 || Math.abs(u.y - v.y) > 0.01) out.push(`page ${p + 1} "${s}" (${u.x.toFixed(2)}, ${u.y.toFixed(2)}) → (${v.x.toFixed(2)}, ${v.y.toFixed(2)})`) })
    }
    for (const s of mb.keys()) if (!ma.has(s)) out.push(`page ${p + 1} "${s}" new`)
  })
  return out
}
/**
 * A latex job's DVI as TeX wrote it (dvitype's listing, main.typ): by page, every character it set (its font, its code and
 * where, h and v in sp) and every rule (where, its height and width), in order; specials left out, which the marks are. What
 * TeX set, before any driver: dvipdfmx draws a glyph after a special by the DVI's own place and one with none before it by
 * its own reckoning, up to 0.35 pt apart (a margin note: the stream's case A, 2026-10-19), which no TeX did
 */
function dviOf(name) {
  const f = join(dir, name, 'main.typ')
  if (!existsSync(f)) return null
  const pages = []
  let page = null, font = '', h = 0, v = 0
  for (const line of readFileSync(f, 'latin1').split('\n')) {
    if (/beginning of page/.test(line)) { page = []; pages.push(page); h = 0; v = 0; continue }
    if (!page) continue
    const fnt = /current font is (\S+)/.exec(line)
    if (fnt) font = fnt[1]
    const lvl = /^level \d+:\(h=(-?\d+),v=(-?\d+)/.exec(line)
    if (lvl) { h = Number(lvl[1]); v = Number(lvl[2]); continue }
    const ch = /^\d+: (?:setchar(\d+)|set\d (\d+)|put\d (\d+)) h:=(-?\d+)/.exec(line)
    if (ch) page.push(`${font} ${ch[1] ?? ch[2] ?? ch[3]} ${ch[4]} ${v}`)
    const rule = /^\d+: (?:set|put)rule height (-?\d+), width (-?\d+)/.exec(line)
    if (rule) page.push(`rule ${h} ${v} ${rule[1]} ${rule[2]}`)
    const hv = /[hv]:=[^=]*=(-?\d+)/g
    for (const m of line.matchAll(hv)) { if (m[0][0] === 'h') h = Number(m[1]); else v = Number(m[1]) }
  }
  return pages
}
/** what two latex jobs' TeX set otherwise (dviOf): the pages, then each character or rule not where the other has it. A
 *  listing counts only while it holds the pages its job's PDF has (`pages`: the two PDFs' counts): where dvitype is missing
 *  or failed main.typ holds its complaint and no page, and two listings of no page are not two that agree */
function dviMoved(a, b, pages) {
  if (!a || !b) return ['no DVI listing']
  const unread = [a, b].flatMap((x, i) => (x.length && x.length === pages[i] ? [] : [`the ${i ? 'second' : 'first'} DVI listing holds ${x.length} pages, its PDF ${pages[i]}`]))
  if (unread.length) return unread
  if (a.length !== b.length) return [`${a.length} pages → ${b.length}`]
  const out = []
  a.forEach((pa, p) => { const pb = b[p]; if (pa.length !== pb.length) out.push(`page ${p + 1}: ${pa.length} items → ${pb.length}`); else pa.forEach((x, i) => { if (x !== pb[i]) out.push(`page ${p + 1} ${x} → ${pb[i]}`) }) })
  return out
}
const READ_LINE = /^(?:AXT-|Missing character: |! LaTeX Error: Unicode character )/
/** what the layout marks themselves write to the log (LAYOUT_TEX: a unit's alignment, a run's colour, a column's body as TeX
 *  shipped it, a cell's end (\\axt@te), a unit's skips where they change; refsTex: a label's type and its names; and, in the
 *  documents compiled with them, STATEMENTS_TEX: a separation, a glue, a measure, a whole page), which v0, with none of them,
 *  cannot write: their readings, not something they change (AXT-BODY since 70232b1c0, the references' since refsTex and
 *  AXT-CELL since the cells' statements: every case's check read them as changes, a cell's case at the base among them) */
const MARKS_OWN_LINE = /^AXT-(?:ALIGN|COLOUR|BODY|REF|REFNAME|REFLANG|CELL|SKIPS|SECT|GLUE|MEASURE|WHOLE) /
/** the log lines the run reads (live.mjs readingsOf) but the layout marks' own, and LaTeX's warnings and errors */
const readLog = name => lastTexLog(read(name, 'log', 'latin1') ?? '').split('\n').filter(l => (READ_LINE.test(l) && !MARKS_OWN_LINE.test(l)) || /^(?:LaTeX|Package \S+|Class \S+) Warning|^! /.test(l))
const errorsOf = name => (read(name, 'log', 'latin1') ?? '').match(/^! .*/gm) ?? []
const near = (m, page, x, y, d) => !!m && m.page === page && Math.hypot(m.x - x, m.y - y) <= d

// ---------------------------------------------------------------- the jobs
/** each document of STAY under each of its engines (pdfLaTeX unless it names others), by its job's key */
const stays = Object.entries(STAY).flatMap(([name, v]) => [...(typeof v === 'string' ? [[name, v, 'pdflatex']] : v.engines.map(e => [name, v.src, e])), [name, typeof v === 'string' ? v : v.src, 'latex']])
const stayKey = (name, engine) => `stay-${name.replace(/[^A-Za-z0-9]+/g, '-')}${engine === 'pdflatex' ? '' : `-${engine}`}`
for (const [name, src, engine] of stays) {
  queue(stayKey(name, engine), src, { engine })
  queue(`${stayKey(name, engine)}-hyperref`, src.replace('\n\\begin{document}', '\n\\usepackage{hyperref}\n\\begin{document}'), { engine })
}
/** each document of SOUL, SHARED and FRONT under each engine (latex too), with hyperref and without, read and marked by the rebuilt engine */
const REBUILT = { ...SOUL, ...SHARED, ...FRONT }
const souls = Object.keys(REBUILT).flatMap(name => [...ENGINES3, 'latex'].flatMap(engine => [false, true].map(hyper => [name, engine, hyper])))
  .filter(([n, , h]) => (!process.env.CASES || new RegExp(process.env.CASES).test(n)) && !(process.env.HYPER === '0' && h))
const soulKey = (name, engine, hyper) => `${name.split(':')[0]}-${Object.keys(REBUILT).indexOf(name)}-${engine}${hyper ? '-hyperref' : ''}`
for (const [name, engine, hyper] of souls) {
  const v = REBUILT[name], src = typeof v === 'string' ? v : v.src
  queue(soulKey(name, engine, hyper), hyper ? src.replace('\n\\begin{document}', '\n\\usepackage{hyperref}\n\\begin{document}') : src, { engine, variants: ['plain', 'v0', 'v1'], rebuilt: true, files: typeof v === 'string' ? {} : v.files })
}
// a caption in the list of figures: the list alone on its page, the figure on the next
const lofPaper = queue('lof', doc('', `\\listoffigures\n\\clearpage\n${prose(10, () => '')}\n\\begin{figure}[h]\\centering\\rule{2cm}{1cm}\\caption{\\textit{Zebra} caption text.}\\end{figure}\n${prose(10, () => '')}`), { passes: 3 })
// headings in the contents and in the running heads, the contents alone on the first page
const tocBody = `\\tableofcontents\n\\clearpage\n${['Alpha', 'Beta', 'Gamma', 'Delta'].map(w => `\\section{\\textit{${w}} heading}\n${Array.from({ length: 5 }, () => prose(20, () => '')).join('\n\n')}`).join('\n')}`
const tocPaper = queue('toc', doc('\\pagestyle{headings}', tocBody), { passes: 3 })
// what TeX writes: the aux (labels, nameref's titles), the contents, the lists, hyperref's bookmarks
const filesSrc = doc('\\usepackage{amsmath}\\usepackage{hyperref}', `\\tableofcontents\\listoffigures\\listoftables\n\\section{The $x$ method}\\label{sec:m}\n${prose(10, i => (i === 5 ? ' see \\nameref{sec:m} and \\nameref{fig:z}' : ''))}\n\\begin{figure}[h]\\centering\\rule{1cm}{1cm}\\caption{A $y$ figure \\cite{a}, see Eq.~\\protect\\eqref{eq:e}.}\\label{fig:z}\\end{figure}\n\\subsection{\\texttt{code} heading}\n${prose(8, () => '')}\n\\begin{equation}a\\label{eq:e}\\end{equation}\n\\begin{table}[h]\\centering\\begin{tabular}{l}x\\end{tabular}\\caption{A table, with \\ref{sec:m}.}\\label{tab:t}\\end{table}\n${BIB}`)
queue('files', filesSrc, { passes: 3 })
// \axt@unmark (marks.mjs UNMARK_TEX): a heading and a caption each with a brace group between two pieces and a brace in a
// formula, \nameref'd; a match of the regex would end at its own mark's argument. Under article and hyperref the title hook
// has cleaned the title before nameref copies it, so the label hook meets clean lists (the prefilter skips them); titlesec
// sets \@currentlabelname itself, past gettitlestring (titlesec.sty, 2608.13505), so the three labels under one heading each
// meet its marked title, and the second and third are the memory's hits: the same job with titlesec
const unmarkSrc = doc('\\usepackage{amsmath}\\usepackage{hyperref}', `\\tableofcontents\\listoffigures\\listoftables\n\\section{One $\\theta$ two \\cite{a} {z} three $i=\\{1,2,3\\}$ five}\\label{sec:b}\\label{sec:b2}\\label{sec:b3}\\section{Plain heading}\\label{sec:p}\nRead: [\\nameref{sec:b}] [\\nameref{sec:b2}] [\\nameref{sec:b3}] [\\nameref{sec:p}] [\\nameref{fig:b}].\n${prose(6, () => '')}\n\\begin{figure}[h]\\centering\\rule{1cm}{1cm}\\caption{Cap ($\\textbf{r},\\boldsymbol{\\theta}$) end {g} and for each $i=\\{1,2,3\\}$ x \\cite{a}.}\\label{fig:b}\\end{figure}\n${BIB}`)
queue('unmark-files', unmarkSrc, { passes: 3 })
queue('unmark-files-titlesec', unmarkSrc.replace('\\usepackage{hyperref}', '\\usepackage{titlesec}\\usepackage{hyperref}'), { passes: 3 })
// \axt@unmark on hand-written lists, under the real head: the new one against the bare regex (\c__axt_marks_regex) on a copy,
// by tokens. A list without a mark is left as it was, a list with one is what the regex makes of it, and the memory is no
// different: the same tokens under another catcode, a bracket as brace, a group between the first use and the next, a
// \long or \protected list, \escapechar changed
const unmarkUnit = String.raw`\makeatletter
\ExplSyntaxOn
\int_new:N\g_unit_bad_int \int_new:N\g_unit_n_int
\cs_new_protected:Npn\cmp#1#2{#2\cs_set_eq:NN\y\x\axt@unmark\x\regex_replace_all:NnN\c__axt_marks_regex{}\y\int_gincr:N\g_unit_n_int\exp_args:NVV\tl_if_eq:nnF\x\y{\int_gincr:N\g_unit_bad_int\iow_term:e{UNIT~DIFF~#1:~new=[\tl_to_str:N\x]~old=[\tl_to_str:N\y]}}}
\ExplSyntaxOff
\cmp{protected miss}{\protected\def\x{b c}}
\cmp{long miss}{\long\def\x{b c}}
\cmp{empty}{\def\x{}}
\cmp{empty again}{\def\x{}}
\cmp{protected hit}{\protected\def\x{\axtpm{a}b}}
\cmp{long hit}{\long\def\x{\axtpm{a}b}}
\cmp{prime}{\def\x{\axtpm{a}b}}
\cmp{same tokens, another catcode}{\edef\x{\noexpand\axtpm{a}\string b}}
\cmp{prime again}{\def\x{\axtpm{a}b}}
{\catcode"5B=1 \catcode"5D=2 \cmp{brackets as braces}{\def\x{\axtpm[a]b}}}
\cmp{after the brackets}{\def\x{\axtpm{a}b}}
\let\foo\axtpm
\cmp{a copy of a mark}{\def\x{\foo{a}b}}
{\cmp{in a group}{\def\x{\axtpm{g}h}}}
\cmp{the same list outside}{\def\x{\axtpm{g}h}}
{{\cmp{in two groups}{\def\x{\axthmark{h1s}T \axtpma{p}$x$}}}}
\cmp{outside, another}{\def\x{\axthmark{h1s}T \axtpma{q}$x$}}
\cmp{outside, the first again}{\def\x{\axthmark{h1s}T \axtpma{p}$x$}}
\cmp{a mark whose argument is a group}{\def\x{\axtpm{{q}}k}}
\cmp{a mark with no argument group}{\def\x{\axtpm x}}
\cmp{a mark with no argument group again}{\def\x{\axtpm x}}
\cmp{the result as a list}{\def\x{b}}
\def\@currentlabelname{\axthmark{h2s}Sec \axtpm{p1}$y$\axthmark{h2e}}
\begingroup\cmp{label 1}{\let\x\@currentlabelname}\endgroup
\begingroup\cmp{label 2}{\let\x\@currentlabelname}\endgroup
\begingroup\escapechar=-1 \cmp{label 3, escapechar -1}{\let\x\@currentlabelname}\endgroup
\begingroup\escapechar=65 \cmp{escapechar A, a miss}{\def\x{A\axtpm{z}}}\endgroup
\ExplSyntaxOn\iow_term:e{UNIT~SUMMARY~n=\int_use:N\g_unit_n_int,~bad=\int_use:N\g_unit_bad_int}\ExplSyntaxOff
\makeatother`
queue('unmark-unit', doc(unmarkUnit, 'x'), { variants: ['v1'], passes: 1 })
queue('files-titlesec', filesSrc.replace('\\usepackage{hyperref}', '\\usepackage{titlesec}\\usepackage{hyperref}'), { passes: 3 })
// a paper's macros that end in a heading command, their own arguments before the title TeX reads after them: a unit's
// mark between the call and the title was \chapter's title (2106.10165, no PDF); and displays read as prose (an environment by \let) or as the paper's own (eqsplit), a mark after a
// subscript's _ the operand's ("Missing { inserted", 2310.20360)
const wrappersSrc = doc(String.raw`\usepackage{amsmath}\usepackage{hyperref}\newcommand{\bfm}{\mathbf{m}}
\newcommand{\strangechapter}[1]{\renewcommand{\thechapter}{#1}\chapter}
\newcommand{\numbered}[2]{\setcounter{chapter}{#1}\renewcommand{\thechapter}{#2}\chapter}
\newcommand{\strangesection}[2][]{\renewcommand{\thesection}{#2}\section}
\newcommand{\unnumbered}[1]{\def\shortname{#1}\section*}
\newenvironment{eqsplit}{\equation\aligned%
}{\endaligned\endequation%
}
\let\myeq\equation\let\endmyeq\endequation`, [
  '\\tableofcontents', '\\chapter{Opening}', prose(12, () => ''),
  '\\strangechapter{$\\infty$}{The End of Training}\\label{ch:eot}', prose(12, () => ''),
  `${prose(4, () => '')} it holds that\n${String.raw`\begin{eqsplit}
  \lvert \bfm_1 - x \rvert
&= \bfm_1 - x
\\ \text{and}\qquad \Theta_t = x^\alpha + \mathbf{x}_{ij}
\end{eqsplit}`}\n${prose(4, () => '')}`,
  String.raw`\begin{myeq}
\bfm_1 - x = x^\alpha + \mathbf{x}_{ij} + \Theta_t
\end{myeq}`, prose(6, () => ''),
  String.raw`\numbered{3}{$\aleph$}{A Chapter Numbered by Hand}`, prose(8, () => ''),
  String.raw`\strangesection[short]{A}[Short]{The {Long} Title of It}`, prose(8, () => ''),
  String.raw`\unnumbered{X}{Notes on the Method}`, prose(8, () => ''),
].join('\n\n'), '\\documentclass{book}')
const wrappersPaper = queue('wrappers-book', wrappersSrc, { passes: 3 })
// the cells of a scaled table, under pdfTeX (failed) and under XeTeX (printed)
const cellSrc = /** @type {string} */ (STAY['a cell in \\resizebox'])
const cellPaper = queue('cell-xe', cellSrc, { engine: 'xelatex', variants: ['v1'] })
// an opening mark before a space
const spacePaper = queue('space', doc('', `We set the $x$ model here, and the $x$ model again.`))
// a heading set twice: its title in a box used twice; under each engine
const twiceSrc = doc('\\newsavebox\\axttitlebox\\renewcommand\\section[1]{\\par\\sbox\\axttitlebox{\\bfseries #1}\\noindent\\usebox\\axttitlebox\\par\\noindent\\usebox\\axttitlebox\\par}', `\\section{Twice set}\n${prose(6, () => '')}`)
const twicePaper = queue('twice', twiceSrc, { variants: ['v1'] })
queue('twice-xe', twiceSrc, { engine: 'xelatex', variants: ['v1'] })
queue('twice-lua', twiceSrc, { engine: 'lualatex', variants: ['v1'] })
// a heading set in capitals keeps its marks' names (a case change leaves them)
const capsPaper = queue('caps', doc('\\makeatletter\\renewcommand\\section{\\@startsection{section}{1}{\\z@}{3ex}{2ex}{\\normalfont\\bfseries\\MakeUppercase}}\\makeatother', `\\section{Capital $x$ heading}\n${prose(6, () => '')}`), { variants: ['v1'] })
// the names' cases (D1a): babel's names marked where TeX sets them, each with the keys it must mark and the probe's
// answer (1: its own text holds a lowercase letter), under pdfLaTeX and XeLaTeX, with hyperref and without
const NAME_PROSE = Array.from({ length: 3 }, () => prose(14, () => '')).join('\n\n')
const NAME_BIB = String.raw`\begin{thebibliography}{9}
\bibitem{a} A. Author. A title of a paper. 2020.
\end{thebibliography}`
const NAMES = {
  // babel's headings: \abstractname in article's abstract, \refname in its bibliography
  'a babel heading (article: abstract, references)': { src: doc('\\usepackage[english]{babel}', `\\begin{abstract}${prose(12, () => '')}\\end{abstract}\n\\section{One}\n${NAME_PROSE}\n${NAME_BIB}`), keys: ['abstract', 'ref'] },
  // report's: \contentsname in \tableofcontents, \bibname in its bibliography
  'a babel heading (report: contents, bibliography)': { src: doc('\\usepackage[english]{babel}', `\\tableofcontents\n\\chapter{One}\n${NAME_PROSE}\n\\section{Two}\n${NAME_PROSE}\n${NAME_BIB}`, '\\documentclass{report}'), keys: ['contents', 'bib'], passes: 3 },
  // a case change: \MakeUppercase\refname as a heading and in the running heads (the heads' name is the gate's: none)
  '\\MakeUppercase\\refname': { src: doc('\\makeatletter\\renewenvironment{thebibliography}[1]{\\section*{\\MakeUppercase\\refname}\\@mkboth{\\MakeUppercase\\refname}{\\MakeUppercase\\refname}\\list{\\@biblabel{\\@arabic\\c@enumiv}}{\\settowidth\\labelwidth{\\@biblabel{#1}}\\leftmargin\\labelwidth\\advance\\leftmargin\\labelsep\\usecounter{enumiv}}}{\\endlist}\\makeatother\\pagestyle{headings}', `\\section{One}\n${Array.from({ length: 8 }, () => NAME_PROSE).join('\n\n')}\n${NAME_BIB}\n\\clearpage\n${NAME_PROSE}`), keys: ['ref'] },
  // a language switch: German's names after \selectlanguage, babel's afterextras
  'a \\selectlanguage switch': { src: doc('\\usepackage[german,english]{babel}', `\\selectlanguage{german}\n\\begin{abstract}${prose(12, () => '')}\\end{abstract}\n\\section{One}\n${NAME_PROSE}\n${NAME_BIB}`), keys: ['abstract', 'ref'] },
  // a style writing the name literally in the construct (nips_2017.sty's abstract, naacl's bibliography)
  'a literal Abstract and References in a style': { src: doc('\\usepackage{literal}', `\\begin{abstract}${prose(12, () => '')}\\end{abstract}\n\\section{One}\n${NAME_PROSE}\n${NAME_BIB}`), keys: ['abstract', 'ref'], files: { 'literal.sty': String.raw`\ProvidesPackage{literal}
\renewenvironment{abstract}{\vskip .075in\centerline{\large\bf Abstract}\vspace{0.5ex}\begin{quote}}{\par\end{quote}\vskip 1ex}
\makeatletter
\def\thebibliography#1{\section*{References\@mkboth{References}{References}}\list{[\arabic{enumi}]}{\settowidth\labelwidth{[#1]}\leftmargin\labelwidth\advance\leftmargin\labelsep\usecounter{enumi}}}
\def\endthebibliography{\endlist}
\makeatother
` } },
}
const nameKey = (name, engine, hyper) => `names-${name.replace(/[^A-Za-z0-9]+/g, '-')}-${engine}${hyper ? '-hyperref' : ''}`
const nameJobs = Object.entries(NAMES).flatMap(([name, c]) => ['pdflatex', 'xelatex'].flatMap(engine => [false, true].map(hyper => {
  const key = nameKey(name, engine, hyper), src = hyper ? c.src.replace('\n\\begin{document}', '\n\\usepackage{hyperref}\n\\begin{document}') : c.src
  return { key, name, engine, hyper, c, paper: queue(key, src, { engine, passes: c.passes ?? 2, files: c.files ?? {} }) }
})))
// a finding, what the paper's own switch keeps from moving: cite.sty's [super] moves a full stop after a citation before
// its number, looking past the closing mark (v1 here without the switch)
queue('super-stop', doc('\\usepackage[super]{cite}', `${prose(12, i => (i % 2 ? ' \\cite{a}.' : ' \\cite{b},'))}\n\n${BIB}`), { own: false })
queue('natmove-stop', STAY['natbib [super] with natmove, a citation before a full stop or a comma (the switch)'], { own: false })


// ---------------------------------------------------------------- the stream (Task 6b): each piece's own ink by its points
/** the stream spike's documents: A, a page of every kind of piece (sums with limits, fractions, radicals, scripts,
 *  delimiters, citations, references, code, a url, footnotes, align, a display across a page, a table, a float, a margin
 *  note, an [h] float); B, short two-column pages with cite.sty's super-citations; C, short two-column pages where
 *  formulas cross lines, columns and a page, between footnotes and running heads; D, formulas across a line after a
 *  margin note, an [h] float, a \\vadjust and a footnote */
const STREAM = {
  A: String.raw`\documentclass{article}
\usepackage{amsmath}
\usepackage{url}
\allowdisplaybreaks
\newcommand{\bert}{BERT}
\pagestyle{headings}
\begin{document}
\section{Introduction}\label{sec:intro}

The sum $\sum_{i=1}^{n} x_i$ is set in text style, with its limits as scripts, and the
same sum in display style $\displaystyle\sum_{i=0}^{n} A_i=-A_\infty$ has its limits above and below.

A scaled dot product $q\cdot k=\sum_{i=1}^{d_k}q_ik_i$ is divided by $\frac{1}{\sqrt{d_k}}$ and the
radius is $\sqrt{x^2+y^2}$ while $(z-z_i)^{A^{(i)}_0}$ and $e^{-i\frac{\pi}{2}\nu}=X_-$ have raised scripts.

Delimiters grow with $\left( \frac{a}{b} \right]$ and the model \bert{} is cited as \cite{vaswani} or \cite{he,vaswani}, see Section~\ref{sec:intro} and Eq.~\eqref{eq:one}, code \texttt{f(x)} and \url{https://arxiv.org}.

This sentence is written long enough that the formula at its end must be broken across two lines by TeX, namely $a_1+a_2+a_3+a_4+a_5+a_6+a_7+a_8+a_9+a_{10}+a_{11}+a_{12}+a_{13}+a_{14}$ and then it goes on with words.

A footnote call follows here\footnote{The footnote has a formula $f^2(x)$ in it.} and the text goes on, and $y^2$ after it.

\begin{equation}\label{eq:one}
\sum_{i=1}^{n} \frac{a_i}{b_i} = \int_0^1 f(x)\,dx
\end{equation}
and the paragraph resumes after the display with $z$.
\begin{align}
a &= b + c \label{eq:two}\\
d &= \frac{e}{f} + \sqrt{g}\\
h &= \left[ i + j \right]
\end{align}

\begin{table}[t]
\centering
\begin{tabular}{lc}
Name & Value\\
$\alpha_1$ & $\beta^{2}_{k}$\\
rate & $10^{-3}$
\end{tabular}
\caption{A table whose caption holds $\gamma_t$ and a cite \cite{he}.}
\end{table}

This paragraph has a margin note\marginpar{Note $m_1$ here} placed in its first line and an inline formula across the line break: $b_1+b_2+b_3+b_4+b_5+b_6+b_7+b_8+b_9+b_{10}+b_{11}+b_{12}$ and words.

This paragraph has a here-float in its middle,
\begin{figure}[h]\centering\fbox{\rule{0pt}{20pt}box}\caption{Figure caption $\delta$.}\end{figure}
and an inline formula across the line break: $c_1+c_2+c_3+c_4+c_5+c_6+c_7+c_8+c_9+c_{10}+c_{11}+c_{12}+c_{13}$ and words.

A long aligned display crosses the page:
\begin{align}
x_{1} &= y_{1} + z_{1}\\ x_{2} &= y_{2} + z_{2}\\ x_{3} &= y_{3} + z_{3}\\ x_{4} &= y_{4} + z_{4}\\
x_{5} &= y_{5} + z_{5}\\ x_{6} &= y_{6} + z_{6}\\ x_{7} &= y_{7} + z_{7}\\ x_{8} &= y_{8} + z_{8}\\
x_{9} &= y_{9} + z_{9}\\ x_{10} &= y_{10} + z_{10}\\ x_{11} &= y_{11} + z_{11}\\ x_{12} &= y_{12} + z_{12}\\
x_{13} &= y_{13} + z_{13}\\ x_{14} &= y_{14} + z_{14}\\ x_{15} &= y_{15} + z_{15}\\ x_{16} &= y_{16} + z_{16}\\
x_{17} &= y_{17} + z_{17}\\ x_{18} &= y_{18} + z_{18}\\ x_{19} &= y_{19} + z_{19}\\ x_{20} &= y_{20} + z_{20}\\
x_{21} &= y_{21} + z_{21}\\ x_{22} &= y_{22} + z_{22}\\ x_{23} &= y_{23} + z_{23}\\ x_{24} &= y_{24} + z_{24}\\
x_{25} &= y_{25} + z_{25}\\ x_{26} &= y_{26} + z_{26}\\ x_{27} &= y_{27} + z_{27}\\ x_{28} &= y_{28} + z_{28}\\
x_{29} &= y_{29} + z_{29}\\ x_{30} &= y_{30} + z_{30}\\ x_{31} &= y_{31} + z_{31}\\ x_{32} &= y_{32} + z_{32}\\
x_{33} &= y_{33} + z_{33}\\ x_{34} &= y_{34} + z_{34}\\ x_{35} &= y_{35} + z_{35}\\ x_{36} &= y_{36} + z_{36}
\end{align}
and the text after the long display\footnote{A second footnote on the page.}.

\begin{thebibliography}{9}
\bibitem{vaswani} A. Vaswani. Attention is all you need. 2017.
\bibitem{he} K. He. Deep residual learning. 2016.
\end{thebibliography}
\end{document}
`,
  B: String.raw`\documentclass[twocolumn]{article}
\usepackage[paperwidth=7in,paperheight=3.2in,margin=0.45in,headsep=6pt,headheight=10pt,footskip=14pt]{geometry}
\usepackage{amsmath}
\usepackage[super]{cite}
\allowdisplaybreaks
\pagestyle{myheadings}\markright{Running head words}
\begin{document}
Short pages make every long thing cross a break. Here is an inline formula $p_1+p_2+p_3+p_4+p_5+p_6+p_7+p_8+p_9$ and more words to fill the column so that it ends, with a footnote\footnote{Footnote text $u^2$ at the foot.} and a super citation \cite{one} then the text goes on.

Another paragraph of words and words and words and words and words and words and words with $q_1+q_2+q_3+q_4+q_5+q_6+q_7+q_8+q_9+q_{10}$ again words and words and words and words and words, and $r_1+r_2+r_3+r_4+r_5+r_6+r_7+r_8+r_9+r_{10}+r_{11}$ and words and words and words, and $s_1+s_2+s_3+s_4+s_5+s_6+s_7+s_8+s_9+s_{10}+s_{11}$ more words to end it, and $t_1+t_2+t_3+t_4+t_5+t_6+t_7+t_8+t_9+t_{10}+t_{11}$ the end.
\begin{align}
m_{1} &= n_{1}\\ m_{2} &= n_{2}\\ m_{3} &= n_{3}\\ m_{4} &= n_{4}\\ m_{5} &= n_{5}\\ m_{6} &= n_{6}\\ m_{7} &= n_{7}\\ m_{8} &= n_{8}\\ m_{9} &= n_{9}\\ m_{10} &= n_{10}
\end{align}
and the text after the display, with a citation \cite{two} and words and words and words and words and words and words and words to fill a column and words and words and words and words.

\begin{thebibliography}{9}
\bibitem{one} First reference.
\bibitem{two} Second reference.
\end{thebibliography}
\end{document}
`,
  C: String.raw`\documentclass[twocolumn]{article}
\usepackage[paperwidth=6.5in,paperheight=3.4in,margin=0.45in,headsep=6pt,headheight=10pt,footskip=14pt]{geometry}
\usepackage{amsmath}
\allowdisplaybreaks
\pagestyle{myheadings}\markright{Running head words}
\begin{document}
Paragraph 1 words and more text fills the column $a_{1}+a_{2}+a_{3}+a_{4}+a_{5}+a_{6}+a_{7}+a_{8}+a_{9}$ words and more text fills the column so that\footnote{Note 1 with $w_0$.} words and more text fills $k_{1}+k_{2}+k_{3}+k_{4}+k_{5}+k_{6}+k_{7}+k_{8}$ end \cite{one}.

Paragraph 2 words and more text fills the column so that words and more $b_{1}+b_{2}+b_{3}+b_{4}+b_{5}+b_{6}+b_{7}+b_{8}+b_{9}+b_{10}$ words and more text fills the column so that words and more words and more text fills $k_{1}+k_{2}+k_{3}+k_{4}+k_{5}+k_{6}+k_{7}+k_{8}+k_{9}$ end \cite{one}.

\begin{align}
m_{0} &= n_{0} + \frac{1}{\sqrt{d_0}}\\
m_{1} &= n_{1} + \frac{1}{\sqrt{d_1}}\\
m_{2} &= n_{2} + \frac{1}{\sqrt{d_2}}\\
m_{3} &= n_{3} + \frac{1}{\sqrt{d_3}}\\
m_{4} &= n_{4} + \frac{1}{\sqrt{d_4}}\\
m_{5} &= n_{5} + \frac{1}{\sqrt{d_5}}\\
m_{6} &= n_{6} + \frac{1}{\sqrt{d_6}}\\
m_{7} &= n_{7} + \frac{1}{\sqrt{d_7}}
\end{align}
and the text after the display words and more text fills the column so.

Paragraph 3 words and more text fills the column so that words and more text fills the column so $c_{1}+c_{2}+c_{3}+c_{4}+c_{5}+c_{6}+c_{7}+c_{8}+c_{9}+c_{10}+c_{11}$ words and more text fills the column so that words and more text fills the words and more text fills $k_{1}+k_{2}+k_{3}+k_{4}+k_{5}+k_{6}+k_{7}+k_{8}+k_{9}+k_{10}$ end \cite{one}.

Paragraph 4 words and more text fills the column so that words and more text fills the column so that words and more text $d_{1}+d_{2}+d_{3}+d_{4}+d_{5}+d_{6}+d_{7}+d_{8}+d_{9}+d_{10}+d_{11}+d_{12}$ words and more text fills the column so that\footnote{Note 4 with $w_3$.} words and more text fills $k_{1}+k_{2}+k_{3}+k_{4}+k_{5}+k_{6}+k_{7}+k_{8}+k_{9}+k_{10}+k_{11}$ end \cite{one}.

Paragraph 5 words and more text fills the column so that words and more text fills the column so that words and more text fills the column so that $e_{1}+e_{2}+e_{3}+e_{4}+e_{5}+e_{6}+e_{7}+e_{8}+e_{9}$ words and more text fills the column so that words and more words and more text fills $k_{1}+k_{2}+k_{3}+k_{4}+k_{5}+k_{6}+k_{7}+k_{8}+k_{9}+k_{10}+k_{11}+k_{12}$ end \cite{one}.

Paragraph 6 words and more text fills the column $f_{1}+f_{2}+f_{3}+f_{4}+f_{5}+f_{6}+f_{7}+f_{8}+f_{9}+f_{10}$ words and more text fills the column so that words and more text fills the words and more text fills $k_{1}+k_{2}+k_{3}+k_{4}+k_{5}+k_{6}+k_{7}+k_{8}$ end \cite{one}.

\begin{align}
m_{0} &= n_{0} + \frac{1}{\sqrt{d_0}}\\
m_{1} &= n_{1} + \frac{1}{\sqrt{d_1}}\\
m_{2} &= n_{2} + \frac{1}{\sqrt{d_2}}\\
m_{3} &= n_{3} + \frac{1}{\sqrt{d_3}}\\
m_{4} &= n_{4} + \frac{1}{\sqrt{d_4}}\\
m_{5} &= n_{5} + \frac{1}{\sqrt{d_5}}\\
m_{6} &= n_{6} + \frac{1}{\sqrt{d_6}}\\
m_{7} &= n_{7} + \frac{1}{\sqrt{d_7}}\\
m_{8} &= n_{8} + \frac{1}{\sqrt{d_8}}\\
m_{9} &= n_{9} + \frac{1}{\sqrt{d_9}}\\
m_{10} &= n_{10} + \frac{1}{\sqrt{d_10}}\\
m_{11} &= n_{11} + \frac{1}{\sqrt{d_11}}
\end{align}
and the text after the display words and more text fills the column so.

Paragraph 7 words and more text fills the column so that words and more $g_{1}+g_{2}+g_{3}+g_{4}+g_{5}+g_{6}+g_{7}+g_{8}+g_{9}+g_{10}+g_{11}$ words and more text fills the column so that\footnote{Note 7 with $w_6$.} words and more text fills $k_{1}+k_{2}+k_{3}+k_{4}+k_{5}+k_{6}+k_{7}+k_{8}+k_{9}$ end \cite{one}.

\begin{figure}[t]\centering\fbox{box}\caption{A float with $\phi$.}\end{figure}

Paragraph 8 words and more text fills the column so that words and more text fills the column so $h_{1}+h_{2}+h_{3}+h_{4}+h_{5}+h_{6}+h_{7}+h_{8}+h_{9}+h_{10}+h_{11}+h_{12}$ words and more text fills the column so that words and more words and more text fills $k_{1}+k_{2}+k_{3}+k_{4}+k_{5}+k_{6}+k_{7}+k_{8}+k_{9}+k_{10}$ end \cite{one}.

Paragraph 9 words and more text fills the column so that words and more text fills the column so that words and more text $i_{1}+i_{2}+i_{3}+i_{4}+i_{5}+i_{6}+i_{7}+i_{8}+i_{9}$ words and more text fills the column so that words and more text fills the words and more text fills $k_{1}+k_{2}+k_{3}+k_{4}+k_{5}+k_{6}+k_{7}+k_{8}+k_{9}+k_{10}+k_{11}$ end \cite{one}.

Paragraph 10 words and more text fills the column so that words and more text fills the column so that words and more text fills the column so that $j_{1}+j_{2}+j_{3}+j_{4}+j_{5}+j_{6}+j_{7}+j_{8}+j_{9}+j_{10}$ words and more text fills the column so that\footnote{Note 10 with $w_9$.} words and more text fills $k_{1}+k_{2}+k_{3}+k_{4}+k_{5}+k_{6}+k_{7}+k_{8}+k_{9}+k_{10}+k_{11}+k_{12}$ end \cite{one}.

\begin{align}
m_{0} &= n_{0} + \frac{1}{\sqrt{d_0}}\\
m_{1} &= n_{1} + \frac{1}{\sqrt{d_1}}\\
m_{2} &= n_{2} + \frac{1}{\sqrt{d_2}}\\
m_{3} &= n_{3} + \frac{1}{\sqrt{d_3}}\\
m_{4} &= n_{4} + \frac{1}{\sqrt{d_4}}\\
m_{5} &= n_{5} + \frac{1}{\sqrt{d_5}}\\
m_{6} &= n_{6} + \frac{1}{\sqrt{d_6}}\\
m_{7} &= n_{7} + \frac{1}{\sqrt{d_7}}\\
m_{8} &= n_{8} + \frac{1}{\sqrt{d_8}}\\
m_{9} &= n_{9} + \frac{1}{\sqrt{d_9}}\\
m_{10} &= n_{10} + \frac{1}{\sqrt{d_10}}\\
m_{11} &= n_{11} + \frac{1}{\sqrt{d_11}}\\
m_{12} &= n_{12} + \frac{1}{\sqrt{d_12}}\\
m_{13} &= n_{13} + \frac{1}{\sqrt{d_13}}\\
m_{14} &= n_{14} + \frac{1}{\sqrt{d_14}}\\
m_{15} &= n_{15} + \frac{1}{\sqrt{d_15}}
\end{align}
and the text after the display words and more text fills the column so.

Paragraph 11 words and more text fills the column $k_{1}+k_{2}+k_{3}+k_{4}+k_{5}+k_{6}+k_{7}+k_{8}+k_{9}+k_{10}+k_{11}$ words and more text fills the column so that words and more words and more text fills $k_{1}+k_{2}+k_{3}+k_{4}+k_{5}+k_{6}+k_{7}+k_{8}$ end \cite{one}.

Paragraph 12 words and more text fills the column so that words and more $l_{1}+l_{2}+l_{3}+l_{4}+l_{5}+l_{6}+l_{7}+l_{8}+l_{9}+l_{10}+l_{11}+l_{12}$ words and more text fills the column so that words and more text fills the words and more text fills $k_{1}+k_{2}+k_{3}+k_{4}+k_{5}+k_{6}+k_{7}+k_{8}+k_{9}$ end \cite{one}.

Paragraph 13 words and more text fills the column so that words and more text fills the column so $m_{1}+m_{2}+m_{3}+m_{4}+m_{5}+m_{6}+m_{7}+m_{8}+m_{9}$ words and more text fills the column so that\footnote{Note 13 with $w_12$.} words and more text fills $k_{1}+k_{2}+k_{3}+k_{4}+k_{5}+k_{6}+k_{7}+k_{8}+k_{9}+k_{10}$ end \cite{one}.

Paragraph 14 words and more text fills the column so that words and more text fills the column so that words and more text $n_{1}+n_{2}+n_{3}+n_{4}+n_{5}+n_{6}+n_{7}+n_{8}+n_{9}+n_{10}$ words and more text fills the column so that words and more words and more text fills $k_{1}+k_{2}+k_{3}+k_{4}+k_{5}+k_{6}+k_{7}+k_{8}+k_{9}+k_{10}+k_{11}$ end \cite{one}.

\begin{align}
m_{0} &= n_{0} + \frac{1}{\sqrt{d_0}}\\
m_{1} &= n_{1} + \frac{1}{\sqrt{d_1}}\\
m_{2} &= n_{2} + \frac{1}{\sqrt{d_2}}\\
m_{3} &= n_{3} + \frac{1}{\sqrt{d_3}}\\
m_{4} &= n_{4} + \frac{1}{\sqrt{d_4}}\\
m_{5} &= n_{5} + \frac{1}{\sqrt{d_5}}\\
m_{6} &= n_{6} + \frac{1}{\sqrt{d_6}}\\
m_{7} &= n_{7} + \frac{1}{\sqrt{d_7}}\\
m_{8} &= n_{8} + \frac{1}{\sqrt{d_8}}\\
m_{9} &= n_{9} + \frac{1}{\sqrt{d_9}}\\
m_{10} &= n_{10} + \frac{1}{\sqrt{d_10}}\\
m_{11} &= n_{11} + \frac{1}{\sqrt{d_11}}\\
m_{12} &= n_{12} + \frac{1}{\sqrt{d_12}}\\
m_{13} &= n_{13} + \frac{1}{\sqrt{d_13}}\\
m_{14} &= n_{14} + \frac{1}{\sqrt{d_14}}\\
m_{15} &= n_{15} + \frac{1}{\sqrt{d_15}}\\
m_{16} &= n_{16} + \frac{1}{\sqrt{d_16}}\\
m_{17} &= n_{17} + \frac{1}{\sqrt{d_17}}\\
m_{18} &= n_{18} + \frac{1}{\sqrt{d_18}}\\
m_{19} &= n_{19} + \frac{1}{\sqrt{d_19}}
\end{align}
and the text after the display words and more text fills the column so.

\begin{thebibliography}{9}
\bibitem{one} First reference.
\end{thebibliography}
\end{document}
`,
  D: String.raw`\documentclass{article}
\usepackage{amsmath}
\begin{document}
Margin: Words to fill the line before it so that the formula starts near the end of the line and breaks, here\marginpar{Margin note text} $a_{1}+a_{2}+a_{3}+a_{4}+a_{5}+a_{6}+a_{7}+a_{8}+a_{9}+a_{10}+a_{11}+a_{12}+a_{13}+a_{14}+a_{15}+a_{16}$ and words after.

Here-float: Words to fill the line before it so that the formula starts near the end of the line and breaks, here \begin{figure}[h]\centering\fbox{Float body text}\caption{Caption with $\phi$.}\end{figure}$b_{1}+b_{2}+b_{3}+b_{4}+b_{5}+b_{6}+b_{7}+b_{8}+b_{9}+b_{10}+b_{11}+b_{12}+b_{13}+b_{14}+b_{15}+b_{16}$ and words after.

Vadjust: Words to fill the line before it so that the formula starts near the end of the line and breaks, here\vadjust{\hbox{Vadjust box text}} $c_{1}+c_{2}+c_{3}+c_{4}+c_{5}+c_{6}+c_{7}+c_{8}+c_{9}+c_{10}+c_{11}+c_{12}+c_{13}+c_{14}+c_{15}+c_{16}$ and words after.

Footnote: Words to fill the line before it so that the formula starts near the end of the line and breaks, here\footnote{Footnote text.} $d_{1}+d_{2}+d_{3}+d_{4}+d_{5}+d_{6}+d_{7}+d_{8}+d_{9}+d_{10}+d_{11}+d_{12}+d_{13}+d_{14}+d_{15}+d_{16}$ and words after.
\end{document}
`,
}
// E (the LOST survey of 2026-10-15): an inline formula first after a display (its opening mark set on the empty list,
// \\axtpmm), a display group (an align, an equation and an equation* with nothing between: the later two have no point),
// and displays each at a page's foot, the text after them on the next page (a run of pages, each a few points fuller)
STREAM.E = String.raw`\documentclass{article}
\usepackage{amsmath}
\begin{document}
First words of a paragraph define
\begin{equation} a = b \end{equation}
$x_1$ is the first, and
\begin{align} c &= d \end{align}
\begin{equation} e = f \end{equation}
\begin{equation*} g = h \end{equation*}
where the text resumes with $u$ and more words.
${Array.from({ length: 10 }, (_, i) => `\\newpage\\vspace*{${548 + 4 * i}pt}\\noindent Words before the display at the foot of page ${i + 2}:\n\\begin{equation} p_{${i}} = q_{${i}} \\end{equation}\nand the words after it with $w_{${i}}$ words.`).join('\n')}
\end{document}
`
// F (PR-C's run-in leads, 2026-10-19): a heading and a proof's name the class runs into the paragraph, each followed by a
// placeholder first in it, whose opening mark waits in vertical mode for the unit's start mark (\\axtpmm, \\axtpma): TeX sets
// the heading and the name first, as the paragraph starts, and their marks must leave it waiting (\\axt@hold), or the
// placeholder owns the run-in text (2610.19159's "Task specification." owned by its $\\mathcal{T}$); and a heading that holds a
// formula or a reference before a paragraph that opens with one, whose opening point the heading's own placeholder mark set
// while the unit's start mark came after the opening mark (2610.21085v1 u44's $\\cand(q)$ owned "𝒱 is, and what the model is
// defined on."): the start mark now comes first, and the point is set at it
STREAM.F = String.raw`\documentclass{article}
\usepackage{amsmath,amsthm}
\begin{document}
\section{First}\label{sec:first}
\paragraph{Task specification.} $\phi$ specifies the words that follow it on the heading's line, and more words after them.

\paragraph{A second heading.} \ref{sec:first} is a reference first in its paragraph, and more words after it.

\begin{proof}
$\psi$ opens the proof right after its name, and more words after it.
\end{proof}

\paragraph{What $\omega$ is, and what it is defined on.} $\chi_1$ opens the paragraph after a heading that holds a formula, and more words after it.

\paragraph{As in \ref{sec:first}.} \ref{sec:first} opens the paragraph after a heading that holds a reference, and more words after it.
\end{document}
`
const streamKey = (name, engine) => `stream-${name}-${engine}`
const streams = []
for (const [name, src] of Object.entries(STREAM)) for (const engine of ['pdflatex', 'xelatex', 'latex']) streams.push({ key: streamKey(name, engine), name, engine, paper: queue(streamKey(name, engine), src, { engine, variants: ['v1', 'v1np'] }) })
// LuaTeX's PDF writer sets the glyphs after a literal by an absolute matrix: a note of how far (the ruling: ≤ ~0.011 pt)
const luaStream = { key: streamKey('A', 'lualatex'), name: 'A', engine: 'lualatex', paper: queue(streamKey('A', 'lualatex'), STREAM.A, { engine: 'lualatex', variants: ['v1', 'v1np'] }) }
/** TeX's own page boxes with the points and without them, what the corpus check's trace compares: a balanced last page
 *  whose material begins with a float taller than the first try at its column (balance.sty \vsplits it: a point at the
 *  body's top made its \topskip glue a place to break, 2608.06007), a last page a \clearpage's \vfil ends (LaTeX's
 *  \@outputbox@removebskip, 2608.24503), floats (a point at a float's top gave its paragraph a \parskip, 2608.01890) */
const TRACE = '\\tracingoutput=1 \\tracingonline=0 \\showboxbreadth=2147483647 \\showboxdepth=2147483647 '
const TRACED = {
  'a balanced last page, a tall [h] float first': doc('\\usepackage{balance}', `${Array.from({ length: 24 }, () => prose(12, () => '')).join('\n\n')}\n\n\\clearpage\n\\balance\n\\begin{figure}[h]\\centering\\rule{1cm}{15cm}\\caption{A tall figure with $x$.}\\end{figure}\n${prose(5, i => (i === 3 ? ' $y_1$' : ''))}`, '\\documentclass[twocolumn]{article}'),
  'a last page a \\clearpage ends': doc('', `${Array.from({ length: 9 }, () => prose(14, i => (i === 5 ? ' $z$' : ''))).join('\n\n')}`),
  'floats: a figure, a table, a footnote below': doc('', `${prose(10, () => '')}\n\\begin{figure}[t]\\centering\\rule{2cm}{1cm}\\caption{A figure with $x$.}\\end{figure}\n${prose(10, i => (i === 4 ? '\\footnote{A note.}' : ''))}\n\\begin{table}[h]\\centering\\begin{tabular}{ll}a & b\\\\\\end{tabular}\\caption{A table.}\\end{table}\n${prose(10, () => '')}`),
}
const traceKey = name => `stream-trace-${name.replace(/[^A-Za-z0-9]+/g, '-')}`
for (const [name, src] of Object.entries(TRACED)) queue(traceKey(name), `${TRACE}${src}`, { variants: ['v1', 'v1np'], trace: true })

prepare()
console.log(`compiling ${jobs.length} documents in ${dir}, after ${queued.filter(q => q.own && q.variants.includes('v1')).length} mark probes`)
compileAll(jobs)

// ---------------------------------------------------------------- soul's groups (SOUL)
/** the end of a brace group that opens at `i` (its `{`), -1 where it does not close; a control symbol's character is no brace */
const groupEnd = (s, i) => {
  let depth = 0
  for (let k = i; k < s.length; k++) {
    if (s[k] === '\\') { k++; continue }
    if (s[k] === '%') { while (k < s.length && s[k] !== '\n') k++; continue }
    if (s[k] === '{') depth++
    else if (s[k] === '}' && --depth === 0) return k
  }
  return -1
}
/** every soul call of a marked file holding a mark of ours (a control word beginning `\\axt`) outside every \\mbox{…} and
 *  \\hbox{…} of its argument, which soul never scans: each call's source */
const bareSoulMarks = text => {
  const out = []
  for (const m of text.matchAll(/\\(?:text)?(?:hl|ul|st)(?![A-Za-z@])\s*\{/g)) {
    const open = m.index + m[0].length - 1, end = groupEnd(text, open)
    if (end < 0) continue
    const arg = text.slice(open + 1, end)
    let bare = false
    for (let k = 0; k < arg.length; k++) {
      const box = /^\\[mh]box\s*\{/.exec(arg.slice(k))
      if (box) { const e = groupEnd(arg, k + box[0].length - 1); if (e > 0) { k = e; continue } }
      if (arg[k] === '\\') { const name = /^\\([A-Za-z@]+|.)/.exec(arg.slice(k))[1]; if (name.startsWith('axt')) bare = true; k += name.length }
    }
    if (bare) out.push(text.slice(m.index, end + 1))
  }
  return out
}
for (const [name, engine, hyper] of SOUL_ONLY || SHARED_ONLY || FRONT_ONLY ? souls.filter(([n]) => n.startsWith(`${process.env.ONLY}:`)) : !(STREAM_ONLY || NAMES_ONLY || UNMARK_ONLY || WRAPPERS_ONLY || LOST_ONLY || DVI_ONLY) ? souls : []) {
  const key = soulKey(name, engine, hyper), label = `${name} (${engine}${hyper ? ', with hyperref' : ''})`
  const [p, a, b] = [await pdfOf(`${key}-plain`), await pdfOf(`${key}-v0`), await pdfOf(`${key}-v1`)]
  if (!p || !a || !b) { check(`${label}: a PDF of the paper, v0 and v1`, false, JSON.stringify({ plain: !!p, v0: !!a, v1: !!b })); continue }
  const errors = ['plain', 'v0', 'v1'].flatMap(v => errorsOf(`${key}-${v}`).map(e => `${v}: ${e}`))
  check(`${label}: no error in the paper's compile, v0 or v1`, !errors.length, JSON.stringify(errors.slice(0, 4)))
  if (engine === 'latex') {
    // (under latex what TeX set is its DVI, every character and rule to the sp)
    const dp = dviMoved(dviOf(`${key}-plain`), dviOf(`${key}-v1`), [p.pages.length, b.pages.length]), d0 = dviMoved(dviOf(`${key}-v0`), dviOf(`${key}-v1`), [a.pages.length, b.pages.length])
    check(`${label}: TeX's DVI of v1 the paper's and v0's`, !dp.length && !d0.length, JSON.stringify({ paper: dp.slice(0, 4), v0: d0.slice(0, 4) }))
  } else {
    const mp = moved(p, b), m0 = moved(a, b)
    check(`${label}: every text item of v1 where the paper and v0 set it`, !mp.length && !m0.length, JSON.stringify({ paper: mp.slice(0, 4), v0: m0.slice(0, 4) }))
    // (the painted paths: soul's grounds, lines and strokes, a frame where a paper's \mbox ran, every rule)
    const [ip, i0, i1] = [await inkOf(`${key}-plain`), await inkOf(`${key}-v0`), await inkOf(`${key}-v1`)]
    const pp = paintedMoved(ip, i1), p0 = paintedMoved(i0, i1)
    check(`${label}: every painted path of v1 where the paper and v0 paint it`, !pp.length && !p0.length, JSON.stringify({ paper: pp.slice(0, 4), v0: p0.slice(0, 4) }))
    console.log(`note ${label}: ${i1 ? i1.pages.reduce((n, x) => n + x.boxes.length / 4, 0) : 0} painted boxes in v1`)
    for (const x of [ip, i0, i1]) await x?.task.destroy()
  }
  const logA = readLog(`${key}-v0`), logB = readLog(`${key}-v1`)
  check(`${label}: the log the run reads and LaTeX's warnings unchanged`, JSON.stringify(logA) === JSON.stringify(logB), JSON.stringify(logB.filter(l => !logA.includes(l)).slice(0, 4)))
  if (!(name in SOUL)) continue
  // (the marking engaged: formulas of soul's arguments boxed with their marks; each mark written there set as a point)
  const tex = read(`${key}-v1`, 'tex', 'latin1') ?? '', bare = bareSoulMarks(tex)
  const boxed = new Set([...tex.matchAll(/\\mbox\{\\axtpmm\{(p\d+\.\d+)a\}/g)].map(x => x[1]))
  const written = [...tex.matchAll(/\\axtpmm?\{(p\d+\.\d+)([ab])\}/g)].filter(x => boxed.has(x[1])).map(x => x[1] + x[2])
  const unset = written.filter(n => !b.dests.has(n))
  check(`${label}: no mark of ours bare in a soul argument; every boxed formula's points set`, !bare.length && boxed.size > 0 && !unset.length, JSON.stringify({ bare: bare.slice(0, 2), boxed: boxed.size, written: written.length, unset: unset.slice(0, 6) }))
  console.log(`note ${label}: ${boxed.size} boxed formulas, ${written.length} of their points written, ${written.length - unset.length} set; ${[...b.dests.keys()].length} points in all`)
}
if (SOUL_ONLY || SHARED_ONLY || FRONT_ONLY) {
  if (!process.env.KEEP) rmSync(dir, { recursive: true, force: true })
  console.log(failed ? `${failed} failed` : 'all ok')
  process.exit(failed ? 1 : 0)
}

// ---------------------------------------------------------------- the checks
if (!STREAM_ONLY && !NAMES_ONLY && !UNMARK_ONLY && !LOST_ONLY && !DVI_ONLY) {
  const heads = wrappersPaper.units.filter(u => u.kind === 'heading').map(u => u.pieces.filter(p => p.t === 'text').map(p => p.s).join('').trim())
  check('the wrappers\' titles are headings, the paper\'s display one placeholder', ['Opening', 'The End of Training', 'A Chapter Numbered by Hand', 'The Long Title of It', 'Notes on the Method'].every(h => heads.includes(h)) && wrappersPaper.units.some(u => u.pieces.some(p => p.t === 'ph' && /^\\begin\{eqsplit\}[\s\S]*\\end\{eqsplit\}$/.test(p.src))), JSON.stringify(heads))
  for (const v of ['v0', 'v1']) {
    const errors = errorsOf(`wrappers-book-${v}`), toc = read(`wrappers-book-${v}`, 'toc', 'latin1') ?? ''
    check(`a wrapper's title and a display read as prose set with no error, ${v}: three passes, a PDF`, !!read(`wrappers-book-${v}`, 'pdf')?.length && !errors.length, JSON.stringify(errors.slice(0, 4)))
    check(`… the contents hold the titles, no probe or mark in them, ${v}`, /\\numberline \{\$\\infty \$\}The End of Training\}/.test(toc) && /\\numberline \{\$\\aleph \$\}A Chapter Numbered by Hand\}/.test(toc) && /\\numberline \{A\}Short\}/.test(toc) && !/axt/.test(toc), toc.slice(0, 400))
  }
  check('… and v1\'s contents are v0\'s', read('wrappers-book-v0', 'toc', 'latin1') === read('wrappers-book-v1', 'toc', 'latin1'))
}
if (!STREAM_ONLY && !NAMES_ONLY && !UNMARK_ONLY && !WRAPPERS_ONLY) {
for (const [name, , engine] of stays) {
  if ((LOST_ONLY || DVI_ONLY) && !queued.some(q => q.name === stayKey(name, engine))) continue
  for (const hyper of [false, true]) {
    const key = `${stayKey(name, engine)}${hyper ? '-hyperref' : ''}`
    const [a, b] = [await pdfOf(`${key}-v0`), await pdfOf(`${key}-v1`)]
    const label = `no line moves: ${name}${engine === 'pdflatex' ? '' : ` (${engine})`}${hyper ? ', with hyperref' : ''}`
    // (the probe's own compile holds the points too: an error there loses its answers, and the last compile need not show it)
    if (/^a preamble that looked ahead/.test(name)) {
      const { figure, table } = queued.find(q => q.name === key)?.names ?? {}, last = /^LAYOUT-PROBE \d+ lineskip /m.test(read(`${key}-probe`, 'log', 'latin1') ?? '')
      check(`${label}: the probe answers, its names and its last row`, figure === 1 && table === 1 && last, JSON.stringify({ figure, table, last }))
    }
    if (!a || !b) { check(label, false, `no PDF (${a ? 'v1' : 'v0'})`); continue }
    const m = moved(a, b), newErrors = errorsOf(`${key}-v1`).filter(e => !errorsOf(`${key}-v0`).includes(e))
    const logA = readLog(`${key}-v0`), logB = readLog(`${key}-v1`)
    const marks = [...b.dests.keys()].filter(k => /^(?:[pth]\d|n\d+\.\d+[ab])/.test(k)).length
    if (engine === 'latex') {
      // (under latex what TeX set is its DVI, every character and rule to the sp; the PDF dvipdfmx draws of it a note)
      const dm = dviMoved(dviOf(`${key}-v0`), dviOf(`${key}-v1`), [a.pages.length, b.pages.length])
      check(`${label}: TeX's DVI`, !dm.length && !newErrors.length && marks > 0, JSON.stringify({ moved: dm.slice(0, 6), newErrors, layoutMarks: marks }))
      if (m.length) console.log(`note ${label}: dvipdfmx draws ${m.length} text items otherwise, e.g. ${m.slice(0, 2).join('; ')}`)
    } else check(label, !m.length && !newErrors.length && marks > 0, JSON.stringify({ moved: m.slice(0, 6), newErrors, layoutMarks: marks }))
    check(`${label}: the log the run reads and LaTeX's warnings unchanged`, JSON.stringify(logA) === JSON.stringify(logB), JSON.stringify(logB.filter(l => !logA.includes(l)).slice(0, 4)))
    // (a piece first after a display, or right after such a piece: its opening mark \\axtpmd, the carrier's. With text after it
    // every such point stands in the PDF, whatever the piece set; ending its paragraph, or before a display, the points of the
    // pieces that set nothing are taken back with their carriers, and those standing are printed)
    if (/first after a display/.test(name)) {
      const opened = [...(read(`${key}-v1`, 'tex', 'latin1') ?? '').matchAll(/\\axtpmd\{([pn]\d+\.\d+a)\}/g)].map(x => x[1])
      const unset = opened.filter(n => !b.dests.has(n))
      if (/ending its paragraph|then a display/.test(name)) console.log(`note ${label}: ${opened.length - unset.length} of ${opened.length} carried points stand; taken back ${JSON.stringify(unset)}`)
      else check(`${label}: each opening point of a piece first after a display stands`, opened.length > 0 && !unset.length, JSON.stringify({ opened: opened.length, unset }))
    }
  }
}
if (!LOST_ONLY) {
  // under latex a cell's mark in a \resizebox (dvips's scale, which dvipdfmx reads) lies on its glyphs: dvipdfmx reckons a
  // `pdf:dest`'s place in the scaled box, as pdfTeX its FitR (not XeTeX's: xdvipdfmx's under \pdfsetmatrix, printed below)
  const key = `${stayKey('a cell in \\resizebox', 'latex')}-v1`, r = await pdfOf(key)
  const cells = cellPaper.units.map((u, i) => [u, i]).filter(([u]) => u.kind === 'cell').map(([u, i]) => [i, u.pieces.find(p => p.t === 'text' && /\w/.test(p.s))?.s.trim().split(/\s+/)[0]])
  const got = cells.map(([i, word]) => { const m = r?.dests.get(`t${i}s`), g = m && r.pages[m.page - 1].find(it => it.str.startsWith(word)); return { cell: i, word, d: m && g ? Math.hypot(m.x - g.x, m.y - g.y) : null } })
  check('a cell mark in \\resizebox lies on its glyphs under latex and dvipdfmx (within 1 pt)', got.length >= 4 && got.every(c => c.d !== null && c.d <= 1), JSON.stringify(got))
}

if (!LOST_ONLY && !DVI_ONLY) {
{
  // REVTeX's swap takes the closing mark into a \csname: the probe's box with both marks errors, so before `!`, `?` and
  // a word the answer is the opening mark alone, not every mark (a box that errors measured the previous box once)
  const name = 'REVTeX 4.2 aip,jcp,citeautoscript, \\cite before !, ? and a word'
  for (const key of [stayKey(name, 'pdflatex'), `${stayKey(name, 'pdflatex')}-hyperref`]) {
    const got = queued.find(q => q.name === key)?.switches?.['\\cite']
    check(`the mark probe's answer: ${key}`, got === '22221110', JSON.stringify({ got }))
  }
}
{
  const inline = await pdfOf(`${stayKey('an inline formula of \\( \\)', 'pdflatex')}-v1`)
  const closing = [...(inline?.dests.keys() ?? [])].filter(k => /^p\d+\.\d+b$/.test(k)).length
  check('an inline formula of \\( \\) has its closing marks', closing >= 18, JSON.stringify({ closing }))
}
{
  const lof = await pdfOf('lof-v1')
  const n = lofPaper.units.findIndex(u => u.kind === 'caption')
  const zebra = lof?.pages.flatMap((p, i) => p.filter(it => it.str.startsWith('Zebra')).map(it => ({ ...it, page: i + 1 }))).find(it => it.page === 2)
  const s = lof?.dests.get(`${n}s`)
  const onList = [...(lof?.dests ?? [])].filter(([k, d]) => d.page === 1 && !/^c[12]-/.test(k) && !/^n\d+\.[a-z]+\.[se]$/.test(k)).map(([k]) => k)
  check('a caption in the list of figures makes no mark there', !!zebra && near(s, 2, zebra.x, zebra.y, 2) && !onList.length, JSON.stringify({ mark: s, glyph: zebra, onList }))
}
{
  const toc = await pdfOf('toc-v1')
  const heads = tocPaper.units.map((u, i) => [u, i]).filter(([u]) => u.kind === 'heading')
  const bad = []
  for (const [u, i] of heads) {
    const word = u.pieces.find(p => p.t === 'text' && /\w/.test(p.s))?.s.trim().split(/\s+/)[0]
    const m = toc?.dests.get(`h${i}s`)
    // the heading's own glyph: its word at the heading's size, not the contents' nor the running head's
    const glyph = m && toc.pages[m.page - 1].find(it => it.str.startsWith(word) && it.size > 12)
    if (!m || !glyph || m.page === 1 || !near(m, m.page, glyph.x, glyph.y, 2)) bad.push({ h: i, word, mark: m, glyph })
  }
  const onContents = [...(toc?.dests ?? [])].filter(([k, d]) => d.page === 1 && /^h/.test(k)).map(([k]) => k)
  check('a heading in the contents or a running head makes no mark there', heads.length === 4 && !bad.length && !onContents.length, JSON.stringify({ bad, onContents }))
}
for (const [job, label] of [['files', 'with hyperref and nameref'], ['files-titlesec', 'and with titlesec']]) {
  const same = ['aux', 'toc', 'lof', 'lot', 'out'].map(ext => [ext, read(`${job}-v0`, ext, 'latin1'), read(`${job}-v1`, ext, 'latin1')])
  const differ = same.filter(([, a, b]) => a === null || a !== b).map(([ext]) => ext)
  check(`a heading or a caption written to a file writes no mark, ${label}: aux, toc, lof, lot, out as v0's`, !differ.length, JSON.stringify(differ))
  check(`… and the files hold the text written (not vacuous), ${label}`, /newlabel\{sec:m\}\{\{1\}\{1\}\{The \$x\$ method\}/.test(same[0][1] ?? '') && /The \$x\$ method/.test(same[1][1] ?? '') && /eqref/.test(same[2][1] ?? ''), (same[0][1] ?? '').slice(0, 300))
}
{
  const key = `stay-${'a cell in \\resizebox'.replace(/[^A-Za-z0-9]+/g, '-')}`
  const firsts = cellPaper.units.map((u, i) => [u, i]).filter(([u]) => u.kind === 'cell').map(([u, i]) => [i, u.pieces.find(p => p.t === 'text' && /\w/.test(p.s))?.s.trim().split(/\s+/)[0]])
  const at = async (name, engine) => {
    const r = await pdfOf(name)
    return firsts.map(([i, word]) => { const m = r?.dests.get(`t${i}s`), g = m && r.pages[m.page - 1].find(it => it.str.startsWith(word)); return { cell: i, word, d: m && g ? Math.hypot(m.x - g.x, m.y - g.y) : null, engine } })
  }
  const pdftex = await at(`${key}-v1`, 'pdflatex'), xetex = await at('cell-xe-v1', 'xelatex')
  check('a cell mark in \\resizebox lies on its glyphs under pdfTeX (within 1 pt)', pdftex.length >= 4 && pdftex.every(c => c.d !== null && c.d <= 1), JSON.stringify(pdftex))
  const xeOk = xetex.every(c => c.d !== null && c.d <= 1)
  console.log(`note XeTeX, a cell mark in \\resizebox: ${xeOk ? 'ok' : `off its glyphs: ${xetex.map(c => `t${c.cell} ${c.d === null ? 'none' : `${c.d.toFixed(1)} pt`}`).join(', ')}`}`)
}
{
  const [a, b] = [await pdfOf('space-v0'), await pdfOf('space-v1')]
  const i = spacePaper.units.findIndex(u => u.pieces.some(p => p.src === '$x$')), k = spacePaper.units[i]?.pieces.findIndex(p => p.src === '$x$')
  const opening = b?.dests.get(`p${i}.${k}a`)
  const the = b?.pages[0].find(it => /the$/.test(it.str) && it.x < (b?.pages[0].find(x => x.str === 'x')?.x ?? 0))
  const xs = s => s?.pages[0].filter(it => it.str === 'x').map(it => [it.x.toFixed(2), it.y.toFixed(2)])
  check('an opening mark before a space keeps the space: at the end of "the"\'s glyphs, $x$ where v0 has it', !!the && near(opening, 1, the.x + the.w, the.y, 0.1) && JSON.stringify(xs(a)) === JSON.stringify(xs(b)) && !moved(a, b).length, JSON.stringify({ opening, the, x0: xs(a), x1: xs(b) }))
}
{
  const r = await pdfOf('twice-v1', true)
  const i = twicePaper.units.findIndex(u => u.kind === 'heading')
  const log = read('twice-v1', 'log', 'latin1') ?? ''
  const marks = r ? await layoutMarksOf(r.pdf, log, { engine: 'pdflatex' }) : null
  await r?.task.destroy()
  check('a name set twice is dropped: pdfTeX logs it, layoutMarksOf lists it', /destination with the same identifier \(name\{axt-h\d+s\}\)/.test(log.replace(/^(.{79})\n/gm, '$1')) && !!marks?.dropped.includes(`h${i}s`) && !marks.marks.some(m => m[0] === `h${i}s`), JSON.stringify(marks?.dropped))
  for (const [name, engine] of [['twice-xe', 'xelatex'], ['twice-lua', 'lualatex']]) {
    const x = await pdfOf(`${name}-v1`, true)
    const said = `${read(`${name}-v1`, 'log', 'latin1') ?? ''}\n${readFileSync(join(dir, `${name}-v1`, 'term.txt'), 'latin1')}`
    const m = x ? await layoutMarksOf(x.pdf, said, { engine }) : null
    await x?.task.destroy()
    const lines = said.split('\n').filter(l => /axt-h\d+s/.test(l) && /dup|already|same/i.test(l)).slice(0, 2)
    check(`a name set twice is dropped under ${engine}`, !!m?.dropped.includes(`h${i}s`), JSON.stringify({ dropped: m?.dropped, lines }))
  }
}
{
  // every call carries its opening mark: a note of one letter is a call, and a second call is marked where the probe
  // says a mark between two calls changes nothing, which footmisc [multiple] does not contradict (nothing moves)
  const key = name => `stay-${name.replace(/[^A-Za-z0-9]+/g, '-')}-v1`
  const calls = async name => { const r = await pdfOf(key(name)); return r ? [...r.dests.keys()].filter(k => /^n\d+\.\d+a$/.test(k)).length : -1 }
  const plain = await calls('a footnote of one letter, and two calls in a row'), multiple = await calls('two calls in a row under footmisc [multiple]')
  // the plain document's 16 phrases: 4 one-letter calls, 8 calls in pairs, 8 in pairs before a full stop, none on the last
  check('every footnote call is marked, a note of one letter and the second of two included', plain === 20, `${plain} opening marks, 20 calls`)
  // 20 calls: 8 in pairs of whole notes, 8 in pairs of one letter, 4 alone
  check('under footmisc [multiple] too, every call is marked', multiple === 20, `${multiple} opening marks, 20 calls`)
}
{
  const r = await pdfOf('caps-v1')
  const i = capsPaper.units.findIndex(u => u.kind === 'heading')
  check('a heading set in capitals keeps its marks\' names', !!r?.dests.has(`h${i}s`) && !!r?.dests.has(`h${i}e`) && [...(r?.dests.keys() ?? [])].every(k => !/[A-Z]/.test(k)), JSON.stringify([...(r?.dests.keys() ?? [])]))
}
{
  const [a, b] = [await pdfOf('super-stop-v0'), await pdfOf('super-stop-v1')]
  const m = a && b ? moved(a, b) : ['no PDF']
  console.log(`note cite.sty [super], a citation before a full stop or a comma, without the paper's switch: ${m.length ? `${m.length} items moved, e.g. ${m.slice(0, 2).join('; ')}` : 'ok'}`)
}
for (const [job, label] of [['natmove-stop', "natbib [super] with natmove, a citation before a full stop or a comma"]]) {
  const [a, b] = [await pdfOf(`${job}-v0`), await pdfOf(`${job}-v1`)]
  const m = a && b ? moved(a, b) : ['no PDF']
  console.log(`note ${label}, without the paper's switch: ${m.length ? `${m.length} items moved, e.g. ${m.slice(0, 2).join('; ')}` : 'ok'}`)
}
}

}

// ---------------------------------------------------------------- \axt@unmark's check
if (!STREAM_ONLY && !NAMES_ONLY && !WRAPPERS_ONLY && !LOST_ONLY && !DVI_ONLY) {
  const unit = /^UNIT SUMMARY n=(\d+), bad=(\d+)/m.exec(read('unmark-unit-v1', 'log', 'latin1') ?? '')
  check('\\axt@unmark on hand-written lists: the bare regex\'s result by tokens, in every case', !!unit && Number(unit[1]) >= 25 && unit[2] === '0', `${unit?.[0]} ${(read('unmark-unit-v1', 'log', 'latin1') ?? '').match(/^UNIT DIFF.*/gm)?.slice(0, 3)}`)
  for (const [job, label] of [['unmark-files', 'with hyperref'], ['unmark-files-titlesec', 'and with titlesec']]) {
    const same = ['aux', 'toc', 'lof', 'lot', 'out'].map(ext => [ext, read(`${job}-v0`, ext, 'latin1'), read(`${job}-v1`, ext, 'latin1')])
    const differ = same.filter(([, a, b]) => a === null || a !== b).map(([ext]) => ext)
    check(`a title with a brace group between two pieces, \\nameref'd: aux, toc, lof, lot, out as v0's, ${label}`, !differ.length, JSON.stringify(differ))
    const aux = same[0]?.[1] ?? ''
    check(`… and the aux holds the whole names (not vacuous: the group, the formula and the text after the last mark), ${label}`, /newlabel\{sec:b\}[^\n]*\{z\}[^\n]*three[^\n]*five/.test(aux) && /newlabel\{fig:b\}[^\n]*end \{g\}[^\n]*each[^\n]*x/.test(aux), aux.slice(0, 400))
    const [a, b] = [await pdfOf(`${job}-v0`), await pdfOf(`${job}-v1`)]
    const words = r => (r?.pages ?? []).map(pg => pg.map(it => it.str).join('|'))
    const read1 = r => words(r).join('\n').match(/Read:[^\n]*/)?.[0]
    check(`… and the PDF's text is v0's, a \`Read:\` line holding the names' text, ${label}`, !!a && !!b && JSON.stringify(words(a)) === JSON.stringify(words(b)) && !moved(a, b).length && /three/.test(read1(b) ?? '') && /each/.test(words(b).join('')), (read1(b) ?? '').slice(0, 300))
    check(`… with no error in either log, ${label}`, !errorsOf(`${job}-v0`).length && !errorsOf(`${job}-v1`).length, JSON.stringify([errorsOf(`${job}-v0`), errorsOf(`${job}-v1`)]))
  }
}


// ---------------------------------------------------------------- the names' checks
if (!STREAM_ONLY && !UNMARK_ONLY && !WRAPPERS_ONLY && !LOST_ONLY && !DVI_ONLY) {
  for (const j of nameJobs) {
    const label = `a babel name: ${j.name} (${j.engine}${j.hyper ? ', with hyperref' : ''})`
    const [a, b] = [await pdfOf(`${j.key}-v0`), await pdfOf(`${j.key}-v1`)]
    if (!a || !b) { check(label, false, `no PDF (${a ? 'v1' : 'v0'})`); continue }
    const m = moved(a, b), newErrors = errorsOf(`${j.key}-v1`).filter(e => !errorsOf(`${j.key}-v0`).includes(e))
    check(`${label}: no line moves`, !m.length && !newErrors.length, JSON.stringify({ moved: m.slice(0, 6), newErrors }))
    const logA = readLog(`${j.key}-v0`), logB = readLog(`${j.key}-v1`)
    check(`${label}: the log the run reads and LaTeX's warnings unchanged`, JSON.stringify(logA) === JSON.stringify(logB), JSON.stringify(logB.filter(l => !logA.includes(l)).slice(0, 4)))
    // each key's occurrences, both marks set, the start at its first glyph and the end at its last (2 pt), its names in
    // lower case whatever the glyphs' case, and none on a contents page or in a running head
    const bad = [], found = {}
    for (const [n, d] of b.dests) {
      const x = /^n(\d+)\.([a-z]+)\.s$/.exec(n)
      if (!x) { if (/^n\d+\.[^.]+\.[se]$/.test(n) && !/^n\d+\.[a-z]+\.[se]$/.test(n)) bad.push({ n, why: 'a key not in lower case' }); continue }
      const e = b.dests.get(`n${x[1]}.${x[2]}.e`)
      if (!e) { bad.push({ n, why: 'no end mark' }); continue }
      const items = b.pages[d.page - 1].filter(it => Math.abs(it.y - d.y) < 2 && it.x >= d.x - 2 && it.x <= e.x + 0.5)
      const text = items.map(it => it.str).join('').replace(/\s+/g, '')
      if (!items.length || e.page !== d.page || Math.abs(e.y - d.y) > 0.5 || Math.abs(items[0].x - d.x) > 2) { bad.push({ n, d, e, text, why: 'not on its glyphs' }); continue }
      found[x[2]] = (found[x[2]] ?? 0) + 1
    }
    const missing = j.c.keys.filter(k => !found[k])
    check(`${label}: each name's marks on its glyphs`, !bad.length && !missing.length, JSON.stringify({ bad: bad.slice(0, 4), missing, found }))
    // (the probe: each key marked holds a lowercase letter, \MakeUppercase's too: its own text is "References")
    const q = queued.find(x => x.name === j.key), probe = q?.names ?? {}
    check(`${label}: the probe's answer for each name marked, 1`, j.c.keys.every(k => probe[k] === 1) && Object.keys(probe).every(k => NAME_KEYS.includes(k)), JSON.stringify(probe))
  }
}

// ---------------------------------------------------------------- the stream's checks
/** a compile's ink by its operator lists (pageInk, the points among it) and its axt- destinations, its document kept */
async function inkOf(name) {
  const bytes = read(name, 'pdf')
  if (!bytes?.length) return null
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 }), pdf = await task.promise, pages = [], dests = []
  for (let n = 1; n <= pdf.numPages; n++) { const pg = await pdf.getPage(n); pages.push(pageInk(OPS, await pg.getOperatorList(), pg.commonObjs, { rotate: pg.rotate })) }
  for (const [full, d] of await pdf.getDestinations()) if (full.startsWith('axt-')) dests.push([full, (await pdf.getPageIndex(d[0])) + 1, d[2], d[3]])
  dests.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))
  return { pdf, task, pages, dests }
}
/** two compiles' painted boxes (pageInk's: each path's and image's x0, y0, x1, y1, in stream order) that differ, page by page,
 *  to 0.01 pt as the text items are compared; or why they cannot be compared */
function paintedMoved(a, b) {
  if (!a || !b) return [`no PDF (${a ? 'the second' : 'the first'})`]
  if (a.pages.length !== b.pages.length) return [`${a.pages.length} pages → ${b.pages.length}`]
  const out = []
  a.pages.forEach((pa, p) => {
    const pb = b.pages[p], A = pa.boxes, B = pb.boxes, why = unreadOf(pa) || unreadOf(pb)
    if (why) return out.push(`page ${p + 1} not read whole (${why})`)
    if (A.length !== B.length) return out.push(`page ${p + 1}: ${A.length / 4} boxes → ${B.length / 4}`)
    for (let i = 0; i < A.length; i += 4)
      if ([0, 1, 2, 3].some(k => Math.abs(A[i + k] - B[i + k]) > 0.01)) out.push(`page ${p + 1} box ${i / 4}: ${[...A.slice(i, i + 4)].map(v => v.toFixed(2))} → ${[...B.slice(i, i + 4)].map(v => v.toFixed(2))}`)
  })
  return out
}
/** two compiles' glyphs and boxes by index: the largest difference of a glyph's x0, x1, baseline or size and of a box's
 *  edge, how many past 0.001 pt; or why they cannot be compared */
function inkDiff(a, b) {
  if (a.pages.length !== b.pages.length) return { why: `${a.pages.length} pages, ${b.pages.length}` }
  // (a page not read whole is compared from no prefix of its ink: ink.mjs unreadOf)
  for (const [c, at] of [[a, 'the first'], [b, 'the second']]) { const p = c.pages.findIndex(x => unreadOf(x)); if (p >= 0) return { why: `page ${p + 1} of ${at} not read whole (${unreadOf(c.pages[p])})` } }
  let worst = 0, over = 0, glyphs = 0
  for (let p = 0; p < a.pages.length; p++) {
    const A = a.pages[p], B = b.pages[p]
    if (A.glyphs.length !== B.glyphs.length || A.boxes.length !== B.boxes.length) return { why: `page ${p + 1}: ${A.glyphs.length}/${B.glyphs.length} glyphs, ${A.boxes.length / 4}/${B.boxes.length / 4} boxes` }
    for (let g = 0; g < A.glyphs.length; g++) {
      const x = A.glyphs[g], y = B.glyphs[g]
      if (x.u !== y.u) return { why: `page ${p + 1} glyph ${g}: ${JSON.stringify(x.u)} / ${JSON.stringify(y.u)}` }
      const d = Math.max(Math.abs(x.x0 - y.x0), Math.abs(x.x1 - y.x1), Math.abs(x.y - y.y), Math.abs(x.size - y.size))
      if (d > worst) worst = d
      if (d > 0.001) over++
      glyphs++
    }
    for (let i = 0; i < A.boxes.length; i++) { const d = Math.abs(A.boxes[i] - B.boxes[i]); if (d > worst) worst = d; if (d > 0.001) over++ }
  }
  return { worst, over, glyphs }
}
/** a formula of terms as the glyphs give it, its rules: \\sqrt's sign and its bar, \\frac's numerator, bar and
 *  denominator, every script on the line, a minus sign TeX's */
const glyphsOf = src => {
  let rules = 0
  const t = src.replace(/\\label\{[^{}]*\}/g, '').replace(/\\sqrt\{([^{}]*)\}/g, (_, x) => { rules++; return `\u221a${x}` }).replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, (_, x, y) => { rules++; return `${x}${y}` })
  return { s: t.replace(/\\(?:left|right)/g, '').replace(/[$_^{}&\s]/g, '').replace(/-/g, '\u2212'), rules }
}
/** an align's rows as the glyphs give them, each with its tag from `first` on */
const rowsOf = (src, first) => {
  const rows = src.replace(/^\\begin\{align\}|\\end\{align\}$/g, '').split('\\\\')
  const each = rows.map((r, i) => { const g = glyphsOf(r); return { s: `${g.s}(${first + i})`, rules: g.rules } })
  return { s: each.map(r => r.s).join(''), rules: each.reduce((n, r) => n + r.rules, 0) }
}
/** what each document's pieces own, by source (a footnote's call by its note's first words), in order: a string of
 *  characters and rules, or a function of the source and its occurrence, or `LOST:` and why it owns nothing; a source
 *  not listed is not checked. An open display across a page or a column owns its rows through the break, to the text
 *  after it (stream.mjs pastColumn: its end is where that text begins, never inferred) */
const OWN = {
  A: [
    ['$\\sum_{i=1}^{n} x_i$', '\u2211ni=1xi'], ['$\\displaystyle\\sum_{i=0}^{n} A_i=-A_\\infty$', 'n\u2211i=0Ai=\u2212A\u221e'], ['$q\\cdot k=\\sum_{i=1}^{d_k}q_ik_i$', 'q\u00b7k=\u2211dki=1qiki'],
    ['$\\frac{1}{\\sqrt{d_k}}$', '1\u221adk', 2], ['$\\sqrt{x^2+y^2}$', '\u221ax2+y2', 1], ['$(z-z_i)^{A^{(i)}_0}$', '(z\u2212zi)A(i)0'], ['$e^{-i\\frac{\\pi}{2}\\nu}=X_-$', 'e\u2212i\u03c02\u03bd=X\u2212', 1],
    ['$\\left( \\frac{a}{b} \\right]$', '(ab]', 1], ['\\cite{vaswani}', '[1]'], ['\\cite{he,vaswani}', '[2,1]'], ['\\ref{sec:intro}', '1'], ['\\eqref{eq:one}', '(1)'],
    ['\\texttt{f(x)}', 'f(x)'], ['\\url{https://arxiv.org}', 'https://arxiv.org'], ['call:The footnote has', '1'], ['$f^2(x)$', 'f2(x)'], ['$y^2$', 'y2'], ['$z$', 'z'],
    ['$\\alpha_1$', '\u03b11'], ['$\\beta^{2}_{k}$', '\u03b22k'], ['$10^{-3}$', '10\u22123'], ['$\\gamma_t$', '\u03b3t'], ['\\cite{he}', '[2]'],
    ['$a_1+', glyphsOf], ['$b_1+', glyphsOf], ['$c_1+', glyphsOf], ['call:A second footnote', '2'],
    ['\\begin{equation}', 'n\u2211i=1aibi=\u222b10f(x)dx(1)', 1], ['\\begin{align}\na &= b', src => rowsOf(src.trim(), 2)], ['\\begin{align}\nx_{1}', src => rowsOf(src.trim(), 5)],
  ],
  B: [['$p_1+', glyphsOf], ['$q_1+', glyphsOf], ['$r_1+', glyphsOf], ['$s_1+', glyphsOf], ['$t_1+', glyphsOf], ['call:Footnote text', '1'], ['$u^2$', 'u2'], ['\\cite{one}', '1'], ['\\cite{two}', '2'], ['\\begin{align}', src => rowsOf(src.trim(), 1)]],
  // its aligns numbered on from 1, 9, 21 and 37
  C: [['$\\phi$', '\u03d5'], ['$', glyphsOf], ['\\cite{one}', '[1]'], ['call:Note ', null], ['\\begin{align}', (src, nth) => rowsOf(src.trim(), [1, 9, 21, 37][nth])]],
  D: [['$b_', glyphsOf], ['$', null]],
  // each its own glyphs, none of the run-in heading's or name's before it
  F: [['$\\phi$', '\u03d5'], ['\\ref{sec:first}', '1'], ['$\\psi$', '\u03c8'], ['$\\omega$', '\u03c9'], ['$\\chi_1$', '\u03c71']],
  // the group's first display owns the group (an align's row, an equation's, an equation*'s); each foot display its own
  E: [['\\begin{equation} a = b', 'a=b(1)'], ['$x_1$', 'x1'], ['\\begin{align} c', 'c=d(2)e=f(3)g=h'], ['\\begin{equation} e = f', 'LOST:in the display before it'], ['\\begin{equation*} g', 'LOST:in the display before it'], ['$u$', 'u'],
    ['\\begin{equation} p_', (src, n) => ({ s: `${glyphsOf(src.replace(/\\(?:begin|end)\{equation\}/g, '')).s}(${4 + n})`, rules: 0 })], ['$w_', glyphsOf]],
}
for (const s of NAMES_ONLY || UNMARK_ONLY || WRAPPERS_ONLY ? [] : LOST_ONLY ? streams.filter(x => x.name === 'E') : RUNIN_ONLY ? streams.filter(x => x.name === 'F') : DVI_ONLY ? streams.filter(x => x.engine === 'latex') : [...streams, luaStream]) {
  const label = `the stream, ${s.name} (${s.engine})`
  const [a, b] = [await inkOf(`${s.key}-v1`), await inkOf(`${s.key}-v1np`)]
  if (!a || !b) { check(`${label}: compiled`, false, `no PDF (${a ? 'v1np' : 'v1'})`); continue }
  const d = inkDiff(a, b)
  const points = a.pages.reduce((n, p) => n + p.points.length, 0), brackets = a.pages.reduce((n, p) => n + p.points.filter(q => /^[bf][se]\d+$/.test(q.name)).length, 0)
  if (s.engine === 'lualatex') console.log(`note ${label}: ${d.why ?? `every glyph and box within ${d.worst.toFixed(4)} pt, ${d.over} past 0.001`}; destinations ${JSON.stringify(a.dests) === JSON.stringify(b.dests) ? 'the same' : 'differ'}`)
  else {
    // xdvipdfmx writes a glyph after a special by a position it reckons otherwise: up to 0.0013 pt on case A's margin
    // note since the float's points wrap its box, TeX's boxes the same (\tracingoutput)
    // (dvipdfmx under latex as xdvipdfmx under XeTeX)
    const tol = s.engine === 'xelatex' ? 0.002 : 0.001
    if (s.engine === 'latex') {
      // (under latex what TeX set is its DVI, to the sp; dvipdfmx draws a glyph with no special before it by its own reckoning)
      const dm = dviMoved(dviOf(`${s.key}-v1`), dviOf(`${s.key}-v1np`), [a.pages.length, b.pages.length])
      check(`${label}: TeX's DVI the same as the compile's with no point, every destination the same`, !dm.length && JSON.stringify(a.dests) === JSON.stringify(b.dests) && points > a.dests.length, JSON.stringify({ moved: dm.slice(0, 6), dests: [a.dests.length, b.dests.length], points }))
      console.log(`note ${label}: dvipdfmx's glyphs and boxes ${d.why ?? `within ${d.worst.toFixed(4)} pt of the compile with no point, ${d.over} past 0.001`}`)
    } else check(`${label}: every glyph and box within ${tol} pt of the compile with no point, every destination the same`, !d.why && d.worst <= tol && JSON.stringify(a.dests) === JSON.stringify(b.dests) && points > a.dests.length, JSON.stringify({ ...d, dests: [a.dests.length, b.dests.length], points }))
    if (!d.why && d.over && s.engine !== 'latex') console.log(`note ${label}: ${d.over} glyphs or boxes past 0.001 pt, ${d.worst.toFixed(4)} at most`)
  }
  const log = n => read(n, 'log', 'latin1') ?? ''
  const units = s.paper.units
  const [m, plain, none] = [await layoutMarksOf(a.pdf, log(`${s.key}-v1`), { engine: s.engine, units, OPS }), await layoutMarksOf(b.pdf, log(`${s.key}-v1np`), { engine: s.engine }), await layoutMarksOf(b.pdf, log(`${s.key}-v1np`), { engine: s.engine, units, OPS })]
  if (s.engine !== 'lualatex') {
    // to its hundredths: a value on the file's rounding edge may round the other way
    const x = JSON.parse(encodeLayoutMarks({ ...m, chars: [], owned: [] })), y = JSON.parse(encodeLayoutMarks(plain))
    let edge = 0
    const same = (p, q) => (typeof p === 'number' && typeof q === 'number' ? (p === q || (Math.abs(p - q) <= 0.0100001 && ++edge > 0)) : Array.isArray(p) ? Array.isArray(q) && p.length === q.length && p.every((v, i) => same(v, q[i])) : p && typeof p === 'object' ? !!q && typeof q === 'object' && JSON.stringify(Object.keys(p)) === JSON.stringify(Object.keys(q)) && Object.keys(p).every(k => same(p[k], q[k])) : p === q)
    // (under latex the file's places are the glyphs dvipdfmx draws, which a point before them sets at TeX's place: a note)
    if (s.engine === 'latex') console.log(`note ${label}: the marks file ${same(x, y) ? 'the same' : 'not the same'} but for each piece's own ink, to its hundredths`)
    else check(`${label}: the marks file the same but for each piece's own ink (to its hundredths)`, same(x, y), '')
    if (edge) console.log(`note ${label}: ${edge} value${edge > 1 ? 's' : ''} of the marks file a hundredth apart, a value on the rounding edge`)
    if (!d.why) console.log(`note ${label}: the largest difference of a glyph or a box ${d.worst.toExponential(1)} pt`)
  }
  for (const t of [a, b]) await t.task.destroy()
  // each named piece's own ink: its characters and its rules
  const byName = new Map(m.owned.map(e => [e[0], e]))
  // the pieces the marking marked (the probe's switch as v1 was compiled with): the others have no point by design
  const design = new Set()
  // (the carrier's \\axtpmd among them: an older scan knew \\axtpma and \\axtpmm alone, and read a carried piece with no point as
  // one unmarked by design, judged by nothing; `carriedBlind` counts the pieces that scan left out)
  const carriedBlind = []
  for (const c of layoutMarking(units, MARK_CLASSES, { lines: false, switches: queued.find(q => q.name === s.key)?.switches ?? {}, quiet: queued.find(q => q.name === s.key)?.quiet ?? null }).units) for (const p of c.pieces) { const x = p.t === 'ph' && /^\\axtpm([amd])\{([pn]\d+\.\d+a)\}$/.exec(p.src ?? ''); if (x) { design.add(x[2]); if (x[1] === 'd') carriedBlind.push(x[2]) } }
  const tally = {}, bad = [], seen = new Map()
  units.forEach((u, i) => u.pieces.forEach((p, k) => {
    const cls = classOf(p)
    if (!cls) return
    const name = `${cls === 'footnote' ? 'n' : 'p'}${i}.${k}a`, e = byName.get(name)
    const how = e ? OWNED_HOW[e[1]] : design.has(name) ? 'no point' : 'unmarked'
    tally[how] = (tally[how] ?? 0) + 1
    const src = p.t === 'nested' ? `call:${p.unit?.pieces?.find(q => q.t === 'text')?.s?.trim() ?? ''}` : String(p.src ?? '')
    // a key of a whole formula ($…$) the source itself, any other its start
    const rule = OWN[s.name].find(([at]) => (at.length > 1 && at.startsWith('$') && at.endsWith('$') ? src === at : src.startsWith(at)))
    if (!rule || rule[1] === null || how === 'unmarked') return
    const n = seen.get(rule[0]) ?? 0
    seen.set(rule[0], n + 1)
    if (typeof rule[1] === 'string' && rule[1].startsWith('LOST:')) { if (how !== rule[1].slice(5)) bad.push({ name, src: src.slice(0, 40), how, want: rule[1] }); return }
    const want = typeof rule[1] === 'function' ? rule[1](src, n) : { s: rule[1], rules: rule[2] ?? 0 }
    // the glyphs' characters, TeX Live 2026's variation selectors (∑ U+FE01) left out
    const got = e && e[1] < OWNED ? { s: Array.from({ length: e[2] }, (_, j) => m.chars[e[3 + 5 * j + 4]]).join('').replace(/\s|\p{Variation_Selector}/gu, ''), rules: (e.length - 3 - 5 * e[2]) / 5 } : null
    if (!got || got.s !== want.s || got.rules !== want.rules) bad.push({ name, src: src.slice(0, 40), how, got, want })
  }))
  const named = [...seen.values()].reduce((x, y) => x + y, 0)
  check(`${label}: each named piece owns its own glyphs and rules, nothing else`, !bad.length && named > 0, JSON.stringify(bad.slice(0, 6)))
  // E: not vacuous — a display at a page's foot owned past its column's end, a group, a formula after a display marked
  if (s.name === 'E') check(`${label}: a display past its column's end, a display group and a formula first after a display among them`, (tally["open, past its column's end"] ?? 0) >= 1 && (tally['open, with the displays after it'] ?? 0) === 1 && (tally['in the display before it'] ?? 0) === 2 && !tally['no point'], JSON.stringify(tally))
  console.log(`note ${label}: ${points} points (${brackets} of brackets), ${named} pieces named; ${JSON.stringify(tally)}; with no point, ${none.owned.length} pieces own anything`)
  if (carriedBlind.length) console.log(`note ${label}: carried pieces (\\axtpmd) ${carriedBlind.length}, of which with an ownership record ${carriedBlind.filter(n => byName.has(n)).length}, with none (the older scan's blind spot) ${carriedBlind.filter(n => !byName.has(n)).length} ${JSON.stringify(carriedBlind.filter(n => !byName.has(n)))}`)
  // A's display across a page: the stream holds its rows in order, the running foot and head and the footnote between
  // them outside the column bodies
  if (s.name === 'A') {
    const i = units.findIndex(u => u.pieces.some(p => String(p.src ?? '').startsWith('\\begin{align}\nx_{1}'))), k = units[i]?.pieces.findIndex(p => String(p.src ?? '').startsWith('\\begin{align}\nx_{1}'))
    let on = false, body = false, chars = '', all = ''
    for (const pg of a.pages) {
      let q = 0
      body = false
      for (let g = 0; g <= pg.glyphs.length; g++) {
        for (; q < pg.points.length && pg.points[q].glyph <= g; q++) { const n = pg.points[q].name; if (n === `p${i}.${k}a`) on = true; else if (/^bs\d+$/.test(n)) body = true; else if (/^be\d+$/.test(n)) body = false }
        if (on && g < pg.glyphs.length) { all += pg.glyphs[g].u; if (body) chars += pg.glyphs[g].u }
      }
    }
    const rows = rowsOf(units[i]?.pieces[k]?.src.trim() ?? '', 5).s, body0 = chars.replace(/\s|\p{Variation_Selector}/gu, '')
    check(`${label}: a display across a page, its rows in order in the stream, what TeX shipped between them outside the column bodies`, body0.startsWith(`${rows}andthetextafterthelongdisplay`) && !all.replace(/\s/g, '').startsWith(rows), JSON.stringify({ body: body0.slice(0, 80), all: all.slice(0, 80) }))
  }
}

// TeX's own boxes: the points' nodes out (the corpus check's comparison), nothing else different
for (const name of NAMES_ONLY || UNMARK_ONLY || WRAPPERS_ONLY || LOST_ONLY || RUNIN_ONLY || DVI_ONLY ? [] : Object.keys(TRACED)) {
  const boxesOf = v => { const log = read(`${traceKey(name)}-${v}`, 'log', 'latin1') ?? ''; const out = [], lines = log.split('\n'); for (let i = 0; i < lines.length; i++) if (/^Completed box being shipped out \[/.test(lines[i])) { const at = i; while (i < lines.length && lines[i] !== '') i++; out.push(...lines.slice(at, i), '') } return pageBoxes(out.join('\n')) }
  const [a, b] = [boxesOf('v1np'), boxesOf('v1')], d = boxDiff(a, b)
  check(`the stream, TeX's boxes with the points and without them the same: ${name}`, a.length > 0 && a.length === b.length && !d.length, JSON.stringify({ pages: [a.length, b.length], differences: d.length, first: d.slice(0, 3).map(x => [x.page, x.v0, x.v1]) }))
}

if (!process.env.KEEP) rmSync(dir, { recursive: true, force: true })
else console.log(`kept ${dir}`)
console.log(failed ? `${failed} failed` : 'all ok')
process.exit(failed ? 1 : 0)
