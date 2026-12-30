// guard.mjs's types: what a compile's answer and arXiv's PDF say
import type { PdfLike } from './base.mjs'
import type { Compiled } from '../pipeline/live.mjs'

/** the pages the last pass wrote, as TeX says, else null */
export declare const pagesOfLog: (log: string | null | undefined) => number | null
/** the TeX Live year of the engine's banner, else null */
export declare const texLiveOf: (log: string | null | undefined) => string | null
/** the TeX Live year of the build arXiv's PDF says: the `PTEX.Fullbanner` of the Info dictionary PDF.js resolves, else null */
export declare const texLiveOfPdf: (doc: PdfLike) => Promise<string | null>
export declare const compilerOfPdf: (doc: PdfLike) => Promise<'latex' | 'pdflatex' | 'xelatex' | 'lualatex' | null>
/** whether TeX ran: its banner in the log */
export declare const texRan: (log: string | null | undefined) => boolean
/** the host's limit a compile met, else null */
export declare const limitOf: (c: (Compiled & { limit?: string }) | null | undefined) => string | null
/** a compile's first TeX error, with the line it names */
export declare function firstError(log: string | null | undefined): string | null
