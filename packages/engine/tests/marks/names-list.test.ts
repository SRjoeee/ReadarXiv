// @vitest-environment node
// Babel's names stand in two lists. The engine's (packages/engine/src/marks/names.ts) is a file of the layout marks: its
// bytes are in the digest a stored set of marks and a prepare's build are keyed by, so it stays its own, naming no module,
// and what another package needs of it never moves it. @readarxiv/text's (its names.ts) is the copy the reader's glance
// reads, a package that reads the engine nowhere but its export. This holds the copy to the engine's list, key by key in
// order, and the engine's file to naming no module: judged by what a build of the file takes in (a bundler's own reading of
// its imports, which a comment between two tokens does not hide, as it hid them from a pattern over the source).
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { NAME_ENGLISH as COPY_ENGLISH } from '@readarxiv/text'
import { buildSync } from 'esbuild'
import { describe, expect, it } from 'vitest'
import { NAME_ENGLISH, NAME_KEYS } from '../../src/marks/names.ts'

const FILE = fileURLToPath(new URL('../../src/marks/names.ts', import.meta.url))
/** the files a build of the engine's list takes in (`source`: of this text in the file's place), each import kept as
 *  written (no import dropped as a type's): the file alone where it names no module */
const taken = (source?: string): string[] =>
  Object.keys(
    buildSync({
      ...(source === undefined
        ? { entryPoints: [FILE] }
        : {
            stdin: { contents: source, resolveDir: dirname(FILE), sourcefile: 'names.stdin.ts', loader: 'ts' as const },
          }),
      bundle: true,
      write: false,
      metafile: true,
      format: 'esm',
      logLevel: 'silent',
      tsconfigRaw: { compilerOptions: { verbatimModuleSyntax: true } },
    }).metafile.inputs,
  )

describe("babel's names: the engine's list and @readarxiv/text's copy", () => {
  it("the engine's file names no module: the list is in its own bytes", () => {
    expect(taken()).toHaveLength(1)
  })
  it.each([
    [
      "an import for its side, a comment between its words: import /*audit*/ './names.ts'",
      "import /*audit*/ './names.ts'\nexport const NAME_KEYS = []\n",
    ],
    [
      'a list that is another file’s, exported again past a comment',
      "export { NAME_ENGLISH, NAME_KEYS } from /*audit*/ './names.ts'\n",
    ],
    ['an import called for', "export const NAME_KEYS = []\nexport const more = () => import('./names.ts')\n"],
    ['a require', "export const NAME_KEYS = []\nexport const more = () => require('./names.ts')\n"],
  ])('a file that names a module is seen to: %s', (_, source) => {
    expect(taken(source).length).toBeGreaterThan(1)
  })
  it("the copy is the engine's list: the same keys in the same order, each with the same English value", () => {
    expect(Object.keys(COPY_ENGLISH)).toEqual([...NAME_KEYS])
    expect(Object.entries(COPY_ENGLISH)).toEqual(Object.entries(NAME_ENGLISH))
  })
})
