/**
 * The rules of SHIFT and RANKS, as pandas' `shift` and `rank` compute them. A point with nothing at
 * its distance, or a missing point's rank, is #N/A where pandas writes NaN.
 */

import { NA_ERROR, NUM_ERROR, VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { isMissing } from "./series-fill-math";

/** pandas `shift(periods, fill_value)`: each point takes the cell `periods` before it (after it, for a
 *  negative distance), or `fill` where there is none. A distance that is not whole is #NUM!. */
export function shifted(cells: readonly CellValue[], periods: number, fill: CellValue = NA_ERROR): CellValue[] | SpreadsheetError {
  if (!Number.isInteger(periods)) return NUM_ERROR;
  return cells.map((_cell, index) => {
    const source = index - periods;
    return source >= 0 && source < cells.length ? (cells[source] ?? fill) : fill;
  });
}

/** RANKS' tie rules, pandas `rank(method=…)`. */
export type RankMethod = "average" | "min" | "max" | "first" | "dense";
export const RANK_METHODS: readonly RankMethod[] = ["average", "min", "max", "first", "dense"];

export const isRankMethod = (name: string): name is RankMethod => RANK_METHODS.some((method) => method === name);

interface RankedPoint {
  index: number;
  value: number;
}

/** The points that are present, or the error that answers: another error is the answer, and a present
 *  point that is not a number is #VALUE!. */
function presentPoints(cells: readonly CellValue[]): RankedPoint[] | SpreadsheetError {
  const present = cells.map((cell, index) => ({ cell, index })).filter(({ cell }) => !isMissing(cell));
  const failed = present.find(({ cell }) => isSpreadsheetErrorValue(cell));
  if (failed && isSpreadsheetErrorValue(failed.cell)) return failed.cell;
  if (!present.every(({ cell }) => typeof cell === "number")) return VALUE_ERROR;
  return present.map(({ cell, index }) => ({ index, value: typeof cell === "number" ? cell : 0 }));
}

/** The points in rank order, ties in the order they appear. */
const inRankOrder = (points: readonly RankedPoint[], ascending: boolean): RankedPoint[] =>
  points.toSorted((a, b) => (ascending ? a.value - b.value : b.value - a.value) || a.index - b.index);

/** Runs of equal values in rank order. */
function tiedRuns(ordered: readonly RankedPoint[]): RankedPoint[][] {
  return ordered.reduce<RankedPoint[][]>((runs, point) => {
    const last = runs.at(-1);
    if (last && last[0]?.value === point.value) last.push(point);
    else runs.push([point]);
    return runs;
  }, []);
}

/** The rank of the `offset`-th point of a run whose first position (1-based) is `first`. */
function rankInRun(method: RankMethod, first: number, size: number, offset: number, runNumber: number): number {
  if (method === "min") return first;
  if (method === "max") return first + size - 1;
  if (method === "first") return first + offset;
  if (method === "dense") return runNumber;
  return first + (size - 1) / 2;
}

/** pandas `rank(method, ascending, na_option="keep", pct)` over a series: a missing point (blank or #N/A)
 *  ranks #N/A and takes no position. As a fraction (pct), each rank is divided by the number of ranked
 *  points, or for "dense" by the number of distinct values. */
export function ranked(cells: readonly CellValue[], method: RankMethod, ascending: boolean, pct = false): CellValue[] | SpreadsheetError {
  const points = presentPoints(cells);
  if (isSpreadsheetErrorValue(points)) return points;
  const ranks: CellValue[] = cells.map(() => NA_ERROR);
  const runs = tiedRuns(inRankOrder(points, ascending));
  const divisor = !pct ? 1 : method === "dense" ? runs.length : points.length;
  runs.reduce((first, run, runIndex) => {
    run.forEach((point, offset) => (ranks[point.index] = rankInRun(method, first, run.length, offset, runIndex + 1) / divisor));
    return first + run.length;
  }, 1);
  return ranks;
}
