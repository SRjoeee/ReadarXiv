// The pictures a full pass of the marked original is given in the place of the paper's PNGs: blank ones, of the same width and
// height in pixels and the same density. The PDF a full pass makes (B) is read for where TeX set each glyph, rule and image,
// never for what an image shows: every reading of it is a worker's that decodes no image (compile/pdf-lite.ts), the site stores it
// with the images' data cut out (sparse.ts), and the pictures a reader sees are arXiv's PDF's own. pdfTeX copies a plain PNG's
// data as it stands, but decodes and compresses again, in each full pass, one that is interlaced or holds an alpha, a gamma, a
// colour space or a background colour: a second and more for ten megapixels.
// The file changes and not the macro that includes it: a driver takes a picture's size from its pixels and its density alone, so
// \includegraphics however it is trimmed, clipped, scaled, boxed or turned, \pgfimage and a \pdfximage of the paper's own set what
// they set, under every engine, and each page's stream is the same bytes (tests/pdf-reader/blank-pictures-tex.test.ts). A JPEG,
// which TeX copies as it stands, and a PDF, whose glyphs and paths are read, are the paper's.
import { type Fsys, latin1, latin1Bytes } from '../source/latex-front.ts'

const SIGNATURE = '\x89PNG\r\n\x1a\n'
/** a PNG's signature and its first chunk whole, the width and height taken */
const HEAD = new RegExp(`^${SIGNATURE}[^]{4}IHDR([^]{8})[^]{9}$`)
/** the most bytes of blank rows one picture is made of, 134 million pixels: a header may state more than a host can hold. The
 *  largest of the 3,309 PNGs of 814 papers, 12,186 by 7,116, takes 10,851,900 (measured 2026-12-31) */
const ROWS_MAX = 2 ** 24
/** the most pictures one request is given blank, each of at most 16 KiB (ROWS_MAX as zlib writes it): a host bounds what a
 *  request carries (the site's ASK_OVERRIDES: 5,000 files and 24 MiB beside what a compile gave back), and a source may hold
 *  more files than that. The most in one of those papers: 496 (measured 2026-12-31) */
const PICTURES_MAX = 1000
/** a density's chunk: the length of its nine bytes, and its type; one of another length is none to libpng */
const DENSITY = '\0\0\0\x09pHYs'
/** the polynomial of a chunk's CRC-32, its bits reversed (the PNG specification, Annex D) */
const CRC = 0xedb88320

const u32 = (n: number): string => String.fromCharCode(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255)
const chunk = (type: string, data: string): string => {
  let crc = -1
  for (const c of type + data) {
    crc ^= c.charCodeAt(0)
    for (let bit = 8; bit; bit--) crc = (crc >>> 1) ^ (CRC & -(crc & 1))
  }
  return u32(data.length) + type + data + u32(~crc)
}

/** the blank picture of a PNG's size, one bit a pixel: its width and height, and its density (pHYs) where it states one before its
 *  pixels, as libpng reads it for TeX. Null for what is no PNG, for one of more pixels than ROWS_MAX holds, and for one a blank
 *  picture is no smaller than, so that a request carries no more than the paper's own files. `deflate` is zlib's */
export function blankPng(png: Uint8Array, deflate: (b: Uint8Array) => Uint8Array): Uint8Array | null {
  const [head, size] = HEAD.exec(latin1(png.subarray(0, 33))) ?? []
  if (!head) return null
  const v = new DataView(png.buffer, png.byteOffset, png.length),
    rows = (1 + Math.ceil(v.getUint32(16) / 8)) * v.getUint32(20)
  if (!v.getUint32(16) || !rows || rows > ROWS_MAX) return null
  let density = ''
  for (let at = head.length; !density && at + 12 <= png.length; at += 12 + v.getUint32(at)) {
    const next = latin1(png.subarray(at, at + 21))
    if (next.startsWith('IDAT', 4)) break
    if (next.startsWith(DENSITY)) density = next
  }
  const blank = latin1Bytes(
    SIGNATURE +
      chunk('IHDR', `${size}\x01\0\0\0\0`) +
      density +
      chunk('IDAT', latin1(deflate(new Uint8Array(rows)))) +
      chunk('IEND', ''),
  )
  return blank.length < png.length ? blank : null
}

/** the paper's files that are PNGs, by their bytes as TeX tells them, each with its blank picture: the first PICTURES_MAX */
export function blankPictures(fsys: Fsys, deflate: (b: Uint8Array) => Uint8Array): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>()
  for (const path of fsys.list()) {
    if (out.size === PICTURES_MAX) break
    const blank = blankPng(fsys.read(path) ?? new Uint8Array(), deflate)
    if (blank) out.set(path, blank)
  }
  return out
}
