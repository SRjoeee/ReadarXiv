// lay-bench-lib.mjs's types, for its tests (tests/scripts/lay-bench.test.ts)
export declare function pageBytes(page: unknown): string
export declare function digestOf(bytes: string): string
export declare function firstDiff(a: unknown, b: unknown, path?: string): { path: string; a: unknown; b: unknown } | null
export declare function shortOf(v: unknown): string
export declare function armOrder<A extends string>(arms: readonly A[], rounds: number, warm: number): { warm: A[]; timed: A[] }
export declare function rank(values: readonly number[], q: number): number
export interface Round {
  total: number
  p50: number
  p95: number
  p99: number
}
export declare function roundOf(times: readonly number[]): Round
export interface ArmSummary extends Round {
  rounds: number
  min: number
  max: number
  spread: number
}
export declare function armSummary(rounds: readonly Round[]): ArmSummary
export declare function compareArms(base: ArmSummary, head: ArmSummary): { delta: number; change: number; beyondNoise: boolean }
export declare function pairedChange(order: readonly string[], totals: readonly number[], first: string, second: string): { median: number; min: number; max: number; pairs: number }
export interface CpuProfile {
  nodes: { id: number; callFrame: { functionName: string; url: string; lineNumber: number }; children?: number[] }[]
  samples: number[]
  timeDeltas: number[]
}
export declare function mergeProfiles(profiles: readonly CpuProfile[]): CpuProfile & { startTime: number; endTime: number }
export declare function topOfProfile(
  profile: CpuProfile,
  n?: number,
  root?: string,
  locate?: (url: string, line: number) => string | null,
): { all: number; rows: { key: string; self: number; total: number; share: number }[] }
export declare function sharesOfProfile(profile: CpuProfile, names: readonly string[], under?: string | null): Map<string, number>
