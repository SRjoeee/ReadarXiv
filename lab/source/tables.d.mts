// tables.mjs's types, for its tests (tests/lab/text-symbols.test.ts) and the release check
export declare const COPY: string
export declare function encodingsOf(fonttext: string): string[]
export declare function declarationsOf(
  files: Readonly<Record<string, string>>,
): { file: string; name: string; enc: string; kind: 'symbol' | 'command' | 'accent'; char?: string; uses?: string }[]
export declare function kernelSymbolsOf(files: Readonly<Record<string, string>>): Map<string, string>
export declare function differencesOf(table: Readonly<Record<string, string>>, files: Readonly<Record<string, string>>): string[]
export declare function filesIn(dir: string): Record<string, string>
export declare function tableSource(table: Map<string, string>): string
