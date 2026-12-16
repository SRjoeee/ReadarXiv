// The modern build and its viewer, one dynamic import (kit.ts loadModern): both fetched at once, evaluated in their order
// here, the library first (modern-lib.ts sets the global the viewer reads as it is evaluated). Keep that order.
import { lib } from './modern-lib.ts'
import * as viewer from 'pdfjs-dist/web/pdf_viewer.mjs'

export { lib, viewer }
