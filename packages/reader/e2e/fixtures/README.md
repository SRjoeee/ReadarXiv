# The reader's fixtures

Papers of our own, **CC0 1.0** ([CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/)): no text of any
arXiv paper or other work is in them. Each was written by `lab/pdf/reader-fixtures/make.mjs` with pdf-lib in the standard
fonts and taken through lane L1's back half (`prepareBack`) with an instrument the maker states, so that each holds the
stand-in of arXiv's PDF (`arxiv.pdf`), the bundle the prepare makes of it (`bundle/`: head, units, parts, add-on, by digest),
a translation (`de.rows.json`, the translate package's Result shape, by unit id) and that translation laid
(`de.reader.json`, in the baseline's reader-dump format), which the harness's converter (`../page/convert.ts`) makes into the
`Page`s the reader paints. `make.mjs --check` makes them again and exits 1 where the bytes differ.

| Fixture | What it holds |
|---|---|
| `s1-columns` | two pages, a letter page in two columns and a landscape page; headings with labels, a footnote, a caption, elements that move (a formula in Times-Italic), run-in heads sharing a line with their paragraph; links as hyperref sets them: a URI link over an `\href` group's word, a link inside the paper over the number a `\ref` sets, a URI link round a figure's frame that no unit owns |
| `s2-splits` | one page whose every paragraph shares its first show with a run-in head (a TJ cut by a unit's edge), with kerns of many decimals: the split residue's case (lane L1's finding 2) |
| `s3-turned` | two pages turned by `/Rotate` (90, then 270), their content set upright in their own space: a heading with a label, paragraphs with an element and a run-in head, a caption, a URI link over an `\href` group's word; the bundle made over A read with the turn not seen (lane L1's reading lays over no turned page; the maker states it): the maintainer's B-408, a laid page drawn turned with its page |
| `s4-author` | one page whose author block's note its source ties to it, ICML's shape: a place an author command's argument stores (a unit of the block, held, set nowhere of its own) and the footnote the class sets of it at the page's foot, naming the author too, no unit's: locate makes it an ink unit of the names (`inknames`, the stored rule) and the bundle its variant with the author's name an element (PDF-READER §18.71, §19.15) |
| `s5-links` | six pages whose links inside the paper name destinations of the catalog's /Dests (hyperref's names), each a kind the link previews cover: a `\cite` of three numbers (one element, an annotation over each number) and another of one, a `\ref` to a figure and to a table (each float bracketed as the marked compile brackets it, `fs<n>`..`fe<n>`, its caption naming its type), to a section whose heading stands near the page's foot (TeX's frame and body brackets stated: its window runs on to the next page), to a display's number, a footnote's mark; one to a theorem (no kind covered: its jump alone) and one out of the paper; a bibliography of four entries, on the last page, one of them cited there; entry [4] holding a `\url` linked, a DOI an `\href` links and an address printed with no link (a citation's card's own links). Links to each kind stand on their target's page, on the page next to it and several pages from it (pages 1, 2, 5 and 6: a target in view, near, and far, parked off the view or never drawn; the harness's show-disturb-show table). Its head states ten targets (four references, three floats, a heading that runs on, a display, a note). And its citation file, `cites.json` (PDF-READER §20.8): records of our own in Semantic Scholar's answer's shape (in `make.mjs`), tied to the bibliography's units by the engine's rule itself and written as our server writes it, so that the rule's output is what the cards show: [1] with an arXiv id and an abstract of some 25 lines, [2] a DOI alone and no abstract, [3] neither id, a title long enough to be cut and an abstract holding an arXiv author's TeX and an address no line can hold, [4] untied; the harness names it in the document only for its `cites:` checks |
| `s5-bare` | one page of links over bare words of its units' text, no group and no element under them (a PDF's annotation no command of the source writes: arXiv's over an identifier, a class's ORCID link over an author's name), the translation keeping some words as written: an author's name, an identifier found once, one standing twice in its paragraph (its link over the first), a word the translation writes backwards (found nowhere), a paragraph of two identifiers each with its own link (PDF-READER §11.9) |
| `s6-seams` | four pages whose three section windows run on, each way TeX breaks one (TeX's frame of each page stated, its foot the last line's baseline, its column bodies bracketed): section 2's paragraph ends on page 1's foot and page 2 opens with a table TeX set at its top (outside the column's body) and a new paragraph with a run-in head under it; section 3's paragraph goes on from page 2's foot to page 3; section 4's from the foot of page 4's left column to its right column. Each linked from page 1 (a preview's seam, PDF-READER §20.7). A paragraph broken over a page or a column is laid on in its lines there |

| `s7-long` | twenty-four letter pages of one column, each a heading and two paragraphs: a scroll long enough that a zoom's gesture meets the middle of its range, far from its ends (the pinch's rows, PDF-READER §6.8). Its pages repeat one layout the other papers hold: the harness walks it for the gestures alone (run.mjs `GESTURES_ONLY`) |

Licensed corpus papers are never copied here: the harness reads them in place from lab-data (`AXT_LAB_FIXTURES=<id>,…`), each
laid with a bundle and the rows that belong to it: a corpus run's bundles and that run's rows of them (`AXT_L1_BUNDLES` and
`AXT_LAB_ROWS`, never one without the other: the release check's `harness-lab` gives its prepare's bundles and its reader
gate's rows), else, the harness run by hand with neither, lane L1's bundles and the baseline's dumps of today's reader over
them. A run's rows that hold no file of a paper ("no rows of this run for <id>: expected <file>"), or that leave a unit of its
bundle without a row or name units it does not hold ("rows do not belong to these bundles"), stop the harness before any
check: a paper is never laid from another run's data in their place.

`AXT_GROUP_PAGES=<id>:<page>,…` names the corpus pages the harness turns each group off on in the reader's canvas (I2; the
release check's `harness-lab` gives the twelve of `lab/release-check/gates.mjs` `GROUP_PAGES`), each paper read from the same
bundles and rows; a paper of them that `AXT_LAB_FIXTURES` does not name is read for I2 alone. The harness's seeded faults
(`--seed=…`, listed at the head of `run.mjs`), each of which a check of the invariants must find, are made of these fixtures:
`s1-columns`' layer written again with a show taken out of its group or a neighbour's put in one, a check's own copy of a
committed page, and our own originals served from a second origin of the loopback with one byte changed (`sample-1`, under
`tests/fixtures/pdf/`, among them), never a paper's.
