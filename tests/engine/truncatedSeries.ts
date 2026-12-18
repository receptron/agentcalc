// Reading and summing truncated Taylor series, for the suites that work a recurrence beside the engine's.

import type { Series } from "../../src/engine/functions/taylor-series-math.ts";

/** Coefficient k of a series, 0 past its end. */
export const at = (series: Series, k: number): number => series[k] ?? 0;

/** Σ_{j=from}^{to} term(j), summed in order from 0. */
export const sumOver = (from: number, to: number, term: (j: number) => number): number =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => term(from + i)).reduce((total, value) => total + value, 0);
