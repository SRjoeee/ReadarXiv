#!/usr/bin/env node
// The platform boundary (DESIGN §4.2): the core of the extension — `src/core`, `src/providers`, `src/cache` — is pure
// DOM, fetch and IndexedDB, so another host (a web reader, a test harness) can run it. It must not import the
// extension's platform layer: WXT / chrome.* wrappers, the entry points, the UI, the locale packs, the WXT-backed
// configuration store, or the runtime-messaging modules. Type-only imports are allowed (they compile away).
//
// **Every specifier is resolved before it is judged.** The first version matched `@/…` spellings only, and the
// adversarial review of 2026-09-13 put the deleted dependency back as `../../ui/strings` for a clean run: an alias
// (`@/`, `~/`, `@@/`, `~~/` — the four .wxt/tsconfig.json configures), a relative path and a bare module now all
// reach the same destination test, so a forbidden module cannot come back by being spelled differently.
//
// The workspace packages (packages/*) are held by the same scanner: they import nothing of the extension, of WXT or of a
// package that PACKAGES does not allow them (packageViolations), and another package only by its entry or a second entry its
// manifest exports.
//
// No parser: TypeScript 7 exposes none publicly, and a transitive Babel is not a dependency this repository declares.
// Comments and literals are removed by a small scanner, the import forms are matched tolerantly (compact syntax,
// re-exports, dynamic imports, require), and `tests/scripts/boundary.test.ts` pins every one of those forms.
// Erring strict: named imports that are all `type`-marked individually still count, because writing
// `import type { … }` says the same thing and reads better.
import { execFileSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

/** The directories whose files must stay platform-free */
export const CORE = [/^src\/core\//, /^src\/providers\//, /^src\/cache\//]

/** Resolved destinations the core may not import: repo-relative module paths, and bare module names */
export const FORBIDDEN = [
  { under: 'src/config/storage', why: 'the WXT-backed configuration store' },
  { under: 'src/shared/messages', why: 'runtime messaging' },
  { under: 'src/shared/transport', why: 'runtime messaging' },
  { under: 'src/entrypoints', why: 'an entry point' },
  { under: 'src/ui', why: 'the UI layer' },
  { under: '@readarxiv/ui', why: 'the interface package: the controls and the locale packs (src/shared/tokens.ts hands the core its tokens)' },
  { under: 'wxt', why: 'WXT' },
  { under: 'webextension-polyfill', why: 'the extension API polyfill' },
]

/** The aliases .wxt/tsconfig.json configures, all pointing into the repository */
const ALIASES = [['@/', 'src/'], ['~/', 'src/'], ['@@/', ''], ['~~/', '']]
const EXACT = new Map([['@', 'src'], ['~', 'src'], ['@@', '.'], ['~~', '.']])

const dropExtension = p => p.replace(/\.(m|c)?[jt]sx?$/, '').replace(/\/index$/, '')

/** A specifier's path inside the repository, before any extension or index file is read off it: the alias and relative
 *  forms; null for a package, a `node:` module and anything else */
function localPath(fromFile, spec) {
  if (EXACT.has(spec)) return EXACT.get(spec)
  for (const [prefix, to] of ALIASES) {
    if (spec.startsWith(prefix)) return `${to}${spec.slice(prefix.length)}`
  }
  if (spec.startsWith('./') || spec.startsWith('../')) return relative('.', resolve(dirname(fromFile), spec)).split('\\').join('/')
  return null
}

/** A specifier as the compiler resolves it: a repo-relative module path inside the repository, the bare name otherwise */
export function resolveSpecifier(fromFile, spec) {
  return dropExtension(localPath(fromFile, spec) ?? spec)
}

/** The source with comments blanked out, so a specifier mentioned in prose is not read as an import */
export function withoutComments(text) {
  let out = ''
  let i = 0
  while (i < text.length) {
    const two = text.slice(i, i + 2)
    if (two === '//') {
      const end = text.indexOf('\n', i)
      i = end === -1 ? text.length : end
    } else if (two === '/*') {
      const end = text.indexOf('*/', i + 2)
      const skipped = text.slice(i, end === -1 ? text.length : end + 2)
      out += skipped.replace(/[^\n]/g, ' ')
      i = end === -1 ? text.length : end + 2
    } else {
      const ch = text[i]
      if (ch === '"' || ch === "'" || ch === '`') {
        // Copy the literal whole: a `//` or `/*` inside it starts no comment
        let j = i + 1
        while (j < text.length && text[j] !== ch) j += text[j] === '\\' ? 2 : 1
        out += text.slice(i, Math.min(j + 1, text.length))
        i = j + 1
      } else {
        out += ch
        i += 1
      }
    }
  }
  return out
}

const STATIC = /(?:^|[\n;}])\s*(import|export)\b([\s\S]*?)from\s*(['"])([^'"]+)\3/g
const BARE_IMPORT = /(?:^|[\n;}])\s*import\s*(['"])([^'"]+)\1/g
const CALLED = /(?:\bimport|\brequire)\s*\(\s*(['"])([^'"]+)\1\s*\)/g

/** Every module a file imports for its **values**; type-only imports and exports are exempt */
export function valueImportsOf(text) {
  const src = withoutComments(text)
  const found = []
  for (const m of src.matchAll(STATIC)) {
    const clause = m[2]
    if (/^\s*type\b/.test(clause)) continue // `import type … from`, `export type … from`
    found.push(m[4])
  }
  for (const m of src.matchAll(BARE_IMPORT)) found.push(m[2])
  for (const m of src.matchAll(CALLED)) found.push(m[2])
  return found
}

/** The platform modules this core file reaches for; empty when it is clean */
export function platformImportsOf(file, text) {
  const out = []
  for (const spec of valueImportsOf(text)) {
    const target = resolveSpecifier(file, spec)
    const hit = FORBIDDEN.find(f => target === f.under || target.startsWith(`${f.under}/`))
    if (hit) out.push({ spec, target, why: hit.why })
  }
  return out
}

/** The reader's engine (src/pdf-reader/engine) is the contract the web imports. The web's build loads it through its pin, a
 *  plain browser page loads it as it stands and plain node loads its server and translation entries, so an engine file
 *  names a module by relative path to the engine's own files or to four modules of the core, or by `node:`, or, in rules/,
 *  by the layout rules' validator, and in no other way: not by an alias, which only a bundler's configuration resolves, nor
 *  a build setting's name, a root-absolute path or a URL, nor a package out of place, nor a computed specifier. It is a
 *  whitelist over every file of the engine (modules, TypeScript and declaration files, stylesheets) and every form that names
 *  a module or a file, a type-only import and a triple-slash reference included: a consumer's build resolves a type as it
 *  resolves a value. */
export const ENGINE = /^src\/pdf-reader\/engine\//

/** The four modules of the core an engine file may import, by their path with no extension or index file (the
 *  placeholder wire's tokens, the sentence splitter, the figure-name test, the runs of a formula split across inline
 *  formulas). Nothing deeper in the core: a sibling of one of them is another module. The closure of each holds those four
 *  alone, by relative path (a test holds it), so the web's pin, a plain page and plain node load it as the engine's own files */
export const ENGINE_ALLOW = ['src/core/sentences', 'src/core/protector/tokens', 'src/core/names', 'src/core/protector/math-runs']

/** The packages an engine file may import, by name and under which directory. The engine imports no PDF library: the
 *  layout maker is handed it (`PL`). The engine's modules that moved into the engine package (packages/engine) are imported
 *  from its entry, `@readarxiv/engine`, by every engine file that names one */
export const ENGINE_PACKAGES = [{ name: 'zod', under: 'src/pdf-reader/engine/rules/' }, { name: '@readarxiv/engine', under: 'src/pdf-reader/engine/' }]

/** Files of the engine that belong to the extension alone and so import what the rule forbids, and modules outside the
 *  engine that move into it, each named so that the lint stays green until the move lands and the list is the work left.
 *  Both are empty since Stage 5, Task 4 moved session.mjs and engine.mjs out of the engine and src/cache/pdf-record.ts in
 *  (as pipeline/record.ts); a test holds any entry to still being a violation, and the lint fails on one that is not listed */
export const ENGINE_MOVE_OUT = []
export const ENGINE_MOVE_IN = []

/** Whether a violation is one that a move named in ENGINE_MOVE_OUT or ENGINE_MOVE_IN removes */
export const movesPending = v => ENGINE_MOVE_OUT.includes(v.file) || ENGINE_MOVE_IN.includes(resolveSpecifier(v.file, v.spec))

/** What a file states of its origin, the web's rule for its bundles: the words saying it was taken from a reference
 *  project or a scoped package, followed by the source's path. Matched against the text with its line-leading comment
 *  markers off and every run of white space made one space, so that a statement wrapped across comment lines, set mid-file,
 *  below a directive or with a double space is found too. A false positive is cured by rephrasing the prose */
export const PORT_STATEMENT = /\bported\s+from\s+(?:reference\/|@[a-z0-9][\w.-]*\/)/i
const normalise = text => text.replace(/^[ \t]*(?:\/\/+|\/\*+|\*+\/?)/gm, '').replace(/\s+/g, ' ')
/** Whether this text states that it is ported */
export const statesPort = text => PORT_STATEMENT.test(normalise(text))

/** a bare specifier's package: its first segment, or its first two when it is scoped; null for a relative path, an alias or `node:` */
function packageOf(spec) {
  // (the tolerant import matcher also reads quoted data that follows an `import … from`-shaped stretch of text: only a
  // specifier that is shaped as a package's is one)
  if (!/^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(?:\/[\w.-]+)*$/i.test(spec)) return null
  if (spec.startsWith('.') || spec.startsWith('node:') || ALIASES.some(([prefix]) => spec.startsWith(prefix)) || EXACT.has(spec)) return null
  const parts = spec.split('/')
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

/** the `?inline` / `#hash` a bundler reads off a specifier */
const QUERY = /[?#].*$/s
const CODE = /\.(m|c)?[jt]sx?$/
const STYLESHEET = /\.css$/
const DECLARATION = /\.d\.(m|c)?ts$/
const EXTENSIONS = ['.ts', '.tsx', '.mts', '.mjs', '.js', '/index.ts', '/index.tsx', '/index.mjs', '/index.js']
const isFile = (root, path) => { try { return statSync(resolve(root, path)).isFile() } catch { return false } }

/** a call's first argument as written, from just after its `(` to the first `,` or `)` outside any string and bracket */
function firstArgument(text, from) {
  let depth = 0
  for (let i = from; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"' || ch === "'" || ch === '`') {
      for (i++; i < text.length && text[i] !== ch; i++) if (text[i] === '\\') i++
    } else if (ch === '(' || ch === '[' || ch === '{') depth++
    else if (ch === ')' || ch === ']' || ch === '}') { if (depth === 0) return text.slice(from, i); depth-- }
    else if (ch === ',' && depth === 0) return text.slice(from, i)
  }
  return text.slice(from)
}
/** the string a literal argument is (a quoted one, or a template with nothing computed in it), else null */
const literalOf = arg => { const m = /^\s*(?:'([^'\n]*)'|"([^"\n]*)"|`([^`$\n]*)`)\s*$/.exec(arg); return m ? (m[1] ?? m[2] ?? m[3]) : null }

// the statements that name a module, whatever they carry (a value, a type, nothing): `from` follows a clause of one of these shapes
const NAMED = [
  /(?:^|[\n;}])\s*(?:import|export)\s*(?:type\s*)?\{[^}]*\}\s*from\s*(['"])([^'"\n]+)\1/g,
  /(?:^|[\n;}])\s*(?:import|export)\s*(?:type\s*)?\*(?:\s*as\s+[\w$]+)?\s*from\s*(['"])([^'"\n]+)\1/g,
  /(?:^|[\n;}])\s*import\s+(?:type\s+)?[\w$]+(?:\s*,\s*(?:\*\s*as\s+[\w$]+|\{[^}]*\}))?\s*from\s*(['"])([^'"\n]+)\1/g,
  /(?:^|[\n;}])\s*import\s*(['"])([^'"\n]+)\1/g,
]

/** Every module a file names, in any form and whether it carries a value or only a type: its `import` and `export … from`
 *  statements, `import(…)` and `require(…)` wherever they stand (a type position too), and `new URL(…, import.meta.url)`.
 *  Each is { spec, display }: a literal's text, or, for a call whose argument is computed, `spec` null and the call as
 *  written. `url` marks a path taken from the module's own address, which needs no `./` */
export function namedModulesOf(text) {
  const src = withoutComments(text)
  const out = []
  // triple-slash reference directives are comments to the scanner above and statements to the compiler: read apart. A `path` is
  // a file beside the module, judged like a specifier; `types`, `lib` and `no-default-lib` pull in declarations no import names
  for (const m of text.matchAll(/^[ \t]*\/\/\/[ \t]*<reference\s+(path|types|lib|no-default-lib)\s*=\s*(['"])([^'"\n]*)\2[^\n]*$/gm)) {
    const at = m.index - 1e9
    if (m[1] === 'path') out.push({ at, spec: /^(?:[a-z][a-z0-9+.-]*:|\/|\.)/i.test(m[3]) ? m[3] : `./${m[3]}` })
    else out.push({ at, spec: null, display: m[0].trim(), why: 'a reference directive that loads declarations no import names: the engine\'s types come by its relative imports' })
  }
  for (const re of NAMED) for (const m of src.matchAll(re)) out.push({ at: m.index, spec: m[2] })
  for (const m of src.matchAll(/\b(import|require)\s*\(\s*/g)) {
    const arg = firstArgument(src, m.index + m[0].length), lit = literalOf(arg)
    out.push(lit === null ? { at: m.index, spec: null, display: `${m[1]}(${arg.trim()})` } : { at: m.index, spec: lit })
  }
  for (const m of src.matchAll(/\bimport\.meta\.(glob|resolve)\s*\(\s*/g)) out.push({ at: m.index, spec: null, display: `import.meta.${m[1]}(${firstArgument(src, m.index + m[0].length).trim()})` })
  for (const m of src.matchAll(/\bnew\s+URL\s*\(\s*/g)) {
    const arg = firstArgument(src, m.index + m[0].length)
    // (only a URL made of the module's own address names a file beside it)
    if (!/^\s*,\s*import\.meta\.url\s*[,)]/.test(src.slice(m.index + m[0].length + arg.length, m.index + m[0].length + arg.length + 40))) continue
    const lit = literalOf(arg)
    out.push(lit === null ? { at: m.index, spec: null, display: `new URL(${arg.trim()}, import.meta.url)` } : { at: m.index, spec: /^(?:[a-z][a-z0-9+.-]*:|\/|\.)/i.test(lit) ? lit : `./${lit}` })
  }
  return out.sort((a, b) => a.at - b.at).map(({ spec, display, why }) => ({ spec, display, why }))
}

/** Every file a stylesheet names: `@import` and `url(…)`, outside comments. A data URL holds its own bytes and a fragment
 *  (`url(#blur)`) names an element of the document; neither reaches a file. Same shape as namedModulesOf's */
export function stylesheetModulesOf(text) {
  const css = text.replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, ' '))
  const found = []
  const imports = []
  for (const m of css.matchAll(/@import\s+(?:url\(\s*)?(?:'([^'\n]*)'|"([^"\n]*)"|([^\s'")]+))/g)) { found.push({ at: m.index, spec: m[1] ?? m[2] ?? m[3] }); imports.push([m.index, m.index + m[0].length]) }
  // (an @import's own url( is that import, not a second file)
  for (const m of css.matchAll(/\burl\(\s*(?:'([^'\n]*)'|"([^"\n]*)"|([^\s'")]*))\s*\)/g)) if (!imports.some(([a, b]) => m.index >= a && m.index < b)) found.push({ at: m.index, spec: m[1] ?? m[2] ?? m[3] })
  return found.filter(f => f.spec && !/^(?:data:|#)/i.test(f.spec)).sort((a, b) => a.at - b.at)
    .map(({ spec }) => ({ spec: /^(?:[a-z][a-z0-9+.-]*:|\/|\.)/i.test(spec) ? spec : `./${spec}` }))
}

/** Why an engine file may not name a module so, or null: it is a `node:` module, a relative path that stays inside the
 *  engine or reaches one of ENGINE_ALLOW, or a package ENGINE_PACKAGES lets its directory hold. Anything else is refused:
 *  an alias, a build setting's name (`#imports`), a root-absolute path, a URL, a package out of place */
function whyRefused(file, spec) {
  if (spec.startsWith('node:')) return null
  if (spec.startsWith('./') || spec.startsWith('../')) {
    const target = dropExtension(norm(relative('.', resolve(dirname(file), spec.replace(QUERY, '')))))
    return ENGINE.test(`${target}/`) || ENGINE_ALLOW.includes(target) ? null : `a module outside the engine, and not one of ${ENGINE_ALLOW.join(', ')}`
  }
  if (ALIASES.some(([prefix]) => spec.startsWith(prefix)) || EXACT.has(spec)) return 'an alias: an engine file imports by relative path, which the web\'s pin, a plain page and plain node all resolve'
  const name = packageOf(spec)
  if (name === null) return 'neither a relative path, a node: module nor a package: the engine names a module by one of those alone'
  return ENGINE_PACKAGES.some(p => p.name === name && file.startsWith(p.under)) ? null : 'a package in the engine, but the layout rules\' validator in rules/'
}
const norm = p => p.split('\\').join('/')

/** What the engine files among `files` name that the engine may not. A whitelist: every module a file of the engine names,
 *  in a value import or a type one, in a module, a TypeScript file or a declaration file, by a statement, a call or a
 *  `new URL(…, import.meta.url)`, is a relative path inside the engine or to ENGINE_ALLOW, a `node:` module or an
 *  ENGINE_PACKAGES package under its directory; a module named by a computed specifier is refused, since nothing can say
 *  where it leads. Every file is read from `root` (the repository, by default) */
export function engineViolations(files, { root = '.' } = {}) {
  const out = []
  for (const file of files) {
    if (!ENGINE.test(file) || !(CODE.test(file) || STYLESHEET.test(file))) continue
    const text = readFileSync(resolve(root, file), 'utf8')
    for (const { spec, display, why: given } of STYLESHEET.test(file) ? stylesheetModulesOf(text) : namedModulesOf(text)) {
      if (spec === null) { out.push({ file, spec: display, why: given ?? 'a module named by a computed specifier: the engine\'s imports are literal, so that where they lead can be told' }); continue }
      const why = whyRefused(file, spec)
      if (why !== null) out.push({ file, spec, why })
    }
  }
  return out
}

/** The workspace packages (packages/<name>, `@readarxiv/<name>`) and the other packages each may import: the directions
 *  of the design (§4.8), one way. A package is listed here when it is created; a directory under packages/ that is not
 *  listed is a violation, so the table cannot lag the tree. A package imports another through its entry, `@readarxiv/<name>`,
 *  and never a deep path or a relative one, and it imports nothing of the extension (`src/`, its aliases) or of WXT */
export const PACKAGES = {
  format: [],
  text: [],
  engine: ['format', 'text'],
  typeset: ['format', 'text'],
  translate: ['format', 'text'],
  reader: ['format', 'typeset', 'text', 'ui', 'engine'],
  ui: [],
}
/** A direction PACKAGES allows only under some directories of the importing package: `pkg -> dep -> [directory prefixes]`.
 *  The reader may import the engine for its PDF download alone (the export module, which reads and writes the file with the
 *  engine's object layer, section writer and walk, in its own lazily loaded chunk; PDF-READER §11.12), and its tests */
export const PACKAGE_WITHIN = {
  reader: { engine: ['packages/reader/src/export/', 'packages/reader/tests/export/'] },
}
const SCOPE = '@readarxiv/'
const IN_PACKAGE = /^packages\/([^/]+)\/./
const MANIFEST_DEPENDENCIES = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']

/** a package name the platform layer is made of: WXT and its helpers, and the extension API polyfill */
const isPlatformPackage = name => name === 'wxt' || name.startsWith('@wxt-dev/') || name === 'webextension-polyfill'

/** The second entries of the workspace package `dep` (`@readarxiv/<dep>/<sub>`): the subpaths its manifest's `exports` names
 *  but the engine's transition paths (TRANSITION), which only the old paths and the lab take. None where no manifest is read */
function secondEntriesOf(dep, root) {
  let manifest
  try { manifest = JSON.parse(readFileSync(resolve(root, `packages/${dep}/package.json`), 'utf8')) } catch { return new Set() }
  const exports = manifest.exports && typeof manifest.exports === 'object' ? Object.keys(manifest.exports) : []
  return new Set(exports.filter(k => k.startsWith('./')).map(k => `${SCOPE}${dep}/${k.slice(2)}`).filter(s => !s.startsWith(TRANSITION)))
}

/** Why package `pkg` may not name a module so, or null: a `node:` module, a relative path that stays inside the package, a
 *  package of another origin that is not the platform's, or a `@readarxiv/` package PACKAGES lets it import, by its entry or a
 *  second entry its manifest exports */
function whyPackageRefused(file, pkg, spec, root = '.') {
  if (spec.startsWith('node:')) return null
  if (spec.startsWith('./') || spec.startsWith('../')) {
    const target = dropExtension(norm(relative('.', resolve(dirname(file), spec.replace(QUERY, '')))))
    if (target.startsWith(`packages/${pkg}/`)) return null
    const other = /^packages\/([^/]+)\//.exec(target)
    if (other) return `a relative path into packages/${other[1]}: a package imports another by its entry, ${SCOPE}${other[1]}`
    if (target === 'src' || target.startsWith('src/')) return 'the extension\'s src/: the packages are under the extension, not over it'
    return 'a file outside the package: a package names what it imports by its entry, a package name or a node: module'
  }
  if (ALIASES.some(([prefix]) => spec.startsWith(prefix)) || EXACT.has(spec)) return 'an alias of the extension\'s src/ (@/, ~/, @@/, ~~/): a package resolves by relative path and package name'
  if (spec.startsWith('#') || spec.startsWith('virtual:')) return 'a virtual module of WXT or of a bundler: a package imports only what Node resolves'
  const name = packageOf(spec)
  if (name === null) return 'neither a relative path, a node: module nor a package: a package names a module by one of those alone'
  if (isPlatformPackage(name)) return 'the platform layer (WXT, the extension API): a package is platform-free'
  if (!name.startsWith(SCOPE)) return null
  const dep = name.slice(SCOPE.length)
  if (spec !== name && !secondEntriesOf(dep, root).has(spec)) return `a deep path into ${name}: import its entry, "${name}", or a second entry its manifest exports`
  if (dep === pkg) return 'the package itself by name: it imports its own files by relative path'
  if (!(dep in PACKAGES)) return `${name}, which PACKAGES does not list`
  if (!PACKAGES[pkg].includes(dep)) return `${name}, a direction PACKAGES does not allow (${pkg} may import ${PACKAGES[pkg].length > 0 ? PACKAGES[pkg].map(d => SCOPE + d).join(', ') : 'no other package'})`
  const within = PACKAGE_WITHIN[pkg]?.[dep]
  return !within || within.some(prefix => norm(file).startsWith(prefix)) ? null : `${name}, which ${pkg} may import only under ${within.join(', ')} (PACKAGE_WITHIN)`
}

/** What the files of the workspace packages among `files` name that they may not, and what a package's manifest declares
 *  that it may not: every module a file names (the whole of namedModulesOf, a type-only import included: a consumer's build
 *  resolves a type as it resolves a value), a directory PACKAGES does not list, a manifest not named for its directory or
 *  depending on a package the table forbids, and a hand-written declaration file. Every file is read from `root` */
export function packageViolations(files, { root = '.' } = {}) {
  const out = []
  const unlisted = new Set()
  for (const file of files) {
    const m = IN_PACKAGE.exec(file)
    if (!m) continue
    const pkg = m[1]
    if (!(pkg in PACKAGES)) {
      if (!unlisted.has(pkg)) out.push({ file, spec: `packages/${pkg}`, why: 'a directory under packages/ that PACKAGES does not list: add it, with the packages it may import' })
      unlisted.add(pkg)
      continue
    }
    if (DECLARATION.test(file)) { out.push({ file, spec: file, why: 'a hand-written declaration file: the types of a package are its TypeScript source' }); continue }
    if (file === `packages/${pkg}/package.json`) {
      const manifest = JSON.parse(readFileSync(resolve(root, file), 'utf8'))
      if (manifest.name !== `${SCOPE}${pkg}`) out.push({ file, spec: String(manifest.name), why: `a manifest named for its directory: ${SCOPE}${pkg}` })
      for (const kind of MANIFEST_DEPENDENCIES) {
        for (const dep of Object.keys(manifest[kind] ?? {})) {
          const why = isPlatformPackage(dep) ? 'the platform layer (WXT, the extension API): a package is platform-free'
            : dep.startsWith(SCOPE) && !PACKAGES[pkg].includes(dep.slice(SCOPE.length)) ? `${dep}, a direction PACKAGES does not allow`
              : null
          if (why !== null) out.push({ file, spec: dep, why })
        }
      }
      continue
    }
    if (!(CODE.test(file) || STYLESHEET.test(file))) continue
    const text = readFileSync(resolve(root, file), 'utf8')
    for (const { spec, display, why: given } of STYLESHEET.test(file) ? stylesheetModulesOf(text) : namedModulesOf(text)) {
      if (spec === null) { out.push({ file, spec: display, why: given ?? 'a module named by a computed specifier: the imports of a package are literal, so that where they lead can be told' }); continue }
      const why = whyPackageRefused(file, pkg, spec, root)
      if (why !== null) out.push({ file, spec, why })
    }
  }
  return out
}

/** What names an LLM gateway: AI Gateway's request headers (`cf-aig-…`) and its host. The engine's packages are public and
 *  host-free: a model is asked at the URL and with the headers its host gives (packages/translate adapters/llm.ts), so
 *  the gateway's name, URL and headers live in the host alone */
export const GATEWAY_NAMES = /cf-aig-|gateway\.ai\.cloudflare\.com/i

/** Every line of the files under packages/ among `files` that names an LLM gateway (GATEWAY_NAMES): `{ file, line }`, lines
 *  from 1. Every file is read from `root` as text; a binary one (a NUL in its first 8 KiB) is passed over */
export function gatewayNamesIn(files, { root = '.' } = {}) {
  const out = []
  for (const file of files) {
    if (!file.startsWith('packages/')) continue
    let bytes
    try { bytes = readFileSync(resolve(root, file)) } catch { continue }
    if (bytes.subarray(0, 8192).includes(0)) continue
    bytes.toString('utf8').split('\n').forEach((l, i) => {
      if (GATEWAY_NAMES.test(l)) out.push({ file, line: i + 1 })
    })
  }
  return out
}

/** The file a repository path names as the compiler finds it: the path itself, an extension added, an index file, a
 *  TypeScript source behind a `.js` name; null where there is none */
function sourceOf(path, root) {
  const bare = path.replace(QUERY, '')
  const twins = /\.m?js$/.test(bare) ? [bare.replace(/\.js$/, '.ts'), bare.replace(/\.js$/, '.tsx'), bare.replace(/\.mjs$/, '.mts')] : []
  return [bare, ...EXTENSIONS.map(e => bare + e), ...twins].find(c => isFile(root, c)) ?? null
}

/** The transition paths of the front half that moved from the engine into the engine package (packages/engine/package.json's
 *  `./today/…` exports, each one moved module's): an old path of the engine re-exports its module through one, so a closure
 *  follows it to the module, which is the engine's own code at its new place. Deleted at the cut-over with the old paths */
export const TRANSITION = '@readarxiv/engine/today/'

/** The files `file` imports for their values that the repository holds: aliases, relative paths and the transition paths, no
 *  other package */
function importsOf(file, root) {
  let text
  try { text = readFileSync(resolve(root, file), 'utf8') } catch { return [] }
  const out = []
  for (const spec of valueImportsOf(text)) {
    const local = spec.startsWith(TRANSITION) ? `packages/engine/src/${spec.slice(TRANSITION.length)}` : localPath(file, spec.replace(QUERY, ''))
    const found = local === null ? null : sourceOf(local, root)
    if (found !== null) out.push(found)
  }
  return out
}

/** The entries and every file their value imports reach, once each. A stylesheet or a data file reached is in the closure
 *  and imports nothing; a package (but a module reached by a transition path, TRANSITION) and a `node:` module are not in it.
 *  Throws for an entry the repository does not hold */
export function closureOf(entries, { root = '.' } = {}) {
  const seen = new Set()
  const todo = entries.map(entry => {
    const found = sourceOf(entry, root)
    if (found === null) throw new Error(`${entry}: no such file`)
    return found
  })
  while (todo.length > 0) {
    const file = todo.pop()
    if (seen.has(file)) continue
    seen.add(file)
    if (CODE.test(file)) todo.push(...importsOf(file, root))
  }
  return seen
}

/** The files in the closure of the entries that state they are ported (PORT_STATEMENT), sorted: the licence gate of what a
 *  reader's build would carry */
export function portedInClosure(entries, { root = '.' } = {}) {
  return [...closureOf(entries, { root })].filter(file => statesPort(readFileSync(resolve(root, file), 'utf8'))).sort()
}

const OUTSIDE = /^(?:src|lab)\//
export const trackedFiles = (root = '.') => execFileSync('git', ['-C', root, 'ls-files', '-z'], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\0').filter(Boolean)

/** The engine's modules (code files, no declaration files) that nothing live reaches: neither the closure of the entries, nor
 *  that of the gates, nor that of any file outside the engine, in src/ or lab/, that imports an engine module. That is the
 *  shipped extension and EVERY file of the lab, its bench and its spikes as well as its kept gates: wider than Ruling 33a's
 *  "kept lab gates", since a spike that imports a module keeps it alive for as long as the spike is in the tree. Tests and
 *  scripts are not roots: a module only they reach is parked with its tests.
 *  `files` is the repository's files, by default the ones git tracks. Throws for an entry or a gate the repository does not
 *  hold, so that a typo is not everything unreached */
export function unreached(entries, gates, { root = '.', files = trackedFiles(root) } = {}) {
  const modules = files.filter(f => ENGINE.test(f) && CODE.test(f) && !DECLARATION.test(f))
  const importers = files.filter(f => OUTSIDE.test(f) && !ENGINE.test(f) && CODE.test(f) && !DECLARATION.test(f) && importsOf(f, root).some(g => ENGINE.test(g)))
  const reached = closureOf([...entries, ...gates, ...importers], { root })
  return modules.filter(m => !reached.has(m)).sort()
}

export const coreFiles = () => execFileSync('git', ['ls-files', '-z', 'src'], { encoding: 'utf8' })
  .split('\0')
  .filter(f => f && /\.(m|c)?tsx?$/.test(f) && CORE.some(re => re.test(f)))

export const packageFiles = () => execFileSync('git', ['ls-files', '-z', 'packages'], { encoding: 'utf8' }).split('\0').filter(Boolean)

export const engineFiles = () => execFileSync('git', ['ls-files', '-z', 'src/pdf-reader/engine'], { encoding: 'utf8' })
  .split('\0')
  .filter(f => f && (CODE.test(f) || STYLESHEET.test(f)))

// (the program's path made a URL by node, as the other scripts do: joined to `file://` by hand it equals this module's
// address only for a path a URL spells unchanged, and from a checkout under one with a space in it the gate read nothing
// and passed)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = coreFiles()
  const problems = files.flatMap(file => platformImportsOf(file, readFileSync(file, 'utf8')).map(({ spec, why }) => `${file}: imports ${spec} (${why})`))
  if (problems.length > 0) {
    console.error('The core imports the platform layer (DESIGN §4.2 forbids it; inject the dependency instead):')
    for (const p of problems) console.error(`  ${p}`)
    process.exit(1)
  }
  console.log(`boundary check: ${files.length} core files import no platform module`)
  const engine = engineFiles()
  const found = engineViolations(engine)
  const unexpected = found.filter(v => !movesPending(v))
  if (unexpected.length > 0) {
    console.error(`The engine imports what it may not (an engine file imports the engine, ${ENGINE_ALLOW.join(', ')}, node: modules and, in rules/, the layout rules' validator):`)
    for (const v of unexpected) console.error(`  ${v.file}: imports ${v.spec} (${v.why})`)
    process.exit(1)
  }
  const tolerated = found.length > 0 ? ` (${found.length} imports tolerated until ${[...ENGINE_MOVE_OUT.map(f => `${f} leaves`), ...ENGINE_MOVE_IN.map(m => `${m} enters`)].join(', ')})` : ''
  console.log(`boundary check: ${engine.length} engine files import only the engine, ${ENGINE_ALLOW.length} core modules and the layout rules' validator, by relative path${tolerated}`)
  const packages = packageFiles()
  const stray = packageViolations(packages)
  if (stray.length > 0) {
    console.error('A workspace package imports what its direction forbids (packages import no extension code and no platform module; PACKAGES holds the directions between them):')
    for (const v of stray) console.error(`  ${v.file}: ${v.spec} (${v.why})`)
    process.exit(1)
  }
  console.log(`boundary check: ${packages.length} package files import no extension code, no platform module and only the packages PACKAGES allows, by entry`)
  const gateway = gatewayNamesIn(packages)
  if (gateway.length > 0) {
    console.error('A workspace package names an LLM gateway (its host gives the URL and the headers; the engine names none):')
    for (const g of gateway) console.error(`  ${g.file}:${g.line}`)
    process.exit(1)
  }
  console.log(`boundary check: ${packages.length} package files name no LLM gateway`)
}
