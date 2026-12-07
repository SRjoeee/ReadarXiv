// lab/pdf/spikes/tex-args-make.mjs
// The commands LaTeX's own files define to take no argument, read from TeX Live's files and written to
// packages/engine/src/source/tex-args.json (source/tex-args.ts reads it; PDF-READER §18.73). Nothing is written by hand: every
// name is a definition's.
//   - a definition of no parameter (\def\x{…}, \gdef, \edef, \xdef with their prefixes; \newcommand, \renewcommand,
//     \providecommand, \DeclareRobustCommand with no [n]; \DeclareOldFontCommand's text form), whose body does not read on
//     as the front end judges a paper's macro (latex-front.ts readsOn: a look ahead anywhere, a last command whose arguments
//     the body does not give) and none of whose commands takes operands past its end (runsPast: by the files' parameter counts
//     and the role table's forms, and what the command whose operands end the body does with them); a body's last control word
//     is judged by this table itself, by TeX's primitives of no operand
//     (tex-args.ts PRIMITIVES_NO_OPERAND, BY_DEFINITION) and by the files' registers (\newdimen, \newskip, \newcount, \newtoks,
//     \newbox, \newmuskip, \newlength, \chardef, \mathchardef, \countdef, \dimendef, \skipdef, \toksdef) and TeX's own
//     parameters and registers (the role table's `=`: \hfuzz, \abovedisplayskip): a value, which reads nothing; read again
//     until nothing changes;
//   - a \let of a brace (\let\bgroup={), of a control symbol that reads nothing (\let\thinspace\,) or of a name the table
//     holds;
//   - a name every definition of which, in every file, is so (a definition inside another's body counts: \ps@empty's
//     \let\@mkboth\@gobbletwo keeps \@mkboth out). A register is no entry: TeX's assignment after it is its own.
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
import { readsOn } from '../../../packages/engine/src/source/latex-front.ts'
import { BY_DEFINITION, PRIMITIVES_NO_OPERAND } from '../../../packages/engine/src/source/tex-args.ts'
import { COMMANDS } from '../../../packages/engine/src/source/latexml-args.ts'
import { INK_FREE_SYMBOLS } from '../../../packages/engine/src/source/tex-kernel.ts'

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
  }
  // \DeclareOldFontCommand{\bf}{<text>}{<math>}: no parameter, its text form the body
  for (const m of t.matchAll(new RegExp(String.raw`\\DeclareOldFontCommand\s*\{\s*${NAME}\s*\}\s*\{`, 'g'))) {
    const end = groupEnd(t, m.index + m[0].length - 1)
    add(m[1], end > 0 ? t.slice(m.index + m[0].length, end - 1) : null)
  }
  // \let\x\y, \let\x=\y, \let\x={, \let\x\, (a control symbol that reads nothing, tex-kernel.ts INK_FREE_SYMBOLS)
  for (const m of t.matchAll(new RegExp(String.raw`\\let\s*${NAME}\s*=?\s*(?:${NAME}|([{}])|(\\[^A-Za-z@]))`, 'g')))
    add(m[1], { let: m[2] ?? null, brace: !!m[3] || INK_FREE_SYMBOLS.includes(m[4]) })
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
    if (at === tokens.length && (withParams.get(name) ?? []).some((b) => readsOn(b, judge))) return true
  }
  return false
}
const base = new Set([...PRIMITIVES_NO_OPERAND, ...BY_DEFINITION])
// (a value: the files' registers, and TeX's own parameters and registers, which the role table writes `=`, LaTeXML's: \hfuzz,
// \abovedisplayskip)
const value = (n) => registers.has(n) || COMMANDS[n] === '='
// (the greatest such set: every defined name at first, each taken out where one of its definitions reads on given the rest,
// until none is; so two names that \let each other, size10.clo's \@listI and \@listi, stand where each other's bodies do)
const none = new Set([...defs.keys()].filter((n) => !value(n)))
const judge = (n) => base.has(n) || none.has(n) || value(n)
for (let changed = true; changed; ) {
  changed = false
  for (const [name, bodies] of defs) {
    if (!none.has(name)) continue
    const ok = bodies.every((body) =>
      body === null
        ? false
        : typeof body === 'object'
          ? body.brace || (body.let !== null && (base.has(body.let) || none.has(body.let)))
          : !readsOn(body, judge) && !runsPast(body),
    )
    if (!ok) {
      none.delete(name)
      changed = true
    }
  }
}
for (const n of (process.env.TEX_ARGS_WHY ?? '').split(',').filter(Boolean))
  for (const body of defs.get(n) ?? [])
    console.log(
      n,
      typeof body === 'string'
        ? `readsOn ${readsOn(body, judge)} runsPast ${runsPast(body)} ${JSON.stringify(body.slice(-80))}`
        : JSON.stringify(body),
    )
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
const out = `${JSON.stringify(
  {
    note: 'generated by lab/pdf/spikes/tex-args-make.mjs from TeX Live files; do not edit by hand',
    licence: LICENCE,
    image: IMAGE,
    files: digests,
    none: [...none].filter((n) => !base.has(n)).sort(),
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
console.log(`tex-args.json: ${none.size - [...none].filter((n) => base.has(n)).length} names`)
