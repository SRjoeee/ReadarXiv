// whether the primary pointer is a finger (`pointer: coarse`), read when asked and never kept
export const coarsePointer = (): boolean => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
