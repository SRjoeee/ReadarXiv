// lab/pdf/cites/passmark.mjs: the citation rule's pass-mark run (link previews, phase 2; lab/pdf/cites/README.md). For each paper
// of a list, its bundle's references (the reference units, their members' parts, the head's targets), Semantic Scholar asked as
// our server asks it (`@readarxiv/engine/cite`: a paper's /references, then the batch of the ids no record of it carries), the
// rule's ties, and a report: what the rule tied, the id truth tied again with every id hidden, a sample of title ties for a
// person's read, the file's bytes. Not shipped.
//
// Every answer is kept on disk before it is used, and a kept answer is never asked again; saved /references answers (`--seed`)
// stand for a paper's first page where every record of theirs holds every field asked. Nothing is asked without `--key-file`
// (the cache and the seed alone: a paper whose answers are not all there is listed `missing`). With it, the key is read once
// from the file's first line, held in memory and sent as the `x-api-key` header alone: never printed, never written, never in
// a cache file's name or body (a kept answer is its request's path, its time, its status and its body), never in an error (an
// error names the request's path). One request at a time, each started at least PACE_MS after the one before. A 429 stops the
// run (exit 3: what it has is written, a re-run resumes from the cache); a 401 or 403 stops it at once (exit 4, the key
// refused); a 5xx or no answer in CALL_MS is asked once more RETRY_MS later, then the paper is listed `unanswered` (nothing
// kept) and the run goes on.
//
//   node lab/pdf/cites/passmark.mjs --papers=<file: a paper version a line, a label after it optional> --bundles=<dir: <pv>/ as
//     lab/pdf/prepare-back/run.mjs writes it> --cache=<dir> --out=<dir> [--seed=<dir of saved /references answers, <id>.json>]
//     [--key-file=<path>] [--api=<url>, default Semantic Scholar's] [--known=<file: a JSON list of {paper, title}>]
//     [--refs-only: no batch asked or owed, each paper tied from its /references alone, as our server ties a paper whose
//     batch is owed; the report says so]
// Writes in --out: report.json (what the cache determines: a second run over the same cache gives it byte for byte), run.json
// (this run's requests and times), report.md, sample.md, cites/<pv>.json (each paper's citation file as our server would
// write it; a listed paper this run writes none for has none there, an earlier run's taken out). Exit 0 done, 2 a bad command
// line, 3 stopped at a 429, 4 the key refused.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import {
  CITE_RULE,
  CITE_RULE_DIGEST,
  fold,
  namedNotIn,
  referencesOf,
  recordIdsOf,
  S2_API,
  S2_BATCH_MAX,
  S2_FIELDS,
  S2_REFERENCES_LIMIT,
  S2Batch,
  S2References,
  s2IdOf,
  tiesOf,
  citesOf,
} from '@readarxiv/engine/cite'
import { Head, read } from '@readarxiv/format'
import { CITES_FORMAT, writeCites } from '@readarxiv/format/cites'

/** the least time between two requests' starts, ms: the key's allowance of one request a second (Semantic Scholar's API
 *  documentation, the key's terms) */
export const PACE_MS = 1000
/** a request's bound, its answer and its body, ms */
export const CALL_MS = 30_000
/** the wait before a request that failed by a 5xx or no answer is asked once more, ms */
export const RETRY_MS = 10_000
/** the run's User-Agent: a generic client name (the lead's ruling: the project's own agent is arXiv's alone) */
export const USER_AGENT = 'research-client/0.1'
/** the sample's draw: its seed, and how many title ties a person reads */
export const SAMPLE_SEED = 20261129
export const SAMPLE_SIZE = 100
/** the abstract's head the sample shows, characters */
const SAMPLE_ABSTRACT = 300

const FIELDS = S2_FIELDS.split(',')
const sha = (s) => createHash('sha256').update(s).digest('hex')
const fileOf = (id) => id.replace(/\//g, '_')
const sum = (xs) => xs.reduce((a, b) => a + b, 0)

/** a refusal of the run that stops it: the key refused (4), or the rate (3) */
class Stop extends Error {
  constructor(code, why) {
    super(why)
    this.code = code
  }
}

/** a JSON file, or null where there is none or it is not JSON */
function jsonOf(path) {
  if (!existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

/** one paper's bundle: its head, units, parts and each unit's pages; null where none is there */
export function bundleOf(dir) {
  const h = jsonOf(join(dir, 'head.json'))
  if (!h) return null
  const head = Head.parse(h)
  const units = head.units.flatMap((d) => read('units', readFileSync(join(dir, `${d}.units`)), d).units)
  const parts = new Map()
  const pages = new Map()
  for (const d of head.parts) {
    if (d === null) continue
    const part = read('part', readFileSync(join(dir, `${d}.part`)), d)
    parts.set(part.page, part)
    for (const flow of part.flows)
      for (const m of flow) {
        if (typeof m.text !== 'string') continue
        const l = pages.get(m.text)
        if (l) l.push(part.page)
        else pages.set(m.text, [part.page])
      }
  }
  return { head, units, parts, pages }
}

/** whether a saved /references answer may stand for a paper's first page: an answer (no failure's status), holding at least one
 *  record and every field asked in each (one of none tells nothing of the fields: it is asked again) */
export function seedUsable(body) {
  if (!body || typeof body !== 'object' || (body.status !== undefined && body.status !== 200)) return false
  const p = S2References.safeParse(body)
  if (!p.success || p.data.data.length === 0) return false
  return body.data.every((d) => d.citedPaper && FIELDS.every((f) => f in d.citedPaper))
}

/** the requests of a run: paced, keyed, kept; `deps` its clock and its fetch */
function asker({ api, key, cache, deps, log }) {
  let last = null
  const made = []
  async function call(method, path, body) {
    for (let attempt = 0; ; attempt++) {
      if (last !== null) {
        const wait = last + PACE_MS - deps.now()
        if (wait > 0) await deps.sleep(wait)
      }
      last = deps.now()
      let status = 0
      let text = null
      try {
        const headers = { 'x-api-key': key, 'user-agent': USER_AGENT, accept: 'application/json' }
        if (body !== undefined) headers['content-type'] = 'application/json'
        const res = await deps.fetch(`${api}${path}`, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: deps.timeout(CALL_MS),
        })
        status = res.status
        text = await res.text()
      } catch {
        status = 0
      }
      made.push({ method, path: path.replace(/\?.*$/, ''), status })
      if (status === 429) throw new Stop(3, `${method} ${path}: 429 (the rate)`)
      if (status === 401 || status === 403) throw new Stop(4, `${method} ${path}: ${status} (the key refused)`)
      if (status === 0 || status >= 500) {
        log(`${method} ${path}: ${status === 0 ? `no answer in ${CALL_MS} ms` : status}${attempt === 0 ? `, asked again in ${RETRY_MS} ms` : ''}`)
        if (attempt === 0) {
          await deps.sleep(RETRY_MS)
          continue
        }
        return null
      }
      let json = null
      try {
        json = text === null || text === '' ? null : JSON.parse(text)
      } catch {
        json = null
      }
      return { status, body: json }
    }
  }
  /** a kept answer, or the request's (kept before it is used); null where none is had */
  async function kept(file, method, path, body, check) {
    const at = join(cache, file)
    const k = jsonOf(at)
    if (k) return k
    if (key === null) return { missing: true }
    const a = await call(method, path, body)
    if (a === null) return { unanswered: true }
    if (a.status === 200 && !check(a.body)) return { unanswered: true }
    const entry = { path: path.replace(/\?.*$/, ''), at: deps.now(), status: a.status, body: a.status === 200 ? a.body : null }
    mkdirSync(join(cache, file, '..'), { recursive: true })
    writeFileSync(at, `${JSON.stringify(entry)}\n`)
    return entry
  }
  return { kept, made }
}

/** a paper's answers: its /references (the seed's first page, else kept or asked, a page more for each `next`), then the batch
 *  of the ids no record of it carries; `{ missing }` or `{ unanswered }` where a call is not had */
async function answersOf(id, refs, seed, ask, refsOnly) {
  const records = []
  const from = []
  let at = 0
  let offset = 0
  let refsStatus = 200
  let seeded = false
  for (;;) {
    let page = null
    const s = offset === 0 && seed ? jsonOf(join(seed, `${fileOf(id)}.json`)) : null
    if (s && seedUsable(s)) page = { status: 200, body: s, at: 0, seed: true }
    else {
      const k = await ask.kept(
        `refs/${fileOf(id)}.${offset}.json`,
        'GET',
        `/paper/ARXIV:${id}/references?fields=${S2_FIELDS}&limit=${S2_REFERENCES_LIMIT}&offset=${offset}`,
        undefined,
        (b) => S2References.safeParse(b).success,
      )
      if (k.missing || k.unanswered) return { ...k, call: 'references' }
      page = k
    }
    at = Math.max(at, page.at)
    refsStatus = page.status
    if (page.status !== 200) break
    const p = S2References.parse(page.body)
    for (const d of p.data) {
      records.push(d.citedPaper)
      from.push('refs')
    }
    if (page.seed === true) seeded = true
    if (p.next === undefined || p.next <= offset) break
    offset = p.next
  }
  const named = namedNotIn(refs, records)
  let batchStatus = refsOnly && named.length > 0 ? 'skipped' : null
  for (let i = 0; !refsOnly && i < named.length; i += S2_BATCH_MAX) {
    const ids = named.slice(i, i + S2_BATCH_MAX)
    const k = await ask.kept(`batch/${sha(ids.join('\n')).slice(0, 32)}.json`, 'POST', `/paper/batch?fields=${S2_FIELDS}`, { ids }, (b) => {
      const p = S2Batch.safeParse(b)
      return p.success && p.data.length === ids.length
    })
    if (k.missing || k.unanswered) return { ...k, call: 'batch' }
    at = Math.max(at, k.at)
    batchStatus = k.status
    if (k.status !== 200) continue
    for (const r of S2Batch.parse(k.body)) {
      if (r === null) continue
      records.push(r)
      from.push('batch')
    }
  }
  return { records, from, at, refsStatus, batchStatus, named: named.length, seeded }
}

/** the records once each by paperId (the first kept), with where each came from */
function onceEach(records, from) {
  const seen = new Set()
  const out = []
  const src = []
  records.forEach((r, i) => {
    if (r.paperId !== null && seen.has(r.paperId)) return
    if (r.paperId !== null) seen.add(r.paperId)
    out.push(r)
    src.push(from[i])
  })
  return { records: out, from: src }
}

const keysOfRecord = (r) => {
  const x = recordIdsOf(r)
  return [...(x.arxiv ? [s2IdOf({ arxiv: x.arxiv })] : []), ...(x.doi ? [s2IdOf({ doi: x.doi })] : [])]
}
const keysOfRef = (f) => [...f.arxiv.map((arxiv) => s2IdOf({ arxiv })), ...f.doi.map((doi) => s2IdOf({ doi }))]

/** the id truth: each pair of a reference naming an id and a record carrying it, one to one (a record with a paperId), as
 *  [reference index, record index] */
export function idPairsOf(refs, records) {
  const naming = new Map()
  refs.forEach((f, i) => {
    for (const k of new Set(keysOfRef(f))) naming.set(k, [...(naming.get(k) ?? []), i])
  })
  const carrying = new Map()
  records.forEach((r, i) => {
    for (const k of keysOfRecord(r)) carrying.set(k, [...(carrying.get(k) ?? []), i])
  })
  const pairs = []
  records.forEach((r, i) => {
    if (r.paperId === null) return
    const fs = [...new Set(keysOfRecord(r).flatMap((k) => naming.get(k) ?? []))]
    if (fs.length !== 1) return
    const rs = [...new Set(keysOfRef(refs[fs[0]]).flatMap((k) => carrying.get(k) ?? []))]
    if (rs.length === 1) pairs.push([fs[0], i])
  })
  return pairs
}

/** the id truth tied again with every id hidden from the rule (the references' ids and the records' external ids): each pair
 *  correct, wrong (the reference tied to another record, or the record to another reference) or not tied, by its record's
 *  fate's class */
export function idTruthOf(refs, records) {
  const pairs = idPairsOf(refs, records)
  const hidden = tiesOf(
    refs.map((f) => ({ ...f, arxiv: [], doi: [] })),
    records.map((r) => ({ ...r, externalIds: null })),
  )
  const recOfRef = new Map(hidden.ties.map((t) => [t.ref, t.record]))
  const refOfRec = new Map(hidden.ties.map((t) => [t.record, t.ref]))
  const out = { pairs: pairs.length, correct: 0, wrong: 0, notTied: { noTitle: 0, surname: 0, shared: 0, claimedTwice: 0, other: 0 } }
  const wrong = []
  for (const [f, r] of pairs) {
    const tiedRef = refOfRec.get(r)
    const tiedRec = recOfRef.get(f)
    if (tiedRef === f) out.correct++
    else if (tiedRef !== undefined || tiedRec !== undefined) {
      out.wrong++
      wrong.push({ ref: f, record: r, recordTiedTo: tiedRef ?? null, refTiedTo: tiedRec ?? null })
    } else {
      const fate = hidden.fates[r]
      const k =
        fate === 'unclaimed'
          ? 'noTitle'
          : fate === 'surname'
            ? 'surname'
            : fate === 'shared'
              ? 'shared'
              : fate === 'claimed-twice'
                ? 'claimedTwice'
                : 'other'
      out.notTied[k]++
    }
  }
  return { ...out, wrongs: wrong, pairsList: pairs }
}

/** a seeded draw: mulberry32 */
function draw(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
/** `n` of `pool` drawn by `seed` (Fisher–Yates), in the pool's order */
export function sampleOf(pool, n, seed) {
  const idx = pool.map((_, i) => i)
  const rand = draw(seed)
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[idx[i], idx[j]] = [idx[j], idx[i]]
  }
  return idx
    .slice(0, n)
    .sort((a, b) => a - b)
    .map((i) => pool[i])
}

const recordOut = (r) => ({
  paperId: r.paperId,
  title: r.title,
  authors: (r.authors ?? []).map((a) => a.name),
  year: r.year ?? null,
  ids: recordIdsOf(r),
})

/** one paper through the run */
async function paperOf({ pv, label }, o, ask, deps) {
  const id = pv.replace(/v\d+$/, '')
  const base = { paper: pv, label }
  const b = bundleOf(join(o.bundles, pv))
  if (!b) return { ...base, status: 'no-bundle' }
  const target = (b.head.targets ?? []).some((t) => t[1] === 'reference')
  if (!target) return { ...base, status: 'no-target' }
  const refs = referencesOf(b.units, b.parts, b.pages)
  const a = await answersOf(id, refs, o.seed, ask, o.refsOnly === true)
  if (a.missing) return { ...base, status: 'missing', call: a.call, references: refs.length }
  if (a.unanswered) return { ...base, status: 'unanswered', call: a.call, references: refs.length }
  const { records, from } = onceEach(a.records, a.from)
  const t0 = deps.clock()
  const { cites, counts } = citesOf(refs, records)
  const tieMs = deps.clock() - t0
  const { ties, fates } = tiesOf(refs, records)
  const tiedRef = new Map(ties.map((t) => [t.ref, t.record]))
  const tieOfRef = new Map(ties.map((t) => [t.ref, t]))
  const tieOfRecord = new Map(ties.map((t) => [t.record, t]))
  const truth = idTruthOf(refs, records)
  const inTruth = { refs: new Set(truth.pairsList.map((p) => p[0])), records: new Set(truth.pairsList.map((p) => p[1])) }
  const fillerYield = refs.filter((f, i) => f.arxiv.length > 0 && !(tiedRef.has(i) && records[tiedRef.get(i)].abstract)).length
  const batchYield = ties.filter((t) => from[t.record] === 'batch').length
  const fates_ = {}
  for (const f of fates) fates_[f] = (fates_[f] ?? 0) + 1
  let bytes = null
  let file = null
  if (cites.length > 0) {
    file = writeCites({ format: CITES_FORMAT, paper: pv, asked: { s2: a.at, arxiv: null }, rule: `${CITE_RULE}.00000000`, cites })
    bytes = { raw: file.bytes.length, gzip: gzipSync(file.bytes).length }
  }
  const pool = ties
    .filter((t) => t.by === 'title' && records[t.record].abstract && !inTruth.refs.has(t.ref) && !inTruth.records.has(t.record))
    .map((t) => ({ paper: pv, unit: refs[t.ref].unit, text: refs[t.ref].text, record: records[t.record] }))
    .sort((x, y) => (x.unit < y.unit ? -1 : x.unit > y.unit ? 1 : 0))
  return {
    ...base,
    status: 'done',
    answers: { seed: a.seeded, refs: a.refsStatus, named: a.named, batch: a.batchStatus },
    counts,
    fates: fates_,
    fillerYield,
    batchYield,
    bytes,
    idTruth: { pairs: truth.pairs, correct: truth.correct, wrong: truth.wrong, notTied: truth.notTied },
    wrongs: truth.wrongs.map((w) => ({
      paper: pv,
      unit: refs[w.ref].unit,
      text: refs[w.ref].text,
      ids: { arxiv: refs[w.ref].arxiv, doi: refs[w.ref].doi },
      record: recordOut(records[w.record]),
      recordTiedTo: w.recordTiedTo === null ? null : { unit: refs[w.recordTiedTo].unit, text: refs[w.recordTiedTo].text },
      refTiedTo: w.refTiedTo === null ? null : recordOut(records[w.refTiedTo]),
      // (what the product's rule, the ids visible, made of the reference and of its id's record: the ties a person reads)
      product: {
        reference: tieOfRef.has(w.ref)
          ? { by: tieOfRef.get(w.ref).by, own: tieOfRef.get(w.ref).record === w.record, record: recordOut(records[tieOfRef.get(w.ref).record]) }
          : null,
        record: tieOfRecord.has(w.record)
          ? { by: tieOfRecord.get(w.record).by, unit: refs[tieOfRecord.get(w.record).ref].unit, text: refs[tieOfRecord.get(w.record).ref].text }
          : null,
      },
    })),
    tieMs,
    file,
    pool,
    refs,
    records,
    ties,
    fatesList: fates,
  }
}

const COUNT_KEYS = ['references', 'records', 'stubs', 'withheld', 'byId', 'byTitle', 'surnameFailed', 'contradicted', 'titleShared', 'claimedTwice', 'withAbstract', 'noId', 'comparisons']

/** the totals over a group of papers */
function totalsOf(papers) {
  const done = papers.filter((p) => p.status === 'done')
  const counts = Object.fromEntries(COUNT_KEYS.map((k) => [k, sum(done.map((p) => p.counts[k]))]))
  const bytes = done.filter((p) => p.bytes).map((p) => p.bytes)
  const truth = { pairs: 0, correct: 0, wrong: 0, notTied: { noTitle: 0, surname: 0, shared: 0, claimedTwice: 0, other: 0 } }
  for (const p of done) {
    truth.pairs += p.idTruth.pairs
    truth.correct += p.idTruth.correct
    truth.wrong += p.idTruth.wrong
    for (const k of Object.keys(truth.notTied)) truth.notTied[k] += p.idTruth.notTied[k]
  }
  const by = (s) => papers.filter((p) => p.status === s).length
  return {
    papers: papers.length,
    done: done.length,
    noBundle: by('no-bundle'),
    noTarget: by('no-target'),
    missing: by('missing'),
    unanswered: by('unanswered'),
    withEntries: done.filter((p) => p.counts.records > 0).length,
    counts,
    coverage: counts.references > 0 ? Math.round((counts.withAbstract / counts.references) * 10000) / 10000 : null,
    fillerYield: sum(done.map((p) => p.fillerYield)),
    batchYield: sum(done.map((p) => p.batchYield)),
    bytes: bytes.length
      ? {
          files: bytes.length,
          rawMean: Math.round(sum(bytes.map((x) => x.raw)) / bytes.length),
          rawMax: Math.max(...bytes.map((x) => x.raw)),
          gzipMean: Math.round(sum(bytes.map((x) => x.gzip)) / bytes.length),
          gzipMax: Math.max(...bytes.map((x) => x.gzip)),
        }
      : null,
    idTruth: truth,
  }
}

/** what the rule did with each known case (a JSON list of { paper, title }) whose paper the run holds */
function knownOf(cases, done) {
  const out = []
  for (const c of cases) {
    const p = done.find((x) => x.paper.replace(/v\d+$/, '') === String(c.paper).replace(/v\d+$/, ''))
    if (!p) continue
    const t = fold(c.title ?? '')
    const outcome = []
    p.records.forEach((r, i) => {
      if (fold(r.title ?? '') !== t) return
      const tie = p.ties.find((x) => x.record === i)
      outcome.push({
        record: recordOut(r),
        fate: p.fatesList[i],
        tiedTo: tie ? { unit: p.refs[tie.ref].unit, by: tie.by, text: p.refs[tie.ref].text } : null,
      })
    })
    out.push({ paper: p.paper, title: c.title, outcome })
  }
  return out
}

const pct = (x) => (x === null ? '–' : `${(x * 100).toFixed(1)} %`)
/** what the product's rule made of a wrong of the id truth, in words */
function productOf(w) {
  const r = w.product.reference
  const ref = r ? `the reference tied by ${r.by} to ${r.own ? "its id's record" : `“${r.record.title}”`}` : 'the reference tied to nothing'
  const rec = w.product.record ? `; its id's record tied by ${w.product.record.by} to: ${w.product.record.text}` : ''
  return `${ref}${rec}`
}

function markdownOf(report, run) {
  const L = []
  const t = report.all
  L.push('# The citation rule’s pass mark', '')
  L.push(`Rule ${report.rule} (${report.ruleDigest.slice(0, 12)}); fields \`${report.fields}\`.`, '')
  L.push('| group | papers | done | no target | missing | unanswered | with entries | references | by id | by title | with abstract | coverage | noId | fillerYield | batchYield | id truth pairs | correct | wrong | not tied |')
  L.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
  for (const [g, x] of [['all', t], ...Object.entries(report.groups)]) {
    const nt = sum(Object.values(x.idTruth.notTied))
    L.push(`| ${g} | ${x.papers} | ${x.done} | ${x.noTarget} | ${x.missing} | ${x.unanswered} | ${x.withEntries} | ${x.counts.references} | ${x.counts.byId} | ${x.counts.byTitle} | ${x.counts.withAbstract} | ${pct(x.coverage)} | ${x.counts.noId} | ${x.fillerYield} | ${x.batchYield} | ${x.idTruth.pairs} | ${x.idTruth.correct} | ${x.idTruth.wrong} | ${nt} |`)
  }
  L.push('', `Not tied in the id truth, by class: ${JSON.stringify(t.idTruth.notTied)}.`)
  L.push(`Guards: surname failed ${t.counts.surnameFailed}, contradicted by the reference's own words ${t.counts.contradicted}, title shared ${t.counts.titleShared}, claimed twice ${t.counts.claimedTwice}; stubs ${t.counts.stubs}; comparisons ${t.counts.comparisons}.`)
  if (t.bytes) L.push(`Files: ${t.bytes.files}; raw ${t.bytes.rawMean} B mean, ${t.bytes.rawMax} B max; gzip ${t.bytes.gzipMean} B mean, ${t.bytes.gzipMax} B max.`)
  L.push(`This run: ${run.requests.length} requests (${JSON.stringify(run.byStatus)}), ${run.ms} ms; the ties ${run.tieMs} ms in all, ${run.tieMsMax} ms at most.`, '')
  L.push(`## Every wrong of the id truth (${report.wrong.length})`, '')
  for (const w of report.wrong) {
    L.push(`- ${w.paper} \`${w.unit.slice(0, 12)}\`: ${w.text}`)
    L.push(`  - its id's record: ${w.record.title} · ${w.record.authors.slice(0, 3).join(', ')} · ${w.record.year ?? '–'} · ${JSON.stringify(w.record.ids)}`)
    if (w.recordTiedTo) L.push(`  - that record tied (ids hidden) to: ${w.recordTiedTo.text}`)
    if (w.refTiedTo) L.push(`  - the reference tied (ids hidden) to: ${w.refTiedTo.title} · ${w.refTiedTo.authors.slice(0, 3).join(', ')}`)
    L.push(`  - the product (ids visible): ${productOf(w)}`)
  }
  const listed = report.wrong.filter((w) => w.product.reference !== null)
  L.push('', `## The product's ties where the id's record and the words' record differ (${listed.length} of the ${report.wrong.length} pairs above)`, '')
  L.push("Each is a card the product's files show for a reference whose printed id and printed words name two records: a person reads every one.", '')
  for (const w of listed) {
    const r = w.product.reference
    L.push(`- ${w.paper} \`${w.unit.slice(0, 12)}\`: ${w.text}`)
    L.push(`  - tied by ${r.by}${r.own ? " to its id's record" : ''}: ${r.record.title} · ${r.record.authors.slice(0, 3).join(', ')} · ${r.record.year ?? '–'} · ${JSON.stringify(r.record.ids)}`)
  }
  L.push('', `## Known cases (${report.known.length})`, '')
  for (const k of report.known) {
    L.push(`- ${k.paper} “${k.title}”: ${k.outcome.length === 0 ? 'no record of that title' : k.outcome.map((x) => (x.tiedTo ? `tied by ${x.tiedTo.by} to: ${x.tiedTo.text}` : `not tied (${x.fate})`)).join('; ')}`)
  }
  L.push('', '## Papers', '', '| paper | label | status | references | records | by id | by title | with abstract | truth pairs | wrong | bytes (gzip) |', '|---|---|---|---|---|---|---|---|---|---|---|')
  for (const p of report.papers) {
    const c = p.counts
    L.push(`| ${p.paper} | ${p.label ?? ''} | ${p.status}${p.call ? ` (${p.call})` : ''} | ${c?.references ?? p.references ?? ''} | ${c?.records ?? ''} | ${c?.byId ?? ''} | ${c?.byTitle ?? ''} | ${c?.withAbstract ?? ''} | ${p.idTruth?.pairs ?? ''} | ${p.idTruth?.wrong ?? ''} | ${p.bytes ? `${p.bytes.raw} (${p.bytes.gzip})` : ''} |`)
  }
  return `${L.join('\n')}\n`
}

function sampleMarkdownOf(sample, poolSize) {
  const L = ['# 100 title ties for a person’s read', '']
  L.push(`Drawn by seed ${SAMPLE_SEED} from ${poolSize} title ties with an abstract outside the id truth, sorted by paper and unit. Verdict per row: same work / another version of the same work / different work / cannot tell.`, '')
  sample.forEach((s, i) => {
    const r = s.record
    const names = (r.authors ?? []).map((a) => a.name).filter(Boolean)
    L.push(`## ${i + 1}. ${s.paper} \`${s.unit.slice(0, 12)}\``, '')
    L.push(`- The reference: ${s.text}`)
    L.push(`- The record: ${r.title} · ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` +${names.length - 3}` : ''} · ${r.year ?? '–'}`)
    L.push(`- Its abstract: ${(r.abstract ?? '').slice(0, SAMPLE_ABSTRACT)}${(r.abstract ?? '').length > SAMPLE_ABSTRACT ? '…' : ''}`)
    L.push('- Verdict: ', '')
  })
  return `${L.join('\n')}\n`
}

/** the papers of a list file: a paper version a line, a label after it (one word, optional); `#` begins a comment */
export function papersOf(text) {
  return text
    .split('\n')
    .map((l) => l.replace(/#.*/, '').trim())
    .filter(Boolean)
    .map((l) => {
      const [pv, label] = l.split(/\s+/)
      return { pv, label: label ?? null }
    })
}

/**
 * The run: `o` { papers: [{ pv, label }], bundles, cache, out, seed?, key (null: no request), api, known? (a list),
 * refsOnly? (no batch) };
 * `deps` { fetch, now, sleep, timeout, clock, log }. Returns its exit code
 */
export async function passmark(o, deps) {
  const t0 = deps.clock()
  const ask = asker({ api: o.api ?? S2_API, key: o.key ?? null, cache: o.cache, deps, log: deps.log })
  const papers = []
  let stop = null
  for (const x of o.papers) {
    try {
      const p = await paperOf(x, o, ask, deps)
      papers.push(p)
      deps.log(`${p.paper} ${p.status}${p.status === 'done' ? ` ${p.counts.byId + p.counts.byTitle}/${p.counts.references} tied, ${p.counts.withAbstract} with an abstract` : p.call ? ` (${p.call})` : ''}`)
    } catch (e) {
      if (!(e instanceof Stop)) throw e
      stop = { paper: x.pv, code: e.code, why: e.message }
      deps.log(`stopped at ${x.pv}: ${e.message}${e.code === 3 ? '; a re-run resumes from the cache' : ''}`)
      break
    }
  }
  const done = papers.filter((p) => p.status === 'done')
  const pool = done.flatMap((p) => p.pool)
  const sample = sampleOf(pool, SAMPLE_SIZE, SAMPLE_SEED)
  const groups = {}
  for (const l of [...new Set(papers.map((p) => p.label).filter((l) => l !== null))].sort()) groups[l] = totalsOf(papers.filter((p) => p.label === l))
  const report = {
    format: 'readarxiv/cites-passmark 2',
    rule: CITE_RULE,
    ruleDigest: CITE_RULE_DIGEST,
    fields: S2_FIELDS,
    refsOnly: o.refsOnly === true,
    stopped: stop ? { paper: stop.paper, why: stop.why } : null,
    all: totalsOf(papers),
    groups,
    wrong: done.flatMap((p) => p.wrongs),
    // (of the id truth's wrongs, the references the product's files tie all the same, and those tied to their id's record)
    productDiffers: {
      pairs: sum(done.map((p) => p.wrongs.length)),
      tied: sum(done.map((p) => p.wrongs.filter((w) => w.product.reference !== null).length)),
      tiedToTheIdsRecord: sum(done.map((p) => p.wrongs.filter((w) => w.product.reference?.own === true).length)),
    },
    known: knownOf(o.known ?? [], done),
    sample: { pool: pool.length, drawn: sample.length, seed: SAMPLE_SEED },
    papers: papers.map(({ tieMs, file, pool: _, refs, records, ties, fatesList, wrongs, ...p }) => p),
  }
  const byStatus = {}
  for (const r of ask.made) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1
  const tieMs = done.map((p) => p.tieMs)
  const run = {
    requests: ask.made,
    byStatus,
    ms: Math.round(deps.clock() - t0),
    tieMs: Math.round(sum(tieMs) * 1000) / 1000,
    tieMsMax: tieMs.length ? Math.round(Math.max(...tieMs) * 1000) / 1000 : 0,
    tieMsByPaper: Object.fromEntries(done.map((p) => [p.paper, Math.round(p.tieMs * 1000) / 1000])),
  }
  mkdirSync(join(o.out, 'cites'), { recursive: true })
  writeFileSync(join(o.out, 'report.json'), `${JSON.stringify(report, null, 1)}\n`)
  writeFileSync(join(o.out, 'run.json'), `${JSON.stringify(run, null, 1)}\n`)
  writeFileSync(join(o.out, 'report.md'), markdownOf(report, run))
  writeFileSync(join(o.out, 'sample.md'), sampleMarkdownOf(sample, pool.length))
  // (every listed paper's file is this run's: one it ties nothing for, or cannot answer, keeps no earlier run's)
  for (const p of papers) {
    const at = join(o.out, 'cites', `${fileOf(p.paper)}.json`)
    if (p.file) writeFileSync(at, p.file.bytes)
    else rmSync(at, { force: true })
  }
  return stop ? stop.code : 0
}

/** the run's own dependencies: the platform's fetch, clock and timers */
export const realDeps = () => ({
  fetch: (url, init) => fetch(url, init),
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  timeout: (ms) => AbortSignal.timeout(ms),
  clock: () => performance.now(),
  log: (s) => console.log(s),
})

async function main() {
  const arg = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null
  const need = ['papers', 'bundles', 'cache', 'out'].filter((n) => !arg(n))
  if (need.length) {
    console.error(`passmark: --${need.join(', --')} missing (lab/pdf/cites/README.md)`)
    return 2
  }
  let key = null
  const keyFile = arg('key-file')
  if (keyFile) {
    key = (readFileSync(keyFile, 'utf8').split('\n')[0] ?? '').trim()
    if (!key) {
      console.error('passmark: the key file’s first line is empty')
      return 2
    }
  }
  const known = arg('known') ? JSON.parse(readFileSync(arg('known'), 'utf8')) : []
  return passmark(
    {
      papers: papersOf(readFileSync(arg('papers'), 'utf8')),
      bundles: arg('bundles'),
      cache: arg('cache'),
      out: arg('out'),
      seed: arg('seed'),
      key,
      api: arg('api') ?? S2_API,
      known,
      refsOnly: process.argv.includes('--refs-only'),
    },
    realDeps(),
  )
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await main()
