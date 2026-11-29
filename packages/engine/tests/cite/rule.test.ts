// The rule that ties a cited paper to its reference (`@readarxiv/engine/cite` citesOf; link previews' D §6.3): an id pair, one
// to one, else the title standing in exactly one reference that no other record's title claims, and in both a surname of the
// record standing in the reference; a doubt ties nothing. References and records of our own.
import { describe, expect, it } from 'vitest'
import {
  type CiteRecord,
  citesOf,
  idsIn,
  namedNotIn,
  type Reference,
  type S2Record,
  s2IdOf,
  tiesOf,
} from '../../src/cite/index.ts'

let n = 0
const unitOf = (i: number) => i.toString(16).padStart(64, '0')
const ref = (text: string, o: Partial<Reference> = {}): Reference => ({
  unit: unitOf(++n),
  text,
  arxiv: [],
  doi: [],
  ...o,
})
const rec = (
  title: string | null,
  authors: string[],
  o: Partial<S2Record> & { arxiv?: string; doi?: string } = {},
): S2Record => {
  const { arxiv, doi, ...rest } = o
  const externalIds: Record<string, string | number> = { CorpusId: 7 }
  if (arxiv) externalIds.ArXiv = arxiv
  if (doi) externalIds.DOI = doi
  return {
    paperId: `p${++n}`,
    title,
    year: 2020,
    venue: '',
    externalIds,
    abstract: 'An abstract of our own.',
    authors: authors.map((name) => ({ authorId: null, name })),
    ...rest,
  }
}
const tied = (refs: Reference[], records: S2Record[], withheld?: Set<string>) =>
  citesOf(refs, records, withheld ? { withheld } : {}).cites.map((c) => [c.unit, c.title, c.by])

describe('Review Focus 1: a reference naming no id', () => {
  it('a reference naming no id is tied by its title and a surname, never by its title alone', () => {
    const r = ref('A. Alder and B. Birch. Quiet lattices in warm rooms. Journal of Rooms, 2020.')
    expect(tied([r], [rec('Quiet Lattices in Warm Rooms', ['Ann Alder', 'Bo Birch'], { externalIds: null })])).toEqual([
      [r.unit, 'Quiet Lattices in Warm Rooms', 'title'],
    ])
    expect(tied([r], [rec('Quiet Lattices in Warm Rooms', ['Cy Cedar'])])).toEqual([])
  })
  it('a different work of the same title, no author of it in the reference, is not tied', () => {
    const r = ref('S. Larch and V. Thorn. Convex shapes. Oak Press, 2004.')
    const other = rec('Convex Shapes', ['E. Quill', 'R. Hazel'])
    const out = citesOf([r], [other])
    expect(out.cites).toEqual([])
    expect(out.counts.surnameFailed).toBe(1)
  })
})

describe('Review Focus 2: one title, two references; two records, one reference', () => {
  it('a title standing in two references ties neither', () => {
    const a = ref('A. Alder. Hollow flow. In Rooms, 2001.')
    const b = ref('B. Birch. Hollow flow, revisited. In Rooms, 2002.')
    const out = citesOf([a, b], [rec('Hollow Flow', ['Ann Alder', 'Bo Birch'])])
    expect(out.cites).toEqual([])
    expect(out.counts.titleShared).toBe(1)
  })
  it('two records claiming one reference tie neither', () => {
    const r = ref('P. Gardner and M. Wilde. Using quiet halls to model gestures and events. Rooms, 2012.')
    const out = citesOf(
      [r],
      [rec('Gestures', ['Gardner']), rec('Using quiet halls to model gestures and events', ['P. Gardner', 'M. Wilde'])],
    )
    expect(out.cites).toEqual([])
    expect(out.counts.claimedTwice).toBe(1)
  })
  it('a title standing in several references claims none of them', () => {
    // (research [RA]'s measured guard: a claim is a title standing in one reference alone)
    const a = ref('I. Ivy. Folding paper lanterns. Lantern Letters, 2017.')
    const b = ref('X. Xylo. Lanterns of the north. 2005.')
    const out = citesOf([a, b], [rec('Lanterns', ['Ida Ivy', 'Xi Xylo']), rec('Folding Paper Lanterns', ['Ida Ivy'])])
    expect(out.cites.map((c) => [c.unit, c.title])).toEqual([[a.unit, 'Folding Paper Lanterns']])
    expect(out.counts).toMatchObject({ titleShared: 1, claimedTwice: 0 })
  })
  it('a record with no paperId is never tied, and still refuses a reference it claims', () => {
    const r = ref('P. Gardner and M. Wilde. Using quiet halls to model gestures and events. Rooms, 2012.')
    const stub = rec('Gestures', ['Gardner'], { paperId: null, externalIds: null })
    const real = rec('Using quiet halls to model gestures and events', ['P. Gardner', 'M. Wilde'])
    expect(tied([r], [stub])).toEqual([])
    expect(tied([r], [stub, real])).toEqual([])
    expect(tied([r], [real])).toEqual([[r.unit, 'Using quiet halls to model gestures and events', 'title']])
    expect(citesOf([r], [stub, real]).counts.stubs).toBe(1)
  })
})

describe('the id pairs', () => {
  it('an id pair ties where a surname stands, whatever its title', () => {
    const r = ref('A. Alder. Untitled note. arXiv:2001.00001.', { arxiv: ['2001.00001'] })
    expect(tied([r], [rec('A Title the Reference Never Prints', ['Ann Alder'], { arxiv: '2001.00001' })])).toEqual([
      [r.unit, 'A Title the Reference Never Prints', 'id'],
    ])
    const d = ref('A. Alder. Untitled note. doi:10.1000/abc.', { doi: ['10.1000/abc'] })
    expect(tied([d], [rec('Another Title', ['Ann Alder'], { doi: '10.1000/ABC' })])).toEqual([
      [d.unit, 'Another Title', 'id'],
    ])
    // (arXiv's own DOI on the record is its arXiv id)
    const x = ref('A. Alder. Note. arXiv:2001.00002.', { arxiv: ['2001.00002'] })
    expect(tied([x], [rec('Yet Another', ['Ann Alder'], { doi: '10.48550/arXiv.2001.00002' })])).toEqual([
      [x.unit, 'Yet Another', 'id'],
    ])
  })
  it('an id pair failing the surname test goes on to the titles', () => {
    // (a reference that prints one paper's title with another's id: the record of that id goes to the reference that prints
    // its title, and the reference takes the record of its title)
    const misprinted = ref(
      'J. Chan, Y. Low, and Q. Yew. Glassnet: windows make strong frames for room segmentation. arXiv preprint arXiv:2009.00013, 2021.',
      { arxiv: ['2009.00013'] },
    )
    const right = ref(
      'N. Codd and V. Rotem. Lesion maps toward melanoma detection 2018: a challenge of the skin collaboration. 2019.',
    )
    const ofTheId = rec(
      'Lesion Maps Toward Melanoma Detection 2018: A Challenge of the Skin Collaboration',
      ['Nell Codd', 'V. Rotem'],
      {
        arxiv: '2009.00013',
      },
    )
    const ofTheTitle = rec('Glassnet: Windows Make Strong Frames for Room Segmentation', ['Jin Chan', 'Yan Low'], {
      arxiv: '2009.00014',
    })
    const out = citesOf([misprinted, right], [ofTheId, ofTheTitle])
    expect(out.cites.map((c) => [c.unit, c.arxiv, c.by])).toEqual([
      [misprinted.unit, '2009.00014', 'title'],
      [right.unit, '2009.00013', 'title'],
    ])
    expect(out.counts).toMatchObject({ byId: 0, byTitle: 2, surnameFailed: 1 })
  })
  it('an id named by two references ties neither by id', () => {
    const a = ref('A. Alder. Rooms one. arXiv:2004.00012.', { arxiv: ['2004.00012'] })
    const b = ref('A. Alder. Rooms two. arXiv:2004.00012.', { arxiv: ['2004.00012'] })
    expect(citesOf([a, b], [rec('Unprinted', ['Ann Alder'], { arxiv: '2004.00012' })]).counts.byId).toBe(0)
    // (and the title decides where it stands in one)
    expect(tied([a, b], [rec('Rooms two', ['Ann Alder'], { arxiv: '2004.00012' })])).toEqual([
      [b.unit, 'Rooms two', 'title'],
    ])
  })
  it('a reference whose ids name two records ties neither by id', () => {
    const r = ref('A. Alder. Rooms. arXiv:2004.00013, doi:10.1000/r.', { arxiv: ['2004.00013'], doi: ['10.1000/r'] })
    const out = citesOf(
      [r],
      [rec('One', ['Ann Alder'], { arxiv: '2004.00013' }), rec('Two', ['Ann Alder'], { doi: '10.1000/r' })],
    )
    expect(out.cites).toEqual([])
  })
  it('one record twice (its paperId twice) is one record', () => {
    const r = ref('A. Alder. Quiet rooms. arXiv:2004.00014.', { arxiv: ['2004.00014'] })
    const a = rec('Quiet Rooms', ['Ann Alder'], { arxiv: '2004.00014', paperId: 'same' })
    const b = rec('Quiet Rooms', ['Ann Alder'], { doi: '10.1000/q', paperId: 'same' })
    expect(tied([r], [a, b])).toEqual([[r.unit, 'Quiet Rooms', 'id']])
  })
})

describe('the reference’s own words outrank its printed id', () => {
  // (the words: what the title rule ties with every id hidden, over every record and every reference. Where they tie the
  // reference to another record, or the id's record to another reference, and the id's record's title does not stand in the
  // reference, the two pieces of its own evidence disagree, and nothing tells a misprinted id from another version's record or
  // from a name taken for a title: the reference ties nothing, its card is its own text)
  const ofCork = () =>
    ref('A. Aspen, B. Briar and C. Cork. Warm doors in cold rooms. Journal of Rooms 7 (2014) 12. doi:10.1000/cork.7.', {
      doi: ['10.1000/cork.7'],
    })
  const otherWork = () => rec('Cold Halls of the Second Era', ['C. Cork', 'B. Briar'], { doi: '10.1000/cork.7' })
  it('(a) an id whose record is another work sharing a surname, the printed title’s record in the answer: nothing is tied', () => {
    const r = ofCork()
    const own = rec('Warm Doors in Cold Rooms', ['A. Aspen', 'B. Briar', 'C. Cork'], { doi: '10.1000/aspen.6' })
    const out = citesOf([r], [otherWork(), own])
    expect(out.cites).toEqual([])
    expect(out.counts).toMatchObject({ byId: 0, byTitle: 0, contradicted: 1 })
  })
  it.fails('(b) the same with the printed title’s record absent is refused (the residue: no evidence the rule holds refuses it)', () => {
    expect(tied([ofCork()], [otherWork()])).toEqual([])
  })
  it('(c) an id whose record is the same work under an older title, the published title’s record present: nothing is tied', () => {
    // (the cost of the safe side: the same pair of authors' two works, the id of one printed with the title of the other, reads
    // the same to every field the rule holds)
    const r = ref(
      'O. Olive and P. Poplar. Lanterns for long halls: a core approach. arXiv preprint arXiv:2101.00042, 2021.',
      {
        arxiv: ['2101.00042'],
      },
    )
    const older = rec('A Lantern Approach to Hall Lighting', ['Oda Olive', 'P. Poplar'], { arxiv: '2101.00042' })
    const published = rec('Lanterns for Long Halls: A Core Approach', ['Oda Olive', 'P. Poplar'], {
      externalIds: { CorpusId: 9 },
      abstract: null,
    })
    expect(tied([r], [older, published])).toEqual([])
    expect(tied([r], [older])).toEqual([[r.unit, 'A Lantern Approach to Hall Lighting', 'id']])
  })
  it('(d) a reference printing no title, tied by id, a record titled with the collaboration its authors print: nothing is tied', () => {
    const r = ref('R. Reed et al. (Lantern Collaboration), Journal of Halls 31, 2207 (2019).', {
      doi: ['10.1000/halls.31.2207'],
    })
    const own = rec('Search for Dark Lanterns', ['R. Reed', 'S. Sage', 'T. Teasel'], {
      doi: '10.1000/halls.31.2207',
    })
    const named = rec('Lantern Collaboration', ['R. Reed', 'S. Sage', 'T. Teasel'], {
      doi: '10.1000/nucl.2021',
      abstract: null,
    })
    expect(tied([r], [own, named])).toEqual([])
    expect(tied([r], [own])).toEqual([[r.unit, 'Search for Dark Lanterns', 'id']])
  })
  it.fails('(e) the id-less form of (d) is refused (the residue: nothing the rule holds tells a name from a title)', () => {
    const r = ref('R. Reed et al. (Lantern Collaboration), Journal of Halls 32, 7 (2020).')
    const named = rec('Lantern Collaboration', ['R. Reed', 'S. Sage', 'T. Teasel'], {
      externalIds: null,
      abstract: null,
    })
    expect(tied([r], [named])).toEqual([])
  })
  it('an id whose record another reference prints the title of ties nothing; that record goes to its own reference', () => {
    // (the words of the paper's other reference: the misprinted id's record shares a surname with the misprinting reference)
    const misprinted = ref('J. Chan and Y. Low. Glassnet: windows make strong frames. arXiv:2009.00013, 2021.', {
      arxiv: ['2009.00013'],
    })
    const right = ref('N. Codd, V. Rotem and Y. Low. Lesion maps toward melanoma detection. 2019.')
    const ofTheId = rec('Lesion Maps Toward Melanoma Detection', ['Nell Codd', 'V. Rotem', 'Y. Low'], {
      arxiv: '2009.00013',
    })
    const out = citesOf([misprinted, right], [ofTheId])
    expect(out.cites.map((c) => [c.unit, c.by])).toEqual([[right.unit, 'title']])
    expect(out.counts).toMatchObject({ byId: 0, byTitle: 1, contradicted: 1 })
  })
  it('the id tie stands where its record’s title stands in the reference, whatever the words tie it to', () => {
    // (the other side: the id's record's title is the reference's own words too, so they do not contradict the id)
    const f = ref('A. Aspen. Quiet doors for small rooms. doi:10.1000/doors.1.', { doi: ['10.1000/doors.1'] })
    const g = ref('B. Birch. Quiet doors. Rooms, 2003.')
    const ofTheId = rec('Quiet Doors', ['Ann Aspen'], { doi: '10.1000/doors.1' })
    const longer = rec('Quiet Doors for Small Rooms', ['Ann Aspen'])
    const out = citesOf([f, g], [ofTheId, longer])
    expect(out.cites.map((c) => [c.unit, c.title, c.by])).toEqual([[f.unit, 'Quiet Doors', 'id']])
    expect(out.counts.contradicted).toBe(0)
  })
  it('the id tie stands where the words tie nothing, or tie its own record', () => {
    const r = ofCork()
    expect(tied([r], [rec('Unprinted', ['C. Cork'], { doi: '10.1000/cork.7' })])).toEqual([[r.unit, 'Unprinted', 'id']])
    const own = rec('Warm Doors in Cold Rooms', ['A. Aspen'], { doi: '10.1000/cork.7' })
    expect(tied([r], [own])).toEqual([[r.unit, 'Warm Doors in Cold Rooms', 'id']])
  })
})

describe('Review Focus 4: withheld', () => {
  it('an id the withheld list names is never tied', () => {
    const r = ref('A. Alder. Quiet rooms. arXiv:2004.00015.', { arxiv: ['2004.00015'] })
    const a = rec('Quiet Rooms', ['Ann Alder'], { arxiv: '2004.00015' })
    expect(tied([r], [a], new Set([s2IdOf({ arxiv: '2004.00015' })]))).toEqual([])
    expect(tied([r], [a], new Set([a.paperId!]))).toEqual([])
    expect(tied([r], [rec('Quiet Rooms', ['Ann Alder'], { doi: '10.1000/W' })], new Set(['DOI:10.1000/w']))).toEqual([])
    expect(citesOf([r], [a], { withheld: new Set([a.paperId!]) }).counts.withheld).toBe(1)
    expect(tied([r], [a], new Set(['ARXIV:2004.00016']))).toEqual([[r.unit, 'Quiet Rooms', 'id']])
  })
})

describe('Review Focus 5: the work is bounded by an index', () => {
  it('600 references and 600 records tie in under 50,000 title comparisons', () => {
    const word = (i: number) => `w${i.toString(36)}q`
    const refs = Array.from({ length: 600 }, (_, i) =>
      ref(`A. Alder${i} and B. Birch. On the ${word(i)} of quiet rooms and lattices. Journal of Rooms, 2020.`),
    )
    const records = Array.from({ length: 600 }, (_, i) =>
      rec(`On the ${word(i)} of quiet rooms and lattices`, [`Ann Alder${i}`]),
    )
    const out = citesOf(refs, records)
    expect(out.cites).toHaveLength(600)
    expect(out.counts.comparisons).toBeLessThan(50_000)
  })
})

describe('what a tie gives', () => {
  it('a record with no author is not tied', () => {
    const r = ref('Quiet lattices in warm rooms. Rooms, 2020.')
    expect(tied([r], [rec('Quiet Lattices in Warm Rooms', [])])).toEqual([])
    expect(tied([r], [rec('Quiet Lattices in Warm Rooms', [], { authors: undefined })])).toEqual([])
  })
  it('an abstract of 12,001 characters is left out, the tie kept', () => {
    const r = ref('A. Alder. Quiet rooms. arXiv:2004.00017.', { arxiv: ['2004.00017'] })
    const [c] = citesOf(
      [r],
      [rec('Quiet Rooms', ['Ann Alder'], { arxiv: '2004.00017', abstract: 'x'.repeat(12_001) })],
    ).cites
    expect([c!.abstract, c!.from]).toEqual([null, ['s2', 's2', 's2', null]])
    const [d] = citesOf(
      [r],
      [rec('Quiet Rooms', ['Ann Alder'], { arxiv: '2004.00017', abstract: 'x'.repeat(12_000) })],
    ).cites
    expect([d!.abstract?.length, d!.from]).toEqual([12_000, ['s2', 's2', 's2', 's2']])
  })
  it('a record with neither id is tied by title and counted noId', () => {
    const r = ref('A. Alder. Quiet lattices in warm rooms. Rooms, 2020.')
    const out = citesOf([r], [rec('Quiet  Lattices in\nWarm Rooms', ['Ann Alder'], { externalIds: { CorpusId: 3 } })])
    expect(out.cites).toMatchObject([{ title: 'Quiet Lattices in Warm Rooms', arxiv: null, doi: null, by: 'title' }])
    expect(out.counts).toMatchObject({ noId: 1, byTitle: 1, withAbstract: 1 })
  })
  it('the first three surnames as written, and how many in all; the year where it is one', () => {
    const r = ref('M. L. King Jr., F. C. van den Berg, A. Lovelace and others. Quiet lattices in warm rooms. 2020.')
    const [c] = citesOf(
      [r],
      [
        rec(
          'Quiet Lattices in Warm Rooms',
          ['Martin Luther King Jr.', 'F. C. van den Berg', 'Lovelace, Ada', 'Dee Fourth', 'E. Fifth'],
          {
            year: null,
          },
        ),
      ],
    ).cites
    expect([c!.authors, c!.count, c!.year]).toEqual([['King', 'Berg', 'Lovelace'], 5, null])
  })
  it('the same input gives the same output, sorted by unit', () => {
    const a = ref('A. Alder. Rooms of one. 2020.')
    const b = ref('B. Birch. Rooms of two. 2020.')
    const records = [rec('Rooms of two', ['Bo Birch']), rec('Rooms of one', ['Ann Alder'])]
    const x = citesOf([b, a], records)
    expect(x.cites.map((c) => c.unit)).toEqual([a.unit, b.unit])
    expect(citesOf([b, a], records)).toEqual(x)
  })
})

describe('the providers of the records: one decision over all of them', () => {
  // (arXiv's API answers an id with its own entry, read in a record's shape: paperId `ARXIV:<id>`, the id its one external id,
  // its provider `from: 'arxiv'`; a record naming no provider is Semantic Scholar's. One call reads every provider's records:
  // the same work from two providers is one candidate with two sources, and different works claiming one reference tie
  // nothing, so that two providers are never two chances)
  const arxivRec = (id: string, title: string, authors: string[], abstract: string | null): CiteRecord => ({
    ...rec(title, authors, { paperId: `ARXIV:${id}`, externalIds: { ArXiv: id }, venue: null, abstract }),
    from: 'arxiv',
  })
  it('each field of a tie is the provider’s that gave its record', () => {
    const r = ref('A. Alder. Quiet rooms. arXiv:2004.00021.', { arxiv: ['2004.00021'] })
    const a = arxivRec('2004.00021', 'Quiet Rooms', ['Ann Alder'], 'Quiet rooms, of our own: $x^2$ in them.')
    expect(citesOf([r], [a]).cites).toMatchObject([
      { unit: r.unit, by: 'id', arxiv: '2004.00021', from: ['arxiv', 'arxiv', 'arxiv', 'arxiv'] },
    ])
    expect(citesOf([r], [{ ...a, abstract: null }]).cites[0]!.from).toEqual(['arxiv', 'arxiv', 'arxiv', null])
    // (Semantic Scholar's where the record names none: the provider the rule was first written for)
    const { from: _, ...unnamed } = a
    expect(citesOf([r], [unnamed]).cites[0]!.from).toEqual(['s2', 's2', 's2', 's2'])
    expect(citesOf([r], [{ ...a, from: 's2' }]).cites[0]!.from).toEqual(['s2', 's2', 's2', 's2'])
  })
  it('an arXiv record alone is tied by its id under the guard of any id tie', () => {
    // (the surname: an id pair whose record's authors stand nowhere in the reference ties nothing by id)
    const r = ref('A. Alder. Quiet rooms. arXiv:2004.00022.', { arxiv: ['2004.00022'] })
    const other = arxivRec('2004.00022', 'Loud Halls', ['Cy Cedar'], 'Of halls.')
    expect(citesOf([r], [other]).cites).toEqual([])
    expect(citesOf([r], [other]).counts.surnameFailed).toBe(1)
    // (one to one: an id two references name ties neither by id)
    const b = ref('A. Alder. Quiet rooms again. arXiv:2004.00022.', { arxiv: ['2004.00022'] })
    const own = arxivRec('2004.00022', 'An Unprinted Title', ['Ann Alder'], 'Of rooms.')
    expect(citesOf([r], [own]).cites).toMatchObject([{ by: 'id', from: ['arxiv', 'arxiv', 'arxiv', 'arxiv'] }])
    expect(citesOf([r, b], [own]).counts.byId).toBe(0)
    // (withheld: by its id)
    expect(citesOf([r], [own], { withheld: new Set(['ARXIV:2004.00022']) }).cites).toEqual([])
  })

  // (a reference printing a title and another paper's arXiv id, that paper sharing a surname with it; the ids four digits
  // after the point, as arXiv's scheme writes them in 1401)
  const ofCork = () =>
    ref('A. Aspen, B. Briar and C. Cork. Warm doors in cold rooms. Journal of Rooms 7 (2014) 12. arXiv:1401.0007.', {
      arxiv: ['1401.0007'],
    })
  const s2OfTheId = () => rec('Cold Halls of the Second Era', ['C. Cork', 'B. Briar'], { arxiv: '1401.0007' })
  const arxivOfTheId = () => arxivRec('1401.0007', 'Cold Halls of the Second Era', ['Cy Cork', 'Bo Briar'], 'Of halls.')
  it('a reference its words refuse on Semantic Scholar’s records is not tied by arXiv’s record of its printed id', () => {
    // (Semantic Scholar's answer holds the id's record and the printed title's; arXiv's, the id's: a join of two calls tied
    // arXiv's record, another paper's card)
    const r = ofCork()
    const own = rec('Warm Doors in Cold Rooms', ['A. Aspen', 'B. Briar', 'C. Cork'], { doi: '10.1000/aspen.6' })
    const out = citesOf([r], [s2OfTheId(), own, arxivOfTheId()])
    expect(out.cites).toEqual([])
    expect(out.counts).toMatchObject({ byId: 0, byTitle: 0, contradicted: 1, joined: 1 })
    // (whatever order the records come in)
    expect(citesOf([r], [arxivOfTheId(), own, s2OfTheId()]).cites).toEqual([])
  })
  it('the mirror: a reference its words refuse on arXiv’s records is not tied by Semantic Scholar’s record of its id', () => {
    // (arXiv's answer holds the id's record and the printed title's; Semantic Scholar's, the id's: a join of two calls tied
    // Semantic Scholar's record)
    const r = ofCork()
    const own = arxivRec('1401.0008', 'Warm Doors in Cold Rooms', ['Ann Aspen', 'Bo Briar', 'Cy Cork'], 'Of doors.')
    const out = citesOf([r], [s2OfTheId(), arxivOfTheId(), own])
    expect(out.cites).toEqual([])
    expect(out.counts).toMatchObject({ byId: 0, byTitle: 0, contradicted: 1, joined: 1 })
  })
  it('the same work from both providers is one tie: Semantic Scholar’s fields, arXiv’s abstract where it has none', () => {
    const r = ref('O. Olive and P. Poplar. Lanterns for long halls. arXiv:2101.00051.', { arxiv: ['2101.00051'] })
    const s2 = rec('Lanterns for Long Halls', ['Oda Olive', 'P. Poplar'], {
      arxiv: '2101.00051',
      abstract: null,
      year: 2022,
    })
    const ax = arxivRec(
      '2101.00051',
      'Lanterns for long  halls',
      ['O. Olive', 'Pia Poplar', 'Q. Quince'],
      'Of $x$ lanterns.',
    )
    const out = citesOf([r], [s2, ax])
    expect(out.cites).toEqual([
      {
        unit: r.unit,
        title: 'Lanterns for Long Halls',
        authors: ['Olive', 'Poplar'],
        count: 2,
        year: 2022,
        arxiv: '2101.00051',
        doi: null,
        abstract: 'Of $x$ lanterns.',
        from: ['s2', 's2', 's2', 'arxiv'],
        by: 'id',
      },
    ])
    expect(out.counts).toMatchObject({ byId: 1, joined: 1, lent: 1, withAbstract: 1 })
    // (Semantic Scholar's abstract first where both hold one, whatever order the records come in)
    expect(citesOf([r], [ax, { ...s2, abstract: 'Of lanterns, plain.' }]).cites).toMatchObject([
      { abstract: 'Of lanterns, plain.', from: ['s2', 's2', 's2', 's2'] },
    ])
    // (and by its title, both sources' title standing, where the reference names no id)
    const t = ref('O. Olive and P. Poplar. Lanterns for long halls. Rooms, 2022.')
    expect(citesOf([t], [s2, ax]).cites).toMatchObject([
      { unit: t.unit, by: 'title', from: ['s2', 's2', 's2', 'arxiv'] },
    ])
  })
  it('the same work under two titles: arXiv’s abstract is not lent to a title it does not bear', () => {
    const r = ref('O. Olive. Lanterns for long halls: a core approach. arXiv:2101.00052.', { arxiv: ['2101.00052'] })
    const s2 = rec('Lanterns for Long Halls: A Core Approach', ['Oda Olive'], { arxiv: '2101.00052', abstract: null })
    const ax = arxivRec('2101.00052', 'A Lantern Approach to Hall Lighting', ['Oda Olive'], 'Of an older title.')
    expect(citesOf([r], [s2, ax]).cites).toMatchObject([
      { title: 'Lanterns for Long Halls: A Core Approach', abstract: null, from: ['s2', 's2', 's2', null], by: 'id' },
    ])
  })
  it('the same work by its title and a surname where the ids say nothing: one candidate', () => {
    const r = ref('I. Ivy. Folding paper lanterns. arXiv:1701.00053.', { arxiv: ['1701.00053'] })
    const s2 = rec('Folding Paper Lanterns', ['Ida Ivy'], { doi: '10.1000/lantern.53', abstract: null })
    const ax = arxivRec('1701.00053', 'Folding paper lanterns', ['I. Ivy'], 'Of folds.')
    expect(citesOf([r], [s2, ax]).cites).toMatchObject([
      { doi: '10.1000/lantern.53', abstract: 'Of folds.', from: ['s2', 's2', 's2', 'arxiv'] },
    ])
  })
  it('an id shared outranks a title shared: arXiv’s record joins the record of its id', () => {
    // (Semantic Scholar holding two records of one work, its preprint's and its published one's of the same title)
    const r = ref('I. Ivy. Folding paper lanterns. Lantern Letters, 2017. arXiv:1701.00054.', { arxiv: ['1701.00054'] })
    const preprint = rec('Folding Paper Lanterns', ['Ida Ivy'], { arxiv: '1701.00054', abstract: null })
    const published = rec('Folding Paper Lanterns', ['Ida Ivy'], { doi: '10.1000/lantern.54', abstract: null })
    const ax = arxivRec('1701.00054', 'Folding Paper Lanterns', ['Ida Ivy'], 'Of folds.')
    expect(citesOf([r], [preprint, published, ax]).cites).toMatchObject([
      { arxiv: '1701.00054', abstract: 'Of folds.', from: ['s2', 's2', 's2', 'arxiv'], by: 'id' },
    ])
  })
  it('two arXiv ids are two works, whatever their titles: the reference’s own id picks its own', () => {
    const r = ref('A. Alder. Quiet rooms. arXiv:2004.00055.', { arxiv: ['2004.00055'] })
    const s2 = rec('Quiet Rooms', ['Ann Alder'], { arxiv: '2004.00054' })
    const ax = arxivRec('2004.00055', 'Quiet Rooms', ['Ann Alder'], 'Of rooms.')
    expect(citesOf([r], [s2, ax]).cites).toMatchObject([
      { arxiv: '2004.00055', by: 'id', from: ['arxiv', 'arxiv', 'arxiv', 'arxiv'] },
    ])
  })
  it('different works of one title, from two providers, claiming one reference tie nothing', () => {
    const r = ref('S. Larch and V. Thorn. Convex shapes. Oak Press, 2004.')
    const s2 = rec('Convex Shapes', ['S. Larch', 'V. Thorn'], { doi: '10.1000/oak.2004' })
    const ax = arxivRec('2301.00056', 'Convex shapes', ['E. Quill'], 'Of shapes.')
    const out = citesOf([r], [s2, ax])
    expect(out.cites).toEqual([])
    expect(out.counts).toMatchObject({ claimedTwice: 1, joined: 0 })
  })
  it('Semantic Scholar’s reading of a reference it matched to no paper refuses nothing arXiv’s record of that work claims', () => {
    const r = ref('I. Ivy. Folding paper lanterns. Lantern Letters, 2017.')
    const stub = rec('Folding paper lanterns', ['I. Ivy'], { paperId: null, externalIds: null, abstract: null })
    const ax = arxivRec('1701.00057', 'Folding Paper Lanterns', ['Ida Ivy'], 'Of folds.')
    expect(citesOf([r], [stub, ax]).cites).toMatchObject([
      { title: 'Folding Paper Lanterns', by: 'title', from: ['arxiv', 'arxiv', 'arxiv', 'arxiv'] },
    ])
  })
  it('a record the withheld list names keeps every provider’s record of its work out', () => {
    const r = ref('A. Alder. Quiet rooms. arXiv:2004.00058.', { arxiv: ['2004.00058'] })
    const s2 = rec('Quiet Rooms', ['Ann Alder'], { arxiv: '2004.00058' })
    const ax = arxivRec('2004.00058', 'Quiet Rooms', ['Ann Alder'], 'Of rooms.')
    const out = citesOf([r], [s2, ax], { withheld: new Set([s2.paperId!]) })
    expect(out.cites).toEqual([])
    expect(out.counts.withheld).toBe(2)
  })
  it('two records of one provider are never one candidate', () => {
    // (Semantic Scholar's two records carrying one id stay two, as before; arXiv's entry met twice is the entry met before)
    const r = ref('A. Alder. Quiet rooms. arXiv:2004.00059.', { arxiv: ['2004.00059'] })
    const twice = [
      rec('Quiet Rooms', ['Ann Alder'], { arxiv: '2004.00059' }),
      rec('Quiet Rooms', ['Ann Alder'], { arxiv: '2004.00059' }),
    ]
    expect(citesOf([r], twice).cites).toEqual([])
    const ax = arxivRec('2004.00059', 'Quiet Rooms', ['Ann Alder'], 'Of rooms.')
    expect(citesOf([r], [ax, { ...ax }]).cites).toMatchObject([
      { by: 'id', from: ['arxiv', 'arxiv', 'arxiv', 'arxiv'] },
    ])
    // (and arXiv's record of the same work as two of them joins neither: three claimants, nothing tied)
    expect(citesOf([r], [...twice, ax]).cites).toEqual([])
  })
})

describe('what the batch asks', () => {
  it('the ids the references name that no record carries, as the batch takes them', () => {
    const a = ref('A.', { arxiv: ['2001.00001', 'hep-th/9901001'], doi: ['10.1000/a'] })
    const b = ref('B.', { doi: ['10.1000/b', '10.1000/a'] })
    expect(
      namedNotIn([a, b], [rec('x', ['A'], { arxiv: '2001.00001' }), rec('y', ['B'], { doi: '10.1000/B' })]),
    ).toEqual(['ARXIV:hep-th/9901001', 'DOI:10.1000/a'])
    expect(s2IdOf({ doi: '10.1000/a' })).toBe('DOI:10.1000/a')
  })
  it('an old-style id as arXiv writes it (no subject class), and never an id arXiv’s scheme does not define', () => {
    const text = 'A. Alder. Notes. arXiv:math.AG/0601001, arXiv:1501.0001 and arXiv:1401.00007.'
    expect(namedNotIn([ref(text, idsIn([text]))], [])).toEqual(['ARXIV:math/0601001'])
  })
})

describe('an id as arXiv’s scheme defines it', () => {
  const printed = (text: string) => ref(text, idsIn([text]))
  it('a reference printing an old-style id with its subject class pairs by id with the record carrying arXiv’s form', () => {
    const r = printed('E. Ebony. Lecture course on moduli. arXiv:math.AG/0601001.')
    const out = citesOf([r], [rec('Spectral Curves over Pale Fields', ['Eve Ebony'], { arxiv: 'math/0601001' })]).cites
    expect(out).toMatchObject([{ unit: r.unit, by: 'id', arxiv: 'math/0601001' }])
  })
  it('and its mirror: a record carrying the subject class, a reference printing arXiv’s form', () => {
    const r = printed('E. Ebony. Lecture course on moduli. arXiv:math/0601002.')
    const out = citesOf(
      [r],
      [rec('Spectral Curves over Pale Fields', ['Eve Ebony'], { arxiv: 'math.AG/0601002' })],
    ).cites
    expect(out).toMatchObject([{ unit: r.unit, by: 'id', arxiv: 'math/0601002' }])
  })
  it('an id the scheme does not define pairs with nothing: the printed title’s record ties by its title', () => {
    const r = printed('V. Vetch. Hollow drums of the marsh. arXiv:1501.0062.')
    expect(r.arxiv).toEqual([])
    const out = citesOf(
      [r],
      [
        rec('Hollow Drums of the Marsh', ['Vi Vetch'], { doi: '10.1000/drums' }),
        rec('Bone Flutes in Still Water', ['Vi Vetch', 'Wil Wade'], { arxiv: '1501.0062' }),
      ],
    ).cites
    expect(out).toMatchObject([{ unit: r.unit, by: 'title', title: 'Hollow Drums of the Marsh', arxiv: null }])
  })
})

describe('tiesOf: what became of each record', () => {
  it('names each record’s fate', () => {
    const r = ref('A. Alder. Quiet rooms. 2020.')
    const s = ref('B. Birch. Hollow flow. 2021. C. Cedar. Hollow flow. 2022.')
    const { fates } = tiesOf(
      [r, s],
      [rec('Quiet Rooms', ['Ann Alder']), rec('Unprinted', ['X']), rec('Quiet Rooms', ['Z. Other']), rec(null, ['Y'])],
    )
    expect(fates).toEqual(['claimed-twice', 'unclaimed', 'claimed-twice', 'unclaimed'])
  })
})
