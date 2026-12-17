/**
 * SURVREG fits on a standardised scale, so that neither the data's offsets nor their units decide whether Newton
 * settles or the information looks singular:
 * - each covariate centred and scaled (x′ = (x − m)/s, the moments formed in ratios so that they neither overflow
 *   nor underflow);
 * - the log times taken relative to one duration (log1p of the ratio less 1, so that durations far from 1 keep
 *   their differences), less their least-squares line on x′, and scaled by the spread of what is left (r). Taking
 *   out the line leaves the log time uncorrelated with the covariates, so a strong effect does not tie the scale to
 *   the slopes in the information.
 * These rules carry a fit on that scale, φ = (β′, β′₀, log σ′), back to the data's: each covariate's effect on the
 * log time per x′ is r·β′_j + γ_j (γ the line's slope), its coefficient that over s_j, the intercept
 * ȳ + r·β′₀ − Σ β_j·m_j, and log σ = log σ′ + log r. Standard errors are formed row by row (the line is fixed, so
 * it adds none), and medians on the fitted scale, where a covariate far from 0 does not cancel against the
 * intercept. Pure.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { scaleExponent } from "./equilibration";
import { ddDivideBy, ddValue, nextAfter } from "./double-double-math";
import { type Piece, productPieces, roundedSum, scaledOf, scaledSum, sumOfProducts } from "./exact-residual-math";
import type { Matrix } from "./matrix-math";
import type { Propagation } from "./survreg-floor";
import { plainValue, type ScaledNumber, timesPowerOfTwo } from "./scaledNumber";

/** A column's centre and spread; a constant column keeps spread 1, so that it centres to 0s. */
export interface Standard {
  centre: number;
  spread: number;
}

/** The fitted scale: the covariates' standards, the log time's (its centre on the data's log scale), and the
 *  least-squares line taken out of the log times, per standardised covariate. */
export interface Scale {
  covariates: Standard[];
  time: Standard;
  trend: number[];
}

/** A fit on the standardised scale: φ and its covariance, with the scale it was fitted on. */
export interface ScaledFit extends Scale {
  phi: number[];
  covariance: Matrix;
}

/** The standard that leaves a value as it is. */
export const UNSCALED: Standard = { centre: 0, spread: 1 };

const largestOf = (values: readonly number[]): number => values.reduce((top, value) => Math.max(top, Math.abs(value)), 0);
/** count·value·2^power as exact pieces, one per set bit of the count, so the product neither rounds nor overflows. */
const timesCount = (value: number, count: number, power: number): Piece[] =>
  [...count.toString(2)].reverse().flatMap((bit, at): Piece[] => (bit === "1" ? [[value, power + at]] : []));

/** The sign of Σ pieces − count·(q + step/2), exactly. */
const signBeyond = (pieces: readonly Piece[], count: number, q: number, step: number): number =>
  Math.sign(scaledSum([...pieces, ...timesCount(-q, count, 0), ...timesCount(-step, count, -1)]).mantissa);

/** Of q and its neighbour toward direction, the nearer to Σ pieces / count; a tie goes to the even last digit. */
function nearerOf(pieces: readonly Piece[], count: number, q: number, direction: number): number {
  const neighbour = nextAfter(q, direction);
  if (!Number.isFinite(neighbour)) return q;
  const step = neighbour - q;
  const side = signBeyond(pieces, count, q, step) * direction;
  if (side === 0) return Math.abs(q / step) % 2 === 0 ? q : neighbour;
  return side > 0 ? neighbour : q;
}

/** The mean rounded once: the exact sum and its remainder divided by the count as a pair, then checked a step each
 *  way against the exact sum, so values balanced about a representable centre find it. */
function exactMeanOf(values: readonly number[]): number {
  const pieces = values.map((value): Piece => [value, 0]);
  const sum = scaledSum(pieces);
  const rest = scaledSum([...pieces, [-sum.mantissa, sum.exponent]]);
  const total = { hi: sum.mantissa, lo: timesPowerOfTwo(rest.mantissa, rest.exponent - sum.exponent) };
  const estimate = timesPowerOfTwo(ddValue(ddDivideBy(total, values.length)), sum.exponent);
  const above = nearerOf(pieces, values.length, estimate, 1);
  return above !== estimate ? above : nearerOf(pieces, values.length, estimate, -1);
}

/** The power of two at or below a positive finite spread: dividing by it is exact, so offsets that balance still do. */
const binarySpread = (spread: number): number => (spread > 0 && Number.isFinite(spread) ? timesPowerOfTwo(1, scaleExponent([spread])) : spread);

/** Whether Σ offset² ≥ count·4^power, exactly. */
const squaresReach = (squares: readonly Piece[], count: number, power: number): boolean =>
  scaledSum([...squares, ...timesCount(-1, count, 2 * power)]).mantissa >= 0;

/** The power of two at or below √(Σ offset² / count); 0 where there is none, or it lies below the smallest double.
 *  The mean square is a mantissa ratio in (½, 2) times 2^d, so the power is ⌊d/2⌋ or one less: one exact check decides. */
function exactBinarySpread(offsets: readonly number[]): number {
  const squares = offsets.flatMap((offset) => productPieces(scaledOf(offset), scaledOf(offset)));
  const total = scaledSum(squares);
  if (total.mantissa === 0) return 0;
  const upper = Math.floor((total.exponent - scaledOf(offsets.length).exponent) / 2);
  return timesPowerOfTwo(1, squaresReach(squares, offsets.length, upper) ? upper : upper - 1);
}

// The smallest normal number: a spread or a ratio below it has lost digits to underflow.
export const SMALLEST_NORMAL = 2 ** -1022;

/** The power of two at or below the root mean square of the deviations, or where that lies below the smallest double
 *  the one at or below their largest size. */
function binarySpreadOf(offsets: readonly number[]): number {
  const spread = exactBinarySpread(offsets);
  return spread > 0 ? spread : binarySpread(largestOf(offsets));
}

// Two finite doubles differ by less than 2^1025, so a quarter of each deviation is finite.
const OVERFLOW_SHIFT = 2;

/** The mean and the power of two at or below the root mean square deviation, 0 for a constant column; where a
 *  deviation overflows, the deviations are formed at a quarter scale, which rounds them alike. */
function momentsOf(values: readonly number[]): Standard {
  const largest = largestOf(values);
  const centre = largest === 0 ? 0 : exactMeanOf(values);
  const offsets = values.map((value) => value - centre);
  if (offsets.every(Number.isFinite)) return { centre, spread: binarySpreadOf(offsets) };
  const quarter = (value: number): number => timesPowerOfTwo(value, -OVERFLOW_SHIFT);
  const spread = binarySpreadOf(values.map((value) => quarter(value) - quarter(centre)));
  return { centre, spread: timesPowerOfTwo(spread, OVERFLOW_SHIFT) };
}

/** A covariate's standard over the events where they vary in it (a censored subject far from the rest barely moves
 *  the fit, so it should not squeeze the others together), else over every subject. */
export function covariateStandardOf(values: readonly number[], events: readonly boolean[]): Standard {
  const observed = momentsOf(values.filter((_, i) => events[i]));
  return observed.spread > 0 ? observed : standardOf(values);
}

export function standardOf(values: readonly number[]): Standard {
  const { centre, spread } = momentsOf(values);
  return { centre, spread: spread > 0 ? spread : 1 };
}

// Residuals within this many units in the last place of the largest term they are formed from are rounding: a line
// refined to rounding leaves a few, and a departure this close to the largest term cannot be told from rounding.
export const RESIDUAL_ROUNDING = 16;
const MANTISSA_BITS = 52;

/** The gap between a positive normal double and the next one up; 0 for 0. */
export const unitInLastPlace = (magnitude: number): number => (magnitude > 0 ? 2 ** (scaleExponent([magnitude]) - MANTISSA_BITS) : 0);

/** The events and the subjects censored at or above the lowest event's residual: the rows that bound σ from below. */
export function informativeRows(residuals: readonly number[], events: readonly boolean[]): boolean[] {
  const lowestEvent = residuals.reduce((low, value, i) => (events[i] ? Math.min(low, value) : low), Number.POSITIVE_INFINITY);
  return residuals.map((value, i) => (events[i] ?? false) || value >= lowestEvent);
}

/** The standard of the residual log times over the first rows where one departs beyond its rounding (one departure
 *  is enough: averaged over many rows it would read as rounding): the events', then the events' with the subjects
 *  censored at or above the lowest event (early censoring, which barely moves the fit, would otherwise set the scale);
 *  #NUM! where those residuals are all rounding, as the likelihood then grows without bound as σ → 0 (a subject
 *  censored below the events' line only gains as σ → 0). A row departs when its distance from the centre of the
 *  tested rows the line was fitted on exceeds RESIDUAL_ROUNDING units in the last place of the largest term that
 *  enters it (its own terms: log time, level, each covariate's share; or those of any row the line was fitted on),
 *  plus the rounding of the fitted rows' largest terms as the line carries it to the row (propagated, survreg-floor). */
export function residualStandardOf(
  residuals: readonly number[],
  events: readonly boolean[],
  { magnitudes, basis, propagated }: { magnitudes: readonly number[]; basis: readonly boolean[]; propagated?: Propagation },
): Standard | SpreadsheetError {
  const shared = largestOf(magnitudes.filter((_, i) => basis[i]));
  const ownFloorAt = (i: number): number => RESIDUAL_ROUNDING * unitInLastPlace(Math.max(shared, Math.abs(magnitudes[i] ?? 0)));
  // Beyond RESIDUAL_ROUNDING × max(own, propagated); the bound settles most rows before the exact sum is needed.
  const departs = (distance: number, i: number): boolean =>
    distance > ownFloorAt(i) &&
    (propagated === undefined || distance > RESIDUAL_ROUNDING * propagated.bound(i) || distance > RESIDUAL_ROUNDING * propagated.exact(i));
  const beyondRounding = (kept: readonly boolean[]): boolean => {
    const { centre } = momentsOf(residuals.filter((_, i) => kept[i] && basis[i]));
    return residuals.some((value, i) => kept[i] && departs(Math.abs(value - centre), i));
  };
  const varying = [events, informativeRows(residuals, events)].find(beyondRounding);
  return varying ? momentsOf(residuals.filter((_, i) => varying[i])) : NUM_ERROR;
}

/** (x − m)/s; where x − m overflows, each divided first, which keeps what the exact difference cannot. */
export function standardised(value: number, { centre, spread }: Standard): number {
  const offset = value - centre;
  return Number.isFinite(offset) ? offset / spread : value / spread - centre / spread;
}

// Within this ratio of t₀ the difference t − t₀ is exact (Sterbenz), so log1p keeps what a difference of logs loses.
const NEAR_RATIO = 2;

/** log(t/t₀): log1p((t − t₀)/t₀) near t₀, else the log of the ratio (rounded once, not twice as a difference of
 *  two large logs would be), else, where the ratio overflows or underflows, a difference of logs. */
function logRatio(duration: number, first: number): number {
  const near = duration <= first * NEAR_RATIO && duration * NEAR_RATIO >= first;
  if (near) return Math.log1p((duration - first) / first);
  const ratio = duration / first;
  return Number.isFinite(ratio) && ratio >= SMALLEST_NORMAL ? Math.log(ratio) : Math.log(duration) - Math.log(first);
}

/** Each duration's log relative to the reference duration (an event's, so that the events' logs are near 0 and their
 *  rounding small), and the reference's log. */
export function relativeLogs(durations: readonly number[], referenceIndex: number): { logs: number[]; reference: number } {
  const first = durations[referenceIndex] ?? 1;
  return { logs: durations.map((duration) => logRatio(duration, first)), reference: Math.log(first) };
}

/** A least-squares line: its slope per column and its level. */
export interface Line {
  slopes: number[];
  level: number;
}

/** The least-squares line of y on the columns and a constant, over the rows kept, from their Gram inverse
 *  (gramInverseOf). The constant is fitted rather than assumed away, as a centred column need not sum to 0 once rounded. */
function leastSquares(columns: readonly (readonly number[])[], y: readonly number[], kept: readonly boolean[], covariance: Matrix): Line {
  const rows = y.map((_, i) => i).filter((i) => kept[i]);
  const design = [...columns, y.map(() => 1)].map((column) => rows.map((i) => column[i] ?? 0));
  const moments = design.map((column) => column.reduce((sum, value, r) => sum + value * (y[rows[r] ?? 0] ?? 0), 0));
  const coefficients = covariance.map((row) => row.reduce((sum, value, h) => sum + value * (moments[h] ?? 0), 0));
  return { slopes: coefficients.slice(0, columns.length), level: coefficients[columns.length] ?? 0 };
}

/** The largest term each residual is formed from: |y|, the level or a column's share of the line. */
export const termMagnitudes = (columns: readonly (readonly number[])[], y: readonly number[], { slopes, level }: Line): number[] =>
  y.map((value, i) => slopes.reduce((top, slope, j) => Math.max(top, Math.abs(slope * (columns[j]?.[i] ?? 0))), Math.max(Math.abs(value), Math.abs(level))));

/** y less the line at each row, rounded once, so that many cancelling terms cannot lift it above the floor. */
export const residualsOf = (columns: readonly (readonly number[])[], y: readonly number[], { slopes, level }: Line): number[] =>
  y.map((value, i) => sumOfProducts(value, [level, ...slopes], [-1, ...columns.map((column) => -(column[i] ?? 0))]));

// Each refinement takes out about the condition's share of what is left, so a few reach rounding below VIF 1e10.
const REFINEMENTS = 8;

/** The line refined `remaining` times by fitting its own residuals. */
function refinedLine(
  columns: readonly (readonly number[])[],
  y: readonly number[],
  kept: readonly boolean[],
  { line, gramInverse }: { line: Line; gramInverse: Matrix },
  remaining: number,
): Line {
  const correction = leastSquares(columns, residualsOf(columns, y, line), kept, gramInverse);
  const next = { slopes: line.slopes.map((slope, j) => slope + (correction.slopes[j] ?? 0)), level: line.level + correction.level };
  return remaining > 1 ? refinedLine(columns, y, kept, { line: next, gramInverse }, remaining - 1) : next;
}

/** The least-squares line from the kept rows' Gram inverse, refined by fitting its own residuals: the normal
 *  equations leave rounding of the order of the Gram matrix's condition, which fits on residuals near 0 take out. */
export function lineOf(columns: readonly (readonly number[])[], y: readonly number[], kept: readonly boolean[], gramInverse: Matrix): Line {
  const first = leastSquares(columns, y, kept, gramInverse);
  return refinedLine(columns, y, kept, { line: first, gramInverse }, REFINEMENTS);
}

/** A column's centre in its spreads, formed as a ratio first so that neither product overflows. */
const centreOverSpread = ({ centre, spread }: Standard): number => centre / spread;

/** Each covariate's effect on the log time per standardised unit: r·β′_j + γ_j. */
const effectsOf = ({ phi, covariates, time, trend }: ScaledFit): number[] => covariates.map((_, j) => time.spread * (phi[j] ?? 0) + (trend[j] ?? 0));

/** Each coefficient's unit: a slope's is its covariate's spread (the slope is its per-unit value over it); the
 *  intercept and log σ are in their own units. Statistics formed per unit are free of a subnormal slope's rounding. */
export const coefficientUnits = ({ covariates }: ScaledFit): number[] => [...covariates.map((standard) => standard.spread), 1, 1];

/** The coefficients per coefficientUnits: each covariate's effect per spread, the intercept (the log time at x = 0 and
 *  the error law's 0, summed exactly as a median is, so large centres that cancel keep their difference), then log σ. */
export function coefficientsPerUnit(fit: ScaledFit): number[] {
  const { phi, covariates, time } = fit;
  const origin = covariates.map(() => 0);
  const intercept = roundedSum(logTimePieces(fit, origin, 0));
  return [...effectsOf(fit), intercept, (phi[covariates.length + 1] ?? 0) + Math.log(time.spread)];
}

/** √(aᵀΣa), as m·√(wᵀRw) with wⱼ = aⱼ·√Σⱼⱼ/m, m the largest |aⱼ|·√Σⱼⱼ and R the correlations: every term is at most 1,
 *  so the variance cannot overflow where the error itself is a number. */
function linearError(weights: readonly number[], covariance: Matrix): number {
  const errors = weights.map((_, j) => Math.sqrt(covariance[j]?.[j] ?? Number.NaN));
  const spreads = weights.map((a, j) => Math.abs(a) * (errors[j] ?? Number.NaN));
  const largest = spreads.reduce((most, spread) => (spread > most || Number.isNaN(spread) ? spread : most), 0);
  if (largest === 0 || !Number.isFinite(largest)) return largest;
  const scaled = weights.map((a, j) => (a * (errors[j] ?? 0)) / largest);
  const correlation = (j: number, h: number): number =>
    scaled[j] === 0 || scaled[h] === 0 ? 0 : (covariance[j]?.[h] ?? 0) / (errors[j] ?? 0) / (errors[h] ?? 0);
  return largest * Math.sqrt(scaled.reduce((sum, w, j) => sum + w * scaled.reduce((part, v, h) => part + correlation(j, h) * v, 0), 0));
}

/** The standard errors per coefficientUnits, in coefficientsPerUnit's order. */
export function errorsPerUnit({ phi, covariance, covariates, time }: ScaledFit): number[] {
  const width = covariates.length;
  const slopeErrors = covariates.map((_, j) => time.spread * Math.sqrt(covariance[j]?.[j] ?? Number.NaN));
  const interceptWeights = phi.map((_, j) => {
    if (j === width) return time.spread;
    const standard = covariates[j];
    return standard ? -time.spread * centreOverSpread(standard) : 0;
  });
  return [...slopeErrors, linearError(interceptWeights, covariance), Math.sqrt(covariance[width + 1]?.[width + 1] ?? Number.NaN)];
}

/** u·v as its two exact pieces, for finite u and v of any size; nothing where either is 0. */
export const productOf = (u: ScaledNumber, v: ScaledNumber): Piece[] => (u.mantissa === 0 || v.mantissa === 0 ? [] : productPieces(u, v));

/** effect / spread, the slope in the covariate's own units, rounded once and kept scaled, so a slope past the
 *  largest number survives. */
const slopeOf = (effect: number, spread: number): ScaledNumber => {
  const [top, bottom] = [scaledOf(effect), scaledOf(spread)];
  return { mantissa: top.mantissa / bottom.mantissa, exponent: top.exponent - bottom.exponent };
};

/** The exact pieces whose sum is the log of the time at covariates x where the error law takes `quantile`: each
 *  covariate as slope·x − slope·m, so neither a far x nor its centre is rounded away; a covariate with no effect
 *  adds nothing, however far it lies. */
export function logTimePieces(fit: ScaledFit, x: readonly number[], quantile: number): Piece[] {
  const { phi, covariates, time } = fit;
  const width = covariates.length;
  const effects = effectsOf(fit);
  const predictor = x.flatMap((value, j) => {
    const effect = effects[j] ?? 0;
    if (effect === 0) return [];
    const { centre, spread } = covariates[j] ?? UNSCALED;
    const slope = slopeOf(effect, spread);
    return [...productOf(slope, scaledOf(value)), ...productOf(slope, scaledOf(-centre))];
  });
  const shape: Piece = [time.spread * Math.exp(phi[width + 1] ?? 0) * quantile, 0];
  return [[time.centre, 0], ...productOf(scaledOf(time.spread), scaledOf(phi[width] ?? 0)), shape, ...predictor];
}

const LOG_LARGEST = Math.log(Number.MAX_VALUE);

/** The power of two of a unit in the last place of the largest piece, which may itself lie past the largest number. */
const lastPlaceOfLargest = (pieces: readonly Piece[]): number =>
  pieces.reduce((top, [value, own]) => (value === 0 ? top : Math.max(top, scaleExponent([value]) + own)), -Infinity) - MANTISSA_BITS;

/** e to the exact sum of the pieces, rounded once; where that overflows by no more than the floor's rounding of the
 *  largest piece (the terms come from a fit settled to rounding), the largest number, since the answer is then
 *  representable to within the fit's own precision. The excess is measured in that unit, so a log itself past the
 *  largest number is compared too. */
export function exponentOfPieces(pieces: readonly Piece[]): number {
  const sum = scaledSum(pieces);
  const value = Math.exp(plainValue(sum));
  if (Number.isFinite(value)) return value;
  const unit = lastPlaceOfLargest(pieces);
  const excess = timesPowerOfTwo(sum.mantissa, sum.exponent - unit) - timesPowerOfTwo(LOG_LARGEST, -unit);
  return excess <= RESIDUAL_ROUNDING ? Number.MAX_VALUE : value;
}
