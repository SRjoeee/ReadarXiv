import { availableParallelism, totalmem } from 'node:os'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { configDefaults, defineConfig } from 'vitest/config'
import { WxtVitest } from 'wxt/testing/vitest-plugin'
import { availableMemoryMB, workersFor } from './tests/pool'

/**
 * A relative import no file answers fails, wherever the checkout is. Vitest fetches an import it could not resolve from its
 * importer by the raw specifier and resolves it again with no importer (vitest 4.1.12, ModuleFetcher.fetch: "handle unresolved
 * id of dynamic import skipped by Vite import analysis"), which Vite reads as the root's index.html (vite 8.3.5,
 * EnvironmentPluginContainer.resolveId's default importer): `../../src/x.mjs` missing beside a test of tests/<folder>/ was
 * then the file two folders above the root, which for a worktree under .worktrees/ is the main checkout's, and the test
 * passed on another tree's code. A relative specifier with that default importer is refused here
 */
const noRootRelative = (): Plugin => ({
  name: 'axt-no-root-relative',
  enforce: 'pre',
  resolveId(id, importer) {
    if (/^\.\.?\//.test(id) && importer === join(this.environment.config.root, 'index.html'))
      throw new Error(`${id}: no such file from the module that imports it (resolved again from the root, it would be read outside the tree)`)
  },
})

// WxtVitest: in-memory browser extension APIs, auto-imports, the @/ alias
//
// Two kinds of project. `extension` inherits everything set here and runs tests/. Each workspace package (packages/*) carries a
// vitest.config.ts that names the environment its code needs (Node; happy-dom for reader and ui) and extends nothing, so no
// extension plugin or setup file reaches a package's tests
export default defineConfig({
  plugins: [WxtVitest(), noRootRelative()],
  test: {
    environment: 'happy-dom',
    // The fixtures link external CSS / scripts; the test environment never loads them and runs no page script
    environmentOptions: {
      happyDOM: {
        settings: {
          disableCSSFileLoading: true,
          disableJavaScriptFileLoading: true,
          disableJavaScriptEvaluation: true,
          handleDisabledFileLoadingAsSuccess: true,
          // A unit test must produce no navigation intent. happy-dom treats `location.hash = …` as a navigation and fetches,
          // so the in-page anchor fallback (issue #44) became a real request to `http://localhost:3000/#tgt` in tests —
          // green by luck locally and on CI, and a crash in a sandbox without network (Codex hit it reviewing #131, issue #132).
          // A real browser sends no request for a same-document fragment jump, so this pulls happy-dom back to real behaviour rather than dodging the test
          navigation: { disableMainFrameNavigation: true },
        },
      },
    },
    include: ['tests/**/*.test.ts'],
    // parked/ (parked/README.md) holds tests that are no longer run
    exclude: [...configDefaults.exclude, 'parked/**'],
    // One temporary folder for the whole run, every project's, removed at its end. The fixtures the repository may not hold are
    // downloaded and verified once, before the first test file (tests/fixtures/README.md)
    globalSetup: ['tests/own-temp-folder.ts', 'tests/global-setup.ts'],
    setupFiles: ['tests/setup.ts', 'tests/setup-memory.ts'],
    // Fixture-level tests walk every element of a 1.8 MB page, up to 6 s per case on a CI machine; the default 5 s would misreport
    testTimeout: 30_000,
    // Memory (issue #234). `pnpm test` used to need a 16 GB machine: the fixture tests parse papers of up to 1.8 MB into
    // happy-dom, and a worker reached 4.2 GB RSS (protector/fixtures.test.ts; renderer/fixtures 3.9, renderer/side-layout
    // 3.7, rules/latexml 3.3) because every paper it had parsed stayed alive until it exited — tests/setup-memory.ts says
    // what held them. With that gone a worker's live set is the one paper in hand, about 1 GB, and the numbers below are
    // measured on this machine (14 cores, 48 GB; node 22, vitest 4.1) with the process tree's RSS sampled every 200 ms:
    //
    //   the heaviest file alone               RSS 1.5–2.5 GB at V8's default heap (it takes what it is given), 1.0–1.1 GB under a 1 GiB cap
    //   the heaviest pair, two workers        2.95 GB in all at a 1.5 GiB cap, 3.3 GB at 2 GiB: 1.4 GB a worker, the runner 0.45 GB
    //   the heaviest four, four workers       6.1 GB in all at 2 GiB
    //   the whole suite, heap 2 GiB           2 workers 125 s, 3.1 GB peak · 3 workers 74 s, 5.2 GB · 4 workers 53 s, 5.5 GB · 6 workers 40 s, 6.4 GB
    //   the whole suite, heap 1.5 GiB         a worker ran out of heap (4 workers): the cap has to stay above the largest live set, not just above the heaviest pair
    //
    // So the heap is capped at 2 GiB — what V8 itself would take on an 8 GB machine, now the same on every machine, and
    // the bound on a worker's RSS (2.15 GB measured at the peak) — and the workers by what the memory holds (tests/pool.ts:
    // 1.5 GB a worker and 0.5 for the runner, out of 60 % of the memory — the container's limit where that is lower than the host's): 2 on an 8 GB machine, 3 on a four-core CI runner,
    // 13 here. `--expose-gc` is tests/setup/memory.test.ts's: it asks whether a parsed paper is really collected
    maxWorkers: workersFor({ cores: availableParallelism(), totalMemoryMB: availableMemoryMB(totalmem()) }),
    execArgv: ['--expose-gc', '--max-old-space-size=2048'],
    projects: [{ extends: true, test: { name: 'extension' } }, 'packages/*/vitest.config.ts'],
  },
})
