// The modern build's library, set as `globalThis.pdfjsLib` once it is evaluated: PDF.js's viewer module reads it as it is
// evaluated in turn. A module of its own so that modern.ts can import both statically: a module's imports are evaluated in
// their order, so this one runs before the viewer's, and the two are fetched together (kit.ts loadModern).
import * as lib from 'pdfjs-dist'

;(globalThis as { pdfjsLib?: unknown }).pdfjsLib = lib
export { lib }
