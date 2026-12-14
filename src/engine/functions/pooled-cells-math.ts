/**
 * The pooled cells of a fixed or random-effects row: the weighted mean of the effects with weights 1/(vᵢ + τ²),
 * its 95% interval from 1/Σw, and each study's share of the weights, every one rounded to a double once.
 *
 * At a τ² that is a short fraction (0, or a double) the sums are exact. DL's τ² is an exact fraction whose
 * denominator is as long as all the weights' together, so pooling at it directly would make every weight as
 * long: it is bracketed instead between two fractions over a power of two, and since every weight falls as τ²
 * grows, each cell is bounded by its values at the bracket's ends taken the right way round. The bracket is
 * narrowed until every cell's bounds round to the same double, and at the last the cells are pooled exactly.
 * Pure.
 */

import { isEvenDouble } from "./double-bits-math";
import { nearestEndOf } from "./exact-interval-math";
import { nearestOf, over, plus, ratio, UNIT_EXPONENT, type Rational } from "./exactRational";
import { inverseSums, nearestQuotients, scaledBy } from "./inverse-sums-math";
import type { ExactStudies } from "./meta-pooling-math";

// DL's τ² is first bracketed to this many significant binary digits, twice as many each time it is not enough.
const FIRST_TAU2_BITS = 128n;
// Past this the cells are pooled at τ² exactly; only a cell lying exactly on a halfway point gets this far.
const MOST_TAU2_BITS = 1n << 12n;
// Pooling at τ² exactly multiplies every distinct denominator, each as long as τ²'s and a variance's together;
// past this many binary digits in all (well inside a BigInt's limit) a cell still undecided is taken to lie on
// its halfway point, which is how it gets that far, and goes to the even double.
const EXACT_POOLING_BITS = 1n << 26n;
const UNIT = ratio(1n << BigInt(UNIT_EXPONENT), 1n);

export interface PooledCells {
  mean: number;
  lower: number;
  upper: number;
  shares: number[];
}

/** At τ² = p/q units each weight is q·2^1074/dᵢ, dᵢ = Vᵢ·q + p. total is Σw/2^1074; positive and negative are
 *  Σw·e over the effects above and below 0, in units of 2^−1074 divided by 2^1074, so the mean is their sum
 *  over total. */
interface WeightSums {
  scale: bigint;
  denominators: readonly bigint[];
  total: Rational;
  positive: Rational;
  negative: Rational;
}

function weightSumsAt({ effects, variances }: ExactStudies, tau2: Rational): WeightSums {
  const denominators = variances.map((variance) => variance * tau2.denominator + tau2.numerator);
  const sums = inverseSums(denominators, (index) => {
    const effect = effects[index] ?? 0n;
    return [1n, effect > 0n ? effect : 0n, effect < 0n ? effect : 0n];
  });
  const [one = 0n, positive = 0n, negative = 0n] = sums.numerators;
  const scaled = (numerator: bigint): Rational => scaledBy(tau2.denominator * numerator, sums.denominator, sums.exponent);
  return { scale: tau2.denominator, denominators, total: scaled(one), positive: scaled(positive), negative: scaled(negative) };
}

/** mean − or + critical·√(1/Σw), the mean in units of 2^−1074 and 1/Σw = 2^1074/total in units of 2^−2148. */
const endOf = (mean: Rational, total: Rational, critical: number, direction: number): number => nearestEndOf(mean, over(UNIT, total), critical, direction);

/** The cells at least and at most, pooled at a τ² between the one `low` was summed at and the one `high` was
 *  (the same, for an exact τ²): weights are largest at the lower τ², so Σw, the effects above 0 and those below
 *  are each bounded by their sums at the two ends. */
function boundsOf(low: WeightSums, high: WeightSums, critical: number): [PooledCells, PooledCells] {
  const [leastTotal, mostTotal] = [high.total, low.total];
  const [leastSum, mostSum] = [plus(high.positive, low.negative), plus(low.positive, high.negative)];
  const leastMean = over(leastSum, leastSum.numerator >= 0n ? mostTotal : leastTotal);
  const mostMean = over(mostSum, mostSum.numerator >= 0n ? leastTotal : mostTotal);
  const least = {
    mean: nearestOf(leastMean, UNIT_EXPONENT),
    lower: endOf(leastMean, leastTotal, critical, -1),
    upper: endOf(leastMean, mostTotal, critical, 1),
    shares: nearestQuotients(over(ratio(high.scale, 1n), mostTotal), high.denominators),
  };
  const most = {
    mean: nearestOf(mostMean, UNIT_EXPONENT),
    lower: endOf(mostMean, mostTotal, critical, -1),
    upper: endOf(mostMean, leastTotal, critical, 1),
    shares: nearestQuotients(over(ratio(low.scale, 1n), leastTotal), low.denominators),
  };
  return [least, most];
}

/** Bounds on the cells pooled at any τ² from `low` to `high` (units of 2^−1074), each rounded to a double. */
export const cellsBetween = (studies: ExactStudies, low: Rational, high: Rational, critical: number): [PooledCells, PooledCells] =>
  boundsOf(weightSumsAt(studies, low), weightSumsAt(studies, high), critical);

/** The cells pooled at τ² exactly, in units of 2^−1074: best for a τ² that is a short fraction. */
export function cellsAt(studies: ExactStudies, tau2: Rational, critical: number): PooledCells {
  const sums = weightSumsAt(studies, tau2);
  return boundsOf(sums, sums, critical)[0];
}

/** τ² (above 0) between two fractions over a power of two `bits` significant digits long, the same one twice
 *  when τ² is one. */
function tau2Bracket(tau2: Rational, bits: bigint): [Rational, Rational] {
  const digits = BigInt(tau2.numerator.toString(2).length - tau2.denominator.toString(2).length);
  const shift = bits - digits;
  const [top, bottom] = shift >= 0n ? [tau2.numerator << shift, tau2.denominator] : [tau2.numerator, tau2.denominator << -shift];
  const floor = top / bottom;
  const overPower = (count: bigint): Rational => (shift >= 0n ? ratio(count, 1n << shift) : ratio(count << -shift, 1n));
  return floor * bottom === top ? [overPower(floor), overPower(floor)] : [overPower(floor), overPower(floor + 1n)];
}

const evenOf = (a: number, b: number): number => (a === b || isEvenDouble(a) ? a : b);

/** Each cell's even one of its two bounds (the same double where they agree). */
const evenCells = (least: PooledCells, most: PooledCells): PooledCells => ({
  mean: evenOf(least.mean, most.mean),
  lower: evenOf(least.lower, most.lower),
  upper: evenOf(least.upper, most.upper),
  shares: least.shares.map((share, index) => evenOf(share, most.shares[index] ?? share)),
});

const bitLength = (value: bigint): bigint => BigInt(value.toString(2).length);

function greatestCommonDivisor(a: bigint, b: bigint): bigint {
  let [larger, smaller] = [a, b];
  while (smaller !== 0n) [larger, smaller] = [smaller, larger % smaller];
  return larger;
}

/** τ² in lowest terms: DL's fraction carries the weights' common factors, which pooling at it would square. */
function lowestTerms({ numerator, denominator }: Rational): Rational {
  const divisor = greatestCommonDivisor(numerator, denominator);
  return ratio(numerator / divisor, denominator / divisor);
}

/** Whether pooling at τ² exactly stays within `budget` binary digits. */
function exactIsAffordable({ variances }: ExactStudies, tau2: Rational, budget: bigint): boolean {
  const distinct = new Set(variances);
  const longest = [...distinct].reduce((most, variance) => (variance > most ? variance : most), 0n);
  return BigInt(distinct.size) * (bitLength(tau2.denominator) + bitLength(tau2.numerator) + bitLength(longest)) <= budget;
}

const sameCells = (a: PooledCells, b: PooledCells): boolean =>
  a.mean === b.mean && a.lower === b.lower && a.upper === b.upper && a.shares.every((share, index) => share === b.shares[index]);

/** The cells pooled at an exact τ² (at least 0) that may be a long fraction, as DL's is; `budget` bounds the
 *  binary digits pooling at it exactly may multiply together. */
export function cellsNear(studies: ExactStudies, tau2: Rational, critical: number, budget = EXACT_POOLING_BITS, bits = FIRST_TAU2_BITS): PooledCells {
  if (tau2.numerator === 0n) return cellsAt(studies, tau2, critical);
  const [low, high] = tau2Bracket(tau2, bits);
  if (low.numerator === high.numerator) return cellsAt(studies, low, critical);
  const [least, most] = cellsBetween(studies, low, high, critical);
  if (sameCells(least, most)) return least;
  if (bits < MOST_TAU2_BITS) return cellsNear(studies, tau2, critical, budget, 2n * bits);
  const exact = lowestTerms(tau2);
  return exactIsAffordable(studies, exact, budget) ? cellsAt(studies, exact, critical) : evenCells(least, most);
}
