// lab/pdf/reader-fixtures/make.mjs: the reader's committed fixtures (packages/reader/e2e/fixtures/<paper>/), papers of our own
// (CC0) made here. Not shipped.
//
// Each paper is written with pdf-lib in the standard fonts (PDF.js draws them from its own Liberation data, which the reader's
// build serves, so the translation's face is metric for metric the original's), one show a run, some lines holding two units in
// one TJ show (TeX's run-in heads: the wrap splits the show at the unit's edge, the split residue's case), with an element that
// travels (a formula in Times-Italic), labels, a footnote, a landscape page, a URI link and a link inside the paper. Its
// instrument is stated by the maker (B = A: each run's glyphs its unit's, in their role), so that the bundle is lane L1's own
// back half (`prepareBack`) over it: head, units, parts and the add-on, as the prepare makes them.
//
// Each link is stated as TeX's hyperref makes it, never as an annotation over a bare word (a shape TeX never gives, which the
// typesetter drops as no group or element of the unit's: packages/typeset lay/links.ts `unmatched`): a URI link over the word
// an `\href` group sets (the unit's span piece, its open and close the source's, and its SpanAt: the command and the target,
// as the instrument states a group's, SpanClass), the translation carrying the group round its word; a link inside the paper
// over the number a `\ref` element sets (a reference, class `num`, command `ref`), which the translation carries as it carries
// any element; a URI link round a figure's frame, ink no unit owns (`\href` round an `\includegraphics`), which stays at its
// box. The reader's browser check judges each one's fate as the typesetter lays it (packages/reader/e2e/run.mjs).
// One paper (`s5-bare`) states the shape a PDF holds that no command of the source writes: an annotation over a bare word of a
// unit's text (`bare`: no group, no element; arXiv's over an `arXiv:<id>`, a class's ORCID link over an author's name), the
// translation keeping some words as written (`keep`: an identifier, a name), so that the typesetter finds a link's own
// characters once, twice or nowhere (PDF-READER §11.9).
//
// The translation is the original's words, each written backwards (the same letters: the same width in the same face), with a
// word put before some units' text so that their elements move; its rows are the translate package's Result shape. The
// reader dump (the baseline's dump spec §4) is laid by a greedy breaker over Helvetica's widths on
// the member's own lines (on each page it stands on: a paragraph TeX broke over a page or a column goes on there), then the room
// below its last, the size stepped down to fit: the stand-in of lane L3's typesetter, which the reader's converter turns into
// `Page`s exactly as it turns the baseline's own dumps.
//   node --import tsx lab/pdf/reader-fixtures/make.mjs [--check] [--only=<paper>]
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync, inflateSync } from 'node:zlib'
import * as PL from '@cantoo/pdf-lib'
import { ROLE, prepareBack, readPdf, unitId } from '@readarxiv/engine'
import { CITE_RULE, citesOf, referencesOf } from '@readarxiv/engine/cite'
import { CITES_FORMAT, writeCites } from '@readarxiv/format/cites'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const OUT = join(ROOT, 'packages/reader/e2e/fixtures')
const NM = join(ROOT, 'node_modules/pdfjs-dist/')
const pdfjs = { getDocument, OPS }
const pdfOptions = { standardFontDataUrl: `${NM}standard_fonts/`, cMapUrl: `${NM}cmaps/`, cMapPacked: true, verbosity: 0 }
const deflate = b => new Uint8Array(deflateSync(b)), inflate = (b, l) => new Uint8Array(inflateSync(b, { maxOutputLength: l + 1 }))
const sha = b => createHash('sha256').update(b).digest('hex')
const r2 = v => Math.round(v * 100) / 100

// ---------------------------------------------------------------- the papers
const LOREM = 'reading a paper in two languages side by side keeps every figure formula and reference where its author set it while the words change into the language of the reader one paragraph at a time and the pages stay the pages of the original document'.split(' ')
/** n words of the text from word k on */
const words = (n, k = 0) => Array.from({ length: n }, (_, i) => LOREM[(k + i) % LOREM.length]).join(' ')

/** a paper: pages of blocks; a block is a unit set in lines over its width (`w`) from (x, y) down, each run a show */
const PAPERS = {
  's1-columns': {
    id: '2600.00002', version: 1,
    pages: [
      { size: [612, 792], blocks: [
        { u: 'title', kind: 'heading', font: 'HB', size: 16, x: 72, y: 720, w: 468, text: 'Synthetic Pages for a Bilingual Reader' },
        { u: 'abstract', kind: 'abstract', size: 10, x: 92, y: 690, w: 428, lead: 12, text: words(46, 3) },
        { u: 'h1', kind: 'heading', font: 'HB', size: 12, x: 72, y: 600, w: 228, label: '1', text: 'Introduction' },
        { u: 'p1', kind: 'para', size: 10, x: 72, y: 582, w: 228, lead: 12, text: words(70, 7), el: { at: 22, s: 'f(x)=x+1', src: '$f(x)=x+1$' }, link: { word: 31, url: 'https://example.invalid/reader' } },
        { u: 'p2', kind: 'para', size: 10, x: 72, y: 430, w: 228, lead: 12, text: words(60, 19) },
        { u: 'h2', kind: 'heading', font: 'HB', size: 12, x: 312, y: 600, w: 228, label: '2', text: 'Method' },
        { u: 'p3', kind: 'para', size: 10, x: 312, y: 582, w: 228, lead: 12, runIn: { u: 'r3', text: 'Pages.' }, text: words(64, 11), el: { at: 40, s: 'g(y)', src: '$g(y)$' }, ref: { at: 52, s: '3', src: '\\ref{sec:landscape}', page: 2 } },
        { u: 'p4', kind: 'para', size: 10, x: 312, y: 420, w: 228, lead: 12, text: words(52, 29) },
        { u: 'fn1', kind: 'footnote', size: 8, x: 72, y: 90, w: 468, lead: 9.6, label: '1', text: words(30, 5) },
      ] },
      { size: [792, 612], blocks: [
        { u: 'h3', kind: 'heading', font: 'HB', size: 12, x: 72, y: 540, w: 648, label: '3', text: 'A Landscape Page' },
        { u: 'p5', kind: 'para', size: 10, x: 72, y: 520, w: 648, lead: 12, runIn: { u: 'r5', text: 'Wide.' }, text: words(90, 2), el: { at: 50, s: 'h(z)=2z', src: '$h(z)=2z$' } },
        { u: 'p6', kind: 'para', size: 10, x: 72, y: 400, w: 648, lead: 12, text: words(70, 23) },
        // (a figure, a frame of no text, that links out: \href round an \includegraphics; no unit owns its ink)
        { figure: [120, 190, 672, 330], href: 'https://example.invalid/figure' },
        { u: 'cap1', kind: 'caption', size: 9, x: 120, y: 160, w: 552, lead: 10.8, label: 'Figure 1:', text: words(24, 9) },
      ] },
    ],
  },
  // (links inside the paper as hyperref makes them, to named destinations (the catalog's /Dests), each kind the link previews
  // cover: a \cite of three numbers (one element, an annotation over each number), a \ref to a figure, to a table, to a section
  // whose heading stands near a page's foot (its window runs on to the next page), to a display's number, a footnote's mark; one
  // to a theorem (no kind a preview covers: its jump alone) and one out of the paper. The floats bracketed as the marked compile
  // brackets them (`/axt-fs<n> ri` before the float's first ink, `/axt-fe<n> ri` after its last), each caption naming its type;
  // a bibliography of four entries. Each destination at the point hyperref sets it: a heading's, an entry's, a note's and a
  // display's raised over its first baseline, a float's at its top (hypcap))
  's5-links': {
    id: '2600.00012', version: 1,
    // (its citation file, cites.json (link previews, phase 2): records of our own, in Semantic Scholar's answer's shape, tied to
    // the bibliography's units by the engine's own rule, so that the rule's output is what the cards show: [1] by its title, with
    // an arXiv id and an abstract of some 25 lines; [2] a DOI alone and no abstract; [3] neither id, its title long enough to be
    // cut, five authors, an abstract with an arXiv author's TeX and an address no line can hold whole; [4] no record, untied)
    cites: {
      asked: 1_764_000_000_000,
      records: [
        { paperId: 'fx-1', title: 'A Study of Reading in Two Languages', year: 2020, externalIds: { ArXiv: '2001.00001' }, authors: [{ name: 'Ada Author' }, { name: 'Ben Writer' }], abstract: `We study ${words(288, 5)}.` },
        { paperId: 'fx-2', title: 'Figures, Tables and Where They Stand: A Measure of the Page', year: 2021, externalIds: { DOI: '10.5555/fx.2021.2' }, authors: [{ name: 'Cy Reader' }], abstract: null },
        { paperId: 'fx-3', title: 'Lines, Columns and the Paragraphs Between Them, with a Long Title that Runs over More than One Line of the Bibliography', year: 2019, externalIds: { CorpusId: 3 }, authors: [{ name: 'Dee Typesetter' }, { name: 'Eli Printer' }, { name: 'Fay Binder' }, { name: 'Gus Folder' }, { name: 'Hal Stitcher' }], abstract: `Lines of $\\mathcal{O}(n \\log n)$ cost, ${words(40, 9)}, at https://example.invalid/an/address/of/our/own/that/runs/on/without/a/single/place/to/break/it.` },
      ],
    },
    note: 'Its links inside the paper name destinations the head states as targets (link previews: a citation, a figure, a table, a section, a display, a note), one to a theorem it states none of, and one out of the paper. Six pages: the table and the theorem on the second, a second figure on the fifth, the bibliography on the last (entry [3] long enough that its card scrolls; entry [4] holding a linked \\url, a DOI an \\href links and an address printed with no link, whose card holds the first two as links, and quotes, an en and an em dash typed as a .bbl types them, whose card shows them as the font sets them). Links to each kind stand on the page of their target, on the page next to it and several pages from it (page 1, page 2, page 5 and the last), so that a preview is shown with its target in view, near and far (its drawing parked off the view, or never drawn).',
    // (TeX's text frame of each page, its block's foot under the note, and its body bracketed (`bs<n>`..`be<n>`) as the page
    // builder broke it: a heading's window that passes the foot runs on to the next page's body)
    tex: { frames: [0, 1, 2, 3, 4, 5].map(() => ({ block: [72, 540], columns: [[72, 540]], foot: 60 })) },
    dests: {
      'section.2': [1, 72, 172],
      'figure.1': [1, 150, 469],
      'equation.1': [1, 236, 558],
      'Hfootnote.1': [1, 72, 79],
      'table.1': [2, 150, 663],
      'theorem.1': [2, 72, 532],
      'figure.2': [5, 150, 619],
      'cite.a': [6, 72, 741],
      'cite.b': [6, 72, 708],
      'cite.c': [6, 72, 675],
      'cite.d': [6, 72, 609],
    },
    pages: [
      { size: [612, 792], blocks: [
        { point: 'bs1' },
        { u: 'h1', kind: 'heading', font: 'HB', size: 12, x: 72, y: 720, w: 468, label: '1', text: 'Introduction' },
        { u: 'p1', kind: 'para', size: 10, x: 72, y: 700, w: 468, lead: 12, text: words(64, 4), link: { word: 50, url: 'https://example.invalid/links' }, els: [
          { at: 6, s: '[1, 2, 3]', kind: 'cite', src: '\\cite{a,b,c}', links: [['1', 'cite.a'], ['2', 'cite.b'], ['3', 'cite.c']] },
          { at: 14, s: '1', kind: 'ref', src: '\\ref{fig:one}', dest: 'figure.1' },
          { at: 20, s: '1', kind: 'ref', src: '\\ref{tab:one}', dest: 'table.1' },
          { at: 27, s: '2', kind: 'ref', src: '\\ref{sec:two}', dest: 'section.2' },
          { at: 33, s: '(1)', kind: 'ref', src: '\\eqref{eq:one}', dest: 'equation.1' },
          { at: 39, s: '1', kind: 'ref', src: '\\footnotemark', dest: 'Hfootnote.1' },
          { at: 45, s: '1', kind: 'ref', src: '\\ref{thm:one}', dest: 'theorem.1' },
          { at: 54, s: '2', kind: 'ref', src: '\\ref{fig:two}', dest: 'figure.2' },
          { at: 58, s: '4', kind: 'cite', src: '\\cite{d}', links: [['4', 'cite.d']] },
        ] },
        { u: 'p2', kind: 'para', size: 10, x: 72, y: 600, w: 468, lead: 12, text: words(20, 30) },
        { u: 'p2', kind: 'para', size: 10, x: 236, y: 546, w: 300, lead: 12, display: true, text: '', els: [{ at: 0, s: 'E = m c + 1 (1)', kind: 'display', src: '\\begin{equation}E=mc+1\\end{equation}' }] },
        { u: 'p2', kind: 'para', size: 10, x: 72, y: 526, w: 468, lead: 12, text: words(14, 12) },
        { point: 'fs1' },
        { figure: [150, 330, 462, 470] },
        { u: 'cap1', kind: 'caption', float: 'figure', size: 9, x: 150, y: 316, w: 312, lead: 10.8, label: 'Figure 1:', text: words(16, 21) },
        { point: 'fe1' },
        { u: 'h2', kind: 'heading', font: 'HB', size: 12, x: 72, y: 160, w: 468, label: '2', text: 'Method' },
        { u: 'p3', kind: 'para', size: 10, x: 72, y: 140, w: 468, lead: 12, text: words(30, 8) },
        { point: 'be1' },
        { u: 'fn1', kind: 'footnote', size: 8, x: 72, y: 70, w: 468, lead: 9.6, label: '1', text: words(18, 2) },
      ] },
      { size: [612, 792], blocks: [
        { point: 'bs2' },
        { u: 'p4', kind: 'para', size: 10, x: 72, y: 720, w: 468, lead: 12, text: words(40, 14) },
        { point: 'fs2' },
        { u: 'tab1', kind: 'caption', float: 'table', size: 9, x: 150, y: 650, w: 312, lead: 10.8, label: 'Table 1:', text: words(12, 17) },
        { rules: [[150, 640, 462], [150, 622, 462], [150, 574, 462]] },
        { point: 'fe2' },
        { u: 'thm1', kind: 'theorem', size: 10, x: 72, y: 520, w: 468, lead: 12, label: 'Theorem 1.', text: words(26, 3) },
        { u: 'p5', kind: 'para', size: 10, x: 72, y: 460, w: 468, lead: 12, text: words(120, 6) },
        // (the targets of page 1 from the page next to it, and the table in view)
        { u: 'p6', kind: 'para', size: 10, x: 72, y: 300, w: 468, lead: 12, text: words(40, 7), els: [
          { at: 4, s: '1', kind: 'ref', src: '\\ref{fig:one}', dest: 'figure.1' },
          { at: 10, s: '1', kind: 'ref', src: '\\ref{tab:one}', dest: 'table.1' },
          { at: 16, s: '2', kind: 'ref', src: '\\ref{sec:two}', dest: 'section.2' },
          { at: 22, s: '(1)', kind: 'ref', src: '\\eqref{eq:one}', dest: 'equation.1' },
          { at: 28, s: '1', kind: 'ref', src: '\\footnotemark', dest: 'Hfootnote.1' },
        ] },
        { point: 'be2' },
      ] },
      // (two pages of text: what lies between page 2 and page 5, so that page 5's targets are far from page 1 and page 1's and 2's
      // from page 5)
      ...[3, 4].map((n) => ({ size: [612, 792], blocks: [
        { point: `bs${n}` },
        { u: `p${4 + n}`, kind: 'para', size: 10, x: 72, y: 720, w: 468, lead: 12, text: words(300, n * 4) },
        { point: `be${n}` },
      ] })),
      // (a second figure, and the targets of page 1 and 2 from far, a citation of the page next to it)
      { size: [612, 792], blocks: [
        { point: 'bs5' },
        { point: 'fs3' },
        { figure: [150, 480, 462, 620] },
        { u: 'cap2', kind: 'caption', float: 'figure', size: 9, x: 150, y: 466, w: 312, lead: 10.8, label: 'Figure 2:', text: words(14, 3) },
        { point: 'fe3' },
        { u: 'p9', kind: 'para', size: 10, x: 72, y: 420, w: 468, lead: 12, text: words(48, 19), els: [
          { at: 4, s: '1', kind: 'cite', src: '\\cite{a}', links: [['1', 'cite.a']] },
          { at: 10, s: '1', kind: 'ref', src: '\\ref{fig:one}', dest: 'figure.1' },
          { at: 16, s: '1', kind: 'ref', src: '\\ref{tab:one}', dest: 'table.1' },
          { at: 22, s: '2', kind: 'ref', src: '\\ref{sec:two}', dest: 'section.2' },
          { at: 28, s: '(1)', kind: 'ref', src: '\\eqref{eq:one}', dest: 'equation.1' },
          { at: 34, s: '1', kind: 'ref', src: '\\footnotemark', dest: 'Hfootnote.1' },
          { at: 40, s: '2', kind: 'ref', src: '\\ref{fig:two}', dest: 'figure.2' },
        ] },
        { point: 'be5' },
      ] },
      // (a page of its own for the bibliography: a jump from page 1 lands on the last page, one to the table on a page in the
      // middle; entry [3] long enough that its card scrolls; a citation of its own under it)
      { size: [612, 792], blocks: [
        { point: 'bs6' },
        { u: 'h3', kind: 'heading', font: 'HB', size: 12, x: 72, y: 760, w: 468, text: 'References' },
        { u: 'r1', kind: 'reference', entry: true, size: 9, x: 72, y: 730, w: 468, lead: 11, label: '[1]', text: 'A. Author and B. Writer. A study of reading in two languages. Journal of Synthetic Pages, 12(3):45-67, 2020.' },
        { u: 'r2', kind: 'reference', entry: true, size: 9, x: 72, y: 697, w: 468, lead: 11, label: '[2]', text: 'C. Reader. Figures, tables and where they stand: a measure of the page. In Proceedings of a Workshop on Layout, pages 1-9, 2021.' },
        { u: 'r3', kind: 'reference', entry: true, size: 9, x: 72, y: 664, w: 468, lead: 11, label: '[3]', text: `D. Typesetter, E. Printer, and F. Binder. Lines, columns and the paragraphs between them, with a long title that runs over more than one line of the bibliography. In ${words(70, 1)}. Synthetic Press, 2019.` },
        // ([4]'s links out, as hyperref makes them in an entry: a \url (an element, the annotation over its characters), a DOI an
        // \href group sets over its word, and an address printed with no link; its title in TeX's typed quotes, its pages' range
        // and a dash as a .bbl types them, which the card reads as the font sets them)
        { u: 'r4', kind: 'reference', entry: true, size: 9, x: 72, y: 598, w: 468, lead: 11, label: '[4]', text: "G. Linker, ``Destinations that land,'' Technical report, pp. 12--34, 2022 --- code at and DOI 10.5555/fx.2022.4 and a mirror at https://example.invalid/printed which links nowhere.", link: { word: 15, url: 'https://doi.org/10.5555/fx.2022.4' }, els: [
          { at: 13, s: 'https://example.invalid/code', kind: 'url', src: '\\url{https://example.invalid/code}', url: 'https://example.invalid/code' },
        ] },
        { u: 'p10', kind: 'para', size: 10, x: 72, y: 560, w: 468, lead: 12, text: words(24, 2), els: [
          { at: 6, s: '2', kind: 'cite', src: '\\cite{b}', links: [['2', 'cite.b']] },
        ] },
        { point: 'be6' },
      ] },
    ],
  },
  // (a long paper: twenty-four pages of one column, each a heading and two paragraphs, so that a zoom's gesture meets a scroll
  // range far from its ends (the pinch's rows, PDF-READER §6.8); its pages repeat one layout the other papers already hold)
  's7-long': {
    id: '2600.00016', version: 1,
    note: "Twenty-four letter pages of one column, each a heading and two paragraphs: a long scroll for the pinch's rows (PDF-READER §6.8). Its pages repeat one layout, which the other papers hold: the harness walks it for the gestures alone.",
    tex: { frames: Array.from({ length: 24 }, () => ({ block: [72, 540], columns: [[72, 540]], foot: 60 })) },
    pages: Array.from({ length: 24 }, (_, i) => ({ size: [612, 792], blocks: [
      { point: `bs${i + 1}` },
      { u: `h${i + 1}`, kind: 'heading', font: 'HB', size: 12, x: 72, y: 720, w: 468, label: String(i + 1), text: 'A Page of a Long Paper' },
      { u: `p${i + 1}a`, kind: 'para', size: 10, x: 72, y: 700, w: 468, lead: 12, text: words(64, i * 3) },
      { u: `p${i + 1}b`, kind: 'para', size: 10, x: 72, y: 600, w: 468, lead: 12, text: words(56, i * 5 + 7) },
      { point: `be${i + 1}` },
    ] })),
  },
  // (a section's window joined over a break, every way TeX breaks one: a heading near a page's foot whose paragraph ends there
  // on TeX's text block bottom (its last baseline the frame's foot) and the next page's body opening with a new paragraph under
  // a float TeX set at the top (\@makecol's top list, outside the body's bracket: \textfloatsep between); a heading whose
  // paragraph goes on over the page break; one whose paragraph goes on over a column break, the next column's body on the same
  // page. Each linked from the first page)
  's6-seams': {
    id: '2600.00014', version: 1,
    note: "A section's window that runs on, each way TeX breaks one: section 2's paragraph ends on page 1's foot and page 2 opens with a table at its top (outside the column's body) and a new paragraph under it; section 3's paragraph goes on from page 2's foot to page 3; section 4's from the foot of page 4's left column to its right column. Each linked from page 1.",
    tex: { frames: [
      { block: [72, 540], columns: [[72, 540]], foot: 100 },
      { block: [72, 540], columns: [[72, 540]], foot: 100 },
      { block: [72, 540], columns: [[72, 540]], foot: 100 },
      { block: [72, 540], columns: [[72, 300], [312, 540]], foot: 100 },
    ] },
    dests: {
      'section.2': [1, 72, 132],
      'section.3': [2, 72, 144],
      'section.4': [4, 72, 144],
    },
    pages: [
      { size: [612, 792], blocks: [
        { point: 'bs1' },
        { u: 'h1', kind: 'heading', font: 'HB', size: 12, x: 72, y: 720, w: 468, label: '1', text: 'Seams' },
        { u: 'p1', kind: 'para', size: 10, x: 72, y: 700, w: 468, lead: 12, text: words(40, 3), els: [
          { at: 6, s: '2', kind: 'ref', src: '\\ref{sec:float}', dest: 'section.2' },
          { at: 14, s: '3', kind: 'ref', src: '\\ref{sec:page}', dest: 'section.3' },
          { at: 22, s: '4', kind: 'ref', src: '\\ref{sec:column}', dest: 'section.4' },
        ] },
        { u: 'p2', kind: 'para', size: 10, x: 72, y: 640, w: 468, lead: 12, text: words(200, 7) },
        { u: 'h2', kind: 'heading', font: 'HB', size: 12, x: 72, y: 120, w: 468, label: '2', text: 'A Float Between' },
        { u: 'p3', kind: 'para', size: 10, x: 72, y: 100, w: 468, lead: 12, text: words(9, 2) },
        { point: 'be1' },
      ] },
      { size: [612, 792], blocks: [
        { point: 'fs1' },
        { u: 'tab1', kind: 'caption', float: 'table', size: 9, x: 150, y: 730, w: 312, lead: 10.8, label: 'Table 1:', text: words(12, 17) },
        { rules: [[150, 720, 462], [150, 702, 462], [150, 660, 462]] },
        { point: 'fe1' },
        { point: 'bs2' },
        { u: 'p4', kind: 'para', size: 10, x: 72, y: 630, w: 468, lead: 12, runIn: { u: 'r4', text: 'Residue.' }, text: words(60, 11) },
        { u: 'p5', kind: 'para', size: 10, x: 72, y: 560, w: 468, lead: 12, text: words(120, 5) },
        { u: 'h3', kind: 'heading', font: 'HB', size: 12, x: 72, y: 132, w: 468, label: '3', text: 'A Paragraph Going On' },
        { u: 'p6', kind: 'para', size: 10, x: 72, y: 112, w: 468, lead: 12, text: words(30, 0) },
        { point: 'be2' },
      ] },
      { size: [612, 792], blocks: [
        { point: 'bs3' },
        { u: 'p6', kind: 'para', size: 10, x: 72, y: 720, w: 468, lead: 12, text: words(30, 29) },
        { u: 'p7', kind: 'para', size: 10, x: 72, y: 670, w: 468, lead: 12, text: words(120, 3) },
        { point: 'be3' },
      ] },
      { size: [612, 792], blocks: [
        { point: 'bs4' },
        { u: 'p8', kind: 'para', size: 10, x: 72, y: 720, w: 228, lead: 12, text: words(100, 1) },
        { u: 'h4', kind: 'heading', font: 'HB', size: 12, x: 72, y: 132, w: 228, label: '4', text: 'A Column Break' },
        { u: 'p9', kind: 'para', size: 10, x: 72, y: 112, w: 228, lead: 12, text: words(16, 13) },
        { point: 'be4' },
        { point: 'bs5' },
        { u: 'p9', kind: 'para', size: 10, x: 312, y: 720, w: 228, lead: 12, text: words(30, 21) },
        { u: 'p10', kind: 'para', size: 10, x: 312, y: 640, w: 228, lead: 12, text: words(80, 6) },
        { point: 'be5' },
      ] },
    ],
  },
  's2-splits': {
    id: '2600.00003', version: 1,
    pages: [
      { size: [612, 792], blocks: [
        { u: 'h1', kind: 'heading', font: 'HB', size: 14, x: 72, y: 720, w: 468, text: 'Shows Cut by Units' },
        ...Array.from({ length: 8 }, (_, i) => ({ u: `p${i}`, kind: 'para', size: 10, x: 72, y: 690 - i * 76, w: 468, lead: 12, runIn: { u: `r${i}`, text: `Case ${i + 1}.` }, kern: [-333.3333333, -250.123456789, -1.3563368056, -120][i % 4], text: words(48, i * 5) })),
      ] },
    ],
  },
  // pages turned a quarter by /Rotate, their content set upright in their own space (the viewer shows it turned): the
  // maintainer's B-408, a laid page drawn turned with its page
  's3-turned': {
    id: '2600.00004', version: 1,
    note: 'Its pages are turned a quarter by /Rotate (90, then 270), their content set upright in their own space. Lane L1\'s\nreading lays over no turned page, so the maker states its reading: A read with the turn not seen (`upright` in make.mjs),\nits bytes keeping their /Rotate; the bundle is `prepareBack` over that reading.\n',
    pages: [
      { size: [612, 792], rotate: 90, blocks: [
        { u: 'title', kind: 'heading', font: 'HB', size: 14, x: 72, y: 720, w: 468, text: 'A Page Turned a Quarter' },
        { u: 'h1', kind: 'heading', font: 'HB', size: 12, x: 72, y: 690, w: 468, label: '1', text: 'Turned' },
        { u: 'p1', kind: 'para', size: 10, x: 72, y: 672, w: 468, lead: 12, text: words(80, 4), el: { at: 30, s: 'k(t)=3t', src: '$k(t)=3t$' }, link: { word: 42, url: 'https://example.invalid/turned' } },
        { u: 'p2', kind: 'para', size: 10, x: 72, y: 560, w: 468, lead: 12, runIn: { u: 'r2', text: 'Quarter.' }, text: words(60, 17) },
        { u: 'cap1', kind: 'caption', size: 9, x: 120, y: 200, w: 372, lead: 10.8, label: 'Table 1:', text: words(22, 8) },
      ] },
      { size: [612, 792], rotate: 270, blocks: [
        { u: 'h2', kind: 'heading', font: 'HB', size: 12, x: 72, y: 720, w: 468, label: '2', text: 'Turned the Other Way' },
        { u: 'p3', kind: 'para', size: 10, x: 72, y: 700, w: 468, lead: 12, text: words(70, 13), el: { at: 21, s: 'm(u)=u+2', src: '$m(u)=u+2$' } },
      ] },
    ],
  },
  // an author block whose note its source ties to it (the owner's ruling of 2026-11-13, docs/PDF-READER.md §18.71): ICML's shape,
  // a place an author command's argument stores (a unit of the block, held, set nowhere of its own), set by the class in a
  // footnote at the column's foot that names the author too, no unit's: locate makes it an ink unit of the names, and its
  // variant (§19.15) carries the block's name
  's4-author': {
    id: '2600.00005', version: 1,
    pages: [
      { size: [612, 792], blocks: [
        { u: 'title', kind: 'heading', title: true, font: 'HB', size: 16, x: 72, y: 720, w: 468, text: 'Notes of an Author Block' },
        { u: 'a1', kind: 'author', front: true, size: 11, x: 72, y: 696, w: 468, text: 'Ann Lee' },
        { u: 'place', kind: 'affiliation', stored: true, text: 'Some Institute of Testing' },
        { u: 'abstract', kind: 'abstract', size: 10, x: 92, y: 670, w: 428, lead: 12, text: words(40, 3) },
        { u: 'p1', kind: 'para', size: 10, x: 72, y: 580, w: 468, lead: 12, text: words(60, 9) },
        { ink: true, size: 8, x: 72, y: 90, w: 468, lead: 9.6, text: 'Some Institute of Testing. Correspondence to: Ann Lee.' },
      ] },
    ],
  },
  // links over bare words of a unit's text, which the translation keeps (`keep`) or writes otherwise: an author's name (an
  // ORCID link, the names toggle on), an identifier found once, one standing twice in the text (its link over the first),
  // a word the translation writes backwards (found nowhere), and an entry of two identifiers each with its own link
  's5-bare': {
    id: '2600.00006', version: 1,
    pages: [
      { size: [612, 792], blocks: [
        { u: 'title', kind: 'heading', title: true, font: 'HB', size: 16, x: 72, y: 720, w: 468, text: 'Links over Bare Words' },
        { u: 'a1', kind: 'author', front: true, size: 11, x: 72, y: 696, w: 468, text: 'Ann Lee', keep: ['Ann', 'Lee'], bare: [{ word: 1, url: 'https://example.invalid/orcid/ann-lee' }] },
        { u: 'p1', kind: 'para', size: 10, x: 72, y: 664, w: 468, lead: 12, text: `${words(12, 2)} id:2600.00007 ${words(30, 9)}`, keep: ['id:2600.00007'], bare: [{ word: 12, url: 'https://example.invalid/abs/2600.00007' }] },
        { u: 'p2', kind: 'para', size: 10, x: 72, y: 600, w: 468, lead: 12, text: `${words(8, 4)} id:2600.00008 ${words(10, 11)} id:2600.00008 ${words(16, 5)}`, keep: ['id:2600.00008'], bare: [{ word: 8, url: 'https://example.invalid/abs/2600.00008' }] },
        { u: 'p3', kind: 'para', size: 10, x: 72, y: 548, w: 468, lead: 12, text: `${words(10, 6)} handle ${words(24, 3)}`, bare: [{ word: 10, url: 'https://example.invalid/handle' }] },
        { u: 'p4', kind: 'para', size: 10, x: 72, y: 496, w: 468, lead: 12, text: `${words(6, 1)} id:2600.00009 ${words(6, 13)} id:2600.00010 ${words(12, 7)}`, keep: ['id:2600.00009', 'id:2600.00010'], bare: [{ word: 6, url: 'https://example.invalid/abs/2600.00009' }, { word: 13, url: 'https://example.invalid/abs/2600.00010' }] },
      ] },
    ],
  },
}

/** PDF.js as the maker reads a paper whose pages are turned: each page in its own space, its /Rotate not seen. Lane L1's
 *  reading lays over no turned page (packages/engine ink.mjs `rotated`), so that such a page has no part; read upright, its
 *  content set upright in its own space is laid in that space, and the reader turns the laid page with its page. The paper's
 *  bytes keep their /Rotate: only the reading is told 0 (read.ts takes nothing else of the turn from PDF.js) */
const upright = {
  OPS,
  getDocument(src) {
    const bound = (o, k) => {
      const v = Reflect.get(o, k, o)
      return typeof v === 'function' ? v.bind(o) : v
    }
    const pageOf = page => new Proxy(page, { get: (p, k) => (k === 'rotate' ? 0 : bound(p, k)) })
    const docOf = doc => new Proxy(doc, { get: (d, k) => (k === 'getPage' ? async n => pageOf(await d.getPage(n)) : bound(d, k)) })
    const task = getDocument(src)
    return new Proxy(task, { get: (t, k) => (k === 'promise' ? t.promise.then(docOf) : bound(t, k)) })
  },
}
const readingOf = paper => (paper.pages.some(p => p.rotate) ? upright : pdfjs)

// ---------------------------------------------------------------- writing a paper: shows, ownership, lines
const FONTS = { H: PL.StandardFonts.Helvetica, HB: PL.StandardFonts.HelveticaBold, TI: PL.StandardFonts.TimesRomanItalic }

/** a PDF string literal */
const lit = s => `(${s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')})`

async function write(paper) {
  const doc = await PL.PDFDocument.create()
  // (no date of today in the file: the same paper gives the same bytes)
  doc.setCreationDate(new Date(0))
  doc.setModificationDate(new Date(0))
  doc.setProducer('readarxiv reader fixtures')
  doc.setCreator('lab/pdf/reader-fixtures/make.mjs')
  const fonts = {}
  for (const [k, f] of Object.entries(FONTS)) fonts[k] = await doc.embedFont(f)
  const units = new Map() // name → { kind, pieces: [], index }
  const shows = [] // per page: [{ segs: [{ unit, role, piece, n }] }]
  const pageRefs = []
  const annots = [] // [page, rect, action]
  for (const pg of paper.pages) {
    const page = doc.addPage(pg.size)
    if (pg.rotate) page.setRotation(PL.degrees(pg.rotate))
    pageRefs.push(page.ref)
    for (const [k, f] of Object.entries(fonts)) page.node.setFontDictionary(PL.PDFName.of(k), f.ref)
    shows.push([])
  }
  // (`flat`: the next piece's id, its place in the unit as the front end counts it: a text piece, an element, a group's open and
  // its close one place each, a group's content between; `spans` and `classes` what the instrument states of its groups and
  // elements, by piece id)
  const unitOf = (name, kind, flags = {}) => {
    if (!units.has(name)) units.set(name, { name, kind, pieces: [], labels: '', flat: 0, spans: [], classes: [], ...flags })
    return units.get(name)
  }
  const streams = paper.pages.map(() => [])
  paper.pages.forEach((pg, p) => {
    const out = streams[p], S = shows[p]
    for (const b of pg.blocks) {
      if (b.figure) {
        // (its frame stroked, no glyph: hyperref's annotation over the graphic's box, where it links out)
        const [x0, y0, x1, y1] = b.figure
        out.push(`q 0.5 w ${x0} ${y0} ${x1 - x0} ${y1 - y0} re S Q`)
        if (b.href) annots.push([p, b.figure, { url: b.href }])
        continue
      }
      // (a point of the marked compile: a float's bracket, `/axt-<name> ri` where TeX put it in the stream)
      if (b.point) { out.push(`/axt-${b.point} ri`); continue }
      // (a table's rules: paths, no glyph)
      if (b.rules) { for (const [x0, y, x1] of b.rules) out.push(`q 0.5 w ${x0} ${y} m ${x1} ${y} l S Q`); continue }
      // (a stored argument: a unit of the source, its text set nowhere of its own)
      if (b.stored) { addText(unitOf(b.u, b.kind, { front: true, held: true }), b.text); continue }
      const font = b.font ?? 'H', size = b.size
      // (ink no unit owns: text the class sets of what it stored, which locate makes a unit of)
      const unit = b.ink ? null : unitOf(b.u, b.kind, { ...(b.title ? { title: true, front: true } : {}), ...(b.front ? { front: true } : {}), ...(b.entry ? { entry: true } : {}), ...(b.float ? { float: b.float } : {}), ...(b.keep ? { keep: new Set(b.keep) } : {}) })
      const runIn = b.runIn ? unitOf(b.runIn.u, 'heading') : null
      // the tokens: a label, a run-in head, the words, an element among them
      const toks = []
      if (b.label) toks.push({ s: b.label, unit, role: 'label', font: 'HB' })
      if (runIn) toks.push({ s: b.runIn.text, unit: runIn, role: 'text', font: 'HB', runIn: true })
      // (a display's block: its element alone on its line)
      if (!b.text && b.els) for (const e of b.els) toks.push({ s: e.s, unit, role: 'element', font: 'TI', el: e })
      ;(b.text ? b.text.split(' ') : []).forEach((w, i) => {
        if (b.el && i === b.el.at) toks.push({ s: b.el.s, unit, role: 'element', font: 'TI', el: b.el })
        // (elements among the words: a citation, a \ref, each set in the text's face, with the links over its characters)
        for (const e of b.els ?? []) if (i === e.at) toks.push({ s: e.s, unit, role: 'element', font, el: e })
        // (a \ref: the number it sets, in the text's face, an element of its own)
        if (b.ref && i === b.ref.at) toks.push({ s: b.ref.s, unit, role: 'element', font, el: { ...b.ref, kind: 'ref' }, ref: b.ref })
        const bare = b.bare?.find(x => x.word === i)
        toks.push({ s: w, unit, role: 'text', font, word: i, ...(b.link && i === b.link.word ? { link: b.link.url } : {}), ...(bare ? { bare: bare.url } : {}) })
      })
      // the lines: greedy over the width, each line's tokens left to right
      let line = [], width = 0
      const ls = []
      for (const t of toks) {
        const tw = fonts[t.font].widthOfTextAtSize(t.s, size), sp = fonts.H.widthOfTextAtSize(' ', size)
        if (line.length && width + sp + tw > b.w) { ls.push(line); line = []; width = 0 }
        t.dx = line.length ? width + sp : 0
        width = t.dx + tw
        line.push(t)
      }
      if (line.length) ls.push(line)
      ls.forEach((l, i) => {
        const y = b.y - i * (b.lead ?? size * 1.2)
        // one show a run of tokens of one font and unit; a run-in head and the text after it on one line: one TJ (a split)
        let run = null
        const flush = () => { if (run) { emit(run); run = null } }
        const emit = r => {
          const segs = r.parts.map(q => ({ unit: q.unit, role: q.role, piece: q.piece ?? null, n: q.text.length }))
          S.push({ segs })
          const tj = r.parts.length > 1 ? `[${r.parts.map((q, j) => (j ? `${b.kern ?? -250} ` : '') + lit(q.text)).join(' ')}] TJ` : `${lit(r.parts[0].text)} Tj`
          out.push(`BT /${r.font} ${size} Tf ${r2(r.x)} ${r2(y)} Td ${tj} ET`)
        }
        for (const t of l) {
          const x = b.x + t.dx
          const piece = t.el ? addEl(t.unit, t.el) : null
          if (t.role === 'text' && t.unit) addText(t.unit, t.s, t.link)
          if (t.role === 'label') t.unit.labels += t.s
          const sameRun = run && run.font === t.font && run.unit === t.unit && run.role === t.role && t.role === 'text'
          // (the run-in head and its text: two units in one show, the TJ's kern between them)
          const splitRun = run && b.runIn && run.parts.at(-1).runIn && t.font === run.font && !t.runIn
          if (sameRun) { const last = run.parts.at(-1); last.text += ` ${t.s}` }
          else if (splitRun) run.parts.push({ unit: t.unit, role: t.role, text: ` ${t.s}`, runIn: false })
          else { flush(); run = { font: t.font, unit: t.unit, role: t.role, x, parts: [{ unit: t.unit, role: t.role, piece, text: t.s, runIn: !!t.runIn }] } }
          // (hyperref's annotations: over the \href group's word, over the number the \ref sets)
          if (t.link) annots.push([p, [x, y - 2, x + fonts[t.font].widthOfTextAtSize(t.s, size), y + size * 0.8], { url: t.link }])
          if (t.ref) annots.push([p, [x, y - 2, x + fonts[t.font].widthOfTextAtSize(t.s, size), y + size * 0.8], { page: t.ref.page }])
          // (a \url: the annotation over the characters it sets)
          if (t.el?.url) annots.push([p, [x, y - 2, x + fonts[t.font].widthOfTextAtSize(t.s, size), y + size * 0.8], { url: t.el.url }])
          if (t.el?.dest) annots.push([p, [x, y - 2, x + fonts[t.font].widthOfTextAtSize(t.s, size), y + size * 0.8], { dest: t.el.dest }])
          if (t.el?.links) {
            // (hyperref's \cite: one annotation over each number of the bracket, the bracket's other characters in none)
            let from = 0
            for (const [sub, dest] of t.el.links) {
              const k = t.s.indexOf(sub, from)
              from = k + sub.length
              const a = x + fonts[t.font].widthOfTextAtSize(t.s.slice(0, k), size)
              annots.push([p, [a, y - 2, a + fonts[t.font].widthOfTextAtSize(sub, size), y + size * 0.8], { dest }])
            }
          }
          // (an annotation over a bare word: no group round it, the word the unit's text)
          if (t.bare) annots.push([p, [x, y - 2, x + fonts[t.font].widthOfTextAtSize(t.s, size), y + size * 0.8], { url: t.bare }])
          // (an element is its own run, then the text after it a new one)
          if (t.el) flush()
        }
        flush()
      })
    }
  })
  // (the units' content: a unit's text pieces between its elements and groups; its id by its content)
  function addText(u, s, url) {
    const last = u.pieces.at(-1)
    if (url) {
      // (an \href group round the word: the space before it the text's, the group's content the word; its open and close the
      // source's, its command and target what the instrument states of it)
      if (last?.t === 'text') last.s += ' '
      else if (u.pieces.length) {
        u.pieces.push({ t: 'text', s: ' ' })
        u.flat++
      }
      const id = String(u.flat)
      u.pieces.push({ t: 'span', id, style: 'link', open: `\\href{${url}}{`, close: '}', content: [{ t: 'text', s }] })
      u.flat += 3
      u.spans.push([id, { cmd: 'href', to: { url } }])
      return
    }
    if (last?.t === 'text') last.s += ` ${s}`
    else {
      u.pieces.push({ t: 'text', s: u.pieces.length ? ` ${s}` : s })
      u.flat++
    }
  }
  function addEl(u, el) {
    // (a \url after a word: the space before it the text's, as an \href group's is)
    if (el.kind === 'url' && u.pieces.at(-1)?.t === 'text') u.pieces.at(-1).s += ' '
    const id = String(u.flat++)
    u.pieces.push({ t: 'el', id, kind: el.kind ?? 'math', src: el.src })
    // (a reference: a number, its command the source's)
    if (el.kind === 'ref') u.classes.push([id, { cls: 'num', cmd: /^\\(\w+)/.exec(el.src)?.[1] ?? 'ref' }])
    if (el.kind === 'cite') u.classes.push([id, { cls: 'num', cmd: 'cite' }])
    // (a \url: its characters set in the text's run, the command the source's)
    if (el.kind === 'url') u.classes.push([id, { cls: 'other', cmd: 'url' }])
    // (the text after it starts with its space)
    return Number(id)
  }
  paper.pages.forEach((_, p) => {
    const page = doc.getPage(p)
    page.node.set(PL.PDFName.of('Contents'), doc.context.register(doc.context.flateStream(streams[p].join('\n'))))
  })
  for (const [p, rect, to] of annots) {
    const A = to.url ? { Type: 'Action', S: 'URI', URI: PL.PDFString.of(to.url) } : null
    const dict = { Type: 'Annot', Subtype: 'Link', Rect: rect.map(r2), Border: [0, 0, 0] }
    if (A) dict.A = A
    else if (to.dest) dict.Dest = PL.PDFName.of(to.dest)
    else dict.Dest = [pageRefs[to.page - 1], PL.PDFName.of('XYZ'), 72, paper.pages[to.page - 1].size[1] - 40, null]
    const ref = doc.context.register(doc.context.obj(dict))
    const page = doc.getPage(p)
    const arr = page.node.lookup(PL.PDFName.of('Annots'))
    if (arr) arr.push(ref)
    else page.node.set(PL.PDFName.of('Annots'), doc.context.obj([ref]))
  }
  // (the named destinations, the catalog's /Dests (PDF 1.1's form, which PDF.js reads as the names tree): each an explicit XYZ)
  if (paper.dests) {
    const dests = {}
    for (const [name, [pg, x, y]] of Object.entries(paper.dests)) dests[name] = [pageRefs[pg - 1], PL.PDFName.of('XYZ'), x, y, null]
    doc.catalog.set(PL.PDFName.of('Dests'), doc.context.obj(dests))
  }
  const bytes = await doc.save({ useObjectStreams: false })
  return { bytes, units: [...units.values()], shows, tex: paper.tex ?? {} }
}

/** the instrument of A itself: each show's glyphs owned by its segments, in order (A read as `reading` reads it) */
async function instrumentOf(bytes, written, reading = pdfjs) {
  const r = await readPdf(reading, bytes, { options: pdfOptions, turned: true })
  const index = new Map(written.units.map((u, i) => [u, i]))
  const units = written.units.map(u => {
    const content = u.pieces.length ? u.pieces : [{ t: 'text', s: u.labels }]
    return { id: unitId(u.kind, content), kind: u.kind, content, ...(u.entry ? { entry: true } : {}), ...(u.float ? { float: u.float } : {}), ...(u.spans.length ? { spans: u.spans } : {}), ...(u.classes.length ? { classes: u.classes } : {}), ...(u.title ? { title: true } : {}), ...(u.front ? { front: true } : {}), ...(u.held ? { stored: true } : {}) }
  })
  const glyphs = r.doc.pages.map((pg, p) => {
    const O = { unit: new Int32Array(pg.glyphs.length).fill(-1), role: new Uint8Array(pg.glyphs.length), piece: new Int32Array(pg.glyphs.length).fill(-1) }
    const byShow = new Map()
    pg.glyphs.forEach((g, j) => (byShow.get(g.n) ?? byShow.set(g.n, []).get(g.n)).push(j))
    const S = written.shows[p]
    if (byShow.size !== S.length) throw new Error(`page ${p + 1}: ${byShow.size} shows read, ${S.length} written`)
    ;[...byShow.keys()].sort((a, b) => a - b).forEach((n, i) => {
      const js = byShow.get(n).sort((a, b) => pg.glyphs[a].k - pg.glyphs[b].k)
      const segs = S[i].segs
      if (segs.reduce((a, s) => a + s.n, 0) !== js.length) throw new Error(`page ${p + 1} show ${i}: ${js.length} glyphs, ${segs.reduce((a, s) => a + s.n, 0)} characters`)
      let at = 0
      for (const s of segs) {
        for (let q = 0; q < s.n; q++, at++) {
          const j = js[at]
          if (s.unit === null) continue
          O.unit[j] = index.get(s.unit)
          O.role[j] = s.role === 'element' ? ROLE.element : s.role === 'label' ? ROLE.label : ROLE.text
          if (s.piece !== null) O.piece[j] = s.piece
        }
      }
    })
    return O
  })
  const none = n => ({ unit: new Int32Array(n).fill(-1), role: new Uint8Array(n), piece: new Int32Array(n).fill(-1) })
  return { ink: r.doc, units, glyphs, boxes: r.doc.pages.map(pg => none(pg.kinds.length)), turned: r.doc.pages.map(pg => none(pg.turned?.length ?? 0)), tex: written.tex ?? {}, made: { compiler: 'pdf-lib', tree: '', front: 'reader-fixtures' } }
}

// ---------------------------------------------------------------- the translation and its dump
const backwards = (s, keep) => s.split(/(\s+)/).map(w => (/\s/.test(w) || keep?.has(w) ? w : [...w].reverse().join(''))).join('')
/** the translation of a unit: its text pieces written backwards but the words it keeps as written (`keep`: an identifier, a
 *  name), its elements where they are, its groups round their text's translation; a word put first in some units */
function translationOf(unit, k, keep) {
  const of = (ps, top) =>
    ps.flatMap((p, i) =>
      p.t === 'text'
        ? [{ t: 'text', s: (top && i === 0 && k % 3 === 1 ? 'Zur ' : '') + backwards(p.s, keep) }]
        : p.t === 'el'
          ? [{ t: 'el', id: p.id }]
          : p.t === 'span'
            ? [{ t: 'span', id: p.id, content: of(p.content, false) }]
            : [],
    )
  return of(unit.content, true)
}

/** the dump's lines of one member laid: its tokens (words, its elements' widths) broken greedily over its own lines' measures
 *  (then lines below them at its lead, within its room), at its size or the first of 95 % steps that fits */
function layMember(m, row, els, widthOf) {
  const toks = []
  const walk = ps => {
    for (const p of ps) {
      if (p.t === 'text') for (const w of p.s.split(' ').filter(Boolean)) toks.push({ w })
      else if (p.t === 'el') { const e = els.get(p.id); const ink = e?.ink?.[0]; if (ink) toks.push({ el: p.id, ink }) }
      else if (p.t === 'span') walk(p.content)
    }
  }
  walk(row.content)
  // (its own lines on every page it stands on, in order: a paragraph TeX broke over a page or a column goes on in its lines there)
  const lines = m.lines
  for (let k = 1; k >= 0.7; k -= 0.05) {
    const size = r2(m.style.size * k), lead = r2(m.lead * k), sp = widthOf(' ', size)
    const out = []
    let li = 0, line = [], x = null
    const slot = i => (i < lines.length ? { page: lines[i][0], base: lines[i][4], m0: lines[i][7], m1: lines[i][8] } : { page: lines.at(-1)[0], base: r2(lines.at(-1)[4] - (i - lines.length + 1) * lead), m0: lines.at(-1)[7], m1: lines.at(-1)[8] })
    let ok = true
    for (const t of toks) {
      const tw = t.el ? r2(t.ink[3] - t.ink[1]) : widthOf(t.w, size)
      let s = slot(li)
      if (x === null) x = s.m0 + (li === 0 && m.label ? r2(m.label.ink[3] - m.label.ink[1] + sp) : 0)
      if (line.length && x + sp + tw > s.m1 + 0.01) {
        out.push({ ...s, items: line })
        li++
        s = slot(li)
        line = []
        x = s.m0
      }
      const at = line.length ? x + sp : x
      line.push(t.el ? { el: t.el, x: r2(at), ink: t.ink } : { w: t.w, x: r2(at) })
      x = at + tw
    }
    if (line.length) out.push({ ...slot(li), items: line })
    const last = out.at(-1)
    if (last && last.base < lines.at(-1)[4] - (m.room.below ?? 0) + 0.01 - 0.0001 && out.length > lines.length) ok = false
    if (!ok) continue
    return { size, lead: r2(lead / m.lead), lines: out }
  }
  return null
}

async function make(name, paper) {
  const written = await write(paper)
  const reading = readingOf(paper)
  const ins = await instrumentOf(written.bytes, written, reading)
  const dir = join(OUT, name)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'bundle'), { recursive: true })
  writeFileSync(join(dir, 'arxiv.pdf'), written.bytes)
  let head = null, tally = null
  for await (const x of prepareBack(ins, written.bytes, { pdfjs: reading, pdfOptions, PL, deflate, inflate, paper: { id: paper.id, version: paper.version }, made: `reader-fixtures ${name}` })) {
    if (x.kind === 'tally') { tally = x; continue }
    writeFileSync(join(dir, 'bundle', `${x.digest}.${x.kind}`), x.bytes)
    if (x.kind === 'head') { head = x.head; writeFileSync(join(dir, 'bundle', 'head.json'), `${JSON.stringify(head)}\n`) }
  }
  if (!head) throw new Error(`${name}: no head (${JSON.stringify(tally?.wrap)})`)
  // the rows: every unit's translation; the dump: each laid member of each part
  const rows = ins.units.map((u, k) => ({ id: u.id, ok: true, content: translationOf(u, k, written.units[k]?.keep), by: 'reader-fixtures' }))
  // (and the units the prepare made beyond the instrument's: an ink unit locate cut, a unit's variant naming the block's person)
  const seen = new Set(rows.map(r => r.id))
  for (const d of head.units)
    for (const u of JSON.parse(readFileSync(join(dir, 'bundle', `${d}.units`), 'utf8')).units)
      if (!seen.has(u.id) && !u.kept) { seen.add(u.id); rows.push({ id: u.id, ok: true, content: translationOf(u, rows.length), by: 'reader-fixtures' }) }
  writeFileSync(join(dir, 'de.rows.json'), `${JSON.stringify({ format: 1, rows })}\n`)
  const rowOf = new Map(rows.map(r => [r.id, r]))
  const font = await (await PL.PDFDocument.create()).embedFont(PL.StandardFonts.Helvetica)
  const widthOf = (s, size) => r2(font.widthOfTextAtSize(s, size))
  const dumpUnits = [], notLaid = []
  head.parts.forEach((ref, i) => {
    if (!ref) return
    const part = JSON.parse(readFileSync(join(dir, 'bundle', `${ref}.part`), 'utf8'))
    for (const flow of part.flows) for (const m of flow) {
      if (typeof m.text !== 'string' || m.lines[0]?.[0] !== part.page || m.why) continue
      const row = rowOf.get(m.text)
      const laid = row && layMember(m, row, new Map(m.els ?? []), widthOf)
      if (!laid) { notLaid.push({ id: m.text, ord: m.ord, kind: m.kind, why: row ? 'unfit' : 'none' }); continue }
      const text = l => l.items.map(it => (it.el ? '￼' : it.w)).join(' ')
      dumpUnits.push({
        id: m.text, ord: m.ord, kind: m.kind, size: laid.size, leading: laid.lead,
        lines: laid.lines.map(l => ({ page: l.page, x0: l.items[0].x, x1: r2(l.items.at(-1).x + (l.items.at(-1).el ? l.items.at(-1).ink[3] - l.items.at(-1).ink[1] : widthOf(l.items.at(-1).w, laid.size))), baseline: l.base, text: text(l) })),
        elements: laid.lines.flatMap(l => l.items.filter(it => it.el).map(it => ({ k: Number(it.el), page: l.page, x0: it.x, x1: r2(it.x + it.ink[3] - it.ink[1]), top: r2(l.base + it.ink[4] - it.ink[5]), bottom: r2(l.base - (it.ink[5] - it.ink[2])) }))),
      })
    }
  })
  const dump = { format: 'readarxiv-baseline/reader 1', paper: { id: paper.id, version: paper.version, pages: paper.pages.length }, target: 'de', translation: { from: 'reader-fixtures', count: rows.length }, config: { lay: 'reader-fixtures greedy breaker over Helvetica' }, units: dumpUnits, left: [], notLaid, figures: [], names: [] }
  writeFileSync(join(dir, 'de.reader.json'), `${JSON.stringify(dump)}\n`)
  // (its citation file: the engine's rule over the bundle's reference units and the paper's own records, written as our server
  // writes it, named in the reader harness's document)
  let cites = null
  if (paper.cites) {
    const units = head.units.flatMap(d => JSON.parse(readFileSync(join(dir, 'bundle', `${d}.units`), 'utf8')).units)
    const parts = new Map(), pages = new Map()
    head.parts.forEach((d, i) => {
      if (!d) return
      const part = JSON.parse(readFileSync(join(dir, 'bundle', `${d}.part`), 'utf8'))
      parts.set(i + 1, part)
      for (const flow of part.flows) for (const m of flow) if (typeof m.text === 'string') pages.set(m.text, [...(pages.get(m.text) ?? []), i + 1])
    })
    const tied = citesOf(referencesOf(units, parts, pages), paper.cites.records)
    const file = writeCites({ format: CITES_FORMAT, paper: `${paper.id}v${paper.version}`, asked: { s2: paper.cites.asked, arxiv: null }, rule: `${CITE_RULE}.00000000`, cites: tied.cites })
    writeFileSync(join(dir, 'cites.json'), file.bytes)
    cites = { tied: tied.cites.length, byTitle: tied.counts.byTitle, digest: file.digest.slice(0, 12), bytes: file.bytes.length }
  }
  writeFileSync(join(dir, 'README.md'), `# ${name}\n\nA paper of our own (CC0 1.0), made by \`lab/pdf/reader-fixtures/make.mjs\`: \`arxiv.pdf\` the stand-in of arXiv's PDF,\n\`bundle/\` lane L1's back half over it (head, units, parts, add-on), \`de.rows.json\` its translation (its words written\nbackwards), \`de.reader.json\` that translation laid, in the baseline's reader-dump format. Remake: \`node --import tsx\nlab/pdf/reader-fixtures/make.mjs\`.\n${paper.note ? `\n${paper.note}` : ''}`)
  return { name, ...(cites ? { cites } : {}), pages: paper.pages.length, units: ins.units.length, located: tally.located, wrap: tally.wrap, laid: dumpUnits.length, notLaid: notLaid.length, bytes: written.bytes.length, sha: sha(written.bytes).slice(0, 12) }
}

const check = process.argv.includes('--check')
const before = check ? new Map(readdirSync(OUT).flatMap(d => (existsSync(join(OUT, d, 'arxiv.pdf')) ? [[d, sha(readFileSync(join(OUT, d, 'arxiv.pdf')))]] : []))) : null
mkdirSync(OUT, { recursive: true })
// (`--only=<paper>`: that paper alone made, the others left as they are)
const only = process.argv.find(a => a.startsWith('--only='))?.slice('--only='.length) ?? null
for (const [name, paper] of Object.entries(PAPERS)) {
  if (only && name !== only) continue
  const r = await make(name, paper)
  console.log(JSON.stringify(r))
  if (before?.get(name) && before.get(name).slice(0, 12) !== r.sha) { console.log(`${name}: other bytes than the committed ones`); process.exitCode = 1 }
}
