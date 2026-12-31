// Whether f is finite and moderate across [a, b], so a quadrature of it is a fair check on F(b) − F(a).

import { valueAt } from "./symbolicIntegralChecks.ts";

const GRID = 40;
// Past this the quadrature of a near-singular f is no check on F.
const LARGEST_SAMPLE = 1e6;

// A pole between two grid points shows only as a peak of |f|; this many finer grids around it reach past
// LARGEST_SAMPLE for a simple pole of small weight.
const REFINEMENTS = 5;

interface Grid {
  points: number[];
  values: number[];
}

const moderate = (value: unknown): value is number => typeof value === "number" && Math.abs(value) < LARGEST_SAMPLE;

/** f on GRID + 1 points over [a, b]; undefined where some value is not moderate. */
export function moderateGrid(body: string, a: number, b: number): Grid | undefined {
  const points = Array.from({ length: GRID + 1 }, (_, k) => a + ((b - a) * k) / GRID);
  const values = points.map((at) => valueAt(body, at));
  return values.every(moderate) ? { points, values } : undefined;
}

/** The indices where |f| is at least its neighbours' and above the one before; an end has one neighbour. */
export function peaks(values: readonly number[]): number[] {
  const sizes = values.map(Math.abs);
  return sizes.flatMap((size, k) => (size > (sizes[k - 1] ?? -Infinity) && size >= (sizes[k + 1] ?? -Infinity) ? [k] : []));
}

/** f moderate on finer grids over the two cells beside `peak`, each time around the largest |f| of the last. */
function moderateNear(body: string, grid: Grid, peak: number, refinements: number): boolean {
  if (refinements === 0) return true;
  const inner = moderateGrid(body, grid.points[Math.max(peak - 1, 0)] ?? Number.NaN, grid.points[Math.min(peak + 1, GRID)] ?? Number.NaN);
  if (inner === undefined) return false;
  const largest = inner.values.reduce((best, value, k) => (Math.abs(value) > Math.abs(inner.values[best] ?? 0) ? k : best), 0);
  return moderateNear(body, inner, largest, refinements - 1);
}

/** f finite and moderate on a grid over [a, b] and around each peak of |f|, so INTEGRATE's value is a fair check. A
 *  heuristic: a pole a larger smooth term hides, with no peak of |f| beside it on the grid, or one too light to pass
 *  LARGEST_SAMPLE on the last grid, is not caught. */
export function finiteAcross(body: string, a: number, b: number): boolean {
  const grid = moderateGrid(body, a, b);
  return grid !== undefined && peaks(grid.values).every((peak) => moderateNear(body, grid, peak, REFINEMENTS));
}
