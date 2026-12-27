// A check-up of the build output: Chrome validates a content script strictly as UTF-8 before loading it, and a Unicode
// noncharacter (U+FFFF etc.) in the file makes it refuse the whole extension with "It isn't UTF-8 encoded".
// Met 2026-09-04: the content side imported @/cache/index by mistake and bundled Dexie, which uses "￿" as a key-range upper bound.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, join, relative, sep } from 'node:path'
import { contentScriptsRunningOn } from './site-isolation.mjs'

const OUT = '.output/chrome-mv3'
/** a build of the reader package's page (wxt.config.ts AXT_READER, `v2` its default), not today's reader (AXT_READER=today):
 *  the stage-5a build constant */
const V2 = (process.env.AXT_READER ?? 'v2') === 'v2'
const CONTENT_DIR = join(OUT, 'content-scripts')

const isNoncharacter = code =>
  (code >= 0xd800 && code <= 0xdfff) || (code >= 0xfdd0 && code <= 0xfdef) || (code & 0xfffe) === 0xfffe || code === 0xfeff

function scan(path) {
  const bytes = readFileSync(path)
  const problems = []
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) problems.push('starts with a BOM')
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    problems.push('not valid UTF-8')
    return problems
  }
  const found = new Set()
  for (const ch of text) if (isNoncharacter(ch.codePointAt(0))) found.add(`U+${ch.codePointAt(0).toString(16).toUpperCase()}`)
  if (found.size > 0) problems.push(`contains the Unicode noncharacters ${[...found].join(', ')}, which Chrome refuses to load`)
  return problems
}

let failed = false

// The website's mark (DESIGN §4.0d): the one content script that runs on the website's own pages, and the only door
// into this extension for a page that is not arXiv's. It is checked first, and from the built manifest, because a
// host added here is a permission warning for every installed copy (docs/RELEASE.md) and a script that grew is
// something more than the mark. The hosts are read from the source that writes the manifest, so the two cannot differ
// unseen (tests/shared/web-app.test.ts pins the list itself)
const manifest = JSON.parse(readFileSync(join(OUT, 'manifest.json'), 'utf8'))
const siteHosts = [...(/WEB_APP_HOSTS[^=]*=\s*\[([^\]]*)\]/.exec(readFileSync('src/shared/web-app.ts', 'utf8'))?.[1] ?? '').matchAll(/'([^']+)'/g)].map(m => m[1])
// The reader's server (Stage 5 Task 17, wxt.config.ts READER_API): production's always, staging's too in a build whose server
// it is, which marks staging's pages as well. The hosts the manifest may name, exactly
const STAGING = 'app-staging.readarxiv.org'
const staging = (manifest.host_permissions ?? []).includes(`https://${STAGING}/*`)
// The build asked for: a release (`pnpm build`) unless the staging build is (`pnpm build:staging`, AXT_BUILD=staging), so that
// a staging package never passes as a release (an AXT_READER_API left in the environment at a release's cut); a staging
// package names itself where Chrome shows the version (version_name), a release never does
const asked = process.env.AXT_BUILD === 'staging' ? 'staging' : 'release'
const HOSTS = ['https://openrouter.ai/*', 'https://translate-pa.googleapis.com/*', 'https://edge.microsoft.com/*', 'https://arxiv.org/*', 'https://readarxiv.com/*', ...(staging ? [`https://${STAGING}/*`] : [])]
const siteMatches = [...siteHosts, ...(staging ? [STAGING] : [])].map(host => `https://${host}/*`)
const SITE_SCRIPT = 'content-scripts/web-app.js'
const siteEntries = (manifest.content_scripts ?? []).filter(entry => entry.js?.includes(SITE_SCRIPT))
const siteEntry = siteEntries[0]
const siteCode = existsSync(join(OUT, SITE_SCRIPT)) ? readFileSync(join(OUT, SITE_SCRIPT), 'utf8') : ''
// What a script that only marks a page has no use for: a request, a message out, a store, a way to run text. The wrapper WXT puts around every
// content script announces it with a `postMessage`: that call stays in the file, behind the option that turns it off (`noScriptStartedPostMessage`)
const NOT_THE_MARK = /\b(sendMessage|sendNativeMessage|connect|fetch|XMLHttpRequest|sendBeacon|WebSocket|localStorage|sessionStorage|indexedDB|eval|innerHTML)\b/
// Every other script, against every host the website has: a pattern that covers the website without naming it counts (scripts/site-isolation.mjs)
const intruders = siteHosts.length === 0 ? [] : (manifest.content_scripts ?? []).filter(entry => entry !== siteEntry && siteHosts.some(host => contentScriptsRunningOn([entry], host).length > 0))
const sameList = (a, b) => a.length === b.length && [...a].sort().every((value, at) => value === [...b].sort()[at])

// The licences that go with every copy (scripts/third-party-notices.mjs): written through a WXT hook, and a hook that
// stopped being called would leave a package that builds, loads and breaks three licences. React is in every build
// of this extension, so its entry standing for "the list was written" cannot go stale
const NOTICES = join(OUT, 'licenses/third-party.txt')
const notices = existsSync(NOTICES) ? readFileSync(NOTICES, 'utf8') : ''

const filesUnder = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => (entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)]))
// What only a development build may hold (DESIGN §16): this machine's TeX pages, the one parked/tex-page/spikes/serve-live.mjs runs at
// 127.0.0.1:8071 and the TeX Live file server a protocol-1 page reads at localhost:8070 (addresses.mjs) — a release
// naming one would typeset a reader's paper with whatever answers there —, and the TeX page's compiler, BusyTeX in
// texlyre's build, which runs on the TeX page and never in the extension. Every file of the package is read, as
// latin1 (the addresses and the names are ASCII, so a binary is read too): the addresses anywhere; the compiler by its
// files, not by its name in prose — a path naming it, or content naming its package or one of its files (a comment a
// build keeps may say "the BusyTeX worker" and ships nothing of it)
const LOOPBACK_TEX = /(?:127\.0\.0\.1|localhost|\[::1\]):(?:8070|8071)(?!\d)/
const COMPILER_PATH = /busytex|texlyre/i
const COMPILER_FILES = /texlyre|busytex[\w.-]*\.(?:js|wasm|data)|busytex_pipeline/i
const loopbackNamed = []
const compilerNamed = []
// The reading view is the reader (Stage 5 Task 9): its places' code names their holder's class in a script (every build's
// style sheet holds the rule). And no compile (the plan's Global Constraints): no TeX page's address, no client of it, and
// nothing of the paper's LaTeX front end (its font probe, a TeX string only the compile path writes). A production build
// names no staging host
const TEX_HOST = /tex\.readarxiv\.org/
const LATEX_FRONT = /AXT-FONTS rm=/
const viewNamed = [], texNamed = [], frontNamed = [], stagingNamed = []
// The reader's glance (docs/PDF-READER.md §8.2) is no part of the extension: its build says so (wxt.config.ts `__AXT_GLANCE__`),
// and each line the reader's other files have for it stands behind that constant, so that no file of the package names it. A
// guard left out shows here where its line says the word
const glanceNamed = []
for (const path of filesUnder(OUT)) {
  const content = readFileSync(path).toString('latin1')
  if (COMPILER_PATH.test(relative(OUT, path)) || COMPILER_FILES.test(content)) compilerNamed.push(path)
  if (LOOPBACK_TEX.test(content)) loopbackNamed.push(path)
  if (path.endsWith('.js') && content.includes('axt-place-view')) viewNamed.push(path)
  if (TEX_HOST.test(content)) texNamed.push(path)
  if (LATEX_FRONT.test(content)) frontNamed.push(path)
  if (!staging && content.includes(STAGING)) stagingNamed.push(path)
  if (/glance/i.test(content)) glanceNamed.push(path)
}
// The style sheets are made from the product's own files alone: a utility class that no file under `src/` or
// `packages/<name>/src/` names came from text that is not the product's — a test, a document, a lab file, a model's
// bytes — which Tailwind's scan read (it brought `.top-1` from a test and `.m-2` from another, `.z-8` from a model).
// The classes PDF.js's own sheet defines are PDF.js's, named by no file of ours. Every build carries that sheet in its own
// way: the reader's page bundles it into the page's sheet (src/entrypoints/pdf-reader/main.tsx), and a build of the reader
// package also carries a copy at `pdfjs/<version>/` (packages/reader/src/vite.ts). So they are read from the package's
// sheet itself, resolved from the repository as the product resolves it (`pdfjs-dist/web/pdf_viewer.css`), and nothing a
// build holds excuses a class; where the package's sheet is not found, no class is PDF.js's. A class is named when a
// product file holds it as a whole token (the escapes of a selector undone) or a product sheet defines it
const productFiles = []
for (const root of ['src', ...(existsSync('packages') ? readdirSync('packages').map(name => join('packages', name, 'src')) : [])]) {
  if (existsSync(root)) productFiles.push(...filesUnder(root).filter(path => !/(^|[\\/])node_modules[\\/]/.test(path)))
}
// Tailwind reads no style sheet of ours (its scan skips `.css`): a word in one is a property's value, not a class used, and
// a class a sheet of ours defines is built in as the sheet itself
const productText = productFiles.filter(path => !path.endsWith('.css')).map(path => readFileSync(path, 'utf8')).join('\n')
const classesOf = css => {
  // comments, strings and url() hold dots that are no selector's (the strings first: a data: address holds a ')')
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""').replace(/url\([^)]*\)/g, '')
  const found = new Set()
  for (const m of bare.matchAll(/\.((?:\\[0-9a-fA-F]{1,6} ?|\\.|[A-Za-z0-9_-])+)/g)) {
    const name = m[1].replace(/\\([0-9a-fA-F]{1,6}) ?/g, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16))).replace(/\\(.)/g, '$1')
    if (!/^\d/.test(name)) found.add(name)
  }
  return found
}
const cssIn = dir => (existsSync(dir) ? filesUnder(dir).filter(path => path.endsWith('.css')) : [])
const definedByProduct = new Set(productFiles.filter(path => path.endsWith('.css')).flatMap(path => [...classesOf(readFileSync(path, 'utf8'))]))
const pdfjsSheet = (() => {
  try {
    return createRequire(join(process.cwd(), 'package.json')).resolve('pdfjs-dist/web/pdf_viewer.css')
  } catch {
    return undefined
  }
})()
const pdfjsClasses = pdfjsSheet ? classesOf(readFileSync(pdfjsSheet, 'utf8')) : new Set()
const namedByProduct = name => new RegExp(`(?<![A-Za-z0-9_-])${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?![A-Za-z0-9_-])`).test(productText)
const unnamedClasses = cssIn(OUT).flatMap(path => [...classesOf(readFileSync(path, 'utf8'))].filter(name => !pdfjsClasses.has(name) && !definedByProduct.has(name) && !namedByProduct(name)).map(name => `${name} in ${relative(OUT, path)}`))
const war = manifest.web_accessible_resources ?? []
for (const [what, ok] of [
  [`the website's hosts are read from src/shared/web-app.ts: ${siteMatches.join(', ') || 'none found'}`, siteHosts.length > 0 && siteMatches.every(match => /^https:\/\/[a-z0-9.-]+\/\*$/.test(match))],
  [`one content script runs on the website's pages, and it matches ${siteMatches.join(', ')} exactly`, siteEntries.length === 1 && sameList(siteEntry.matches, siteMatches) && siteEntry.js.length === 1],
  [`it runs at document_start, in the isolated world, in the top frame, and brings no style sheet`, siteEntry?.run_at === 'document_start' && siteEntry.world === undefined && !siteEntry.all_frames && !siteEntry.css && !siteEntry.match_about_blank && !siteEntry.match_origin_as_fallback],
  [`no other content script can run on the website${intruders.length > 0 ? ` (${intruders.map(entry => `${entry.js?.join(', ')} matches ${entry.matches.join(', ')}`).join('; ')})` : ''}`, intruders.length === 0],
  [`the page has no way to speak to the extension: no externally_connectable, and the script is not a web-accessible resource`, manifest.externally_connectable === undefined && !(manifest.web_accessible_resources ?? []).some(entry => entry.resources.some(resource => resource.includes('web-app')))],
  [`${join(OUT, SITE_SCRIPT)} holds nothing but the mark: its attribute, the version it reads, no request, message or store, WXT's page announcement off, ${siteCode.length} of 8000 bytes`,
    siteCode.includes('data-readarxiv-extension') && siteCode.includes('getManifest') && !NOT_THE_MARK.test(siteCode) && /noScriptStartedPostMessage:\s*(!0|true)\b/.test(siteCode) && siteCode.length < 8000],
  [`${join(OUT, 'LICENSE')} is the project's licence`, existsSync(join(OUT, 'LICENSE')) && readFileSync(join(OUT, 'LICENSE'), 'utf8').includes('GNU GENERAL PUBLIC LICENSE')],
  [`${NOTICES} lists the bundled packages`, /^react \d[^\n]* — MIT$/m.test(notices)],
  [`${NOTICES} holds Apache-2.0's own text`, notices.includes('TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION')],
  // The recogniser's worker is a build of its own (wxt.config.ts `worker.plugins`): without the plugin there its two
  // packages ship unlisted
  [`${NOTICES} lists what the recogniser's worker bundles`, /^onnxruntime-web \d[^\n]* — MIT$/m.test(notices) && /^esearch-ocr \d[^\n]* — Apache-2\.0$/m.test(notices)],
  // the dev pages (wxt.config.ts DEV_PAGES) are for development builds: a release holding one would ship a debug page
  [`${OUT} holds no dev page`, ['gallery.html', 'controls.html', 'capsule.html'].every(page => !existsSync(join(OUT, page)))],
  [`${OUT} names no loopback TeX page${loopbackNamed.length > 0 ? ` (${loopbackNamed.join(', ')})` : ''}`, loopbackNamed.length === 0],
  [`${OUT} holds no class that no product file names (the style sheets are made from the product's own files)${pdfjsSheet ? '' : ` (PDF.js's sheet, pdfjs-dist/web/pdf_viewer.css, is not found from ${process.cwd()})`}${unnamedClasses.length > 0 ? ` (${unnamedClasses.join(', ')})` : ''}`, unnamedClasses.length === 0],
  [`${OUT} holds no BusyTeX or texlyre file${compilerNamed.length > 0 ? ` (${compilerNamed.join(', ')})` : ''}`, compilerNamed.length === 0],
  // (a build of the reader package, AXT_READER=v2: wxt.config.ts, holds none of today's reading view: the package is its reader)
  ...(V2 ? [[`${OUT} holds the reader package's, not today's reading view${viewNamed.length > 0 ? ` (${viewNamed.join(', ')})` : ''}`, viewNamed.length === 0]] : [[`${OUT} holds the reading view, the reader${viewNamed.length > 0 ? ` (${viewNamed.join(', ')})` : ''}`, viewNamed.length > 0]]),
  [`the host permissions are exactly ${HOSTS.join(', ')} (${staging ? 'a staging build' : 'production'})`, sameList(manifest.host_permissions ?? [], HOSTS)],
  [`${OUT} names no TeX page${texNamed.length > 0 ? ` (${texNamed.join(', ')})` : ''}, and holds nothing of the LaTeX front end${frontNamed.length > 0 ? ` (${frontNamed.join(', ')})` : ''}`, texNamed.length === 0 && frontNamed.length === 0],
  [`a production build names no staging host${stagingNamed.length > 0 ? ` (${stagingNamed.join(', ')})` : ''}`, stagingNamed.length === 0],
  [`${OUT} names the reader's glance nowhere${glanceNamed.length > 0 ? ` (${glanceNamed.join(', ')})` : ''}`, glanceNamed.length === 0],
  [`the web-accessible resources are popup.html and pdf-reader.html, to https://arxiv.org/* alone, at the session's dynamic address`, war.length === 2 && war.every(entry => entry.resources.length === 1 && sameList(entry.matches, ['https://arxiv.org/*']) && entry.use_dynamic_url === true) && sameList(war.map(entry => entry.resources[0]), ['popup.html', 'pdf-reader.html'])],
  // the harness's copy alone may let a reader that is no frame act (src/entrypoints/pdf-reader/main.tsx TOP_LEVEL_READER_KEY)
  [`the manifest does not let a reader that is no frame act (no axt_top_level_reader)`, manifest.axt_top_level_reader === undefined],
  [`the offscreen document stays, for the figure recogniser alone`, (manifest.permissions ?? []).includes('offscreen')],
  [`the build is the one asked for: ${asked === 'staging' ? "staging's (pnpm build:staging), its version named so" : "a release, production's server alone, no version name"}${staging !== (asked === 'staging') ? ` (the package is ${staging ? "staging's" : "production's"})` : ''}`, staging === (asked === 'staging') && (staging ? / staging$/.test(manifest.version_name ?? '') : manifest.version_name === undefined)],
  [`the extension's pages frame nothing (frame-src 'none')`, /(?:^|;)\s*frame-src\s+'none'\s*(?:;|$)/.test(manifest.content_security_policy?.extension_pages ?? '')],
]) {
  if (ok) console.log(`✓ ${what}`)
  else {
    failed = true
    console.error(`✗ ${what}: it does not`)
  }
}
let unloadable = false
for (const name of readdirSync(CONTENT_DIR)) {
  const path = join(CONTENT_DIR, name)
  if (!statSync(path).isFile()) continue
  const problems = scan(path)
  if (problems.length > 0) {
    failed = true
    unloadable = true
    console.error(`✗ ${path}\n  ${problems.join('\n  ')}`)
  } else {
    console.log(`✓ ${path}`)
  }
}
// The figure recogniser (DESIGN §15.3): its page, one WebAssembly file — the runtime's, placed by the bundler; a second
// copy is 14 MB — and the models, byte for byte the ones OCR_VERSION names (core/ocr/version.ts): a changed model
// changes what a figure is read as, and results cached under the old version would be served for it
const MODELS = {
  'ocr/PP-OCRv6_tiny_det.onnx': '193bab7a04fca699a6c82e6abb5b81bdb28177f0abd4062552b04908dafb19f8',
  'ocr/PP-OCRv6_tiny_rec.onnx': '9ef676d6ed3c88256a2d92c640c44f25b0c40947e111b14b8be8f594091563e6',
  'ocr/PP-OCRv6_tiny_dict.txt': 'c5cbe34ef40c29c4df07ed012bf96569cb69a2d2a01a07027e9f13cb832bd9cd',
}
// The PDF reader's data files (`pdf-reader/`, copied by wxt.config.ts: PDF.js's WebAssembly decoders among them) are the
// reader's, not the recogniser's, and are not counted by the recogniser's rules below. The directory, separator and
// all: its page, `pdf-reader.html`, and any file whose name begins so are the build's own
const READER_DATA = join(OUT, 'pdf-reader') + sep
// the reader package's (AXT_READER=v2): PDF.js's files at `pdfjs/<version>/`, its build plugin's (packages/reader vite.ts)
const PACKAGE_DATA = join(OUT, 'pdfjs') + sep
const built = filesUnder(OUT).filter(path => !path.startsWith(READER_DATA) && !(V2 && path.startsWith(PACKAGE_DATA)))
// a build without the directory is reported by the checks below (✗ pdf-reader/pdfjs/ is incomplete), not a stack trace
const readerData = [...(existsSync(join(OUT, 'pdf-reader')) ? filesUnder(join(OUT, 'pdf-reader')) : []), ...(V2 && existsSync(join(OUT, 'pdfjs')) ? filesUnder(join(OUT, 'pdfjs')) : [])]
const wasm = built.filter(path => path.endsWith('.wasm'))
const carriers = built.filter(path => path.endsWith('.js') && readFileSync(path, 'utf8').includes('ort-wasm-simd-threaded'))
for (const [what, ok, detail] of [
  ['the recogniser\'s page is built', existsSync(join(OUT, 'ocr.html')), 'ocr.html is missing'],
  ['one WebAssembly file, ONNX Runtime\'s', wasm.length === 1 && /ort-wasm-simd-threaded/.test(wasm[0]), wasm.join(', ') || 'none'],
  ['only the recogniser\'s worker carries the runtime', carriers.length === 1 && /assets[\\/]worker-/.test(carriers[0]), carriers.join(', ') || 'none'],
  ['the PDF reader\'s page is built', existsSync(join(OUT, 'pdf-reader.html')), 'pdf-reader.html is missing'],
  ...(V2 ? [['the reader package\'s PDF.js files are in the build (its worker, character maps, fonts, decoders)', existsSync(join(OUT, 'pdfjs')) && readdirSync(join(OUT, 'pdfjs')).some(v => ['pdf.worker.min.mjs', 'cmaps/78-EUC-H.bcmap', 'standard_fonts/FoxitSerif.pfb', 'wasm/openjpeg.wasm'].every(f => existsSync(join(OUT, 'pdfjs', v, f)))), 'pdfjs/<version>/ is incomplete']] : []),
  ['PDF.js\'s character maps, fonts and decoders are in the build', ['pdfjs/cmaps/78-EUC-H.bcmap', 'pdfjs/standard_fonts/FoxitSerif.pfb', 'pdfjs/standard_fonts/LICENSE_FOXIT', 'pdfjs/wasm/openjpeg.wasm'].every(file => existsSync(join(OUT, 'pdf-reader', file))), 'pdf-reader/pdfjs/ is incomplete'],
  // only PDF.js's scripting sandbox loads QuickJS, and the reader loads no sandbox (it runs no script a PDF carries):
  // its two files are 468 KB of every install for nothing (#299, Part 1)
  ['PDF.js\'s scripting engine is not shipped', !readerData.some(path => basename(path).startsWith('quickjs')), readerData.filter(path => basename(path).startsWith('quickjs')).join(', ')],
  ...Object.entries(MODELS).map(([file, sha256]) => {
    const path = join(OUT, file)
    const found = existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex') : 'missing'
    return [`${file} is the model OCR_VERSION names`, found === sha256, `${found} — a new model takes a new OCR_VERSION and its hash here`]
  }),
]) {
  if (ok) console.log(`✓ ${what}`)
  else {
    failed = true
    console.error(`✗ ${what}: ${detail}`)
  }
}
if (failed) {
  if (unloadable) console.error('\nThe content script cannot be loaded by Chrome. Usual cause: the content side imports a module meant for the background only (such as the Dexie cache implementation in @/cache).')
  process.exit(1)
}
