import { describe, expect, it } from 'vitest'
import { LAYOUT_CLASSES, layoutMarking } from '../../packages/engine/src/marks/marks.ts'
import { openPaper, originalFiles } from '../../packages/engine/src/compile/live.ts'
import { fallbackDefinition } from '../../packages/engine/src/source/arg-roles.ts'
import { latin1Bytes, type SourceUnit } from '../../packages/engine/src/source/latex-front.ts'

// The whole-paper fallbacks of the layer route's release sweep (2026-10-22), each by its general rule: a Latin-1 source's
// marked original keeps the paper's own bytes (2610.20581); no mark of ours stands inside an argument TeX reads verbatim, and
// a class's fallback that a package the paper loads overrides is not read as the command's definition (2610.19860)

const enc = (s: string) => new TextEncoder().encode(s)
/** a file's bytes past ASCII, in order */
const high = (b: Uint8Array | undefined) => [...(b ?? [])].filter(x => x >= 0x80)
/** the files the front end transcodes (latex-front.mjs readProject: a declared Latin-1 family file that is not UTF-8) */
const transcoded = (p: ReturnType<typeof openPaper>) => (p.project as { transcode?: Set<string> }).transcode ?? new Set<string>()

describe('a Latin-1 source (2610.20581): the layout compile\'s files are the paper\'s own bytes', () => {
  // an é and a no-break space as Latin-1 bytes, under the paper's own \usepackage[latin1]{inputenc}
  const SOURCE = '\\documentclass{article}\n\\usepackage[latin1]{inputenc}\n\\begin{document}\nMat\xe9matiques with $a\xa0b$ here.\n\nAnother paragraph of words.\n\\end{document}\n'
  const paper = () => openPaper(new Map([['main.tex', latin1Bytes(SOURCE)]]))

  it('is the marked original\'s, its inputenc the paper\'s; the live path\'s original is UTF-8 as before', () => {
    const p = paper()
    expect(transcoded(p).has('main.tex')).toBe(true)
    const marked = originalFiles(p, { layout: LAYOUT_CLASSES }).get('main.tex')
    expect(high(marked)).toEqual([0xe9, 0xa0])
    expect(new TextDecoder('latin1').decode(marked)).toContain('\\usepackage[latin1]{inputenc}')
    // (asked for, the layout's files transcoded as the live path's)
    expect(high(originalFiles(p, { layout: LAYOUT_CLASSES, transcode: true }).get('main.tex'))).toEqual([0xc3, 0xa9, 0xc2, 0xa0])
    expect(high(originalFiles(p).get('main.tex'))).toEqual([0xc3, 0xa9, 0xc2, 0xa0])
    expect(high(originalFiles(p, { transcode: false }).get('main.tex'))).toEqual([0xe9, 0xa0])
  })

  it('changes no byte of a source that is not transcoded', () => {
    const p = openPaper(new Map([['main.tex', enc('\\documentclass{article}\n\\usepackage[utf8]{inputenc}\n\\begin{document}\nMathématiques here.\n\\end{document}\n')]]))
    expect(transcoded(p).size).toBe(0)
    for (const layout of [null, LAYOUT_CLASSES]) expect(originalFiles(p, { layout, transcode: false })).toEqual(originalFiles(p, { layout, transcode: true }))
  })
})

describe('an argument TeX reads verbatim (2610.19860): no mark of ours inside it', () => {
  type Piece = { t: string; s?: string; src?: string; id?: number }
  const text = (s: string): Piece => ({ t: 'text', s })
  const ph = (src: string): Piece => ({ t: 'ph', src })
  const open = (src: string, id = 1): Piece => ({ t: 'open', id, src })
  const close = (id = 1): Piece => ({ t: 'close', id, src: '}' })
  const unit = (pieces: Piece[]) => ({ kind: 'para', file: 'main.tex', start: 0, end: 0, pieces }) as SourceUnit
  const srcs = (u: SourceUnit | undefined) => ((u?.pieces ?? []) as Piece[]).map(p => (p.t === 'text' ? p.t : p.t === 'ph' ? `ph ${p.src}` : `${p.t} ${p.src}`))
  const marked = (pieces: Piece[]) => srcs(layoutMarking([unit(pieces)], LAYOUT_CLASSES).units[0])

  it('a \\url read as a group: its argument has none, the unit\'s other placeholders keep theirs', () => {
    // (llncs.cls' \\AtBeginDocument{\\@ifundefined{url}{\\def\\url#1{#1}}{}} read as \\url's definition: its argument a group,
    // the address in it a placeholder of its own, which hyperref's \\url, in force, would print with its marks)
    expect(marked([text('The code is at '), open('\\url{'), ph('https://github.com/a/b-c'), close(), text(' with '), ph('$x$'), text(' and '), ph('\\cite{k}'), text('.')])).toEqual([
      'text', 'open \\url{', 'ph https://github.com/a/b-c', 'close }', 'text', 'ph \\axtpmm{p0.5a}', 'ph $x$', 'ph \\axtpm{p0.5b}', 'text', 'ph \\axtpma{p0.7a}', 'ph \\cite{k}', 'ph \\axtpm{p0.7b}', 'text'])
    // (as a placeholder, the whole \\url its own marks, around it)
    expect(marked([text('At '), ph('\\url{https://a.b}'), text('.')])).toEqual(['text', 'ph \\axtpma{p0.1a}', 'ph \\url{https://a.b}', 'ph \\axtpm{p0.1b}', 'text'])
  })
  it('\\href: none in its first argument, options or not; its second, the link\'s text, keeps them', () => {
    expect(marked([text('See '), open('\\href{'), ph('https://a.b'), close(), text(' and '), ph('$y$')])).toEqual(['text', 'open \\href{', 'ph https://a.b', 'close }', 'text', 'ph \\axtpmm{p0.5a}', 'ph $y$', 'ph \\axtpm{p0.5b}'])
    expect(marked([text('See '), open('\\href[pdfnewwindow]{'), ph('https://a.b'), close()])).toEqual(['text', 'open \\href[pdfnewwindow]{', 'ph https://a.b', 'close }'])
    expect(marked([text('See '), open('\\href{https://a.b}{'), text('the '), ph('$z$'), text(' site'), close()])).toEqual(['text', 'open \\href{https://a.b}{', 'text', 'ph \\axtpmm{p0.3a}', 'ph $z$', 'ph \\axtpm{p0.3b}', 'text', 'close }'])
  })
  it('\\nolinkurl, \\path and \\burl the same, a group inside too; a command of another name is no such one', () => {
    for (const cmd of ['\\nolinkurl{', '\\path{', '\\burl{', '\\protect\\url{', '\\url {']) {
      expect(marked([text('At '), open(cmd), open('{', 2), ph('$v$'), close(2), ph('a@b.c'), close(), text('.')]), cmd).toEqual(['text', `open ${cmd}`, 'open {', 'ph $v$', 'close }', 'ph a@b.c', 'close }', 'text'])
    }
    for (const cmd of ['\\myurl{', '\\urlx{', '\\textbf{', '{']) {
      expect(marked([text('At '), open(cmd), ph('$v$'), close(), text('.')]), cmd).toEqual(['text', `open ${cmd}`, 'ph \\axtpmm{p0.2a}', 'ph $v$', 'ph \\axtpm{p0.2b}', 'close }', 'text'])
    }
  })
})

describe('a class\'s fallback definition (2610.19860\'s llncs.cls): not the command\'s, where a package the paper loads overrides it', () => {
  /** each unit's pieces, a placeholder in brackets, a group's opening before < and its close after > */
  const piecesOf = (preamble: string, body: string, more: [string, string][] = []) => openPaper(new Map([['main.tex', enc(`\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`)], ...more.map(([p, t]): [string, Uint8Array] => [p, enc(t)])])).units.map(u => (u.pieces as { t: string; s?: string; src?: string }[]).map(q => (q.t === 'text' ? q.s : q.t === 'ph' ? `[${q.src}]` : q.t === 'open' ? `<${q.src}` : q.t === 'close' ? `${q.src}>` : q.t)))
  const URL = 'See \\url{https://github.com/a/b-c} and \\url{github.com/a}.'
  const AS_URL = [['\nSee ', '[\\url{https://github.com/a/b-c}]', ' and ', '[\\url{github.com/a}]', '.\n']]
  const AS_GROUP = [['\nSee ', '<\\url{', '[https://github.com/a/b-c]', '}>', ' and ', '<\\url{', 'github.com/a', '}>', '.\n']]

  it('llncs.cls\' \\@ifundefined{url}{\\def\\url#1{#1}}{} in an \\AtBeginDocument, under hyperref: each \\url one placeholder, marked around it alone', () => {
    const CLS = '\\NeedsTeXFormat{LaTeX2e}\\ProvidesClass{llncs}\\LoadClass{article}\n\\AtBeginDocument{\\@ifundefined{url}{\\def\\url#1{#1}}{}}\n'
    const p = openPaper(new Map([['main.tex', enc(`\\documentclass{llncs}\n\\usepackage{hyperref}\n\\begin{document}\nThe code is available at\\newline\n\\url{https://github.com/a/b-c} with $x$.\n\\end{document}\n`)], ['llncs.cls', enc(CLS)]]))
    const marked = ((layoutMarking(p.units, LAYOUT_CLASSES).units[0]?.pieces ?? []) as { t: string; src?: string }[]).map(q => q.src ?? q.t)
    expect(marked).toEqual(['text', '\\newline', 'text', '\\axtpma{p0.3a}', '\\url{https://github.com/a/b-c}', '\\axtpm{p0.3b}', 'text', '\\axtpmm{p0.5a}', '$x$', '\\axtpm{p0.5b}', 'text'])
  })
  it('each guard of the name being undefined, \\unless inverting a conditional, and \\providecommand', () => {
    for (const guard of [
      '\\makeatletter\\@ifundefined{url}{\\def\\url#1{#1}}{}\\makeatother',
      '\\makeatletter\\AtBeginDocument{\\@ifundefined{url}{\\def\\url#1{#1}}{}}\\makeatother',
      '\\ifx\\url\\undefined\\def\\url#1{#1}\\fi',
      '\\ifx\\undefined\\url \\newcommand{\\url}[1]{#1}\\fi',
      '\\ifdefined\\url\\else\\def\\url#1{#1}\\fi',
      '\\ifdefined\\url\\relax\\else\\def\\url#1{#1}\\fi',
      '\\expandafter\\ifx\\csname url\\endcsname\\relax\n  \\def\\url#1{#1}\n\\fi',
      '\\ifcsname url\\endcsname\\else\\gdef\\url#1{#1}\\fi',
      '\\unless\\ifx\\url\\undefined\\else\\def\\url#1{#1}\\fi',
      '\\unless\\ifdefined\\url\\def\\url#1{#1}\\fi',
      '\\unless\\ifcsname url\\endcsname \\def\\url#1{#1}\\fi',
      '\\ifcsundef{url}{\\def\\url#1{#1}}{}',
      '\\ifundef{\\url}{\\def\\url#1{#1}}{}',
      '\\providecommand{\\url}[1]{#1}',
    ]) expect(piecesOf(`\\usepackage{hyperref}\n${guard}`, URL), guard).toEqual(AS_URL)
  })
  it('a definition that stands is the paper\'s, as before: unguarded, in the branch taken where the name is defined (\\unless\'s too), under a test of another name or one nested deeper, or in a comment', () => {
    for (const def of [
      '\\def\\url#1{#1}',
      '\\ifx\\url\\undefined\\else\\def\\url#1{#1}\\fi',
      '\\unless\\ifx\\url\\undefined\\def\\url#1{#1}\\fi',
      '\\unless\\ifx\\url\\undefined \\relax\\def\\url#1{#1}\\else\\relax\\fi',
      '\\ifdefined\\url\\def\\url#1{#1}\\fi',
      '\\unless\\ifdefined\\url\\else\\def\\url#1{#1}\\fi',
      '\\makeatletter\\@ifundefined{urlx}{\\def\\url#1{#1}}{}\\makeatother',
      '\\makeatletter\\@ifundefined{url}{}{\\def\\url#1{#1}}\\makeatother',
      '\\ifx\\url\\undefined\\iftrue\\def\\url#1{#1}\\fi\\fi',
      '% \\makeatletter\\@ifundefined{url}{\n\\def\\url#1{#1}',
    ]) expect(piecesOf(`\\usepackage{hyperref}\n${def}`, URL), def).toEqual(AS_GROUP)
  })
  it('overridden only where the paper loads a package that defines the command: by \\usepackage or \\RequirePackage, in a list, with options', () => {
    const FALLBACK = '\\makeatletter\\AtBeginDocument{\\@ifundefined{url}{\\def\\url#1{#1}}{}}\\makeatother'
    for (const loads of ['\\usepackage{url}', '\\usepackage{xurl}', '\\usepackage[hidelinks,colorlinks=true]{hyperref}', '\\usepackage{graphicx, hyperref ,amsmath}', '\\usepackage[T1]{fontenc}\n\\RequirePackage{url}', '\\RequirePackageWithOptions{hyperref}']) {
      expect(piecesOf(`${loads}\n${FALLBACK}`, URL), loads).toEqual(AS_URL)
    }
    // (in a style of the package's own that the preamble loads)
    expect(piecesOf(`\\usepackage{mystyle}\n${FALLBACK}`, URL, [['mystyle.sty', '\\ProvidesPackage{mystyle}\n\\RequirePackage[hyphens]{url}\n']])).toEqual(AS_URL)
    // (none of them: the fallback is the definition TeX uses, as before; nor breakurl, under which pdfTeX leaves \\url as it was;
    // nor one only named in a comment)
    for (const loads of ['', '\\usepackage{graphicx}', '\\usepackage{breakurl}', '% \\usepackage{hyperref}', '\\usepackage{hyperrefx}']) {
      expect(piecesOf(`${loads}\n${FALLBACK}`, URL), loads).toEqual(AS_GROUP)
    }
  })
  it('a fallback no package the paper loads overrides is the paper\'s, as before: its argument\'s words are translated', () => {
    // (a \\providecommand{\\url}[1]{#1} with no url package: TeX prints "important words")
    expect(piecesOf('\\providecommand{\\url}[1]{#1}', 'See \\url{important words}.')).toEqual([['\nSee ', '<\\url{', 'important words', '}>', '.\n']])
    expect(piecesOf('\\usepackage{hyperref}\n\\providecommand{\\url}[1]{#1}', 'See \\url{important words}.')).toEqual([['\nSee ', '[\\url{important words}]', '.\n']])
    // (url.sty defines \\path only where it is undefined: a fallback for it stands; a command of no package's, as any)
    expect(piecesOf('\\usepackage{url}\n\\providecommand{\\path}[1]{#1}', 'See \\path{important words}.')).toEqual([['\nSee ', '<\\path{', 'important words', '}>', '.\n']])
    const MINE = [['\nSee ', '<\\mycmd{', 'these words', '}>', '.\n']]
    expect(piecesOf('\\usepackage{hyperref}\n\\makeatletter\\@ifundefined{mycmd}{\\def\\mycmd#1{#1}}{}\\makeatother', 'See \\mycmd{these words}.')).toEqual(MINE)
    expect(piecesOf('\\usepackage{hyperref}\n\\providecommand{\\mycmd}[1]{#1}', 'See \\mycmd{these words}.')).toEqual(MINE)
    // (breakurl defines \\burl: its call one placeholder, as with no fallback at all)
    expect(piecesOf('\\usepackage{hyperref,breakurl}\n\\providecommand{\\burl}[1]{#1}', 'See \\burl{github.com/a}.')).toEqual([['\nSee ', '[\\burl{github.com/a}]', '.\n']])
    expect(piecesOf('\\providecommand{\\burl}[1]{#1}', 'See \\burl{github.com/a}.')).toEqual([['\nSee ', '<\\burl{', 'github.com/a', '}>', '.\n']])
  })
  it('fallbackDefinition: the definition must stand in the branch TeX takes where the name is undefined', () => {
    const at = (t: string) => t.lastIndexOf('\\def')
    for (const t of ['\\@ifundefined{url}{\\def\\url', '\\@ifundefined { url } {\\relax\\def\\url', '\\ifx\\url\\@undefined\\def\\url']) expect(fallbackDefinition(`${t}#1{#1}}{}`, at(t), 'url', 'def'), t).toBe(true)
    // (the group of \\@ifundefined's first argument closed before the definition: its other branch)
    const other = '\\@ifundefined{url}{}\\def\\url#1{#1}'
    expect(fallbackDefinition(other, at(other), 'url', 'def')).toBe(false)
    expect(fallbackDefinition('\\newcommand{\\url}[1]{#1}', 0, 'url', 'newcommand')).toBe(false)
    expect(fallbackDefinition('\\providecommand{\\url}[1]{#1}', 0, 'url', 'providecommand')).toBe(true)
    // (\\ifx\\url\\undefined: its first branch is taken where \\url is undefined, its \\else where it is defined; \\unless the other way)
    const branch = (t: string) => fallbackDefinition(`${t}\\def\\url#1{#1}\\fi`, t.length, 'url', 'def')
    expect([branch('\\ifx\\url\\undefined'), branch('\\ifx\\url\\undefined\\else'), branch('\\unless\\ifx\\url\\undefined'), branch('\\unless\\ifx\\url\\undefined\\else')]).toEqual([true, false, false, true])
    expect([branch('\\ifdefined\\url'), branch('\\ifdefined\\url\\else'), branch('\\unless\\ifdefined\\url'), branch('\\unless \\ifdefined\\url\\else')]).toEqual([false, true, true, false])
    // (a test too far before the definition is none)
    const far = `\\ifx\\url\\undefined${' '.repeat(500)}\\def\\url#1{#1}\\fi`
    expect(fallbackDefinition(far, at(far), 'url', 'def')).toBe(false)
  })
})
