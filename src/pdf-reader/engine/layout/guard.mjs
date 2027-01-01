// Moved whole into the engine package (packages/engine/src/compile/guard.ts); this path re-exports it through its transition
// path for what still imports it here. The cut-over deletes the path and the package's transition exports.
export { pagesOfLog, texLiveOf, texLiveOfPdf, compilerOfPdf, texRan, whyText, limitOf, firstError } from '@readarxiv/engine/today/compile/guard.ts'
