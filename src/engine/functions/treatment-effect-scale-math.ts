/**
 * The units TREATMENT.EFFECT fits in. With a constant in every model, predictions do not depend on where a covariate
 * starts or on a power-of-two change of its units, and each arm's POM moves with that arm's outcomes alone. So each covariate is brought near 1,
 * centred (its mean taken of the deviations from an observed value) and brought near 1 again; each arm regression has its own basis, the covariates centred on that arm's rows as its fit weights them;
 * and each arm's outcomes are taken about the outcome of the arm's heaviest row in its fit (its origin, so a constant arm leaves exact zeros)
 * and brought near 1 in their own units. Every scaling is by a power of two, so exact, and the answers are carried
 * back as scaled numbers, so that z, p and the interval can be formed before any rounding into y's units.
 */

import { twoSum } from "./double-double-math";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

/** Each arm's outcomes as the fit sees them. */
export interface ArmOutcomes {
  /** The outcome of each arm's heaviest row, in y's units. */
  origins: [control: number, treated: number];
  /** The power of two each arm's deviations are in. */
  exponents: [control: number, treated: number];
  /** Each row's outcome less its arm's origin, in its arm's units. */
  deviations: number[];
}

/** The power of two at or below the values' largest magnitude, 0 for values all 0. Math.log2 can round up to the next
 *  integer just below a power of two, and dividing by a power above the largest would round small values away. */
export function exponentOf(values: readonly number[]): number {
  const largest = values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  if (largest === 0) return 0;
  const estimate = Math.floor(Math.log2(largest));
  return timesPowerOfTwo(1, estimate) > largest ? estimate - 1 : estimate;
}

const scaledBy = (values: readonly number[], exponent: number): number[] => values.map((value) => timesPowerOfTwo(value, -exponent));
const nearOne = (values: readonly number[]): number[] => scaledBy(values, exponentOf(values));

const rowsIn = (ts: readonly number[], arm: number): number[] => ts.flatMap((t, row) => (t === arm ? [row] : []));

const UNWEIGHTED = (): number => 1;

/** The first of the rows with the largest weight. */
const heaviestOf = (rows: readonly number[], weightOf: (row: number) => number): number =>
  rows.reduce((best, row) => (weightOf(row) > weightOf(best) ? row : best), rows[0] ?? 0);

/** A column centred on the weighted mean of some of its rows. The mean is taken of the deviations from the heaviest of
 *  those rows, which are exact for close values, so that a sum of large values cannot lose the differences between
 *  them; and it is weighted as the fit is, so that rows of vanishing weight cannot leave the fit's constant and slope
 *  entangled. */
function centredOn(column: readonly number[], rows: readonly number[], weightOf: (row: number) => number = UNWEIGHTED): number[] {
  const origin = column[heaviestOf(rows, weightOf)] ?? 0;
  const deviations = column.map((x) => x - origin);
  const total = rows.reduce((sum, row) => sum + weightOf(row), 0);
  const centre = rows.reduce((sum, row) => sum + weightOf(row) * (deviations[row] ?? 0), 0) / total;
  return deviations.map((d) => d - centre);
}

/** A covariate brought near 1 first, so that its deviations cannot overflow, then centred and brought near 1. */
export function preparedColumn(column: readonly number[]): number[] {
  return nearOne(
    centredOn(
      nearOne(column),
      column.map((_, row) => row),
    ),
  );
}

/** One arm's regression columns at every row: the constant, then each covariate as given brought near 1, centred on
 *  the arm's rows weighted as the arm's fit weights them (not the pooled mean first, whose rounding can merge the arm's
 *  close values) and brought near 1 by the arm's rows. A row the arm's predictions are not needed at (neither the arm's
 *  own nor in the population) takes the arm's first value instead, so that a far value there cannot overflow the basis
 *  or shrink the arm's own. */
export function armColumns(
  columns: readonly number[][],
  ts: readonly number[],
  arm: number,
  needed: readonly boolean[],
  weights: readonly number[],
): number[][] {
  const rows = rowsIn(ts, arm);
  const usedAt = (column: readonly number[]): number[] => column.map((x, row) => (needed[row] === true || ts[row] === arm ? x : (column[rows[0] ?? 0] ?? 0)));
  const weightOf = (row: number): number => weights[row] ?? 0;
  const centred = columns.map((column) => centredOn(nearOne(usedAt(column)), rows, weightOf));
  const scaled = centred.map((column) => scaledBy(column, exponentOf(rows.map((row) => column[row] ?? 0))));
  return [ts.map(() => 1), ...scaled];
}

/** One arm's outcomes about that of its heaviest row, whose neighbours the fit leans on, near 1, with the power of two
 *  they are in. */
function armDeviations(ys: readonly number[], weights: readonly number[]): { origin: number; exponent: number; deviations: number[] } {
  const scale = exponentOf(ys);
  const origin =
    ys[
      heaviestOf(
        ys.map((_, k) => k),
        (k) => weights[k] ?? 0,
      )
    ] ?? 0;
  const centred = scaledBy(ys, scale).map((y) => y - timesPowerOfTwo(origin, -scale));
  const second = exponentOf(centred);
  return { origin, exponent: scale + second, deviations: scaledBy(centred, second) };
}

/** Each arm's outcomes as its fit sees them, given the weight each row's arm regression gives it. */
export function armOutcomes(ys: readonly number[], ts: readonly number[], weights: readonly number[]): ArmOutcomes {
  const arms = [0, 1].map((arm) => {
    const rows = rowsIn(ts, arm);
    const pick = (values: readonly number[]): number[] => rows.map((row) => values[row] ?? 0);
    return { rows, ...armDeviations(pick(ys), pick(weights)) };
  });
  const deviations = new Array<number>(ys.length).fill(0);
  arms.forEach((arm) => arm.rows.forEach((row, k) => (deviations[row] = arm.deviations[k] ?? 0)));
  const [control, treated] = [arms[0], arms[1]];
  return { origins: [control?.origin ?? 0, treated?.origin ?? 0], exponents: [control?.exponent ?? 0, treated?.exponent ?? 0], deviations };
}

/** A scaled number with its mantissa in [1, 2) (or 0), so that quotients and sums of mantissas cannot overflow. */
export function normalisedScaled({ mantissa, exponent }: ScaledNumber): ScaledNumber {
  const shift = exponentOf([mantissa]);
  return { mantissa: timesPowerOfTwo(mantissa, -shift), exponent: exponent + shift };
}

const scaled = (value: number): ScaledNumber => normalisedScaled({ mantissa: value, exponent: 0 });

/** A sum that keeps what each addition rounds away and adds it back, so a small term beside two large ones that
 *  cancel survives. */
export function compensatedSum(values: readonly number[]): number {
  const total = values.reduce(
    ({ sum, carry }, value) => {
      const [next, error] = twoSum(sum, value);
      return { sum: next, carry: carry + error };
    },
    { sum: 0, carry: 0 },
  );
  return total.sum + total.carry;
}

/** Σ wᵢxᵢ / n, the x brought near 1 first and added with compensation, so that neither a far x overflows the sum nor
 *  two far ones that cancel take a near one with them. */
export function weightedMean(values: readonly number[], weights: readonly number[]): number {
  const exponent = exponentOf(values);
  const terms = values.map((x, i) => (weights[i] ?? 0) * timesPowerOfTwo(x, -exponent));
  return timesPowerOfTwo(compensatedSum(terms) / values.length, exponent);
}

/** The sum of scaled numbers, in the units of the largest exponent among them. */
function sumOf(terms: readonly ScaledNumber[]): ScaledNumber {
  const exponents = terms.filter((term) => term.mantissa !== 0).map((term) => term.exponent);
  const exponent = exponents.length > 0 ? Math.max(...exponents) : 0;
  return normalisedScaled({ mantissa: compensatedSum(terms.map((term) => timesPowerOfTwo(term.mantissa, term.exponent - exponent))), exponent });
}

/** The effect, POM0 and POM1 from the POMs about each arm's origin: each POM its origin plus its own, the effect the
 *  origins' difference plus theirs. */
export function estimatesOf({ origins: [control, treated], exponents: [x0, x1] }: ArmOutcomes, [d0 = 0, d1 = 0]: readonly number[]): ScaledNumber[] {
  const [o0, o1] = [scaled(control), scaled(treated)];
  const negative = (term: ScaledNumber): ScaledNumber => ({ mantissa: -term.mantissa, exponent: term.exponent });
  const [p0, p1] = [
    { mantissa: d0, exponent: x0 },
    { mantissa: d1, exponent: x1 },
  ];
  return [sumOf([o1, negative(o0), p1, negative(p0)]), sumOf([o0, p0]), sumOf([o1, p1])];
}
