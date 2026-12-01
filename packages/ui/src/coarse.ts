// Whether the primary pointer is a finger (`pointer: coarse`): read when asked, never kept; and its changes, told to whoever
// follows them (a tablet given a trackpad, a laptop folded into a tablet), so that a reading follows them
export const coarsePointer = (): boolean => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
/** the primary pointer's changes, at its media query's change: `changed` called, the reading asked again there; the
 *  returned function stops it */
export const onPointerChange = (changed: () => void): (() => void) => {
  const query = globalThis.matchMedia?.('(pointer: coarse)')
  query?.addEventListener('change', changed)
  return () => query?.removeEventListener('change', changed)
}
