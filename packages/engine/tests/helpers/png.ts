import { deflateSync } from 'node:zlib'

/** the CRC-32 of a PNG's chunk */
const crc = (b: Uint8Array): number => {
  let c = -1
  for (const x of b) {
    c ^= x
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return ~c >>> 0
}
const chunk = (type: string, data: Uint8Array): Uint8Array => {
  const out = new Uint8Array(12 + data.length),
    v = new DataView(out.buffer)
  v.setUint32(0, data.length)
  out.set(new TextEncoder().encode(type), 4)
  out.set(data, 8)
  v.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)))
  return out
}
const u32 = (...n: number[]) => new Uint8Array(new Uint32Array(n).buffer).map((_, i, b) => b[(i & ~3) + 3 - (i & 3)]!)
const SIGNATURE = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

/** a PNG of colour `type` (0 grey, 2 RGB, 3 a palette's, 4 grey and 6 RGB with an alpha), with a pattern no two rows of which are
 *  alike, `density` its pixels a metre (`late`: stated after its pixels), `pixels` in the place of its own */
export function png(o: {
  width: number
  height: number
  type: number
  depth?: number
  density?: [number, number]
  late?: boolean
  pixels?: Uint8Array
}): Uint8Array {
  const { width, height, type, depth = 8, density, late = false } = o
  const row = Math.ceil((width * CHANNELS[type]! * depth) / 8)
  const raw = o.pixels ?? new Uint8Array((row + 1) * height).map((_, i) => (i % (row + 1) ? (i * i * 7) >> 3 : 0))
  const phys = density ? [chunk('pHYs', Uint8Array.of(...u32(...density), 1))] : []
  const parts = [
    SIGNATURE,
    chunk('IHDR', Uint8Array.of(...u32(width, height), depth, type, 0, 0, 0)),
    ...(type === 3
      ? [
          chunk(
            'PLTE',
            new Uint8Array(768).map((_, i) => i),
          ),
        ]
      : []),
    ...(late ? [] : phys),
    chunk('IDAT', new Uint8Array(deflateSync(raw))),
    ...(late ? phys : []),
    chunk('IEND', new Uint8Array()),
  ]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/** a PNG's chunks, each one's CRC held to its bytes */
export function chunksOf(b: Uint8Array): { type: string; data: Uint8Array }[] {
  if (SIGNATURE.some((x, i) => b[i] !== x)) throw new Error('no PNG')
  const v = new DataView(b.buffer, b.byteOffset, b.length),
    out: { type: string; data: Uint8Array }[] = []
  for (let at = 8; at < b.length; at += 12 + v.getUint32(at)) {
    const n = v.getUint32(at),
      type = new TextDecoder().decode(b.subarray(at + 4, at + 8))
    if (v.getUint32(at + 8 + n) !== crc(b.subarray(at + 4, at + 8 + n))) throw new Error(`the CRC of ${type}`)
    out.push({ type, data: b.slice(at + 8, at + 8 + n) })
  }
  return out
}
