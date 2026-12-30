// tex.mjs's types (JavaScript until the engine's port), for the reader's tests

/** AXT-END in the log once LaTeX's \\enddocument has shipped the last page */
export declare const END_TEX: string
/** whether a compile's last pass ran to TeX's own closing lines */
export declare const completeLog: (log: string | null | undefined) => boolean
