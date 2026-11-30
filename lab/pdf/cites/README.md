# lab/pdf/cites — the citation rule's pass mark

`passmark.mjs` measures the rule that ties a cited paper's record (Semantic Scholar's) to a reference of the paper
(`@readarxiv/engine/cite` `citesOf`; link previews, phase 2) on the product's own reference text: the bundles the prepare
makes. It asks Semantic Scholar exactly as our server asks it (the engine's fields, ids and limits: a paper's `/references`,
then the batch of the ids no record of it carries), ties with the rule, and reports. Not shipped. Its test is
`tests/lab/cites-passmark.test.ts` (a stand-in of the API on the loopback, a fake key, bundles of its own). It asks arXiv's
API nothing and keeps no answer of arXiv's: the rule reads every provider's records in one call (since `CITE_RULE` 3), and
its reading of two providers' records together is held by its own tests and golden (`packages/engine/tests/cite/`), while
this run measures it on Semantic Scholar's records alone.

Only the maintainer runs it with a key. Without `--key-file` it makes no request at all: it reads the cache and the seed
alone, and a paper whose answers are not all there is listed `missing`.

## The run

1. Bundles of the engine being measured, one directory a paper version, as `lab/pdf/prepare-back/run.mjs` writes them
   (`<out>/bundles/<pv>/head.json` and its objects), from kept compiles through `lab/pdf/prepare-back/corpus.sh`.
2. A list: one paper version a line, a label after it where the report should count a group apart (`seed`, `fresh`); `#`
   begins a comment.
3. The run, first without a key (what the seed and the cache already answer), then with it:

```
node lab/pdf/cites/passmark.mjs --papers=<list> --bundles=<out>/bundles --cache=<cache dir> --out=<report dir> \
  [--seed=<dir of saved /references answers, <id>.json>] [--known=<a JSON list of { paper, title }>] [--key-file=<file>]
```

- **The key**: the first line of `--key-file`, trimmed, held in memory and sent as the `x-api-key` header alone; never
  printed, never written, never in a cache file's name or body, never in an error (an error names the request's path).
- **The pace**: one request at a time, each started at least 1,000 ms after the one before (the key's one request a
  second), with the User-Agent `research-client/0.1`.
- **The cache**: every answer is kept (`refs/<id>.<offset>.json`, `batch/<digest of its ids>.json`: the request's path, its
  time, its status and its body) before it is used, and a kept answer is never asked again. A seed answer stands for a
  paper's first page of `/references` where it is an answer (no failure's status), holds at least one record and every field
  asked in each; any other is asked.
- **The stops**: a 429 stops the run (exit 3): what it has is written, and a re-run resumes from the cache. A 401 or 403
  stops it at once (exit 4: the key refused). A 5xx or no answer in 30 s is asked once more 10 s later; then the paper is
  listed `unanswered`, nothing is kept, and the run goes on.
- **A paper whose head states no reference target** is asked nothing (`no-target`), as our server asks nothing for it.
- **`--refs-only`**: no batch is asked or owed; each paper is tied from its `/references` alone, as our server ties a paper
  whose batch is owed (the report says `refsOnly`). A dry run over the seed with no key, comparable with research that read
  `/references` answers alone.

## What it writes (`--out`)

| File | What it holds |
|---|---|
| `report.json` | What the cache determines, so that a second run with no key over the same cache gives it byte for byte (the self-proof): per paper and in all (and per label), the references, records, records with no paperId, ties by id and by title, with an abstract, with neither id (`noId`), the guards' refusals, the title comparisons, each record's fate, the citation file's bytes raw and gzip; **the id truth** (each pair of a reference naming an arXiv id or a DOI and the one record carrying it, one to one) tied again with every id hidden, counted correct, wrong or not tied by class (no title printed, surname failed, shared title, claimed twice, other), and **every wrong listed whole** both ways (the reference's text and ids, its id's record, where that record went and what the reference took) with what the product's rule, the ids visible, made of the reference and of its id's record (`product`; `productDiffers` counts those the product's files tie all the same, and those tied to their id's record); the id pairs the reference's own words contradict (`contradicted`, each a reference tied to nothing); `fillerYield` (references naming an arXiv id with no tied record carrying an abstract after both calls); `batchYield` (ties made by the batch's records); the known cases (`--known`: what the rule did with each record of that title). |
| `run.json` | This run's requests (path and status, never a header) and its times, the ties' among them. |
| `report.md` | The two, for a reader; and **the product's ties where the id's record and the words' record differ**: every tie the product's files (ids visible) make for a reference of a wrong of the id truth, the record it shows beside the reference's text, for a person's read. |
| `sample.md` | 100 title ties with an abstract outside the id truth, drawn by seed 20261129 from the pool sorted by paper and unit: each with the reference's text, the record's title, authors, year and the abstract's first 300 characters, and a verdict to write for a person's read. |
| `cites/<pv>.json` | Each paper's citation file as our server would write it (`@readarxiv/format/cites`); none for a paper the run reached and tied nothing for or could not answer (an earlier run's file of it taken out). |

The pass mark: at least 100 papers with a reference target and an answer, at least 20 of them fresh; the id
truth with no wrong (a pair a reference's own misprinted id makes is shown both ways and judged by a person); no wrong in a
person's read of `sample.md`; the product's files (ids visible): every tie whose id's record and title's record differ is
listed (`report.md`'s section of them) and read by a person, none wrong; the self-proof.
