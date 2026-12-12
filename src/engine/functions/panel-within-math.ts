/**
 * The within transformation of PanelOLS: each column less its entity's mean (entity effects), its
 * period's mean (time effects), or, with both, less its entity's mean and then projected off the
 * period indicators as they are left after that, which is exact for an unbalanced panel too. The
 * effects take linearmodels' count from the residual degrees of freedom: entities + periods − 1 with
 * both, which exceeds their rank by one for each further part of a panel that falls apart.
 */

import { orthogonalise } from "./linest-math";
import { dot, projectedOut } from "./projection";

/** Each observation's entity and period as indexes, their counts, and which effects are included. */
export interface PanelEffects {
  entities: readonly number[];
  entityCount: number;
  times: readonly number[] | null;
  timeCount: number;
  entityEffects: boolean;
  timeEffects: boolean;
}

// A regressor the effects leave with less than this share of its size is absorbed by them.
const ABSORBED_SHARE = 1e-9;

function demeanOnce(values: readonly number[], groups: readonly number[], count: number): number[] {
  const sums = Array.from({ length: count }, () => 0);
  const sizes = Array.from({ length: count }, () => 0);
  values.forEach((value, row) => {
    const group = groups[row] ?? 0;
    sums[group] = (sums[group] ?? 0) + value;
    sizes[group] = (sizes[group] ?? 0) + 1;
  });
  return values.map((value, row) => value - (sums[groups[row] ?? 0] ?? 0) / (sizes[groups[row] ?? 0] ?? 1));
}

/** Each value less its group's mean, a second pass taking out what rounding of the first left. */
export const demeaned = (values: readonly number[], groups: readonly number[], count: number): number[] =>
  demeanOnce(demeanOnce(values, groups, count), groups, count);

/** With both effects: each column less its entity's mean, projected off the period indicators so
 *  demeaned. */
function twoWay(columns: number[][], effects: PanelEffects, times: readonly number[]): { columns: number[][]; rank: number } {
  const indicators = Array.from({ length: effects.timeCount }, (_, period) =>
    demeaned(
      times.map((time) => (time === period ? 1 : 0)),
      effects.entities,
      effects.entityCount,
    ),
  );
  const { basis, squaredLengths } = orthogonalise(indicators, false);
  const within = columns.map((column) => projectedOut(basis, squaredLengths, demeaned(column, effects.entities, effects.entityCount)).residual);
  return { columns: within, rank: effects.entityCount + effects.timeCount - 1 };
}

/** The columns with the effects taken out, and the effects' rank. */
export function withinTransform(columns: number[][], effects: PanelEffects): { columns: number[][]; rank: number } {
  const { times } = effects;
  if (effects.entityEffects && effects.timeEffects && times) return twoWay(columns, effects, times);
  if (effects.entityEffects) return { columns: columns.map((column) => demeaned(column, effects.entities, effects.entityCount)), rank: effects.entityCount };
  if (effects.timeEffects && times) return { columns: columns.map((column) => demeaned(column, times, effects.timeCount)), rank: effects.timeCount };
  return { columns, rank: 0 };
}

/** Whether the effects take (almost) all of a column: what is left is below ABSORBED_SHARE of it. */
export const isAbsorbed = (original: readonly number[], within: readonly number[]): boolean =>
  Math.sqrt(dot(within, within)) <= ABSORBED_SHARE * Math.sqrt(dot(original, original));

/** Whether every effect group lies within one cluster, as linearmodels' `_is_effect_nested`. */
export function isNested(effectGroups: readonly number[], clusters: readonly number[]): boolean {
  const clusterOf = new Map<number, number>();
  return effectGroups.every((group, row) => {
    const cluster = clusters[row] ?? 0;
    const seen = clusterOf.get(group) ?? cluster;
    clusterOf.set(group, seen);
    return seen === cluster;
  });
}
