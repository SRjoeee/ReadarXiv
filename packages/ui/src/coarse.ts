// Whether the primary pointer is a finger (`pointer: coarse`): read when asked, never kept
export const coarsePointer = (): boolean => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
