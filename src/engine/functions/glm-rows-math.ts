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

/** The weighted mean outcome of a group, rounded once; a single row's own outcome. */
function groupOutcome(ys: readonly number[], weights: readonly number[], group: readonly number[]): number {
  const [first = 0] = group;
  if (group.length === 1) return ys[first] ?? Number.NaN;
  const groupWeights = group.map((row) => weights[row] ?? 1);
  return (
    exactDot(
      group.map((row) => ys[row] ?? Number.NaN),
      groupWeights,
    ) / exactSum(groupWeights)
  );
}

/** Whether a group's mean outcome keeps what its rows hold: a double, and strictly between its least and greatest
 *  outcome where they differ, since a mean rounded onto one of them (a lone failure among 2^53 successes) erases the
 *  others and with them the fit its rows answer apart. */
function meanRepresents(ys: readonly number[], weights: readonly number[], group: readonly number[]): boolean {
  const mean = groupOutcome(ys, weights, group);
  const outcomes = group.map((row) => ys[row] ?? Number.NaN);
  const [least, greatest] = [Math.min(...outcomes), Math.max(...outcomes)];
  return Number.isFinite(mean) && (least === greatest || (mean > least && mean < greatest));
}

/** A group kept whole where its summed weight is a double and its mean represents its rows, else split into its
 *  rows: a merged row whose total passes the doubles would lose a fit its rows answer apart. */
const mergeableGroups = (ys: readonly number[], weights: readonly number[], groups: readonly number[][]): number[][] =>
  groups.flatMap((group) => {
    const representable = Number.isFinite(exactSum(group.map((row) => weights[row] ?? 1))) && meanRepresents(ys, weights, group);
    return representable ? [group] : group.map((row) => [row]);
  });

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
