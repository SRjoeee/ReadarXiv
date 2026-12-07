// Which commands take no argument: what a command reads after it is what its definition says (PDF-READER §18.73). One statement
// for every reader of a paper's source that asks whether a group or a token after a command is the command's (the front end's
// walk, a macro body's parameters, a body's last command, a row's lead), in three parts:
//   - TeX's primitives that take no operand, by TeX's fixed syntax (below);
//   - the commands LaTeX's own files define with no parameter and a body that reads nothing after it: tex-args.json, generated
//     by lab/pdf/spikes/tex-args-make.mjs from the compile image's TeX Live files (latex.ltx, the standard class article.cls and
//     its size10.clo, the required tools' array.sty), never edited by hand;
//   - the few the two cannot state (BY_DEFINITION, each with its reason).
// A command of a package the reader cannot see is in none of them: it keeps the front end's reading of a command it does not
// know (every adjacent group may be its argument). A command the paper defines is read by its own definition where its call is
// walked (paperMacros). A command of no argument read as one takes the group after it: the {\small …} a table sat in, taken for
// \centering's argument, left five of 2608.05876's eight tables untranslated whole; a macro's body that sets its parameter after
// \par, \else or \fi handed it to that primitive, and the call had no prose.
//
// Pure: no DOM, no clock. An original module (no port statement).
import KERNEL from './tex-args.json' with { type: 'json' }

/**
 * TeX's primitives that read no operand after them, by TeX's own definition (The TeXbook, chapters 24-26, the summaries of
 * the modes; tex.web's primitive table; e-TeX's \beginL … \endR; pdfTeX's \pdfsave, \pdfrestore): a paragraph's end (\par),
 * nothing (\relax), a paragraph's start (\indent, \noindent), infinite glue (\hfil, \hfill, \hss, \hfilneg and their
 * vertical forms), what takes the last item off (\unskip, \unkern, \unpenalty), \ignorespaces, a semi-simple group's ends
 * (\begingroup, \endgroup), the conditionals that test no operand (\iftrue, \iffalse, \ifvmode, \ifhmode, \ifmmode,
 * \ifinner) and a conditional's branches (\else, \or, \fi), an alignment's (\cr, \crcr, \span, \omit), a
 * control sequence's name's end (\endcsname), a ligature's or kern's stop (\noboundary), math's (\nonscript, \displaylimits,
 * \limits, \nolimits, \eqno, \leqno, the four styles), the text direction's (e-TeX) and the PDF graphics state's (pdfTeX).
 * Every other primitive reads what its syntax says (a number, a dimension, glue, a box, a general text, a token): none here
 */
export const PRIMITIVES_NO_OPERAND = Object.freeze([
  'par',
  'relax',
  'indent',
  'noindent',
  'hfil',
  'hfill',
  'hss',
  'hfilneg',
  'vfil',
  'vfill',
  'vss',
  'vfilneg',
  'unskip',
  'unkern',
  'unpenalty',
  'ignorespaces',
  'begingroup',
  'endgroup',
  'iftrue',
  'iffalse',
  'ifvmode',
  'ifhmode',
  'ifmmode',
  'ifinner',
  'else',
  'or',
  'fi',
  'cr',
  'crcr',
  'span',
  'omit',
  'endcsname',
  'noboundary',
  'nonscript',
  'displaylimits',
  'limits',
  'nolimits',
  'eqno',
  'leqno',
  'displaystyle',
  'textstyle',
  'scriptstyle',
  'scriptscriptstyle',
  'beginL',
  'endL',
  'beginR',
  'endR',
  'pdfsave',
  'pdfrestore',
])

/**
 * What neither TeX's syntax nor the generated table states, each by its definition: LaTeX's \protect (`\relax` where text is
 * set: a prefix of the next command, which is read as it stands, tex-kernel.ts PREFIX_WORDS); latex.ltx's \hline, which looks
 * at the next token (\futurelet) only to see a second \hline, and takes nothing; latex.ltx's \selectfont and \em, which
 * build a font's name with \csname (a look ahead to the front end's judgment of a body, readsOn) and read nothing after them
 * (the font declarations ending in \selectfont follow from it in the table); array.sty's \arraybackslash
 * (`\let\\\tabularnewline`: a \let of a control symbol, which the role table's form of \let does not read); article.cls's
 * \appendix, whose body ends in a definition (`\gdef\thesection{…}`) the role table's form of \gdef does not read whole; booktabs.sty's
 * \toprule, \midrule and \bottomrule, which take an optional width alone (BOOKTABS) and no group; IEEEtran.bst's
 * \BIBentryALTinterwordspacing and \BIBentrySTDinterwordspacing, which the style writes into a paper's .bbl as assignments of
 * the interword space
 */
export const BY_DEFINITION = Object.freeze([
  'protect',
  'hline',
  'selectfont',
  'em',
  'arraybackslash',
  'appendix',
  'toprule',
  'midrule',
  'bottomrule',
  'BIBentryALTinterwordspacing',
  'BIBentrySTDinterwordspacing',
])

/** the kernel's part, as generated: the files it was read from (each by its SHA-256) and the names */
export const KERNEL_NO_ARGUMENT: readonly string[] = Object.freeze([...KERNEL.none])

const NONE: ReadonlySet<string> = new Set([...PRIMITIVES_NO_OPERAND, ...KERNEL_NO_ARGUMENT, ...BY_DEFINITION])

/** whether a command takes no argument: a group or a token after it is never its (one of the three parts above) */
export const takesNoArgument = (name: string): boolean => NONE.has(name)
