/**
 * The integral of a function that may fail, as scipy's quad gives it: globally adaptive Gauss-Kronrod
 * quadrature (QUADPACK's QAGS without its extrapolation), the piece with the largest error estimate
 * halved until the total is within the tolerance. An infinite limit maps the range onto (0, 1], as
 * QAGI does; the whole line is taken as its two halves. Pure: a sampled function in, the integral and its error estimate (or the failure) out.
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import { GAUSS_WEIGHTS, KRONROD_NODES, KRONROD_WEIGHTS } from "./quadrature";
import type { Read } from "./table-args";

/** A function's value at a point, or the error it answers there. */
export type Sample = (x: number) => Read<number>;

export interface Quadrature {
  value: number;
  error: number;
}

// Pieces the range may be cut into before the search gives up: four times quad's default limit, as
// halving alone, without QAGS's extrapolation, needs more of them at an endpoint singularity.
export const MAX_INTERVALS = 200;
// QUADPACK's 50·epmach: an error estimate never claims less than this share of ∫|f| over the piece.
const ROUNDOFF = 50 * Number.EPSILON;
// QUADPACK's smallest normal number, below which ∫|f| is too small to scale the roundoff floor.
const UNDERFLOW = 2 ** -1022;
// QUADPACK's scaling of the two rules' difference by the integrand's spread: min(1, (200·d/spread)^1.5).
const ERROR_SCALE = 200;
const ERROR_POWER = 1.5;

interface Piece extends Quadrature {
  low: number;
  high: number;
  absolute: number;
}

/** The rule's 15 points over [low, high]: each node's pair, the centre last. */
function abscissae(low: number, high: number): number[] {
  const [centre, half] = [(low + high) / 2, (high - low) / 2];
  return KRONROD_NODES.flatMap((node) => (node === 0 ? [centre] : [centre - half * node, centre + half * node]));
}

const kronrodWeight = (index: number): number => KRONROD_WEIGHTS[Math.floor(index / 2)] ?? 0;

/** The Gauss weight of the point at `index`: the Gauss nodes are the odd-indexed Kronrod ones. */
function gaussWeight(index: number): number {
  const node = Math.floor(index / 2);
  return node % 2 === 1 ? (GAUSS_WEIGHTS[(node - 1) / 2] ?? 0) : 0;
}

const weighted = (values: readonly number[], weight: (index: number) => number): number => values.reduce((sum, value, index) => sum + weight(index) * value, 0);

/** QUADPACK's error estimate from the rules' difference, ∫|f| and ∫|f − mean| over the piece. */
function quadpackError(difference: number, absolute: number, spread: number): number {
  const scaled = spread !== 0 && difference !== 0 ? spread * Math.min(1, ((ERROR_SCALE * difference) / spread) ** ERROR_POWER) : difference;
  return absolute > UNDERFLOW / ROUNDOFF ? Math.max(ROUNDOFF * absolute, scaled) : scaled;
}

/** The piece's integral and error from its 15 values. */
function ruleOver(values: readonly number[], low: number, high: number): Piece {
  const half = (high - low) / 2;
  const kronrod = weighted(values, kronrodWeight);
  const mean = kronrod / 2;
  const absolute = weighted(values.map(Math.abs), kronrodWeight) * half;
  const spread = weighted(
    values.map((value) => Math.abs(value - mean)),
    kronrodWeight,
  );
  const error = quadpackError(Math.abs((kronrod - weighted(values, gaussWeight)) * half), absolute, spread * half);
  return { low, high, value: kronrod * half, error, absolute };
}

/** The function at each point, each told to the meter; the first error, or #NUM! for a value past the largest number. */
function sampled(f: Sample, points: readonly number[], meter: WorkMeter): Read<number[]> {
  const values = points.map((x) => {
    meter(1);
    return f(x);
  });
  const failed = values.find(isSpreadsheetErrorValue);
  if (failed) return failed;
  const numbers = values.filter((value): value is number => !isSpreadsheetErrorValue(value));
  return numbers.every(Number.isFinite) ? numbers : NUM_ERROR;
}

function pieceOver(f: Sample, low: number, high: number, meter: WorkMeter): Read<Piece> {
  const values = sampled(f, abscissae(low, high), meter);
  return isSpreadsheetErrorValue(values) ? values : ruleOver(values, low, high);
}

/** The piece's two halves, or #NUM! when it is too narrow to halve. */
function halves(f: Sample, { low, high }: Piece, meter: WorkMeter): Read<Piece[]> {
  const middle = (low + high) / 2;
  if (!(low < middle && middle < high)) return NUM_ERROR;
  const left = pieceOver(f, low, middle, meter);
  if (isSpreadsheetErrorValue(left)) return left;
  const right = pieceOver(f, middle, high, meter);
  return isSpreadsheetErrorValue(right) ? right : [left, right];
}

const total = (pieces: readonly Piece[], key: "value" | "error" | "absolute"): number => pieces.reduce((sum, piece) => sum + piece[key], 0);

const worstIndex = (pieces: readonly Piece[]): number => pieces.reduce((worst, piece, index) => (piece.error > (pieces[worst]?.error ?? 0) ? index : worst), 0);

/** The sum over the pieces once its error is within max(tolerance, tolerance·|I|) (or rounding), halving the worst piece until then. */
function refined(pieces: Piece[], f: Sample, tolerance: number, meter: WorkMeter): Read<Quadrature> {
  const [value, error] = [total(pieces, "value"), total(pieces, "error")];
  // A sum that overflows is no integral, though Infinity ≤ Infinity would pass the test below.
  if (!Number.isFinite(value) || !Number.isFinite(error)) return NUM_ERROR;
  if (error <= Math.max(tolerance, tolerance * Math.abs(value), ROUNDOFF * total(pieces, "absolute"))) return { value, error };
  if (pieces.length >= MAX_INTERVALS) return NUM_ERROR;
  const worst = worstIndex(pieces);
  const target = pieces[worst];
  const split = target ? halves(f, target, meter) : NUM_ERROR;
  return isSpreadsheetErrorValue(split) ? split : refined(pieces.toSpliced(worst, 1, ...split), f, tolerance, meter);
}

/** A sample at x = a ± (1 − t)/t scaled by dx/dt = 1/t². */
const scaled = (value: Read<number>, t: number): Read<number> => (isSpreadsheetErrorValue(value) ? value : value / (t * t));

/** How far from the finite limit t in (0, 1] maps: (1 − t)/t. */
const away = (t: number): number => (1 - t) / t;

/** QAGI's map of a half-infinite range onto t in (0, 1]: x = a ± (1 − t)/t with dx = dt/t². */
function onUnitRange(f: Sample, lower: number, upper: number): Sample {
  return upper === Infinity ? (t) => scaled(f(lower + away(t)), t) : (t) => scaled(f(upper - away(t)), t);
}

/** The whole line as its two half-lines, each within half the tolerance. QAGI folds it into f(x) + f(−x), which
 *  cancels a divergent odd integrand (x) to a plausible 0; apart, each divergent half is #NUM!. */
function wholeLine(f: Sample, tolerance: number, meter: WorkMeter): Read<Quadrature> {
  const left = integrateFunction(f, -Infinity, 0, tolerance / 2, meter);
  if (isSpreadsheetErrorValue(left)) return left;
  const right = integrateFunction(f, 0, Infinity, tolerance / 2, meter);
  if (isSpreadsheetErrorValue(right)) return right;
  const [value, error] = [left.value + right.value, left.error + right.error];
  return Number.isFinite(value) && Number.isFinite(error) ? { value, error } : NUM_ERROR;
}

/** ∫ f from lower to upper (either may be infinite) to within max(tolerance, tolerance·|I|), with the error
 *  estimate; reversed limits flip the sign. #NUM! when it does not settle within MAX_INTERVALS pieces. */
export function integrateFunction(f: Sample, lower: number, upper: number, tolerance: number, meter: WorkMeter = unmetered): Read<Quadrature> {
  if (lower === upper) return { value: 0, error: 0 };
  if (lower > upper) {
    const flipped = integrateFunction(f, upper, lower, tolerance, meter);
    return isSpreadsheetErrorValue(flipped) ? flipped : { value: -flipped.value, error: flipped.error };
  }
  if (lower === -Infinity && upper === Infinity) return wholeLine(f, tolerance, meter);
  const infinite = !Number.isFinite(lower) || !Number.isFinite(upper);
  const sample = infinite ? onUnitRange(f, lower, upper) : f;
  const first = infinite ? pieceOver(sample, 0, 1, meter) : pieceOver(sample, lower, upper, meter);
  return isSpreadsheetErrorValue(first) ? first : refined([first], sample, tolerance, meter);
}
