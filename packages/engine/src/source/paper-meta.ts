// What arXiv would compile, and the features a failure might hang on. The main file and compiler come from arXiv's own
// 00README.json when the package carries one (arXiv writes it on submission); otherwise from the same heuristics as
// arXiv's preflight, in simplified form.
// Runs in Node and in the browser alike: `fsys` is a file system (latex-front.ts Fsys, its `list` and `read`: inMemory over a
// package's files, or a caller's own).
import { isMemoryError } from '../memory.ts'
import type { Fsys } from './latex-front.ts'
import { jobName, normalizePath, texText } from './latex-front.ts'

/** arXiv's 00README.json as analyze reads it: the sources (each its file and its usage), the compiler, the TeX Live year */
type Readme = {
  sources?: { filename?: string; usage?: string }[]
  process?: { compiler?: string }
  texlive_version?: string | null
}
/** what arXiv would compile: the package's files counted, its README read (`readme`), the main file (`main`, guessed or not;
 *  null where none is found, with `verdict` 'no-main'), the sources arXiv compiles (`toplevels`), the compiler (guessed or not;
 *  `compilerFrom` 'pdf' where compile/paper.ts reads it off arXiv's PDF afterwards, never analyze), the TeX Live year, and the
 *  features a failure might hang on */
export type PaperMeta = {
  files: number
  texFiles: number
  readme?: 'json' | 'json-unreadable' | 'legacy'
  main?: string | null
  mainGuessed?: boolean
  mainCandidates?: number
  toplevels?: number
  compiler?: string
  compilerGuessed?: boolean
  compilerFrom?: 'pdf'
  tlVersion?: string | null
  verdict?: 'no-main'
  documentclass?: string | null
  classLocal?: boolean
  localCls?: number
  localSty?: number
  inputs?: number
  bbl?: boolean
  bib?: boolean
  biblatex?: boolean
  eps?: number
  rasterOrPdf?: number
  unicodeEngineOnly?: boolean
  shellEscape?: boolean
  tikz?: boolean
}

const uncomment = (s: string) => s.replace(/(^|[^\\])%.*$/gm, '$1')
const basename = (p: string) => p.slice(p.lastIndexOf('/') + 1)
const extname = (p: string) => {
  const b = basename(p),
    i = b.lastIndexOf('.')
  return i > 0 ? b.slice(i) : ''
}
const utf8 = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

export function analyze(fsys: Fsys): PaperMeta {
  const files = fsys.list()
  const tex = files.filter((f) => /\.(tex|ltx|latex)$/i.test(f))
  const read = (f: string) => {
    const b = fsys.read(f)
    return b ? uncomment(texText(b)) : ''
  }
  const bodies = Object.fromEntries(tex.map((f) => [f, read(f)]))
  const meta: PaperMeta = { files: files.length, texFiles: tex.length }

  // arXiv's instructions for the package
  const readmeJson = files.find((f) => f === '00README.json')
  if (readmeJson) {
    try {
      const r: Readme = JSON.parse(utf8(fsys.read(readmeJson)!))
      meta.readme = 'json'
      const main = r.sources?.find((s) => s.usage === 'toplevel')?.filename
      // the file the package holds (latex-front.ts normalizePath), whatever spelling named it
      meta.main = main && normalizePath(main)
      // how many toplevel sources arXiv compiles (its PDF is theirs in turn; the prepare compiles the first alone, whose pages
      // are arXiv's first: compile/paper.ts markedOfPaper's page count)
      meta.toplevels = Array.isArray(r.sources) ? r.sources.filter((s) => s?.usage === 'toplevel').length : 0
      // (arXiv's long form of `latex`, the one DVI path it runs: "compiler: latex is actually shorthand for latex+dvips_ps2pdf")
      meta.compiler = r.process?.compiler === 'latex+dvips_ps2pdf' ? 'latex' : r.process?.compiler
      meta.tlVersion = r.texlive_version ?? null
    } catch (e) {
      // (a file that does not read as JSON is none of arXiv's instructions; a failed allocation reading it is the paper's)
      if (isMemoryError(e)) throw e
      meta.readme = 'json-unreadable'
    }
  } else if (files.find((f) => /^00README(\.XXX)?$/i.test(f))) {
    meta.readme = 'legacy'
    const r = utf8(fsys.read(files.find((f) => /^00README(\.XXX)?$/i.test(f))!)!)
    const main = r.match(/^(\S+)\s+toplevelfile/m)?.[1]
    meta.main = main && normalizePath(main)
    meta.toplevels = (r.match(/^\S+\s+toplevelfile/gm) ?? []).length
  }
  const withClass = tex.filter((f) => /\\document(class|style)\b/.test(bodies[f]!))
  if (!meta.main || !files.includes(meta.main)) {
    meta.mainGuessed = true
    // the files a file names by \input, \include or \subfile, or import.sty's {dir}{file}, by the name the package holds it
    // under (\subfile{./chapters/ch1}: chapters/ch1.tex, a subfile's own \documentclass and all)
    const namesKept = new Map<string, string[]>()
    const namesOf = (f: string) => {
      const kept = namesKept.get(f)
      if (kept) return kept
      const names = [
        ...bodies[f]!.matchAll(
          // (latex.ltx's \input and \include, subfiles.sty's \subfile; import.sty's \import, \subimport, \inputfrom,
          // \includefrom, \subinputfrom and \subincludefrom)
          /\\(input|include|subfile|(?:sub)?(?:import|inputfrom|includefrom))\s*\*?\s*\{([^}]+)\}(?:\s*\{([^}]+)\})?/g, // latex.ltx, subfiles.sty, import.sty
        ),
      ].map((m) =>
        normalizePath(
          // (the three that name the file alone, latex.ltx's and subfiles.sty's; import.sty's name its directory first)
          /^(input|include|subfile)$/.test(m[1]!) || m[3] === undefined // latex.ltx, subfiles.sty
            ? m[2]!.trim()
            : `${m[2]!.trim()}/${m[3].trim()}`,
        ),
      )
      namesKept.set(f, names)
      return names
    }
    // (a class of a part, subfiles, or of a picture, standalone: a figure's own file; their packages drop the file's
    // preamble and its \begin{document} where a document reads it)
    const partOrPicture = (f: string) =>
      /\\documentclass\s*(?:\[[^\]]*\])?\s*\{\s*(standalone|subfiles)\s*\}/.test(bodies[f]!)
    // A document: a file whose class is no part's or picture's, and whose document begins in it or in a file it reads, by
    // the names above, followed file to file within the package (each file once, so a cycle of inputs ends), a part's or a
    // picture's file beginning none of it (a stub of a class alone that reads nothing that begins one stays no document)
    const verdicts = new Map<string, boolean>()
    const documentOf = (f: string) => {
      let verdict = verdicts.get(f)
      if (verdict !== undefined) return verdict
      verdict = false
      const seen = new Set([f])
      const next = partOrPicture(f) ? [] : [f]
      for (let g = next.pop(); g !== undefined && !verdict; g = next.pop()) {
        verdict = /\\begin\s*\{document\}/.test(bodies[g]!)
        for (const n of namesOf(g))
          for (const h of [n, `${n}.tex`])
            if (Object.hasOwn(bodies, h) && !seen.has(h) && !partOrPicture(h)) {
              seen.add(h)
              next.push(h)
            }
      }
      verdicts.set(f, verdict)
      return verdict
    }
    // (a file marked `%auto-ignore` in one of its first ten lines, as written, is none of AutoTeX's files: no source, no
    // candidate, and what it names no part, as AutoTeX never reads it, arXiv::FileGuess, distribution arXiv-1.01, sub
    // guess_file_type; set aside only where a document stands unmarked, so a package whose every document is marked is read
    // as before, a figure's own file or a stub of a class alone beside them no main)
    const ignored = (f: string) => {
      const head = texText(fsys.read(f) ?? new Uint8Array()).split('\n', 10)
      return head.some((l) => l.includes('%auto-ignore'))
    }
    const marked = new Set(withClass.filter(ignored))
    const aside = withClass.some((f) => documentOf(f) && !marked.has(f)) ? marked : new Set<string>()
    const included = new Set<string>()
    // a part is no main: each file another names (above)
    for (const f of tex.filter((f) => !aside.has(f)))
      for (const n of namesOf(f)) {
        included.add(n)
        included.add(`${n}.tex`)
      }
    const classed = withClass.filter((f) => !aside.has(f))
    const cited = (f: string) => included.has(f) || included.has(f.replace(/\.tex$/, ''))
    const uncited = classed.filter((f) => !cited(f))
    // Each uncited document is a toplevel source: arXiv's AutoTeX compiles every one and joins their PDFs in the order of
    // their paths (1008.0072v1: Femtoscope_resubmission_Final_1.tex's 5 pages, then Supplementary_Final_1.tex's 3); where
    // the root holds one, the root's alone, as AutoTeX takes its candidates from the root's files and never a
    // subdirectory's (TeX::AutoTeX v0.906.0, TeX::AutoTeX::Process, subs file_list and process_files: 1801.04381v4's
    // conference kit in a subdirectory). Several documents in the root are all sources, as before: which of them arXiv
    // joined the package does not settle (a file's type is not its engine, AutoTeX falling back to pdflatex; PDF-READER
    // §19.6). Counted
    // conservatively: a file whose path or basename is that of any included name is a part (\subfile{child} in chapters/
    // records child.tex, the file chapters/child.tex), since a count too high lifts the page rule from a paper of one source
    // and one too low only keeps it. A source is a document (above) no file includes; a letter to the editor is a document of
    // its own
    const names = new Set([...included].flatMap((n) => [n, basename(n)]))
    const isDocument = (f: string) =>
      !cited(f) &&
      !names.has(f) &&
      !names.has(basename(f)) &&
      !names.has(basename(f).replace(/\.tex$/, '')) &&
      documentOf(f)
    // (the documents before the mark's narrowing: where it sets one aside, the one left is the main)
    const eligible = withClass.filter(isDocument)
    const documents = classed.filter(isDocument)
    const root = documents.filter((f) => !f.includes('/'))
    const sources = root.length ? root : documents
    const preferred = (f: string) => /^(main|ms|paper|manuscript|arxiv)\.tex$/i.test(basename(f))
    // The main file: with several sources the first path in code-unit order, taken for the one whose pages come first in
    // arXiv's PDF, which the page pass compares with arXiv's first pages (a wrong pick is the carry's to refuse); the root's
    // one document, AutoTeX's candidates being the root's files (a figure's own file or a stub of a class alone, in the
    // root or below it, no main however named or long); the one source the mark leaves of several documents; else a file
    // of the preferred name, else the longer body as TeX reads it, among the uncited (each file included by another: all)
    const cands =
      root.length > 0 || sources.length >= 2 || (sources.length === 1 && eligible.length > 1)
        ? sources.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
        : (uncited.length ? uncited : classed).sort(
            (a, b) => Number(preferred(b)) - Number(preferred(a)) || bodies[b]!.length - bodies[a]!.length,
          )
    meta.main = cands[0] ?? null
    meta.mainCandidates = withClass.length
    // (a count a 00README gave stands, its main file merely missing from the package)
    meta.toplevels ??= sources.length
  }
  if (!meta.main) return { ...meta, verdict: 'no-main' }

  const main = bodies[meta.main] ?? read(meta.main)
  const all = Object.values(bodies).join('\n')
  meta.documentclass =
    main.match(/\\documentclass\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/)?.[1]?.trim() ??
    (/\\documentstyle/.test(main) ? 'LaTeX 2.09' : null)
  meta.classLocal = meta.documentclass ? files.some((f) => basename(f) === `${meta.documentclass}.cls`) : false
  meta.localCls = files.filter((f) => f.endsWith('.cls')).length
  meta.localSty = files.filter((f) => f.endsWith('.sty')).length
  meta.inputs = (all.match(/\\(?:input|include|subfile)\s*\{/g) ?? []).length
  // the bibliography TeX reads, in the root under the job's name (a main file in a directory: latex/arxiv.tex → arxiv.bbl)
  meta.bbl = files.includes(`${jobName(meta.main)}.bbl`)
  meta.bib = files.some((f) => f.endsWith('.bib'))
  meta.biblatex = /\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\bbiblatex\b/.test(all)
  const exts = files.map((f) => extname(f).toLowerCase())
  meta.eps = exts.filter((e) => e === '.eps' || e === '.ps').length
  // (the graphics pdfTeX reads and DVI's drivers do not: pdftex.def's \Gin@extensions .pdf, .png, .jpg, .jpeg)
  meta.rasterOrPdf = exts.filter((e) => ['.pdf', '.png', '.jpg', '.jpeg'].includes(e)).length
  // (the packages that stop TeX but under XeTeX or LuaTeX: fontspec.sty, unicode-math.sty and polyglossia.sty raise an error
  // on another engine, xeCJK.sty requires XeTeX, luatexja.sty calls LuaTeX's \directlua)
  meta.unicodeEngineOnly =
    /\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\b(fontspec|xeCJK|unicode-math|polyglossia|luatexja)\b/.test(all)
  // (the packages whose output a program run beside TeX makes: minted.sty's and svg.sty's \ShellEscape, shellesc.sty's
  // \ShellEscape itself, pythontex.sty's \jobname.pytxcode its own script reads between passes)
  meta.shellEscape =
    /\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\b(minted|svg|pythontex|shellesc)\b/.test(all) || /\\write18/.test(all)
  meta.tikz = /\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\b(tikz|pgfplots)\b/.test(all)
  if (!meta.compiler) {
    meta.compilerGuessed = true
    meta.compiler = meta.unicodeEngineOnly ? 'xelatex' : meta.eps && !meta.rasterOrPdf ? 'latex' : 'pdflatex'
  }
  return meta
}
