/**
 * A least-squares fit's scores in the coefficients' coordinates, exactly as the doubles of the design and the factors
 * define them, each then correctly rounded. Every double is read bit for bit as integer · 2^power, each column at one
 * power, so XᵀX = P·G·P with G whole numbers and P = diag(2^powerⱼ). The factors are the residuals as given, or, where
 * the response is given, its exact residuals from the fit: 2^power_y·(det(G)·Yᵢ − Σⱼ Xᵢⱼ·(adj(G)·XᵀY)ⱼ) / det(G). A sum s
 * of factor-weighted design rows, sⱼ = 2^powerⱼ·2^power_e·Sⱼ / q, then has the coefficients' coordinates (XᵀX)⁻¹s,
 * whose entry c is 2^(power_e − power_c)·Σⱼ adj(G)cⱼ·Sⱼ / (det(G)·q): one whole number over another. A weighted fit's
 * weights, read as whole numbers W, enter G = XᵀWX, the refit's XᵀWY and each row's Wᵢ·Xᵢ·factorᵢ; their power of
 * two cancels between G⁻¹ and the sums, so the formula above holds unchanged. A score that is exactly 0 is 0, and one far smaller than the terms it cancels from keeps its digits. The BigInt work grows with the
 * columns' count and widths, so a caller asks isExactAffordable first. Pure.
 */

import { bitLength, dyadicOf } from "./dyadic-sum-math";
import { normalised, type ScaledNumber } from "./scaledNumber";

const ZERO: ScaledNumber = { mantissa: 0, exponent: 0 };

/** Values read exactly at one power of two: valueᵢ = integersᵢ · 2^power. */
export interface WholeColumn {
  integers: bigint[];
  power: number;
}

/** The values as whole numbers times one power of two: the lowest set bit any of them has, or 1 if that is higher. */
export function wholeColumn(values: readonly number[]): WholeColumn {
  const power = columnSpan(values).bottom;
  const integers = values.map((value) => {
    const { integer, power: own } = dyadicOf(value);
    return own >= power ? integer << BigInt(own - power) : integer >> BigInt(power - own);
  });
  return { integers, power };
}

/** The design's columns read exactly, each also times the weights' whole numbers (its own where unweighted), with G,
 *  their whole numbers' XᵀWX, and its adj(G) and det(G). */
export interface ExactDesign {
  columns: WholeColumn[];
  weighted: bigint[][];
  gram: bigint[][];
  adjugate: bigint[][];
  determinant: bigint;
}

/** Exact sums of factor-weighted design rows, Sⱼ per column, standing at 2^power over `denominator`. */
export interface DesignSums {
  rows: bigint[][];
  power: number;
  denominator: bigint;
}

/** Each observation's factor as a whole number at 2^power over `denominator`. */
export interface ExactFactors {
  integers: bigint[];
  power: number;
  denominator: bigint;
}

/** Σ leftᵢ·rightᵢ, exactly. */
export const sumOfProducts = (left: readonly bigint[], right: readonly bigint[]): bigint =>
  left.reduce((sum, value, at) => sum + value * (right[at] ?? 0n), 0n);

/** `row` times the pivot less the pivot row times `row`'s entry in `column`, divided exactly by the previous pivot:
 *  one row of a fraction-free elimination step, the pivot read once per step by its caller. */
export function combineWithPivot(row: bigint[], pivotRow: readonly bigint[], column: number, pivot: bigint, previous: bigint): void {
  const lead = row[column] ?? 0n;
  row.forEach((value, j) => {
    row[j] = (pivot * value - lead * (pivotRow[j] ?? 0n)) / previous;
  });
}

/** One fraction-free Gauss-Jordan step on pivot k: every other row combined with row k, divided exactly by the
 *  previous pivot. */
function eliminateAround(rows: bigint[][], k: number, previous: bigint): void {
  const pivotRow = rows[k] ?? [];
  const pivot = pivotRow[k] ?? 0n;
  rows.forEach((row, at) => {
    if (at !== k) combineWithPivot(row, pivotRow, k, pivot, previous);
  });
}

/** [G | I] reduced fraction-free to [det·I | adj]; null where a pivot is 0. G is a Gram matrix, so its leading
 *  minors are positive unless its columns are dependent, and no row needs swapping. */
export function adjugateAndDeterminant(gram: readonly bigint[][]): { adjugate: bigint[][]; determinant: bigint } | null {
  const size = gram.length;
  const rows = gram.map((row, i) => [...row, ...gram.map((_, j) => (i === j ? 1n : 0n))]);
  const state = { previous: 1n };
  const regular = gram.every((_, k) => {
    const pivot = rows[k]?.[k] ?? 0n;
    if (pivot === 0n) return false;
    eliminateAround(rows, k, state.previous);
    state.previous = pivot;
    return true;
  });
  return regular ? { adjugate: rows.map((row) => row.slice(size)), determinant: state.previous } : null;
}

/** The design's columns read exactly, weighted by `weights` (whole numbers) where given, with G reduced; null where G
 *  is exactly singular. */
export function exactDesign(columns: WholeColumn[], weights: readonly bigint[] | null = null): ExactDesign | null {
  const weighted = columns.map(({ integers }) => (weights === null ? integers : integers.map((value, i) => value * (weights[i] ?? 0n))));
  const upper = weighted.map((left, j) => columns.map((right, l) => (l < j ? 0n : sumOfProducts(left, right.integers))));
  const gram = upper.map((row, j) => row.map((value, l) => (l < j ? (upper[l]?.[j] ?? 0n) : value)));
  const reduced = adjugateAndDeterminant(gram);
  return reduced === null ? null : { columns, weighted, gram, ...reduced };
}

// The BigInt work, counted in products of 64-bit words, past which the exact scores are not formed: elimination works
// on k² entries for k steps, each a product of determinant-sized numbers; each score sums k such products.
export const EXACT_WORK_BUDGET = 2 ** 27;
const WORD_BITS = 64;
const ELIMINATION_PRODUCTS = 2;
// A score's dot product, its division and conversion cost about this many of its products.
const SCORE_COST = 4;
// A Gram entry's compensated product costs about this many word products per row of sums.
const GRAM_COST = 1;

const absolute = (value: bigint): bigint => (value < 0n ? -value : value);

const MANTISSA_BITS = 52;
const HIGH_FRACTION_BITS = 20;
const HALF_BITS = 32;
const LAST_BIT_OF_HALF = 31;
const EXPONENT_MASK = 0x7ff;
const EXPONENT_BIAS = 1023;
const SUBNORMAL_POWER = -1074;
const IMPLICIT_BIT = 2 ** HIGH_FRACTION_BITS;
const BITS_VIEW = new DataView(new ArrayBuffer(8));

const trailingZeros = (half: number): number => LAST_BIT_OF_HALF - Math.clz32(half & -half);
const leadingBit = (half: number): number => LAST_BIT_OF_HALF - Math.clz32(half);

/** The powers of a nonzero finite double's highest and lowest set bits, read from its bits. */
function setBitPowers(value: number): { leading: number; lowest: number } {
  BITS_VIEW.setFloat64(0, value);
  const high = BITS_VIEW.getUint32(0);
  const low = BITS_VIEW.getUint32(4);
  const field = (high >>> HIGH_FRACTION_BITS) & EXPONENT_MASK;
  const fractionHigh = (high & (IMPLICIT_BIT - 1)) + (field === 0 ? 0 : IMPLICIT_BIT);
  const base = field === 0 ? SUBNORMAL_POWER : field - EXPONENT_BIAS - MANTISSA_BITS;
  const lowest = base + (low !== 0 ? trailingZeros(low) : HALF_BITS + trailingZeros(fractionHigh));
  const leading = base + (fractionHigh !== 0 ? HALF_BITS + leadingBit(fractionHigh) : leadingBit(low));
  return { leading, lowest };
}

/** The powers of the values' highest and lowest set bits, the lowest no higher than 0. */
function columnSpan(values: readonly number[]): { top: number; bottom: number } {
  return values.reduce(
    (range, value) => {
      if (value === 0 || !Number.isFinite(value)) return range;
      const { leading, lowest } = setBitPowers(value);
      return { top: Math.max(range.top, leading), bottom: Math.min(range.bottom, lowest) };
    },
    { top: Number.NEGATIVE_INFINITY, bottom: 0 },
  );
}

/** The values over the highest power of two above 1 that divides every one, and that power (0 where none does): an
 *  exact read, so whole numbers like 1024 cost the work budget the bits a fit's own scaling would leave them. */
export function liftedColumn(values: readonly number[]): { values: number[]; power: number } {
  const lowest = values.reduce(
    (low, value) => (value === 0 || !Number.isFinite(value) ? low : Math.min(low, setBitPowers(value).lowest)),
    Number.POSITIVE_INFINITY,
  );
  const power = Number.isFinite(lowest) && lowest > 0 ? lowest : 0;
  return { values: values.map((value) => value / 2 ** power), power };
}

/** The bits of the widest whole number wholeColumn gives the values, read from the doubles alone. */
export function columnBits(values: readonly number[]): number {
  const { top, bottom } = columnSpan(values);
  return Number.isFinite(top) ? Math.max(top - bottom + 1, 1) : 1;
}

export const wordsOf = (bits: number): number => bits / WORD_BITS + 1;

/** What the exact scores are formed from: the design's columns, the residuals or, where they are refitted, the
 *  response, and a weighted fit's weights. */
export interface ExactInputs {
  columns: readonly (readonly number[])[];
  factors: readonly number[];
  refitted: boolean;
  weights?: readonly number[] | null;
}

/** Whether the exact scores, over `sumRows` rows of sums, are within the work budget: XᵀWX of the whole numbers is n
 *  products per entry of a column's width by a weighted column's; G's entries have at most those bits plus log₂ n, and
 *  its determinant and adjugate k times that; a refitted residual's numerator is as wide as the determinant beside the
 *  response's and a weighted column's bits, and so is each weighted row of the design times its factor. Each score is
 *  k² products of the adjugate's width by its sum's. */
export function isExactAffordable({ columns, factors, refitted, weights = null }: ExactInputs, sumRows: number): boolean {
  const widest = columns.reduce((bits, column) => Math.max(bits, columnBits(column)), 1);
  const weightBits = weights === null ? 0 : columnBits(weights);
  const shape = { size: columns.length, count: factors.length, widest, weightBits, factorBits: columnBits(factors), refitted };
  return isExactWorkAffordable(shape, sumRows);
}

/** The widths isExactAffordable reads from the doubles: k columns of n rows, the widest column's bits, the weights'
 *  and the residuals' or response's. */
export interface ExactShape {
  size: number;
  count: number;
  widest: number;
  weightBits: number;
  factorBits: number;
  refitted: boolean;
}

/** isExactAffordable's estimate from the widths alone, for a caller whose whole numbers are not doubles' own. */
export function isExactWorkAffordable({ size, count, widest, weightBits, factorBits: givenBits, refitted }: ExactShape, sumRows: number): boolean {
  const weightedBits = widest + weightBits;
  const determinantBits = size * (widest + weightedBits + Math.log2(count + 1));
  const factorBits = givenBits + (refitted ? determinantBits + weightedBits : 0);
  const [columnWords, weightedWords, determinantWords, factorWords] = [wordsOf(widest), wordsOf(weightedBits), wordsOf(determinantBits), wordsOf(factorBits)];
  const sumWords = wordsOf(weightedBits + factorBits + Math.log2(count + 1));
  const gram = count * size ** 2 * columnWords * weightedWords;
  const rows = count * size * weightedWords * (factorWords + (refitted ? determinantWords : 0));
  const scores = SCORE_COST * sumRows * size ** 2 * determinantWords * sumWords + GRAM_COST * sumRows * size ** 2;
  return gram + ELIMINATION_PRODUCTS * size ** 3 * determinantWords ** 2 + rows + scores <= EXACT_WORK_BUDGET;
}

/** Where a covariance's exact scores come from: the response whose least-squares residuals the caller passes, refitted
 *  exactly, its residuals 2^unitsPower times the caller's where the caller fitted y in other units, on the design as
 *  given read at the caller's powers (as a weighted fit's) where the caller scaled its design; a weighted fit's
 *  unwhitened design, response and weights as given, refitted exactly by weighted least squares, so that no whitened
 *  product rounds first, each design column read as divided by 2^powers[j] and y by 2^unitsPower, the units the
 *  caller fitted in, without rounding them there; inputs the caller forms itself within the budget; the residuals as
 *  given, read exactly; or none, the doubles' arithmetic throughout (a fit whose values
 *  round before they reach here, so that no exact refit is the fit's). */
export type ScoreSource =
  | { kind: "refit"; ys: readonly number[]; unitsPower?: number; design?: readonly number[][]; powers?: readonly number[] }
  | { kind: "weighted"; design: readonly number[][]; powers: readonly number[]; ys: readonly number[]; unitsPower: number; weights: readonly number[] }
  | { kind: "exact"; inputs: (sumRows: number) => ExactScoreInputs | null }
  | { kind: "given" }
  | { kind: "doubles" };

export const GIVEN_RESIDUALS: ScoreSource = { kind: "given" };

/** A fit's coefficients exactly: coefficientⱼ = integersⱼ · 2^powersⱼ / denominator, the denominator positive. */
export interface ExactCoefficients {
  integers: bigint[];
  powers: number[];
  denominator: bigint;
}

/** The exact design and the factors its scores are formed from, with the fit's exact coefficients where it is refitted
 *  (none where the residuals are given). */
export interface ExactScoreInputs {
  exact: ExactDesign;
  factors: ExactFactors;
  coefficients: ExactCoefficients | null;
}

/** The residuals as given, read exactly over a denominator of 1. */
export const givenResiduals = (residuals: readonly number[]): ExactFactors => ({ ...wholeColumn(residuals), denominator: 1n });

/** The response's residuals from the exact fit on the design: whole-number numerators over det(G), so a residual that
 *  is exactly 0, or a group's that cancel, are so whatever the fitted doubles' rounding. */
export const refittedResiduals = (exact: ExactDesign, ys: readonly number[]): ExactFactors => refittedWhole(exact, wholeColumn(ys));

/** The exact fit of a response already read as whole numbers: its residuals and its coefficients, adj(G)·XᵀWY over
 *  det(G) at the response's power less each column's. */
export function refittedFit(
  { columns, weighted, adjugate, determinant }: ExactDesign,
  y: WholeColumn,
): { factors: ExactFactors; coefficients: ExactCoefficients } {
  const moments = weighted.map((column) => sumOfProducts(column, y.integers));
  const solution = adjugate.map((weights) => sumOfProducts(weights, moments));
  const fitted = (i: number): bigint => columns.reduce((sum, column, j) => sum + (column.integers[i] ?? 0n) * (solution[j] ?? 0n), 0n);
  const factors = { integers: y.integers.map((value, i) => determinant * value - fitted(i)), power: y.power, denominator: determinant };
  return { factors, coefficients: { integers: solution, powers: columns.map((column) => y.power - column.power), denominator: determinant } };
}

/** refittedResiduals of a response already read as whole numbers. */
export const refittedWhole = (design: ExactDesign, y: WholeColumn): ExactFactors => refittedFit(design, y).factors;

/** Each observation's weighted design row times its factor, exactly. */
export function designRows({ weighted }: ExactDesign, factors: ExactFactors): DesignSums {
  const rows = factors.integers.map((factor, i) => weighted.map((column) => (column[i] ?? 0n) * factor));
  return { rows, power: factors.power, denominator: factors.denominator };
}

// The whole-number quotient keeps at least this many bits, past a double's 53 and its rounding bit, so the remainder's
// sticky bit beneath them makes the one conversion to a double the correctly rounded quotient.
const QUOTIENT_BITS = 64;

/** numerator / denominator · 2^power for a positive denominator, as a scaled number with no range limit, correctly
 *  rounded: the quotient taken in whole numbers to QUOTIENT_BITS, its remainder kept as a sticky bit, then rounded once. */
export function scaledQuotient(numerator: bigint, denominator: bigint, power: number): ScaledNumber {
  if (numerator === 0n) return ZERO;
  const top = absolute(numerator);
  const shift = QUOTIENT_BITS + bitLength(denominator) - bitLength(top);
  const [dividend, divisor] = shift >= 0 ? [top << BigInt(shift), denominator] : [top, denominator << BigInt(-shift)];
  const sticky = dividend % divisor === 0n ? 0n : 1n;
  const mantissa = Number(((dividend / divisor) << 1n) | sticky);
  return normalised({ mantissa: numerator < 0n ? -mantissa : mantissa, exponent: power - shift - 1 });
}

/** Each row of sums in the coefficients' coordinates before rounding: entry c is rows[c] · 2^powers[c] / denominator. */
export interface CoefficientNumerators {
  rows: bigint[][];
  powers: number[];
  denominator: bigint;
}

/** The rows of sums' coordinates adj(G)·S, each at its column's power, over det(G) times the sums' denominator. */
export const coefficientNumerators = (design: ExactDesign, { rows, power, denominator }: DesignSums): CoefficientNumerators => ({
  rows: rows.map((sums) => design.adjugate.map((weights) => sumOfProducts(weights, sums))),
  powers: design.adjugate.map((_, c) => power - (design.columns[c]?.power ?? 0)),
  denominator: design.determinant * denominator,
});

/** The numerators' coordinates, each correctly rounded. */
export const roundedScores = ({ rows, powers, denominator }: CoefficientNumerators): ScaledNumber[][] =>
  rows.map((row) => row.map((value, c) => scaledQuotient(value, denominator, powers[c] ?? 0)));

/** Each row of sums in the coefficients' coordinates, every entry an exact quotient correctly rounded. */
export const coefficientScores = (design: ExactDesign, sums: DesignSums): ScaledNumber[][] => roundedScores(coefficientNumerators(design, sums));

/** A source that forms exact scores, with what they are formed from: its design, factors and weights. */
type ExactSource = Exclude<ScoreSource, { kind: "doubles" } | { kind: "exact" }>;

/** The source's kept design columns and its weights (none unless weighted), within the work budget for `sumRows` rows
 *  of sums, read exactly with G reduced; null past the budget or where G is exactly singular. */
function sourceDesign(
  fit: { design: readonly number[][]; kept: readonly boolean[] },
  source: ExactSource,
  factors: readonly number[],
  sumRows: number,
): ExactDesign | null {
  const weights = source.kind === "weighted" && !source.weights.every((weight) => weight === 1) ? source.weights : null;
  const given: { design?: readonly (readonly number[])[]; powers?: readonly number[] } = source.kind === "given" ? {} : source;
  const columns = (given.design ?? fit.design).filter((_, column) => fit.kept[column]).map(liftedColumn);
  const powers = (given.powers ?? []).filter((_, column) => fit.kept[column]);
  const affordable = isExactAffordable({ columns: columns.map(({ values }) => values), factors, refitted: source.kind !== "given", weights }, sumRows);
  if (!affordable) return null;
  const read = columns.map(({ values, power }, j) => {
    const whole = wholeColumn(values);
    return { ...whole, power: whole.power + power - (powers[j] ?? 0) };
  });
  return exactDesign(read, weights === null ? null : wholeColumn(weights).integers);
}

/** What a covariance's exact scores are formed from: null where the source is the doubles, the design is past the work
 *  budget for `sumRows` rows of sums, or G is exactly singular. */
export function exactScoreInputs(
  fit: { design: readonly number[][]; kept: readonly boolean[]; residuals: readonly number[]; source: ScoreSource },
  sumRows: number,
): ExactScoreInputs | null {
  const { source } = fit;
  if (source.kind === "doubles") return null;
  if (source.kind === "exact") return source.inputs(sumRows);
  const ys = source.kind === "given" ? { values: fit.residuals, power: 0 } : liftedColumn(source.ys);
  const exact = sourceDesign(fit, source, ys.values, sumRows);
  if (exact === null) return null;
  if (source.kind === "given") return { exact, factors: givenResiduals(fit.residuals), coefficients: null };
  const { factors, coefficients } = refittedFit(exact, wholeColumn(ys.values));
  const unitsPower = (source.unitsPower ?? 0) - ys.power;
  const powers = coefficients.powers.map((power) => power - unitsPower);
  return { exact, factors: { ...factors, power: factors.power - unitsPower }, coefficients: { ...coefficients, powers } };
}
