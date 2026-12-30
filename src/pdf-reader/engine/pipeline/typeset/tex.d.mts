// tex.mjs's types (JavaScript until the engine's port), for the reader's tests

/** AXT-END in the log at the document's end (completeLog): every compile carries it */
export declare const END_TEX: string
/** whether a compile's last pass reached the document's end (END_TEX's AXT-END) */
export declare const completeLog: (log: string | null | undefined) => boolean
