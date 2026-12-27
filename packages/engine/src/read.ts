// A PDF's ink read once through PDF.js, page by page, by pageInk with the wrap's options (indices, every painted glyph,
// GLYPHS_PAGE and BOXES_PAGE): the pages exactly as the wrap and the ownership read them (`raw`, pageInk's own results,
// for the modules that take them as they are), and the same pages as the back half's Doc (each glyph with the character code
// and font PDF.js read it by). The one place the back half touches PDF.js; PDF.js itself is handed in, as the engine is
// handed its PDF libraries everywhere.
//
// pageInk copies a glyph's Unicode alone, so each glyph of the operator list carries its code and font character through it,
// joined to its Unicode by a separator no Unicode holds (U+FFFF U+FFFE U+FFFF; U+0000 is the
// Unicode of txexs's big parentheses), and the two are split again after it. pageInk reads a glyph's Unicode for one thing
// alone, whether it is blank, which is read again from the Unicode split off (the same test).
//
// With `mapped`, each font's own map is read once (PDF.js's toUnicode, which the document gives
// only opened with fontExtraProperties) and a glyph whose Unicode no character of that map gives, or one no Unicode stands for
// (private use, a replacement character, a control), is `nu`: its text is no reading of its glyph (2307.16209v1's newtx sum
// sign, which PDF.js reads by its code as "Í"). The glyph's state rides through pageInk on the same tag.
//
// Each page's operator list is read in the pieces PDF.js's worker sends it (opstream.ts readOps), each piece by every reader in
// turn (`extra`'s, the glyphs' tags, pageInk's: each reads the list front to back once, its state running on from piece to piece)
// and let go: no page's whole list is held (2610.40394v1 page 23, 510,506 operations, would be 93 MiB held as one list).
import type { Doc, DocGlyph, DocMarks, DocPage, DocTurned } from './doc.ts'
import { PageGlyph } from './glyph.ts'
import { BOXES_PAGE, GLYPHS_PAGE, inkReader, type PageInk } from './ink.ts'
import { type OpsPage, type OpsReader, readOps } from './opstream.ts'
import { isMemoryError } from './memory.ts'
import { CODE_NAME } from './remove.ts'
import { memoryFailure, WARNINGS, watchWarnings } from './warnings.ts'

/** what the back half needs of PDF.js: its getDocument and its operator codes */
export interface PdfJs {
  getDocument(src: Record<string, unknown>): { promise: Promise<PdfDocument>; destroy(): Promise<void> }
  OPS: Record<string, number>
}
export interface PdfDocument {
  numPages: number
  getPage(n: number): Promise<PdfPage>
  getMetadata?(): Promise<{ info?: Record<string, unknown> } | null>
}
interface PdfPage extends OpsPage {
  rotate?: number
  view: number[]
  /** the page's own objects (PDF.js's PDFObjects: its images; `get` with a callback calls it once the object is resolved) */
  objs?: { has(id: string): boolean; get(id: string, callback?: (data: unknown) => void): unknown }
  getAnnotations?(): Promise<unknown[]>
  cleanup(): void
}

const SEP = '￿￾￿'

/** one page as read: its Doc page, pageInk's own result (its Unicode restored), and what `extra` made of its operator list */
export interface ReadPage<X> {
  page: DocPage
  raw: PageInk | null
  extra: X | null
  annotations: unknown[] | null
}

interface ReadOptions<X> {
  /** PDF.js's document options (cMaps, standard fonts, its worker) */
  options?: Record<string, unknown>
  /** pageInk's `turned` (the figures' reading) */
  turned?: boolean
  /** pageInk's `forms`: each box's placed form (the ownership's one ink) */
  forms?: boolean
  /** with `turned`: every painted path's lines kept (pageInk's `shapesAll`): arXiv's page, whose figures its own points do not tell */
  shapesAll?: boolean
  /** a reader of each page's operator list, each piece read by it before pageInk reads it (the wrap's alignment facts) */
  extra?: (OPS: Record<string, number>) => OpsReader<X>
  /** read each page's annotations too (A's links) */
  annotations?: boolean
  /** read each font's own map and mark the glyphs it gives no Unicode of (`nu`; opens the document with fontExtraProperties) */
  mapped?: boolean
  /** false: no figure path's lines (pageInk's `shapes`), which a reader of B's figures never reads (the front half's adapter) */
  shapes?: boolean
  /** with `turned`: each page's image objects read (pageInk's `images`), so that an image painted after a glyph covers it where
   *  every sample of it paints: arXiv's page, the one a reader is shown. Each object the reading asks for is awaited once the
   *  page's list is read (PDF.js's worker resolves an image after its operator; on the box's lite worker a record of no pixels,
   *  compile/pdf-lite.ts) */
  images?: boolean
  /** false: each page's raw glyphs (pageInk's) let go once its Doc page is made, its raw page kept without them (`glyphs` empty):
   *  a reader that reads the Doc's glyphs alone holds one copy of a document's glyphs, never two (the front half's adapter
   *  reading B) */
  rawGlyphs?: boolean
}

/** a character no Unicode stands for: private use, a replacement character, a control */
const NO_UNICODE = /[\p{Co}\p{Cc}\uFFFD]/u
/** a glyph's name that is a number of its producer's own: `s46`, `a33`, `uni00000044` */
const NUMBER_NAME = /^(?:uni|[a-z])\d[\da-f]*$/i
/** a font as PDF.js gives it where the document is read with `fontExtraProperties`: its characters by code (an array, or for
 *  an identity map none), the names its encoding gives its codes, whether it is a composite one, what its descriptor states */
type FontFacts = { toUnicode?: { _map?: unknown } } & {
  [K in 'differences' | 'composite' | 'isSymbolicFont' | 'ascent' | 'bbox']?: unknown
}
/**
 * Whether a glyph's character is no reading of it: not borne out by what its font says of the glyph's own code. It is where no
 * Unicode stands for it, where the font says the code is other characters, where it is a glyph's number read as a character,
 * and where the font says nothing of the code (no entry, and no name but a NUMBER_NAME), PDF.js's character then the code
 * itself: `[μb/sr]` read "[mb/sr]" is a unit a thousand times over. Not where the file's own descriptor of the font flags it
 * not symbolic, its codes then the standard Latin ones (ISO 32000-1 table 123; the 1,109 such glyphs of 5 papers have each the
 * outline of its code's character in the typeface itself) and its name is no CODE_NAME, whose number PDF.js may have read for the
 * character. Nothing else of the glyph (its advance, its face's pitch) is in doubt. Asked of the code, never of the font as a
 * whole: the font of the icon at 167 has a "§" at another code
 */
export function noReadingOf(font: FontFacts | null, code: number, u: string): boolean {
  if (!/\S/.test(u)) return false
  if (NO_UNICODE.test(u)) return true
  const map = font?.toUnicode?._map
  // (a composite font's codes are its glyphs' numbers; a simple font with no map is read by its own encoding)
  if (!font || !Array.isArray(map)) return !!font?.composite
  const own = map[code] as unknown,
    name = Array.isArray(font.differences) ? (font.differences[code] as unknown) : undefined
  // (a descriptor in the file: with none, PDF.js gives a Type 3 font an ascent of NaN and a standard font no box. One flagged
  // neither way, against the standard, passes for one flagged Latin: none of 532 papers')
  const latin = font.isSymbolicFont === false && font.bbox && Number.isFinite(font.ascent)
  // (a producer's name for a glyph it knew no character of, `g36`: PDF.js reads the glyph's number as a character's)
  const number = typeof name === 'string' && CODE_NAME.test(name) ? Number(/\d+$/.exec(name)?.[0]) : null
  if (typeof own !== 'string') return name !== u && !(latin && number === null && NUMBER_NAME.test(String(name)))
  return own.codePointAt(0) === number || u.normalize('NFKC') !== own.normalize('NFKC')
}

/** what PDF.js recovered from while a document was read (warnings.ts): each site heard, how often, and its first reason */
export type Recovered = [site: string, count: number, first: string][]

/** the document's pages, read; `info` its metadata; `recovered`, what PDF.js recovered from inside its worker while it read
 *  them (warnings.ts): a failed allocation among them is thrown, as one PDF.js's API had answered with */
export async function readPdf<X = never>(
  pdfjs: PdfJs,
  bytes: Uint8Array,
  o: ReadOptions<X> = {},
): Promise<{ doc: Doc; pages: ReadPage<X>[]; info: Record<string, unknown> | null; recovered: Recovered }> {
  // (PDF.js's warnings heard while the document is read: its level raised to WARNINGS for it where the reader asked for less,
  // and set back to the reader's once it is let go; a warning passed on only where the reader asked for them)
  const asked = (o.options as { verbosity?: unknown } | undefined)?.verbosity
  const level = typeof asked === 'number' ? asked : null
  const watch = watchWarnings({ forward: level === null || level >= WARNINGS })
  const heard = (): void => {
    if (watch.memory !== null) throw memoryFailure(watch.memory)
  }
  const task = pdfjs.getDocument({
    ...(o.options ?? {}),
    ...(o.mapped ? { fontExtraProperties: true } : {}),
    verbosity: Math.max(level ?? WARNINGS, WARNINGS),
    data: bytes.slice(),
  })
  // (each font, read once a document: by its id in the page's common objects)
  const fonts = new Map<string, FontFacts | null>()
  // (each font's name, and its name with its subset's tag taken off, one string a document: every glyph of a font holds the one,
  // pageInk's `names` and docPageOf's `bases`; read once a glyph, each would hold its own, 72 MiB of 2610.19159v1's two Docs)
  const names = new Map<unknown, string>()
  const bases = new Map<string, string>()
  const pages: ReadPage<X>[] = []
  let info: Record<string, unknown> | null = null
  try {
    const pdf = await task.promise
    // (the document's metadata where PDF.js reads it, else none; a failed allocation is the paper's: memory.ts)
    info = ((await pdf.getMetadata?.().catch(orNone(null))) ?? null)?.info ?? null
    heard()
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p)
      const extra = o.extra ? o.extra(pdfjs.OPS) : null
      const tag = glyphTagger(
        pdfjs.OPS,
        o.mapped
          ? (id) => {
              if (!fonts.has(id)) {
                let font: unknown = null
                try {
                  font = page.commonObjs.get(id)
                } catch {}
                fonts.set(id, font as FontFacts | null)
              }
              return fonts.get(id) ?? null
            }
          : null,
      )
      // (an image's object where PDF.js's canvas finds it: an id that starts `g_` the document's, any other the page's own)
      const own = page.objs
      const objsOf = (id: string) => (id.startsWith('g_') ? page.commonObjs : own)
      const images =
        o.images && own
          ? { has: (id: string) => objsOf(id)?.has(id) ?? false, get: (id: string) => objsOf(id)?.get(id) }
          : null
      const reader = inkReader(pdfjs.OPS, page.commonObjs, {
        rotate: page.rotate ?? 0,
        indices: true,
        forms: o.forms ?? false,
        turned: o.turned ?? false,
        shapesAll: o.shapesAll ?? false,
        shapes: o.shapes ?? true,
        glyphsMax: GLYPHS_PAGE,
        boxesMax: BOXES_PAGE,
        names,
        images,
      })
      // (each piece read by `extra` before its glyphs are tagged, and by pageInk after: the order the whole list was read in)
      await readOps(page, pdfjs.OPS, (fnArray, argsArray) => {
        extra?.read(fnArray, argsArray)
        tag(fnArray, argsArray)
        reader.read(fnArray, argsArray)
      })
      // (a failed allocation PDF.js's worker recovered from while it read the page: its list or a font of it cut short)
      heard()
      // (the image objects the reading's covers read, each once PDF.js has resolved it: its worker sends every image it lists,
      // a record, its pixels or null where it failed, until the page is cleaned up below)
      if (images)
        await Promise.all(
          reader.asks().map(
            (id) =>
              new Promise<unknown>((resolve) => {
                const objs = objsOf(id)
                if (objs) objs.get(id, resolve)
                else resolve(null)
              }),
          ),
        )
      const ink = reader.end()
      // (annotations PDF.js cannot read are none of the page's links; a failed allocation is the paper's, never a page without
      // its links)
      const annotations = o.annotations ? ((await page.getAnnotations?.().catch(orNone([]))) ?? []) : null
      heard()
      const view = [...page.view] as [number, number, number, number]
      const read = docPageOf(ink, view, page.rotate ?? 0, bases)
      if (o.rawGlyphs === false && read.raw) read.raw.glyphs = []
      pages.push({ ...read, extra: extra ? extra.end() : null, annotations })
      page.cleanup()
    }
  } finally {
    // (the document let go: a failure of its teardown loses nothing read, and a failure of the reading stands)
    await task.destroy().catch(() => {})
    watch.close()
    if (level !== null && level < WARNINGS) await levelBack(pdfjs, level)
  }
  heard()
  const recovered: Recovered = [...watch.recovered].map(([site, x]) => [site, x.count, x.first])
  return { doc: { pages: pages.map((p) => p.page) }, pages, info, recovered }
}

/** PDF.js's level set back to the reader's (one for the process: each document's opening sets it, its API's and its worker's),
 *  by an opening of no bytes at that level, which fails and is let go */
async function levelBack(pdfjs: PdfJs, level: number): Promise<void> {
  const task = pdfjs.getDocument({ data: new Uint8Array(0), verbosity: level })
  await task.promise.then(
    () => {},
    () => {},
  )
  await task.destroy().catch(() => {})
}

/** a rejection's stand-in, `none`, for what a reading may lack (a page's links, the document's metadata); a failed allocation
 *  (memory.ts isMemoryError) thrown as it came, the paper's and never the reading's */
const orNone =
  <T>(none: T) =>
  (e: unknown): T => {
    if (isMemoryError(e)) throw e
    return none
  }

/** a tagger of the operator list's pieces, each after the one before: each glyph of its shows given its code and font character,
 *  through its Unicode; with `mapOf` (a font's map by its id), whether its Unicode is no reading of it, the font the shows are in
 *  followed through the graphics state (setFont; save and restore; a form's begin and end), from piece to piece */
function glyphTagger(
  OPS: Record<string, number>,
  fontOf: ((id: string) => FontFacts | null) | null,
): (fnArray: ArrayLike<number>, argsArray: ArrayLike<unknown>) => void {
  const stack: (FontFacts | null)[] = []
  let font: FontFacts | null = null
  return (fnArray, argsArray) => {
    for (let i = 0; i < fnArray.length; i++) {
      const fn = fnArray[i]
      if (fontOf) {
        if (fn === OPS.save || fn === OPS.paintFormXObjectBegin) stack.push(font)
        else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd)
          font = stack.length ? (stack.pop() ?? null) : font
        else if (fn === OPS.setFont) {
          const id = (argsArray[i] as unknown[] | undefined)?.[0]
          font = typeof id === 'string' ? fontOf(id) : null
        }
      }
      if (fn !== OPS.showText && fn !== OPS.showSpacedText) continue
      const arr = (argsArray[i] as unknown[] | undefined)?.[0]
      if (!Array.isArray(arr)) continue
      for (let j = 0; j < arr.length; j++) {
        const g = arr[j] as { unicode?: unknown; originalCharCode?: unknown; fontChar?: unknown } | null
        // (a word shown again as written comes as the one list PDF.js made of it, told already)
        if (g && typeof g === 'object' && typeof g.unicode === 'string' && !g.unicode.includes(SEP)) {
          const nu = fontOf && noReadingOf(font, Number(g.originalCharCode), g.unicode) ? '1' : ''
          arr[j] = {
            ...g,
            unicode: `${g.unicode}${SEP}${g.originalCharCode ?? ''}${SEP}${g.fontChar ?? ''}${SEP}${nu}`,
          }
        }
      }
    }
  }
}

const split = (u: string): [string, number, boolean] => {
  const [text = '', code, , nu] = u.split(SEP)
  return [text, code ? Number(code) : -1, nu === '1']
}

/** pageInk's result with each glyph's Unicode restored (and its blank flag read again from it), and the Doc page of it */
function docPageOf(
  ink: PageInk,
  view: [number, number, number, number],
  rotate: number,
  bases: Map<string, string> = new Map(),
): { page: DocPage; raw: PageInk | null } {
  /** a font's name with its subset's tag taken off, one string a font (the reader's table) */
  const baseOf = (font: string): string => {
    let b = bases.get(font)
    if (b === undefined) {
      b = font.replace(/^[A-Z]{6}\+/, '')
      bases.set(font, b)
    }
    return b
  }
  const unread = ink.rotated
    ? 'rotated'
    : ink.capped
      ? 'capped'
      : ink.timedOut
        ? 'timedOut'
        : ink.degraded
          ? 'degraded'
          : null
  // (each glyph's coordinates in the page's one array, glyph.ts PageGlyph: a field of its own each was a heap number of 16 bytes)
  const c = new Float64Array(unread ? 0 : 8 * ink.glyphs.length)
  const glyphs: DocGlyph[] = []
  for (const g of ink.glyphs) {
    const [u, code, nu] = split(g.u)
    g.u = u
    if (nu) g.nu = true
    if (!/\S/.test(u)) g.blank = true
    else delete g.blank
    if (unread) continue
    const font = String(g.font)
    const o = 8 * glyphs.length
    c[o] = g.x0
    c[o + 1] = g.x1
    c[o + 2] = g.y
    c[o + 3] = g.top
    c[o + 4] = g.bottom
    c[o + 5] = g.size
    c[o + 6] = g.ix0
    c[o + 7] = g.ix1
    glyphs.push(
      new PageGlyph(c, o, {
        u,
        code,
        font,
        base: baseOf(font),
        n: g.n ?? -1,
        k: g.k ?? -1,
        form: !!g.form,
        blank: !!g.blank,
        fill: g.fill ?? -1,
        fid: (g as { fid?: number }).fid,
        pid: (g as { pid?: number }).pid,
        clipped: g.clipped,
        unseen: g.unseen,
        ...(nu ? { nu: true as const } : {}),
        ...((g as { along?: number }).along !== undefined ? { along: (g as { along?: number }).along } : {}),
      }),
    )
  }
  const turned: DocTurned[] = []
  for (const t of ink.turned ?? []) {
    const [u, code, nu] = split(t.u)
    t.u = u
    if (nu) t.nu = true
    if (!/\S/.test(u)) t.blank = true
    else delete t.blank
    const font = String(t.font)
    turned.push({
      u,
      code,
      base: baseOf(font),
      n: t.n,
      k: t.k,
      at: t.at,
      box: t.box,
      ox: t.ox,
      oy: t.oy,
      ex: t.ex,
      ey: t.ey,
      ux: t.ux,
      uy: t.uy,
      size: t.size,
      ascent: t.ascent,
      descent: t.descent,
      form: !!t.form,
      fill: t.fill ?? -1,
      up: t.up,
      down: t.down,
      ...(nu ? { nu: true as const } : {}),
    })
  }
  const page: DocPage = {
    glyphs: unread ? [] : glyphs,
    boxes: unread ? [] : Array.from(ink.boxes),
    kinds: unread ? [] : Array.from(ink.paths ?? []),
    boxAt: unread ? [] : Array.from(ink.boxAt),
    turned: unread ? [] : turned,
    ...(ink.offLevel?.size && !unread ? { offLevel: ink.offLevel } : {}),
    points: unread
      ? []
      : ink.points.map((x) => ({
          name: /[A-Z]/.test(x.name) ? x.name.toLowerCase() : x.name,
          glyph: x.glyph,
          box: x.box,
        })),
    ...(unread ? {} : marksOf(ink)),
    view,
    rotate,
    unread,
  }
  return { page, raw: unread ? null : ink }
}

/** the page's points pageInk keeps apart (DocMarks), where it has any: none on a page no marked compile set (arXiv's) */
function marksOf(ink: PageInk): { marks?: DocMarks } {
  const lower = (x: { name: string; glyph: number; box: number }) => ({
    name: /[A-Z]/.test(x.name) ? x.name.toLowerCase() : x.name,
    glyph: x.glyph,
    box: x.box,
  })
  const paras = (ink.paras ?? []).map(lower)
  const paraEnds = (ink.paraEnds ?? []).map((x) => ({ ...lower(x), point: x.point, para: x.para }))
  const regions = (ink.regions ?? []).map((r) => ({ kind: r.kind, from: r.from, to: r.to }))
  const pictures = (ink.pictures ?? []).map(lower)
  const fronts = (ink.fronts ?? []).map(lower)
  const breaks = (ink.breaks ?? []).map(lower)
  if (!paras.length && !paraEnds.length && !regions.length && !pictures.length && !fronts.length && !breaks.length)
    return {}
  return {
    marks: {
      paras,
      paraEnds,
      regions,
      pictures,
      ...(fronts.length ? { fronts } : {}),
      ...(breaks.length ? { breaks } : {}),
    },
  }
}
