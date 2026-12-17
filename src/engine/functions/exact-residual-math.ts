/**
 * Sums of products rounded once, however their terms cancel and wherever they lie in the number range. Each product
 * u·v is worked on u and v's mantissas (shifted exactly into [1, 2)) and split into its rounded value and exact error
 * (Dekker's product); every term of a row is put at one shared power of two, the row's largest, summed exactly
 * (Shewchuk's partials, as Python's math.fsum), and the sum taken back to its power. Terms too far apart in size for
 * one power, or an answer below the normal numbers, are worked in BigInt instead. So no product overflows or
 * underflows on its own: only the answer is rounded. A plain dot product leaves ε times the terms' sizes. Pure.
 */

import type { Matrix } from "./matrix-math";
import { scaleExponent } from "./equilibration";
import { plainValue, timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";
import { dyadicPiecesSum, dyadicScaledSum, dyadicSumOfProducts } from "./dyadic-sum-math";

// Veltkamp's splitter for doubles, 2^27 + 1: it cuts a 53-bit mantissa into two halves whose products are exact.
const SPLITTER = 134217729;

/** The partials, smallest first and none overlapping, whose exact sum is that of `partials` and `term`. */
function withTerm(partials: readonly number[], term: number): number[] {
  const kept: number[] = [];
  const carried = partials.reduce((running, partial) => {
    const [big, small] = Math.abs(running) < Math.abs(partial) ? [partial, running] : [running, partial];
    const high = big + small;
    const low = small - (high - big);
    if (low !== 0) kept.push(low);
    return high;
  }, term);
  kept.push(carried);
  return kept;
}

/** The partials from `at` down added to `high`, rounded once, as Python's math.fsum: stop at the first addition that
 *  rounds, and where the rest lie on the same side as that rounding's error, the sum was a tie, so round it away. */
function roundedPartials(partials: readonly number[], at: number, high: number): number {
  if (at < 0) return high;
  const next = partials[at] ?? 0;
  const sum = high + next;
  const low = next - (sum - high);
  if (low === 0) return roundedPartials(partials, at - 1, sum);
  const below = partials[at - 1] ?? 0;
  const away = sum + low * 2;
  return Math.sign(below) === Math.sign(low) && away - sum === low * 2 ? away : sum;
}

/** The sum of terms of modest size, rounded once, however they cancel: 1E60 + 1E30 + 1 − 1E30 − 1E60 is 1. */
export function exactSum(terms: readonly number[]): number {
  const partials = terms.reduce<number[]>(withTerm, []);
  return roundedPartials(partials, partials.length - 2, partials[partials.length - 1] ?? 0);
}

function halves(value: number): [number, number] {
  const spread = SPLITTER * value;
  const high = spread - (spread - value);
  return [high, value - high];
}

/** u·v as [rounded product, exact rounding error], for u and v whose halves' products are all normal numbers. */
function dekkerProduct(u: number, v: number): [number, number] {
  const product = u * v;
  const [uHigh, uLow] = halves(u);
  const [vHigh, vLow] = halves(v);
  return [product, uHigh * vHigh - product + uHigh * vLow + uLow * vHigh + uLow * vLow];
}

/** A product's exact value as two doubles times 2^power. */
interface ScaledProduct {
  parts: [number, number];
  power: number;
}

function scaledProduct(u: number, v: number): ScaledProduct {
  const [uPower, vPower] = [scaleExponent([u]), scaleExponent([v])];
  return { parts: dekkerProduct(timesPowerOfTwo(u, -uPower), timesPowerOfTwo(v, -vPower)), power: uPower + vPower };
}

/** A term of a sum: value · 2^power, exactly. */
export type Piece = [value: number, power: number];

const SMALLEST_NORMAL = 2 ** -1022;
// Entries within 2^±450 make products, and their halves' products, normal numbers with no shift.
const PLAIN_LIMIT = 2 ** 450;
// Terms at most 2^960 cannot overflow a partial sum of fewer than 2^60 of them.
const PLAIN_SUM_LIMIT = 2 ** 960;

const plain = (value: number): boolean => Math.abs(value) <= PLAIN_LIMIT && Math.abs(value) >= 1 / PLAIN_LIMIT;

function piecesOf(start: number, pairs: readonly (readonly [number, number])[]): Piece[] {
  const products = pairs.flatMap(([left, right]): Piece[] => {
    const { parts, power } = plain(left) && plain(right) ? { parts: dekkerProduct(left, right), power: 0 } : scaledProduct(left, right);
    return parts.map((part): Piece => [part, power]);
  });
  return [[start, 0] satisfies Piece, ...products].filter(([value]) => value !== 0);
}

/** The pieces put at 2^-power, or undefined when one of them would lose a bit there. */
function atPower(pieces: readonly Piece[], power: number): number[] | undefined {
  const shifted = pieces.map(([value, own]) => timesPowerOfTwo(value, own - power));
  const lossless = pieces.every(([value, own], at) => timesPowerOfTwo(shifted[at] ?? 0, power - own) === value);
  return lossless ? shifted : undefined;
}

/** The sum at the pieces' largest power, or undefined where that would round twice: a piece losing bits on the
 *  shift, or an answer no larger than the smallest normal (a tie there may break the other way) or past the largest number once taken back to its power. */
function sharedPowerSum(pieces: readonly Piece[]): number | undefined {
  if (pieces.every(([value, own]) => own === 0 && Math.abs(value) <= PLAIN_SUM_LIMIT)) return exactSum(pieces.map(([value]) => value));
  const power = pieces.reduce((largest, [value, own]) => Math.max(largest, scaleExponent([value]) + own), -Infinity);
  const shifted = atPower(pieces, power);
  if (shifted === undefined) return undefined;
  const sum = exactSum(shifted);
  const answer = timesPowerOfTwo(sum, power);
  return sum === 0 || (Number.isFinite(answer) && Math.abs(answer) > SMALLEST_NORMAL) ? answer : undefined;
}

/** start and each uₖ·vₖ's two parts, where start and every product are plain; else undefined. */
function plainTerms(start: number, u: readonly number[], v: readonly number[]): number[] | undefined {
  if (!(Math.abs(start) <= PLAIN_SUM_LIMIT)) return undefined;
  const terms = [start];
  const allPlain = u.every((left, at) => {
    const right = v[at] ?? 0;
    if (left === 0 || right === 0) return true;
    if (!plain(left) || !plain(right)) return false;
    terms.push(...dekkerProduct(left, right));
    return true;
  });
  return allPlain ? terms : undefined;
}

/** start + Σₖ uₖ·vₖ, rounded once. A value that is not finite makes the plain sum, as it cannot be worked exactly. */
export function sumOfProducts(start: number, u: readonly number[], v: readonly number[]): number {
  const terms = plainTerms(start, u, v);
  if (terms !== undefined) return terms.length === 1 ? start : exactSum(terms);
  const pairs = u.map((entry, at): [number, number] => [entry, v[at] ?? 0]);
  if (!Number.isFinite(start) || pairs.some(([left, right]) => !Number.isFinite(left) || !Number.isFinite(right))) {
    return pairs.reduce((sum, [left, right]) => sum + left * right, start);
  }
  const nonzero = pairs.filter(([left, right]) => left !== 0 && right !== 0);
  const pieces = piecesOf(start, nonzero);
  if (pieces.length === 0) return start;
  return (
    sharedPowerSum(pieces) ??
    dyadicSumOfProducts(
      start,
      nonzero.map(([left]) => left),
      nonzero.map(([, right]) => right),
    )
  );
}

/** u·v rounded once. */
export const exactDot = (u: readonly number[], v: readonly number[]): number => sumOfProducts(0, u, v);

/** y − A·x, one entry per row of A, each rounded once. */
export const exactResidual = (a: Matrix, y: readonly number[], x: readonly number[]): number[] => {
  const negated = x.map((value) => -value);
  return y.map((value, row) => sumOfProducts(value, a[row] ?? [], negated));
};

/** `value` · 2^`power` with the mantissa brought exactly near 1. */
export function scaledOf(value: number, power = 0): ScaledNumber {
  const shift = scaleExponent([value]);
  return { mantissa: timesPowerOfTwo(value, -shift), exponent: power + shift };
}

/** The exact sum of the pieces rounded once to 53 bits, kept as a scaled number so it can neither overflow nor
 *  underflow. */
export function scaledSum(pieces: readonly Piece[]): ScaledNumber {
  const nonzero = pieces.filter(([value]) => value !== 0);
  if (nonzero.length === 0) return { mantissa: 0, exponent: 0 };
  const power = nonzero.reduce((largest, [value, own]) => Math.max(largest, scaleExponent([value]) + own), -Infinity);
  const shifted = atPower(nonzero, power);
  // Pieces shifted without loss lie on one grid, so their exact sum, even a subnormal one, needs no second rounding.
  const { mantissa, exponent } = shifted === undefined ? dyadicScaledSum(nonzero) : { mantissa: exactSum(shifted), exponent: power };
  return mantissa === 0 ? { mantissa: 0, exponent: 0 } : scaledOf(mantissa, exponent);
}

/** The exact sum of the pieces rounded once to the nearest double: scaledSum's 53 bits where they lie above the smallest normal
 *  number, and worked in BigInt at or below it, where the subnormal grid would round those 53 bits a second time. */
export function roundedSum(pieces: readonly Piece[]): number {
  const sum = scaledSum(pieces);
  const value = plainValue(sum);
  return sum.mantissa === 0 || Math.abs(value) > SMALLEST_NORMAL ? value : dyadicPiecesSum(pieces);
}

/** u·v's two exact parts, for scaled u and v whose mantissas lie near 1. */
export const productPieces = (u: ScaledNumber, v: ScaledNumber): Piece[] =>
  dekkerProduct(u.mantissa, v.mantissa).map((part): Piece => [part, u.exponent + v.exponent]);

/** start + Σₖ uₖ·vₖ for finite values, rounded once to 53 bits and kept scaled. */
export function scaledSumOfProducts(start: number, u: readonly number[], v: readonly number[]): ScaledNumber {
  const pairs = u.map((entry, at): [number, number] => [entry, v[at] ?? 0]);
  return scaledSum(
    piecesOf(
      start,
      pairs.filter(([left, right]) => left !== 0 && right !== 0),
    ),
  );
}
