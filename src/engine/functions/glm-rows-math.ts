/**
 * A GLM's data with repeated design rows merged, for IRLS. At any coefficients the rows of one x share their mean, so
 * their scores and information are one row's carrying their weights summed and their weighted mean outcome. Merging
 * sums the outcomes exactly before a mean is subtracted from them: signed outcomes that cancel stay cancelled.
 */

import { exactDot, exactSum } from "./exact-residual-math";

/** Outcomes, weights and design columns, as GlmData holds them, with how many rows each merged row stands for. */
export interface MergedRows {
  ys: number[];
  weights: number[];
  design: number[][];
  counts: number[];
}

/** The rows of each distinct design row, in the order each first appears. */
function rowGroups(design: readonly (readonly number[])[], rows: number): number[][] {
  const groups = new Map<string, number[]>();
  Array.from({ length: rows }, (_, row) => row).forEach((row) => {
    const key = JSON.stringify(design.map((column) => column[row] ?? 0));
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [row]);
    else group.push(row);
  });
  return [...groups.values()];
}

/** The weighted mean outcome of a group; the rows' common outcome itself where they share one, which the division
 *  of two rounded sums need not give back (one failure in 2^53 per row would read as two). */
function groupOutcome(ys: readonly number[], weights: readonly number[], group: readonly number[]): number {
  const [first = 0] = group;
  const shared = ys[first] ?? Number.NaN;
  if (group.every((row) => ys[row] === shared)) return shared;
  const groupWeights = group.map((row) => weights[row] ?? 1);
  return (
    exactDot(
      group.map((row) => ys[row] ?? Number.NaN),
      groupWeights,
    ) / exactSum(groupWeights)
  );
}

// The share of its exact value a merged mean's distance to the group's least or greatest outcome may miss by: a
// fit then moves by no more than its settling share, where a mean rounded near an extreme (a few failures among 2^53
// successes) would carry a different count of them.
const MERGED_DISTANCE_SHARE = 2 ** -40;

/** The least and greatest outcome of a group, in one pass (a spread over many rows passes the argument limit). */
const outcomeRange = (ys: readonly number[], group: readonly number[]): [number, number] =>
  group.reduce<[number, number]>(
    ([least, greatest], row) => [Math.min(least, ys[row] ?? Number.NaN), Math.max(greatest, ys[row] ?? Number.NaN)],
    [Infinity, -Infinity],
  );

/** Whether a merged mean's distance from `edge` (rounded from mean − edge) is within its share of the exact one. */
function distanceKept(ys: readonly number[], groupWeights: readonly number[], group: readonly number[], total: number, mean: number, edge: number): boolean {
  const exact = exactDot([...group.map((row) => ys[row] ?? Number.NaN), edge], [...groupWeights, -total]) / total;
  return Math.abs(mean - edge - exact) <= MERGED_DISTANCE_SHARE * Math.abs(exact);
}

/** Whether a group's merged row keeps what its rows hold: a summed weight that is exact, and a mean whose distance
 *  to the group's least and greatest outcome each keeps its share of the exact distance. */
function meanRepresents(ys: readonly number[], weights: readonly number[], group: readonly number[]): boolean {
  const groupWeights = group.map((row) => weights[row] ?? 1);
  const total = exactSum(groupWeights);
  if (!Number.isFinite(total) || exactSum([total, ...groupWeights.map((weight) => -weight)]) !== 0) return false;
  const mean = groupOutcome(ys, weights, group);
  const [least, greatest] = outcomeRange(ys, group);
  if (!Number.isFinite(mean) || least === greatest) return Number.isFinite(mean);
  return [least, greatest].every((edge) => distanceKept(ys, groupWeights, group, total, mean, edge));
}

/** A group kept whole where its summed weight is a double and its mean represents its rows, else split into its
 *  rows: a merged row whose total passes the doubles would lose a fit its rows answer apart. */
const mergeableGroups = (ys: readonly number[], weights: readonly number[], groups: readonly number[][]): number[][] =>
  groups.flatMap((group) => {
    const representable = meanRepresents(ys, weights, group);
    return representable ? [group] : group.map((row) => [row]);
  });

/** Whether a column is nonzero, of one sign, only where a weighted count is 0: the log-likelihood then rises without
 *  end as its coefficient takes those rows' means to 0, so no count fit exists. */
export function countsSeparate(ys: readonly number[], weights: readonly number[], column: readonly number[]): boolean {
  const supported = column.flatMap((x, row) => (x !== 0 && (weights[row] ?? 1) !== 0 ? [row] : []));
  const [first] = supported;
  if (first === undefined) return false;
  const sign = Math.sign(column[first] ?? 0);
  return supported.every((row) => ys[row] === 0 && (weights[row] ?? 1) > 0 && Math.sign(column[row] ?? 0) === sign);
}

/** The data with each repeated pair of design row and outcome merged into its first, its weight the rows' exact sum
 *  (a group whose sum is not exact kept apart): no outcome is averaged, so none is rounded into another. */
export function sharedOutcomeRows(ys: readonly number[], weights: readonly number[], design: readonly (readonly number[])[]): MergedRows {
  const groups = rowGroups([...design, ys], ys.length).flatMap((group) => (isExactTotal(weights, group) ? [group] : group.map((row) => [row])));
  const firsts = groups.map((group) => group[0] ?? 0);
  return {
    ys: firsts.map((row) => ys[row] ?? Number.NaN),
    weights: groups.map((group) => exactSum(group.map((row) => weights[row] ?? 1))),
    design: design.map((column) => firsts.map((row) => column[row] ?? 0)),
    counts: groups.map((group) => group.length),
  };
}

/** Whether a group's weights sum to a finite double exactly. */
function isExactTotal(weights: readonly number[], group: readonly number[]): boolean {
  const groupWeights = group.map((row) => weights[row] ?? 1);
  const total = exactSum(groupWeights);
  return Number.isFinite(total) && exactSum([total, ...groupWeights.map((weight) => -weight)]) === 0;
}

/** The data with each repeated design row merged into its first. */
export function mergedRows(ys: readonly number[], weights: readonly number[], design: readonly (readonly number[])[]): MergedRows {
  const groups = mergeableGroups(ys, weights, rowGroups(design, ys.length));
  const firsts = groups.map((group) => group[0] ?? 0);
  return {
    ys: groups.map((group) => groupOutcome(ys, weights, group)),
    weights: groups.map((group) => (group.length === 1 ? (weights[group[0] ?? 0] ?? 1) : exactSum(group.map((row) => weights[row] ?? 1)))),
    design: design.map((column) => firsts.map((row) => column[row] ?? 0)),
    counts: groups.map((group) => group.length),
  };
}
