// Whether the host's build is made with the glance (prototype): one constant, by which every line the reader's other files have
// for the glance is kept out of a build without it. The lines go with the switch: `GLANCE` finds them all.

declare const __AXT_GLANCE__: boolean | undefined
/** false in a build that defines `__AXT_GLANCE__` false: what stands behind it is dropped by the bundler, and the build's files
 *  are, byte for byte, those of a reader the glance was never written into. A build that defines none (a host that takes the
 *  reader as it is, the tests) has the glance its host gives */
export const GLANCE = typeof __AXT_GLANCE__ === 'undefined' || __AXT_GLANCE__
