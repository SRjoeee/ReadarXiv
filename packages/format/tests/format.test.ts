import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  BOUNDS,
  canonical,
  chunkDigests,
  chunkMatches,
  FORMAT,
  FormatError,
  fromUtf8,
  groupName,
  groupOf,
  Head,
  kindOfWhy,
  OpenAnswer,
  PaperDoc,
  type Part,
  type Piece,
  Row,
  read,
  sha256Hex,
  type Target,
  type Units,
  unitId,
  utf8,
  type Why,
  write,
} from '../src/index.ts'

// Unit ids: the baseline's vectors (the lab's baseline, its dump spec §2). The first eight are units
// of the baseline's dumps whose whole content is a common word (no paper's text), each the same id in every paper of the
// corpus that holds it; the rest synthetic, their ids computed by the baseline's own tools/unit-id.mjs idOf (an independent
// implementation of the rule). The lab runner checks the rule on every unit of the 87 dumps.
const text = (s: string): Piece => ({ t: 'text', s })
const VECTORS: [string, Piece[], string][] = [
  ['heading', [text('Introduction')], '5747e9132790023b3b03bb5878510374cf60702d9b9c5586bfdbc0c933c42667'],
  ['heading', [text('Conclusion')], '06e04ac2186906b71f1da4d1a5e9d3aa26ec0995938b4b468a382ca2d5040ea3'],
  ['heading', [text('Acknowledgments')], '4a36cc73e1cbe905248758007f66f3dff010bbaa4586378dc88550258c2b6243'],
  ['heading', [text('Related Work')], 'fff50c7c776e3f5e7fd25475f0f8954ca59787490927f2a917c1cc141ea0d943'],
  ['inkcontents', [text('Introduction')], 'ef705057ddfd5b86cc7b33cbd627b1d9421c9b779e192555cac7841979606517'],
  ['inkcontents', [text('Conclusion')], 'e15822de746b390a1164f041ba2f919e43d4c97c1253797e1aaf658b1c1feacc'],
  ['inkorphan', [text('Acknowledgments')], '2ea22b5441e24eac7ad1c5f99ee27dfad1429fa719521c9477542b3b7ab19c17'],
  ['inkorphan', [text('Abstract')], '41fb0520558a7e735207e11b902aa7976a0fc7dd78eb3926e43163f6c7e14ff5'],
  [
    'para',
    [
      text('We study '),
      { t: 'el', id: '1', kind: 'math', src: '$x^2$' },
      text(' and '),
      { t: 'span', id: '3', style: 'bold', open: '\\textbf{', close: '}', content: [text('bold')] },
      text('.'),
    ],
    '127c2d03a79457e8990caf5571e663b37e428508eaba5fdfd23d2ab637c3979c',
  ],
  [
    'footnote',
    [text('Équipe — naïve café, Ελληνικά, Кириллица, 😀')],
    '2bca5685b30b8919752cd329c4eb9777f6adcdf0b542bdef2e75349f44d77bb1',
  ],
  [
    'para',
    [text('Before'), { t: 'unit', id: '1', unit: '0'.repeat(64), pre: '\\footnote{', post: '}' }, text(' after')],
    '93cd1bbc3415d3fffb9486d00e8a122cc352d4cfc3969a79817e3537be79d261',
  ],
  ['cell', [], '78e21f64314572cfdfae3d6bbec2017f10e59d6d0364f771d5a1ef5ec057fd5b'],
  // (a group the unit's edge cuts: its close with no open, its open with no close)
  [
    'cell',
    [{ t: 'span', id: '1', style: 'other', close: '}', content: [text('A')] }, text('B')],
    '00bff6d6dd220c135d7546969516f90860523e33900d503585a1a4f5549eb53c',
  ],
  [
    'cell',
    [text('A'), { t: 'span', id: '1', style: 'other', open: '\\shortstack[l]{', content: [text('B')] }],
    '11dc234cfeae5a3485631b0fa33eb5cc35808be6fcad04fe42b9f60cfcbadc9f',
  ],
  [
    'caption',
    [
      {
        t: 'span',
        id: '0',
        style: 'italic',
        open: '\\emph{',
        close: '}',
        content: [
          { t: 'span', id: '1', style: 'sc', open: '\\textsc{', close: '}', content: [text('a "quoted" \\ back')] },
        ],
      },
    ],
    '4cac76d5b8cb6648e7f04c686282f0f68ebba3f3562f9abf6503418f95d7fbda',
  ],
]

describe('unitId', () => {
  it.each(VECTORS)('%s: the baseline’s id', (kind, content, id) => {
    expect(unitId(kind, content)).toBe(id)
  })
  it('reads only what the source says: piece ids, styles, keys and must do not enter', () => {
    const a: Piece[] = [{ t: 'el', id: '1', kind: 'cite', src: '\\cite{a}', keys: ['a'] }]
    const b: Piece[] = [{ t: 'el', id: '9', kind: 'other', src: '\\cite{a}' }]
    expect(unitId('para', a)).toBe(unitId('para', b))
    expect(unitId('para', a)).not.toBe(unitId('para', [{ t: 'el', id: '1', kind: 'cite', src: '\\cite{b}' }]))
    expect(unitId('para', a)).not.toBe(unitId('caption', a))
  })
  it('a display’s own stop is read by the schema and is not in the id (it is part of its source)', () => {
    const d: Piece[] = [{ t: 'el', id: '0', kind: 'display', src: '\\[ x = y. \\]', stop: '.' }]
    const units: Units = { format: 1, units: [{ id: unitId('para', d), kind: 'para', content: d }] }
    expect(read('units', write('units', units).bytes).units[0]?.content[0]).toEqual(d[0])
    expect(unitId('para', d)).toBe(unitId('para', [{ t: 'el', id: '0', kind: 'display', src: '\\[ x = y. \\]' }]))
  })
  it('an element TeX sets after the unit’s text (`after`, the white space before it) is read by the schema and is not in the id', () => {
    const d: Piece[] = [
      { t: 'text', s: 'A. Author. A title. 2022.' },
      { t: 'el', id: '1', kind: 'macro', src: '\\axtbackref', after: ' ' },
    ]
    const units: Units = { format: 1, units: [{ id: unitId('reference', d), kind: 'reference', content: d }] }
    expect(read('units', write('units', units).bytes).units[0]?.content[1]).toEqual(d[1])
    expect(unitId('reference', d)).toBe(
      unitId('reference', [d[0] as Piece, { t: 'el', id: '1', kind: 'macro', src: '\\axtbackref' }]),
    )
  })
  // (lane L2's tests of the walk, rebuild/source c26d4bf7a packages/engine/tests/source/id.test.ts: the flat list the id hashes,
  // hashed by the dump spec's rule through Node's own SHA-256)
  const reference = (kind: string, flat: unknown[]) =>
    createHash('sha256')
      .update(JSON.stringify([kind, flat]), 'utf8')
      .digest('hex')
  it('tags text, elements, spans (with and without their open or close) and nested units in the source order', () => {
    const content: Piece[] = [
      { t: 'text', s: 'A ' },
      { t: 'el', id: 'e0', kind: 'math', src: '$x$' },
      { t: 'span', id: 's1', style: 'bold', open: '\\textbf{', close: '}', content: [{ t: 'text', s: 'b' }] },
      { t: 'span', id: 's2', style: 'group', close: '}', content: [{ t: 'text', s: 'cut' }] },
      { t: 'unit', id: 'u3', unit: 'abc', pre: '\\footnote{', post: '}' },
    ]
    expect(unitId('para', content)).toBe(
      reference('para', [
        ['t', 'A '],
        ['p', '$x$'],
        ['o', '\\textbf{'],
        ['t', 'b'],
        ['c', '}'],
        ['t', 'cut'],
        ['c', '}'],
        ['n', '\\footnote{', 'abc', '}'],
      ]),
    )
  })
  it('names a unit of spans nested 20,000 deep, as the flat list it stands for (the walk is iterative)', () => {
    const n = 20_000
    let inner: Piece[] = [{ t: 'text', s: 'deep' }]
    for (let k = 0; k < n; k++)
      inner = [{ t: 'span', id: `s${k}`, style: 'group', open: '{', close: '}', content: inner }]
    const flat = [...Array(n).fill(['o', '{']), ['t', 'deep'], ...Array(n).fill(['c', '}'])]
    expect(unitId('para', inner)).toBe(reference('para', flat))
  })
})

describe('sha256', () => {
  it('meets FIPS 180-4’s examples and a length across a block edge', () => {
    expect(sha256Hex(utf8(''))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(sha256Hex(utf8('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(sha256Hex(utf8('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'))).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    )
    expect(sha256Hex(new Uint8Array(1_000_000).fill(0x61))).toBe(
      'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0',
    )
  })
})

const ID = unitId('heading', [text('Introduction')])
const style = { role: 'serif', size: 10 } as const
const part = (): Part => ({
  format: 1,
  page: 2,
  paper: { faces: { fonts: [['CMR10', 120]] } },
  flows: [
    [
      {
        ord: 0,
        kind: 'heading',
        text: ID,
        lead: 12,
        style,
        align: 'l',
        lines: [[2, 0, 72, 140.5, 700, 708, 698, 72, 300, 0]],
        room: { below: 4 },
      },
    ],
  ],
})

describe('read and write', () => {
  it('write then read gives the same value, for every kind', () => {
    const units: Units = { format: 1, units: [{ id: ID, kind: 'heading', content: [text('Introduction')], depth: 1 }] }
    const head: Head = {
      format: 1,
      paper: { id: '2501.00001', version: 1, pages: 3 },
      made: 'test',
      original: { bytes: 10, sha256: '0'.repeat(64), chunk: 65536, chunks: chunkDigests(new Uint8Array(10)) },
      addOn: null,
      units: ['1'.repeat(64)],
      parts: [null, '2'.repeat(64), null],
    }
    for (const [kind, value] of [
      ['units', units],
      ['head', head],
      ['part', part()],
      ['row', { id: ID, ok: true, content: [text('Einleitung')], by: 'test' }],
      [
        'rows',
        {
          format: 1,
          rows: [
            { id: ID, ok: true, content: [text('Einleitung')], by: 'test' },
            { id: '3'.repeat(64), ok: false, why: { kind: 'refused' } },
          ],
        },
      ],
    ] as const) {
      const { bytes, digest } = write(kind, value as never)
      expect(read(kind, bytes, digest)).toEqual(value)
    }
  })
  it('a head says a reduced prepare (`reduced`, design-performance Q2) as `true` or not at all', () => {
    const head: Head = {
      format: 1,
      paper: { id: '2501.00001', version: 1, pages: 3 },
      made: 'test',
      original: { bytes: 10, sha256: '0'.repeat(64), chunk: 65536, chunks: chunkDigests(new Uint8Array(10)) },
      addOn: null,
      units: [],
      parts: [null],
      reduced: true,
    }
    const { bytes, digest } = write('head', head)
    expect(read('head', bytes, digest)).toEqual(head)
    const { reduced: _, ...plain } = head
    expect(fromUtf8(write('head', plain).bytes)).not.toContain('reduced')
    expect(() => read('head', utf8(JSON.stringify({ ...head, reduced: false })))).toThrow(FormatError)
  })
  describe('the head states where each destination of the paper lands (`targets`, link previews)', () => {
    const base: Head = {
      format: 1,
      paper: { id: '2501.00001', version: 1, pages: 3 },
      made: 'test',
      original: { bytes: 10, sha256: '0'.repeat(64), chunk: 65536, chunks: chunkDigests(new Uint8Array(10)) },
      addOn: null,
      units: [],
      parts: [null, null, null],
    }
    const targets: Target[] = [
      ['"cite.a"', 'reference', 3, 41, [72, 600.5, 300, 640]],
      ['"section.2"', 'heading', 1, 7, [72, 100, 300, 160], 2, [72, 650, 300, 700]],
    ]
    it('a head with targets reads under FORMAT 1, both forms of a target', () => {
      const head: Head = { ...base, targets }
      const { bytes, digest } = write('head', head)
      expect(read('head', bytes, digest)).toEqual(head)
      expect(FORMAT).toBe(1)
    })
    it('a head reader of before strips targets', () => {
      const { bytes } = write('head', { ...base, targets })
      const before = Head.omit({ targets: true })
      const parsed = before.parse(JSON.parse(fromUtf8(bytes) as string))
      expect('targets' in parsed).toBe(false)
      expect(parsed).toEqual(base)
    })
    it('a target of an unknown kind, a page below 1 or a destination past 2,048 characters is refused', () => {
      const bad = (t: unknown) => () => read('head', utf8(JSON.stringify({ ...base, targets: [t] })))
      expect(bad(['"x"', 'theorem', 1, 0, [0, 0, 1, 1]])).toThrow(FormatError)
      expect(bad(['"x"', 'float', 0, 0, [0, 0, 1, 1]])).toThrow(FormatError)
      expect(bad([`"${'x'.repeat(2047)}"`, 'float', 1, 0, [0, 0, 1, 1]])).toThrow(FormatError)
      expect(bad(['"x"', 'float', 1, -1, [0, 0, 1, 1]])).toThrow(FormatError)
      expect(bad(['"x"', 'heading', 1, 0, [0, 0, 1, 1], 0, [0, 0, 1, 1]])).toThrow(FormatError)
      expect(() =>
        read(
          'head',
          utf8(JSON.stringify({ ...base, targets: [[`"${'x'.repeat(2046)}"`, 'float', 1, 0, [0, 0, 1, 1]]] })),
        ),
      ).not.toThrow()
    })
  })
  it('a member names beside its paragraph points the element each stands after (`parasAfter`, an id or null a point), or not at all', () => {
    const p = part()
    const m = p.flows[0]![0]!
    const named: Part = {
      ...p,
      flows: [
        [
          {
            ...m,
            paras: [
              [3, 1],
              [9, 2],
            ],
            parasAfter: ['1', null],
          },
        ],
      ],
    }
    const { bytes, digest } = write('part', named)
    expect(read('part', bytes, digest)).toEqual(named)
    const plain: Part = { ...p, flows: [[{ ...m, paras: [[3, 1]] }]] }
    expect(read('part', write('part', plain).bytes)).toEqual(plain)
    expect(fromUtf8(write('part', plain).bytes)).not.toContain('parasAfter')
    // (a field of its own: a third member of `paras`' tuples is refused, by this schema and by every one before it)
    expect(() => read('part', utf8(JSON.stringify({ ...p, flows: [[{ ...m, paras: [[3, 1, 1]] }]] })))).toThrow(
      FormatError,
    )
  })
  it('a cell states where TeX stands its lines in its row (`stand`, m or b, §18.92), or not at all; a fifth member of `cell` refused', () => {
    const p = part()
    const m = p.flows[0]![0]!
    for (const stand of ['m', 'b'] as const) {
      const stated: Part = { ...p, flows: [[{ ...m, cell: [3, 0, 1, 0], stand }]] }
      const { bytes, digest } = write('part', stated)
      expect(read('part', bytes, digest)).toEqual(stated)
    }
    const plain: Part = { ...p, flows: [[{ ...m, cell: [3, 0, 1, 0] }]] }
    expect(fromUtf8(write('part', plain).bytes)).not.toContain('stand')
    // (no other class: p's lines stand from its first line, where every cell's are laid; c, l and r are no paragraph's)
    expect(() => read('part', utf8(JSON.stringify({ ...p, flows: [[{ ...m, stand: 'p' }]] })))).toThrow(FormatError)
    // (a field of its own: a fifth member of `cell`'s tuple is refused, by this schema and by every one before it)
    expect(() => read('part', utf8(JSON.stringify({ ...p, flows: [[{ ...m, cell: [3, 0, 1, 0, 3] }]] })))).toThrow(
      FormatError,
    )
  })
  it('writes canonical bytes: keys sorted, -0 as 0, the same for the same value however built', () => {
    expect(canonical({ b: 1, a: [-0, 1.5], c: undefined })).toBe('{"a":[0,1.5],"b":1}')
    const p = part()
    const q = JSON.parse(JSON.stringify(p)) as Part
    q.flows[0]![0]!.room = { below: 4 }
    expect(write('part', p).digest).toBe(write('part', q).digest)
  })
  it('ignores a field it does not know, and does not write it', () => {
    const p = { ...part(), later: { a: 1 } }
    const { bytes } = write('part', p as Part)
    expect(fromUtf8(bytes)).not.toContain('later')
    const raw = utf8(JSON.stringify({ ...part(), later: 1 }))
    expect(read('part', raw)).toEqual(part())
  })
  it('refuses before parsing: a wrong digest, too many bytes, values or levels', () => {
    const { bytes } = write('part', part())
    expect(() => read('part', bytes, '0'.repeat(64))).toThrow(FormatError)
    const big = new Uint8Array(BOUNDS.head.bytes + 1).fill(0x20)
    expect(() => read('head', big)).toThrow(`past ${BOUNDS.head.bytes}`)
    const deep = utf8(`${'['.repeat(40)}${']'.repeat(40)}`)
    expect(() => read('part', deep)).toThrow(/deeper/)
    const many = utf8(`[${Array.from({ length: BOUNDS.head.values + 1 }, () => '1').join(',')}]`)
    expect(() => read('head', many)).toThrow(/values/)
  })
  it('refuses what its schema does not take, and bytes that are not UTF-8', () => {
    const why = (f: () => unknown) => {
      try {
        f()
      } catch (e) {
        return e instanceof FormatError ? e.why : 'other'
      }
      return 'none'
    }
    expect(why(() => read('part', utf8('{"format":2}')))).toBe('schema')
    expect(why(() => read('part', utf8('{"format":')))).toBe('json')
    expect(why(() => read('part', Uint8Array.from([0x7b, 0xff, 0x7d])))).toBe('json')
    expect(() => write('part', { ...part(), page: 0 })).toThrow(FormatError)
  })
})

describe('names', () => {
  it('names a placement’s groups by ord, page and kind, and reads them back', () => {
    expect(groupName(12, 3, 1)).toBe('axt:12.3.t')
    expect(groupName(12, 3, 2)).toBe('axt:12.3.e')
    expect(groupName(12, 3, 4)).toBe('axt:12.3.l')
    expect(groupOf('axt:12.3.l')).toEqual({ ord: 12, page: 3, group: 4 })
    expect(groupOf('axt:u12')).toBeNull()
  })
  it('digests the original by chunks of 64 KiB, the last shorter', () => {
    const b = new Uint8Array(65536 * 2 + 7).map((_, i) => i & 255)
    const c = chunkDigests(b)
    expect(c.length).toBe(3 * 22)
    expect(chunkMatches(c, 1, b.subarray(65536, 131072))).toBe(true)
    expect(chunkMatches(c, 2, b.subarray(131072))).toBe(true)
    expect(chunkMatches(c, 2, b.subarray(131071))).toBe(false)
  })
})

describe('the rows object', () => {
  it('holds each unit’s row once: a unit id twice is refused', () => {
    const row = { id: ID, ok: true as const, content: [{ t: 'text' as const, s: 'x' }], by: 'test' }
    const { bytes } = write('rows', { format: 1, rows: [row] })
    expect(read('rows', bytes).rows).toHaveLength(1)
    expect(() => read('rows', utf8(JSON.stringify({ format: 1, rows: [row, row] })))).toThrow(/a unit id twice/)
  })
  it('a row names the statement it answered (`asked`, a digest) on both arms, or not at all; a reader of before strips it', () => {
    const asked = '5'.repeat(64)
    const answer = { id: ID, ok: true as const, content: [{ t: 'text' as const, s: 'x' }], by: 'test', asked }
    const outcome = { id: '3'.repeat(64), ok: false as const, why: { kind: 'refused' as const }, asked }
    const { bytes, digest } = write('rows', { format: 1, rows: [answer, outcome] })
    expect(read('rows', bytes, digest).rows).toEqual([answer, outcome])
    const { asked: _a, ...plain } = answer
    expect(read('row', write('row', plain).bytes)).toEqual(plain)
    expect(fromUtf8(write('row', plain).bytes)).not.toContain('asked')
    expect(() => read('row', utf8(JSON.stringify({ ...answer, asked: 'x' })))).toThrow(FormatError)
    // (the schema of before is this one without the field: its objects are not strict, so a row that names its statement
    // reads as the same row with nothing named, both arms, the rows object whole)
    const before = z.discriminatedUnion('ok', [
      (Row.options[0] as z.ZodObject).omit({ asked: true }),
      (Row.options[1] as z.ZodObject).omit({ asked: true }),
    ])
    const rowsBefore = z.object({ format: z.literal(1), rows: z.array(before) })
    const { asked: _o, ...plainOutcome } = outcome
    expect(before.parse(answer)).toStrictEqual(plain)
    expect(before.parse(outcome)).toStrictEqual(plainOutcome)
    expect(rowsBefore.parse(JSON.parse(fromUtf8(bytes) as string))).toStrictEqual({
      format: 1,
      rows: [plain, plainOutcome],
    })
  })
})

describe('kindOfWhy: what a reader is told of a row that failed', () => {
  it('reads every Why: a refusal an invalid response; out of reach the network, a rate limit where a wait is named; a translator not set up by its code; an abort as it is', () => {
    const cases: [Why, string][] = [
      [{ kind: 'refused' }, 'invalid-response'],
      [{ kind: 'unavailable' }, 'network'],
      [{ kind: 'unavailable', retryAfterMs: 0 }, 'network'],
      [{ kind: 'unavailable', retryAfterMs: 5000 }, 'rate-limit'],
      [{ kind: 'unconfigured', code: 'no-key' }, 'no-key'],
      [{ kind: 'unconfigured', code: 'needs-gesture' }, 'no-key'],
      [{ kind: 'unconfigured', code: 'key-refused' }, 'auth'],
      [{ kind: 'unconfigured', code: 'no-model' }, 'bad-request'],
      [{ kind: 'unconfigured', code: 'no-language' }, 'bad-request'],
      // (a code of a later version's: the settings are where it is mended, as a missing key's)
      [{ kind: 'unconfigured', code: 'another' }, 'no-key'],
      [{ kind: 'aborted' }, 'aborted'],
    ]
    for (const [why, kind] of cases) expect([why, kindOfWhy(why)]).toEqual([why, kind])
  })
})

describe('the documents our server gives a reader: a word that decides what the reader does is closed, one that refines what it is told is read openly (doc.ts)', () => {
  const doc = (o: Record<string, unknown> = {}, prepare: Record<string, unknown> = {}) => ({
    v: 1,
    pv: '2600_00001v1',
    epoch: 'e2e000',
    rev: 1,
    paper: '2600.00001',
    version: 1,
    prepare: {
      attempt: 1,
      state: 'failed',
      why: 'internal',
      retryAt: 9,
      at: 0,
      build: 'b',
      stage: null,
      units: [],
      html: null,
      ...prepare,
    },
    layer: null,
    targets: {
      xx: {
        attempt: 1,
        state: 'failed',
        why: 'deadline',
        retryAt: null,
        at: 0,
        translator: 't',
        units: null,
        rows: [],
        done: 0,
        total: 0,
        view: 1,
      },
    },
    ...o,
  })
  it('the known words read as they are', () => {
    const d = PaperDoc.parse(doc())
    expect([d.prepare.why, d.prepare.retryAt, d.targets.xx?.why]).toEqual(['internal', 9, 'deadline'])
  })
  it("an unknown why is none, the record's retry time kept: the generic failure", () => {
    const d = PaperDoc.parse(doc({}, { why: 'a-word-of-a-later-server' }))
    expect([d.prepare.state, d.prepare.why, d.prepare.retryAt]).toEqual(['failed', null, 9])
  })
  it('an unknown stage is no stage', () => {
    expect(PaperDoc.parse(doc({}, { state: 'running', why: null, stage: 'a-later-stage' })).prepare.stage).toBeNull()
  })
  it("an unknown refusal's word is none", () => {
    const refused = { why: 'a-later-refusal', retryAt: 5, retryAfterMs: 5, retryAfterS: 1 }
    expect(OpenAnswer.parse({ doc: doc(), follow: null, refused }).refused?.why).toBeNull()
  })
  it('an unknown state, or another `v`, is no document: a change the reader would misread is a new `v`', () => {
    expect(PaperDoc.safeParse(doc({}, { state: 'paused' })).success).toBe(false)
    expect(PaperDoc.safeParse(doc({ v: 2 })).success).toBe(false)
  })
  const ref = (c: string) => ({ path: `p/x/${c}`, sha256: c.repeat(64), bytes: 10 })
  const layer = { catalog: ref('a'), units: [ref('b')], format: 1, build: 'b', stale: false }
  it('a document with layer.cites reads under v 1', () => {
    expect(PaperDoc.parse(doc({ layer: { ...layer, cites: ref('c') } })).layer?.cites).toEqual(ref('c'))
    expect(PaperDoc.parse(doc({ layer })).layer?.cites).toBeUndefined()
  })
  it('a reader of before strips layer.cites', () => {
    // (the document's schema before the field: its layer without `cites`)
    const before = PaperDoc.extend({ layer: PaperDoc.shape.layer.unwrap().omit({ cites: true }).nullable() })
    const d = before.parse(doc({ layer: { ...layer, cites: ref('c') } }))
    expect(d.layer).toEqual(layer)
    expect(d.layer && 'cites' in d.layer).toBe(false)
  })
})
