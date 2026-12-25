/**
 * PANELOLS's exact scores with effects taken out, so a score the within fit makes 0 stays 0 however demeaning rounds.
 * One effect: each value read as a whole number times its group's size less the group's total, nᵍ·x̃, weighted by
 * (L/nᵍ)², L the sizes' least common multiple, so XᵀWX is L²·X̃ᵀX̃ and each weighted row times its refitted residual is
 * L²·x̃ẽ; L² cancels between G⁻¹ and the sums. Both effects: y refitted on the regressors beside entity and period
 * indicators, one period left out in each connected part of the panel, whose residuals are the within ones (FWL), and
 * only the regressors' coordinates kept. Pure.
 */

import { bitLength } from "./dyadic-sum-math";
import {
  columnBits,
  exactDesign,
  isExactWorkAffordable,
  refittedFit,
  wholeColumn,
  type ExactDesign,
  type ExactScoreInputs,
  type WholeColumn,
} from "./exact-scores-math";
import { greatestCommonDivisor } from "./number-theory-math";
import type { PanelEffects } from "./panel-within-math";

/** Observations grouped by one effect: each one's group from 0 to count − 1. */
interface Grouping {
  groups: readonly number[];
  count: number;
}

const leastMultiple = (a: bigint, b: bigint): bigint => (a / greatestCommonDivisor(a, b)) * b;

/** Each group's count of observations, at least 1. */
function groupSizes({ groups, count }: Grouping): bigint[] {
  const sizes = Array.from({ length: count }, () => 0n);
  groups.forEach((group) => {
    sizes[group] = (sizes[group] ?? 0n) + 1n;
  });
  return sizes.map((size) => (size === 0n ? 1n : size));
}

/** The column's whole numbers, each times its group's size less its group's total: nᵍ times its deviation. */
function centred(column: WholeColumn, { groups, count }: Grouping, sizes: readonly bigint[]): WholeColumn {
  const totals = Array.from({ length: count }, () => 0n);
  column.integers.forEach((value, i) => {
    const group = groups[i] ?? 0;
    totals[group] = (totals[group] ?? 0n) + value;
  });
  const integers = column.integers.map((value, i) => (sizes[groups[i] ?? 0] ?? 1n) * value - (totals[groups[i] ?? 0] ?? 0n));
  return { integers, power: column.power };
}

// A centred value is a difference of two numbers each within the group's size times the widest value.
const DIFFERENCE_BIT = 1;

/** The bits of the widest whole number of the values once centred: their own, the largest group size's and a sign's. */
const centredBits = (values: readonly number[], sizes: readonly bigint[]): number =>
  columnBits(values) + bitLength(sizes.reduce((largest, size) => (size > largest ? size : largest), 1n)) + DIFFERENCE_BIT;

/** One effect's exact scores: null past the work budget for `sumRows` rows of sums, or where G is exactly singular. */
export function oneWayInputs(columns: readonly (readonly number[])[], ys: readonly number[], grouping: Grouping, sumRows: number): ExactScoreInputs | null {
  const sizes = groupSizes(grouping);
  const common = sizes.reduce(leastMultiple, 1n);
  const widest = columns.reduce((bits, column) => Math.max(bits, centredBits(column, sizes)), 1);
  const shape = { size: columns.length, count: ys.length, widest, weightBits: 2 * bitLength(common), factorBits: centredBits(ys, sizes), refitted: true };
  if (!isExactWorkAffordable(shape, sumRows)) return null;
  const weights = grouping.groups.map((group) => (common / (sizes[group] ?? 1n)) ** 2n);
  const exact = exactDesign(
    columns.map((column) => centred(wholeColumn(column), grouping, sizes)),
    weights,
  );
  return exact === null ? null : { exact, ...refittedFit(exact, centred(wholeColumn(ys), grouping, sizes)) };
}

/** The root of `node`, every node on the way pointed at it. */
function rootOf(parents: number[], node: number): number {
  const root = parents[node] === node ? node : rootOf(parents, parents[node] ?? node);
  parents[node] = root;
  return root;
}

/** For each period, whether its indicator is left out: the first period of each connected part of the panel, entities
 *  and periods joined by the observations, whose indicators sum to its entities'. */
function droppedPeriods(entities: readonly number[], times: readonly number[], effects: PanelEffects): boolean[] {
  const parents = Array.from({ length: effects.entityCount + effects.timeCount }, (_, node) => node);
  entities.forEach((entity, i) => {
    parents[rootOf(parents, entity)] = rootOf(parents, effects.entityCount + (times[i] ?? 0));
  });
  const seen = new Set<number>();
  return Array.from({ length: effects.timeCount }, (_, period) => {
    const root = rootOf(parents, effects.entityCount + period);
    const first = !seen.has(root);
    seen.add(root);
    return first;
  });
}

const indicator = (labels: readonly number[], label: number): number[] => labels.map((value) => (value === label ? 1 : 0));

/** Every entity's indicator, then each period's but the one left out in its part of the panel. */
function effectIndicators(effects: PanelEffects, times: readonly number[]): number[][] {
  const dropped = droppedPeriods(effects.entities, times, effects);
  const entityColumns = Array.from({ length: effects.entityCount }, (_, entity) => indicator(effects.entities, entity));
  const periodColumns = Array.from({ length: effects.timeCount }, (_, period) => period).filter((period) => !dropped[period]);
  return [...entityColumns, ...periodColumns.map((period) => indicator(times, period))];
}

/** The design's coordinates only for its first `size` columns: the regressors', the indicators' left out. */
const leadingCoordinates = (exact: ExactDesign, size: number): ExactDesign => ({ ...exact, adjugate: exact.adjugate.slice(0, size) });

/** Both effects' exact scores, from y refitted on the regressors and the indicators: null past the work budget for
 *  `sumRows` rows of sums, checked at the most indicators a panel can have before any is formed, or where G is exactly
 *  singular. */
export function twoWayInputs(
  columns: readonly (readonly number[])[],
  ys: readonly number[],
  effects: PanelEffects,
  times: readonly number[],
  sumRows: number,
): ExactScoreInputs | null {
  const widest = columns.reduce((bits, column) => Math.max(bits, columnBits(column)), 1);
  const size = columns.length + effects.entityCount + effects.timeCount - 1;
  if (!isExactWorkAffordable({ size, count: ys.length, widest, weightBits: 0, factorBits: columnBits(ys), refitted: true }, sumRows)) return null;
  const exact = exactDesign([...columns, ...effectIndicators(effects, times)].map(wholeColumn));
  if (exact === null) return null;
  const { factors, coefficients } = refittedFit(exact, wholeColumn(ys));
  const leading = { ...coefficients, integers: coefficients.integers.slice(0, columns.length), powers: coefficients.powers.slice(0, columns.length) };
  return { exact: leadingCoordinates(exact, columns.length), factors, coefficients: leading };
}

/** The panel's exact scores with its effects taken out, as PanelOLS takes them: null where no effect is, past the
 *  budget, or where G is exactly singular. */
export function effectsInputs(columns: readonly (readonly number[])[], ys: readonly number[], effects: PanelEffects, sumRows: number): ExactScoreInputs | null {
  const { times } = effects;
  if (effects.entityEffects && effects.timeEffects && times) return twoWayInputs(columns, ys, effects, times, sumRows);
  if (effects.entityEffects) return oneWayInputs(columns, ys, { groups: effects.entities, count: effects.entityCount }, sumRows);
  if (effects.timeEffects && times) return oneWayInputs(columns, ys, { groups: times, count: effects.timeCount }, sumRows);
  return null;
}
