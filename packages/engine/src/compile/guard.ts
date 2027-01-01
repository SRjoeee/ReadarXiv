// What a compile's answer and arXiv's PDF say (PDF-READER §19.6): whether TeX ran and came to the document's end, its pages, its
// errors and the lines they name, its TeX Live year, the host's limit it met; the year and the compiler arXiv's PDF was made with.
// An original module (no port statement). It imports the engine's own modules alone, by relative path, and no node: specifier: the
// TeX page's host runs it in a browser.
import { whyText } from '../instrument/format.ts'
import { isMemoryError } from '../memory.ts'
import { lastTexLog } from '../source/latex-front.ts'
import type { PdfLike } from './base.ts'

/** a compile's answer, as it is read here: its error, its log, the limit it met */
export type GuardCompile = { error?: string; log?: string; limit?: string } | null | undefined
/** a line of 79 characters is one TeX broke: the log as it was before */
const unwrapped = (log: string): string => log.replace(/^(.{79})\n/gm, '$1')
/** the pages TeX says the last pass wrote ("Output written on main.pdf (36 pages, …)", the .xdv's under XeTeX), else null */
export const pagesOfLog = (log: string | null | undefined): number | null => {
  const all = [...unwrapped(lastTexLog(log ?? '')).matchAll(/Output written on .*?\((\d+) pages?\b/g)]
  return all.length ? Number(all.at(-1)![1]) : null
}
/** whether the last word TeX has on the output of `job` is that its last pass wrote the PDF (an .xdv or a .dvi is a driver's to draw;
 *  a line that names another PDF is a package's or the paper's text) */
export const wrotePdf = (log: string | null | undefined, job: string): boolean => {
  const said = unwrapped(lastTexLog(log ?? ''))
  return said.lastIndexOf(`\nOutput written on ${job}.pdf (`) > said.lastIndexOf('no output PDF file produced')
}
/** the TeX Live year of a compile, from its engine's banner ("This is pdfTeX, … (TeX Live 2025) …"), else null */
export const texLiveOf = (log: string | null | undefined): string | null =>
  /\(TeX Live (\d{4})\)/.exec(log ?? '')?.[1] ?? null
/**
 * The TeX Live year of the build arXiv's PDF says it was made on, from the `PTEX.Fullbanner` of its Info dictionary
 * ("This is pdfTeX, … (TeX Live 2023) kpathsea …"), else null. The dictionary is the one PDF.js resolves from the trailer's
 * /Info (`info.Custom`, a Map of the keys it has no field for), and no scan of the bytes: a PDF holds other banners, an
 * included PDF's Info dictionary (`/PTEX.InfoDict`) and a superseded object's, and object order does not say which is the
 * document's. No other signal counts (never the Producer, never a version number). A document that cannot say is null; only
 * a memory-class error is thrown (base.ts creationEpochOf).
 */
export const texLiveOfPdf = async (doc: PdfLike): Promise<string | null> => {
  let banner: unknown = null
  try {
    banner = (await doc.getMetadata())?.info?.Custom?.get?.('PTEX.Fullbanner') ?? null
  } catch (e) {
    if (isMemoryError(e)) throw e
    banner = null
  }
  return typeof banner === 'string' ? (/TeX Live (\d{4})/.exec(banner)?.[1] ?? null) : null
}
/**
 * The compiler arXiv's PDF says made it, from the Creator and Producer of its Info dictionary (the one PDF.js resolves): `latex`
 * for a PDF dvips wrote (arXiv's latex route: latex, dvips, Ghostscript), `pdflatex` for pdfTeX's, `xelatex` for XeTeX's driver
 * (xdvipdfmx), `lualatex` for LuaTeX's; null for a document that does not say or says another tool (a PDF library, a converter).
 * It is the ground truth of a package that names no compiler (paper-meta.ts analyze guesses one from the files: a source with no
 * figure was taken for pdflatex though arXiv built it with latex and dvips, 1007.0072v1). Only a memory-class error is thrown
 */
export const compilerOfPdf = async (doc: PdfLike): Promise<'latex' | 'pdflatex' | 'xelatex' | 'lualatex' | null> => {
  let info: Record<string, unknown> | null = null
  try {
    info = (await doc.getMetadata())?.info ?? null
  } catch (e) {
    if (isMemoryError(e)) throw e
    info = null
  }
  const text = (key: string) => (typeof info?.[key] === 'string' ? (info[key] as string) : '')
  const creator = text('Creator'),
    producer = text('Producer')
  if (/\bdvips/i.test(creator)) return 'latex'
  if (/^xdvipdfmx\b|\bXeTeX\b/.test(producer)) return 'xelatex'
  if (/^LuaTeX\b|^LuaHBTeX\b/.test(producer)) return 'lualatex'
  if (/^pdfTeX\b/.test(producer)) return 'pdflatex'
  return null
}
/** whether TeX ran at all: its banner in the log (a host that refused the compiler, a jail that ran nothing, has none) */
export const texRan = (log: string | null | undefined): boolean => /^This is \S*TeX\b/m.test(log ?? '')
/** a why as a refusal holds it (instrument/format.ts whyText): no control character, within WHY_MAX */
export { whyText }
/** the host's limit a compile met, where it says one (the web's `limit`, the TeX page's timeout), else null */
export const limitOf = (c: GuardCompile): string | null =>
  c?.limit ?? (/\b(?:timeout|time limit)\b/i.test(c?.error ?? '') ? 'time' : null)
/** the first TeX error of a compile's last pass, with the line it names, for a refusal's why */
export function firstError(log: string | null | undefined): string | null {
  const lines = lastTexLog(log ?? '').split('\n')
  const k = lines.findIndex((l) => l.startsWith('! '))
  if (k < 0) return null
  const at = lines.slice(k + 1, k + 12).find((l) => /^l\.\d+/.test(l))
  return `${lines[k]}${at ? ` (${at.trim().slice(0, 60)})` : ''}`.slice(0, 160)
}
/** the line TeX names at the start of a text (`l.27 …`, or TeX's own `! Incomplete \\iffalse; all text was ignored after
 *  line 465.`, which a package's message may say too), before its first empty line, with what TeX shows of it */
const lineIn = (text: string) => {
  const own = /^.*(?:\n.+)*/.exec(text)![0],
    at =
      /^l\.(\d+)(?: (?:\.\.\.)?(.*))?$/m.exec(own) ??
      /^! Incomplete \\if\w*; all text was ignored after line (\d+)\./.exec(own)
  return at && { line: Number(at[1]), said: at[2]?.trimEnd() ?? '' }
}
/** the line that ends the message of an error of LaTeX's, a package's or LaTeX3's (latex.ltx \GenericError, expl3-code.tex
 *  \c__msg_help_text_tl) */
const MESSAGE_END = /^(?:Type {2}H <return> {2}for immediate help|For immediate help type H <return>)\.$/m
/** the lines TeX's errors stop at in a log: each error read from its `! ` to the first empty line; only where TeX names none there,
 *  a message with empty lines of its own standing before its words, from the line that ends that message; never past the next `! ` */
export const errorLines = (log: string | null | undefined): { line: number; said: string }[] =>
  lastTexLog(log ?? '')
    .split(/^(?=! )/m)
    .flatMap((e) => (e.startsWith('! ') ? (lineIn(e) ?? lineIn(e.split(MESSAGE_END)[1] ?? '') ?? []) : []))

/** AXT-END in the log where a pass comes to the end of the document: every compile carries it (live.ts), a message alone, which
 *  changes nothing typeset. LaTeX's own \enddocument says it once the last page is out. A class with one of its own (aa.cls) never
 *  comes to that hook: where the body begins with one, it is said at \end{document}, outside every group (standalone reads
 *  another paper inside one) */
export const END_TEX = String.raw`\let\axtkernelend\enddocument\AddToHook{enddocument/afterlastpage}{\message{^^JAXT-END^^J}}\AddToHook{begindocument/end}{\ifx\enddocument\axtkernelend\else\AddToHook{env/document/end}{\ifnum\currentgrouplevel=0 \message{^^JAXT-END^^J}\fi}\fi}
`
/** whether a compile's last pass reached the document's end (END_TEX): a compile that stopped short gives a PDF of what it set,
 *  which the prepare takes for a failure (live.ts ranThrough) */
export const completeLog = (log: string | null | undefined): boolean => /^AXT-END$/m.test(lastTexLog(log))
