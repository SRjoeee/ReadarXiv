// lab/pdf/spikes/tex-args-make.mjs
// The commands LaTeX's own files define to take no argument, read from TeX Live's files and written to
// packages/engine/src/source/tex-args.json (source/tex-args.ts reads it; PDF-READER §18.73), with the two parts the files do not
// give: TeX's primitives of no operand by TeX's syntax, and the few the files as read here cannot state, each with its reason.
// The kernel's part is written by no hand: every name is a definition's.
//   - a definition of no parameter (\def\x{…}, \gdef, \edef, \xdef with their prefixes; \newcommand, \renewcommand,
//     \providecommand, \DeclareRobustCommand with no [n]; \DeclareOldFontCommand's text form), whose body does not read on
//     as the front end judges a paper's macro (latex-front.ts readsOn: a look ahead anywhere, a last command whose arguments
//     the body does not give) and none of whose commands takes operands past its end (runsPast: by the files' parameter counts
//     and the role table's forms, and what the command whose operands end the body does with them); a body's last control word
//     is judged by this table itself, by TeX's primitives of no operand
//     (PRIMITIVES_NO_OPERAND, below, and BY_DEFINITION) and by the files' registers (\newdimen, \newskip, \newcount, \newtoks,
//     \newbox, \newmuskip, \newlength, \chardef, \mathchardef, \countdef, \dimendef, \skipdef, \toksdef) and TeX's own
//     parameters and registers (the role table's `=`: \hfuzz, \abovedisplayskip): a value, which reads nothing; read again
//     until nothing changes;
//   - a \let of a brace (\let\bgroup={), of a control symbol that reads nothing (\let\thinspace\,) or of a name the table
//     holds;
//   - a name every definition of which, in every file, is so (a definition inside another's body counts: \ps@empty's
//     \let\@mkboth\@gobbletwo keeps \@mkboth out). A register is no entry: TeX's assignment after it is its own.
// Beside them (`takes`), how many arguments a command takes where the files give it: every definition of the name of one count of
// undelimited parameters, one or more, none of whose bodies reads on once it has them (below, at `taking`); the front end's
// readsOn reads a body's last command by it. Unknown, no entry, for every other form.
// The files, in the order LaTeX reads them: latex.ltx, the standard class article.cls and its size10.clo, the required tools'
// array.sty. They are copied out of the compile image (the one layout/marks.mjs's compiles run in) once:
//   docker run --rm --network none -v <dir>:/out texlive/texlive:TL2025-historic@sha256:7056390eac37715fd3e01875037ceb4016cb17d44c611f7bbbfa7a012007979f \
//     sh -c 'cp $(kpsewhich latex.ltx) $(kpsewhich article.cls) $(kpsewhich size10.clo) $(kpsewhich array.sty) /out/'
//   node --import tsx lab/pdf/spikes/tex-args-make.mjs <dir> [--check]
// --check compares with the file in the tree and exits 1 where they differ; TEX_ARGS_WHY=<name,…> prints how each definition of
// those names was judged. The script exits 1 where the role table gives a parameter to a name it would write (a misread file).
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { operandAt, readsOn } from '../../../packages/engine/src/source/latex-front.ts'
import { COMMANDS } from '../../../packages/engine/src/source/latexml-args.ts'
import { INK_FREE_SYMBOLS } from '../../../packages/engine/src/source/tex-kernel.ts'

/**
 * TeX's primitives that read no operand after them, by TeX's own definition (The TeXbook, chapters 24-26, the summaries of
 * the modes; tex.web's primitive table; e-TeX's \beginL … \endR; pdfTeX's \pdfsave, \pdfrestore): a paragraph's end (\par),
 * nothing (\relax), a paragraph's start (\indent, \noindent), infinite glue (\hfil, \hfill, \hss, \hfilneg and their
 * vertical forms), what takes the last item off (\unskip, \unkern, \unpenalty), \ignorespaces, a semi-simple group's ends
 * (\begingroup, \endgroup), the conditionals that test no operand (\iftrue, \iffalse, \ifvmode, \ifhmode, \ifmmode,
 * \ifinner) and a conditional's branches (\else, \or, \fi), an alignment's (\cr, \crcr, \span, \omit), a control sequence's
 * name's end (\endcsname), a ligature's or kern's stop (\noboundary), math's (\nonscript, \displaylimits, \limits, \nolimits,
 * \eqno, \leqno, the four styles), the text direction's (e-TeX) and the PDF graphics state's (pdfTeX). Every other primitive
 * reads what its syntax says (a number, a dimension, glue, a box, a general text, a token): none here. Written into the table
 * with its source (`primitives`)
 */
const PRIMITIVES_NO_OPERAND = ["par", "relax", "indent", "noindent", "hfil", "hfill", "hss", "hfilneg", "vfil", "vfill", "vss", "vfilneg", "unskip", "unkern", "unpenalty", "ignorespaces", "begingroup", "endgroup", "iftrue", "iffalse", "ifvmode", "ifhmode", "ifmmode", "ifinner", "else", "or", "fi", "cr", "crcr", "span", "omit", "endcsname", "noboundary", "nonscript", "displaylimits", "limits", "nolimits", "eqno", "leqno", "displaystyle", "textstyle", "scriptstyle", "scriptscriptstyle", "beginL", "endL", "beginR", "endR", "pdfsave", "pdfrestore"]
const PRIMITIVES_SOURCE =
  "TeX's syntax: The TeXbook ch. 24-26 and tex.web's primitive table; e-TeX's text direction; pdfTeX's graphics state"
/** what neither TeX's syntax nor the files as this script reads them state, each with its reason (`byDefinition`) */
const BY_DEFINITION = {
  "protect": "LaTeX's \\protect: \\relax where text is set, a prefix of the next command, which is read as it stands (tex-kernel.ts PREFIX_WORDS)",
  "hline": "latex.ltx's \\hline looks at the next token (\\futurelet) only to see a second \\hline, and takes nothing",
  "selectfont": "latex.ltx's \\selectfont builds a font's name with \\csname (a look ahead to readsOn) and reads nothing after it; the font declarations ending in it follow in the table",
  "em": "latex.ltx's \\em builds a font's name with \\csname (a look ahead to readsOn) and reads nothing after it",
  "arraybackslash": "array.sty's \\arraybackslash is `\\let\\\\\\tabularnewline`, a \\let of a control symbol the role table's form of \\let does not read",
  "appendix": "article.cls's \\appendix ends in a definition (`\\gdef\\thesection{…}`) the role table's form of \\gdef does not read whole",
  "toprule": "booktabs.sty's rules take an optional width alone (latex-front.ts BOOKTABS) and no group",
  "midrule": "booktabs.sty's rules take an optional width alone (latex-front.ts BOOKTABS) and no group",
  "bottomrule": "booktabs.sty's rules take an optional width alone (latex-front.ts BOOKTABS) and no group",
  "BIBentryALTinterwordspacing": "IEEEtran.bst writes it into a paper's .bbl: an assignment of the interword space",
  "BIBentrySTDinterwordspacing": "IEEEtran.bst writes it into a paper's .bbl: an assignment of the interword space"
}
const IMAGE = 'texlive/texlive:TL2025-historic@sha256:7056390eac37715fd3e01875037ceb4016cb17d44c611f7bbbfa7a012007979f'
/** the table's licence, as docs/THIRD_PARTY.md registers it: LPPL 1.3c data, names read out of LaTeX's files */
const LICENCE = 'LPPL 1.3c: latex.ltx, article.cls, size10.clo (LaTeX, LPPL 1.3c); array.sty (the LaTeX tools bundle, LPPL 1.3c)'
const FILES = ['latex.ltx', 'article.cls', 'size10.clo', 'array.sty']
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../packages/engine/src/source/tex-args.json')
const dir = process.argv[2]
if (!dir) {
  console.error('usage: tex-args-make.mjs <dir of TeX Live files> [--check]')
  process.exit(2)
}

/** a brace group's end (the index after its `}`), from its `{`, an escaped brace none */
function groupEnd(t, k) {
  let d = 0
  for (let i = k; i < t.length; i++) {
    if (t[i] === '\\') {
      i++
      continue
    }
    if (t[i] === '%') {
      while (i < t.length && t[i] !== '\n') i++
      continue
    }
    if (t[i] === '{') d++
    else if (t[i] === '}' && --d === 0) return i + 1
  }
  return -1
}
const NAME = String.raw`\\([A-Za-z@]+)`
/** each definition by name: its body (no parameter), a \let's target ({ let, brace }), or null (a parameter, or a form this
 *  reader does not take) */
const defs = new Map()
const registers = new Set()
/** each name's most parameters over its definitions in the files (a \def's parameter text's #n, a \newcommand's [n]) */
const arity = new Map()
const takes = (name, n) => arity.set(name, Math.max(arity.get(name) ?? 0, n))
/** the bodies of the definitions that take parameters, by name (what the command does once it has them) */
const withParams = new Map()
const keep = (name, body) => withParams.set(name, [...(withParams.get(name) ?? []), body])
/** each definition's count of undelimited parameters, by name: a \def's parameter text of #1…#n alone, a \newcommand's [n] with
 *  no optional argument; null for any other form (a delimited parameter text, an optional argument, a \let) */
const counts = new Map()
const counted = (name, n) => counts.set(name, [...(counts.get(name) ?? []), n])
const add = (name, body) => defs.set(name, [...(defs.get(name) ?? []), body])
const digests = {}
for (const f of FILES) {
  const b = readFileSync(join(dir, f))
  digests[f] = createHash('sha256').update(b).digest('hex')
  const t = b.toString('utf8')
  // \def and kin: the parameter text up to the body's brace (not \def as a \let's target, \let\install@mathalphabet\gdef)
  for (const m of t.matchAll(new RegExp(String.raw`(?<!\\let\s*\\[A-Za-z@]+\s*=?\s*)\\(?:[gex]?def)\s*${NAME}([^{%]*)\{`, 'g'))) {
    const end = groupEnd(t, m.index + m[0].length - 1)
    add(m[1], m[2].trim() === '' && end > 0 ? t.slice(m.index + m[0].length, end - 1) : null)
    // (a delimited parameter text, `#1.`, takes up to its delimiter: one at least)
    takes(m[1], (m[2].match(/#\d/g) ?? []).length || (m[2].trim() ? 1 : 0))
    if (m[2].trim() && end > 0) keep(m[1], t.slice(m.index + m[0].length, end - 1))
    // (a space in the parameter text delimits the parameter before it: `#1 #2` is no undelimited pair)
    counted(m[1], end > 0 && /^(?:#\d)*$/.test(m[2]) ? m[2].length / 2 : null)
  }
  // \newcommand and kin, \DeclareRobustCommand: a [n] is parameters
  for (const m of t.matchAll(
    new RegExp(
      String.raw`\\(?:(?:re)?newcommand|providecommand|DeclareRobustCommand)\*?\s*(?:\{\s*${NAME}\s*\}|${NAME})\s*(\[\s*\d\s*\])?\s*(\[)?\s*\{`,
      'g',
    ),
  )) {
    const name = m[1] ?? m[2]
    const end = groupEnd(t, m.index + m[0].length - 1)
    add(name, !m[3] && !m[4] && end > 0 ? t.slice(m.index + m[0].length, end - 1) : null)
    takes(name, m[3] ? Number(/\d/.exec(m[3])[0]) : 0)
    if ((m[3] || m[4]) && end > 0) keep(name, t.slice(m.index + m[0].length, end - 1))
    counted(name, end > 0 && !m[4] ? (m[3] ? Number(/\d/.exec(m[3])[0]) : 0) : null)
  }
  // \DeclareOldFontCommand{\bf}{<text>}{<math>}: no parameter, its text form the body
  for (const m of t.matchAll(new RegExp(String.raw`\\DeclareOldFontCommand\s*\{\s*${NAME}\s*\}\s*\{`, 'g'))) {
    const end = groupEnd(t, m.index + m[0].length - 1)
    add(m[1], end > 0 ? t.slice(m.index + m[0].length, end - 1) : null)
    counted(m[1], 0)
  }
  // \let\x\y, \let\x=\y, \let\x={, \let\x\, (a control symbol that reads nothing, tex-kernel.ts INK_FREE_SYMBOLS)
  for (const m of t.matchAll(new RegExp(String.raw`\\let\s*${NAME}\s*=?\s*(?:${NAME}|([{}])|(\\[^A-Za-z@]))`, 'g'))) {
    add(m[1], { let: m[2] ?? null, brace: !!m[3] || INK_FREE_SYMBOLS.includes(m[4]) })
    counted(m[1], null)
  }
  for (const m of t.matchAll(
    new RegExp(
      String.raw`\\(?:new(?:dimen|skip|count|toks|box|muskip|length)\s*\{?|(?:math)?chardef\s*|(?:count|dimen|skip|toks)def\s*)${NAME}`,
      'g',
    ),
  ))
    registers.add(m[1])
}
/** the operands a control word takes that a body must give it, as shapes: by its definition in the files (its parameters,
 *  each a `{`) or by the role table's form (LaTeXML's: \write's `_d{a`, a number and a group); none where neither says */
const operands = (n) => {
  if (arity.has(n)) return '{'.repeat(arity.get(n))
  const spec = COMMANDS[n]
  return !spec || spec === '?' ? '' : (spec.match(/../g) ?? []).map((p) => (p === '_d' ? 'd' : p[0])).join('')
}
/** whether a body's commands at its top level take operands past its end (\def\PassOptionsToClass{\@passoptions\@clsextension}:
 *  \@passoptions takes three, the body gives one, the call's next two are read): what readsOn's look at the last command alone
 *  does not see. A brace group, a control word or symbol and a character are a token each, a comment none; a form's `{` and
 *  `_` take one, a `[` an optional argument where one stands, a `u` up to a delimiter (past the end), a `d` TeX's syntax for a
 *  value where no brace group stands (a box's `to 3cm`, as scripts/latexml-args.mjs reads it); `*`, `=` and the rest nothing */
function runsPast(body) {
  const tokens = []
  for (let i = 0; i < body.length; ) {
    const c = body[i]
    if (/\s/.test(c)) i++
    else if (c === '%') while (i < body.length && body[i] !== '\n') i++
    else if (c === '{') {
      const e = groupEnd(body, i)
      if (e < 0) return true
      tokens.push({ g: true })
      i = e
    } else if (c === '\\') {
      const w = /^\\([A-Za-z@]+)/.exec(body.slice(i))
      tokens.push({ cs: w ? w[1] : null })
      i += w ? w[0].length : 2
    } else {
      tokens.push({ ch: c })
      i++
    }
  }
  for (let k = 0; k < tokens.length; k++) {
    const name = tokens[k].cs
    const form = name ? operands(name) : ''
    if (!form) continue
    let at = k + 1
    for (const shape of form) {
      if (shape === 'u') return true
      if (shape === '[') {
        if (tokens[at]?.ch === '[') {
          while (at < tokens.length && tokens[at].ch !== ']') at++
          if (at++ >= tokens.length) return true
        }
      } else if (shape === 'd') {
        if (at >= tokens.length) return true
        if (!tokens[at].g) at++
      } else if (shape === '{' || shape === '_') {
        if (at >= tokens.length) return true
        at++
      }
    }
    // (the command whose operands end the body: what its own body does once it has them, a look ahead or a last command that
    // reads on, is the call's: \def\@fileswithoptions#1{\@ifnextchar[…} after \RequirePackage's body)
    if (at === tokens.length && (withParams.get(name) ?? []).some((b) => readsOn(b, judge, uncounted))) return true
  }
  return false
}
const base = new Set([...PRIMITIVES_NO_OPERAND, ...Object.keys(BY_DEFINITION)])
// (a value: the files' registers, and TeX's own parameters and registers, which the role table writes `=`, LaTeXML's: \hfuzz,
// \abovedisplayskip)
const value = (n) => registers.has(n) || COMMANDS[n] === '='
// (the greatest such set: every defined name at first, each taken out where one of its definitions reads on given the rest,
// until none is; so two names that \let each other, size10.clo's \@listI and \@listi, stand where each other's bodies do)
const none = new Set([...defs.keys()].filter((n) => !value(n)))
const judge = (n) => base.has(n) || none.has(n) || value(n)
// (the names of no argument are judged by the last command alone and runsPast, no count of arguments: readsOn's reading of a
// last command by its count is what the counts below give the front end, judged by themselves)
const uncounted = () => null
for (let changed = true; changed; ) {
  changed = false
  for (const [name, bodies] of defs) {
    if (!none.has(name)) continue
    const ok = bodies.every((body) =>
      body === null
        ? false
        : typeof body === 'object'
          ? body.brace || (body.let !== null && (base.has(body.let) || none.has(body.let)))
          : !readsOn(body, judge, uncounted) && !runsPast(body),
    )
    if (!ok) {
      none.delete(name)
      changed = true
    }
  }
}
// The commands that take arguments, each with how many (`takes`): a name every definition of which in the files takes the same
// count of undelimited parameters, one or more (a \def's #1…#n alone, a \newcommand's [n] with no optional argument; a delimited
// parameter text, an optional argument, a \let or a definition of another count anywhere, and the count is unknown: no entry), and
// none of whose bodies, its arguments given, reads on (readsOn with these counts: a look ahead, \@ifnextchar or \@ifstar, a last
// command that reads past the end), runs a parameter (runsParameter: \@firstofone's `#1`, \@xdblarg's `#1[{#2}]{#2}`: what the
// call's argument reads, the call reads) or leaves its commands' operands to the call (runsPast). The greatest such set, as `none`: every candidate at first, each taken
// out where a body reads on given the rest, until none is
const taking = new Map()
for (const [name, cs] of counts) if (!value(name) && cs[0] && cs.every((c) => c === cs[0])) taking.set(name, cs[0])
const countOf = (n) => taking.get(n) ?? null
// (a body that runs a parameter: one standing at the body's top level, outside every group, where TeX reads a command, not as an
// operand: its tokens are read by TeX as the body's own, so what they take is the call's argument's to say, not the
// definition's. latex.ltx's \@xdblarg, `#1[{#2}]{#2}`, hands its caller's handler what follows the call whenever the handler
// takes more; \@firstofone's `#1` at the end is one such. An operand is a parameter right after a command the table counts
// arguments of (\@setfontsize's `\@nomath#1`), or one TeX does not run (latex-front.ts operandAt: \let\@currsize#1); anything
// else before it (the body's start, a group, a character, a command of no argument) leaves it run)
const runsParameter = (body) => {
  const t = body.replace(/(^|[^\\])%.*$/gm, '$1')
  let depth = 0
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '\\') i++
    else if (t[i] === '{') depth++
    else if (t[i] === '}') depth--
    else if (t[i] === '#') {
      if (t[i + 1] === '#') i++
      else if (depth === 0 && /\d/.test(t[i + 1] ?? '') && !operandAt(t, i)) {
        const before = /\\([A-Za-z@]+)\s*$/.exec(t.slice(0, i))
        if (!before || !(countOf(before[1]) > 0)) return true
      }
    }
  }
  return false
}
for (let changed = true; changed; ) {
  changed = false
  for (const name of [...taking.keys()]) {
    if ((withParams.get(name) ?? []).some((b) => readsOn(b, judge, countOf) || runsParameter(b) || runsPast(b))) {
      taking.delete(name)
      changed = true
    }
  }
}
for (const n of (process.env.TEX_ARGS_WHY ?? '').split(',').filter(Boolean)) {
  for (const body of defs.get(n) ?? [])
    console.log(
      n,
      typeof body === 'string'
        ? `readsOn ${readsOn(body, judge, uncounted)} runsPast ${runsPast(body)} ${JSON.stringify(body.slice(-80))}`
        : JSON.stringify(body),
    )
  for (const body of withParams.get(n) ?? [])
    console.log(n, `counts ${counts.get(n)} readsOn ${readsOn(body, judge, countOf)} runsPast ${runsPast(body)} ${JSON.stringify(body.slice(-80))}`)
}
/** the role table's word against the table's: a name it gives a parameter of is no entry, or the files were misread. Save
 *  where LaTeXML's binding differs from the file: article.cls's \subitem and \subsubitem take none, LaTeXML's an optional
 *  label */
const LATEXML_DIFFERS = new Set(['subitem', 'subsubitem'])
const conflicts = [...none].filter(
  (n) => !base.has(n) && !LATEXML_DIFFERS.has(n) && /[{[_u]/.test((COMMANDS[n] ?? '').replace(/(..)/g, (p) => p[0])),
)
if (conflicts.length) {
  console.error(`the role table gives these parameters: ${conflicts.join(' ')}`)
  process.exit(1)
}
// (and of a count: where the role table knows the name, its form's arguments, required and optional alike)
const formCount = (n) =>
  COMMANDS[n] && COMMANDS[n] !== '?' ? (COMMANDS[n].match(/../g) ?? []).filter((p) => /[{[_u]/.test(p[0])).length : null
for (const [n, c] of taking)
  if (formCount(n) !== null && formCount(n) !== c) console.log(`(the role table's form of \\${n}, ${COMMANDS[n]}, against ${c})`)
const out = `${JSON.stringify(
  {
    note: 'generated by lab/pdf/spikes/tex-args-make.mjs from TeX Live files; do not edit by hand',
    licence: LICENCE,
    image: IMAGE,
    files: digests,
    primitives: { source: PRIMITIVES_SOURCE, names: PRIMITIVES_NO_OPERAND },
    byDefinition: BY_DEFINITION,
    none: [...none].filter((n) => !base.has(n)).sort(),
    takes: Object.fromEntries([...taking].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
  },
  null,
  1,
)}\n`
if (process.argv.includes('--check')) {
  const same = readFileSync(OUT, 'utf8') === out
  console.log(same ? 'tex-args.json: as generated' : 'tex-args.json: differs from what the files give')
  process.exit(same ? 0 : 1)
}
writeFileSync(OUT, out)
console.log(`tex-args.json: ${none.size - [...none].filter((n) => base.has(n)).length} names, ${taking.size} counts`)
