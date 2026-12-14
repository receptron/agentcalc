/**
 * STRUVE's numerics: the Struve functions H_v(x) and L_v(x) of real order v for x ≥ 0 (scipy.special.struve and
 * modstruve). Both from the power series (DLMF 11.2.1, 11.2.2) summed in double-double on a separate binary
 * exponent, kept while its largest term is at most CANCELLATION_LIMIT times the sum, so the pair's 2^−104 still
 * leaves a double's digits. Past that, H_v = Y_v + K_v with K_v from its asymptotic expansion (DLMF 11.6.1) and
 * Y_v from Hankel's (DLMF 10.17.3–4) carried to the order by its recurrence (DLMF 10.6.1), kept while the
 * least term of each expansion and the recurrence's rounding stay below ASYMPTOTIC_TOLERANCE of the answer's size.
 * Pure.
 */

import { asymptoticSum, besselEnvelope, besselJLattice, besselYReal, type Bounded } from "./bessel-lattice-math";
import { ddAdd, ddDivide, ddDivideBy, ddMultiply, ddOf, ddProduct, ddValue, type DoubleDouble } from "./double-double-math";
import { isNonPositiveInteger } from "./gamma-real-math";
import { scaledPowOfPair, scaledPowOfScaled, scaledProduct, scaledReciprocalGamma, scaledReciprocalGammaOfPair } from "./scaled-power-math";
import { plainValue, timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

export type StruveKind = "H" | "L";

const HALF = 0.5;
const THREE_HALVES = 1.5;
const MAX_TERMS = 5000;
// A term this many binary digits below the largest one seen no longer moves a double-double sum.
const NEGLIGIBLE_BITS = 110;
// The series' sum is kept while the largest term is at most this many times it: 2^−104 · 2^50 leaves 2^−54.
const CANCELLATION_LIMIT = 2 ** 50;
const ASYMPTOTIC_TOLERANCE = 2 ** -46;
// From here H's error is measured against the larger of its size and the envelope of the Bessel functions it swings with.
const OSCILLATING_FROM = 20;
const ROUNDING = 2 ** -53;
// The roundings in each of the Bessel series' terms: its weight, the product and the square root before it.
const PRODUCT_ROUNDINGS = 4;
// The largest order in size: past it, L at a negative order (the power series cancelling past 2^50) and H at a
// large one (the Bessel series running past MAX_MILLER) leave orders where no method here holds.
export const MAX_ORDER = 250;
// The Bessel series runs this many terms past x, by when (x/2)ᵏ/k! has fallen back below its first.
const BESSEL_SERIES_EXTRA = 40;
// Past there each term is under half the last, so all those left out sum to under twice the last one kept.
const TAIL_FACTOR = 2;
// Miller's method is not run past this order: its cost grows with it.
const MAX_MILLER = 2 ** 14;
// The series' terms are brought back near 1 when they leave 2^±RESCALE_PAST.
const RESCALE_PAST = 500;
const SQRT_PI = Math.sqrt(Math.PI);
const TWO_OVER_PI = 2 / Math.PI;

/** The first k whose 1/Γ(k + v + 3/2) is not 0: past the poles, where the earlier terms vanish. */
const seriesStart = (v: number): number => (isNonPositiveInteger(v + THREE_HALVES) ? 1 - (v + THREE_HALVES) : 0);

/** (x/2)^p / (Γ(a)·Γ(b)) as a scaled number. */
const powerOverGammas = (half: ScaledNumber, p: DoubleDouble, a: number, b: DoubleDouble): ScaledNumber =>
  scaledProduct(scaledPowOfScaled(half, p), scaledProduct(scaledReciprocalGamma(a), scaledReciprocalGammaOfPair(b)));

/** A double-double on its own binary exponent: pair × 2^exponent. */
interface ScaledPair {
  pair: DoubleDouble;
  exponent: number;
}

const shiftedPair = (pair: DoubleDouble, shift: number): DoubleDouble => ({ hi: timesPowerOfTwo(pair.hi, shift), lo: timesPowerOfTwo(pair.lo, shift) });

const log2Size = (scaled: ScaledPair): number => Math.log2(Math.abs(scaled.pair.hi)) + scaled.exponent;

/** The pair brought back near 1 once it leaves 2^±RESCALE_PAST, the shift moved to its exponent. */
function normalisedPair(scaled: ScaledPair): ScaledPair {
  const shift = Math.floor(Math.log2(Math.abs(scaled.pair.hi)));
  if (!Number.isFinite(shift) || Math.abs(shift) <= RESCALE_PAST) return scaled;
  return { pair: shiftedPair(scaled.pair, -shift), exponent: scaled.exponent + shift };
}

/** a + b on the larger of their exponents; what falls below the smallest number there is far below the sum's last digit. */
function addPairs(a: ScaledPair, b: ScaledPair): ScaledPair {
  if (a.pair.hi === 0) return b;
  const exponent = Math.max(a.exponent, b.exponent);
  return normalisedPair({ pair: ddAdd(shiftedPair(a.pair, a.exponent - exponent), shiftedPair(b.pair, b.exponent - exponent)), exponent });
}

export interface SeriesSum {
  sum: number;
  cancellation: number;
}

const NO_SUM: SeriesSum = { sum: Number.NaN, cancellation: Number.POSITIVE_INFINITY };

/** The finished sum, with its largest term over it as the cancellation. */
function finished(sum: ScaledPair, largestLog2: number): SeriesSum {
  const total = ddValue(sum.pair);
  return { sum: timesPowerOfTwo(total, sum.exponent), cancellation: 2 ** (largestLog2 - (Math.log2(Math.abs(total)) + sum.exponent)) };
}

/** x/2 exactly, as a mantissa in [1, 2) on its own exponent, so (x/2)² can multiply a term without leaving the range. */
function halfOf(x: number): ScaledNumber {
  const exponent = Math.floor(Math.log2(x)) - 1;
  return { mantissa: timesPowerOfTwo(x, -1 - exponent), exponent };
}

/**
 * Σₖ (±1)ᵏ (x/2)^(2k+v+1) / (Γ(k + 3/2)·Γ(k + v + 3/2)), each term from the last by ±(x/2)² over two factors, the
 * terms and the sum each on their own exponent. Below 0, k + v + 3/2 makes the terms fall and rise again as they
 * pass it, so the sum stops only past it, once a term is negligible beside the largest and still falling.
 */
export function struveSeries(v: number, x: number, sign: number): SeriesSum {
  const half = halfOf(x);
  const square = ddProduct(half.mantissa, half.mantissa);
  const start = seriesStart(v);
  const first = powerOverGammas(half, ddAdd(ddOf(v), ddOf(2 * start + 1)), start + THREE_HALVES, ddAdd(ddOf(v), ddOf(start + THREE_HALVES)));
  if (first.mantissa === 0) return { sum: 0, cancellation: 1 };
  const state = {
    sum: { pair: ddOf(0), exponent: 0 },
    term: { pair: ddOf((start % 2 === 0 ? 1 : sign) * first.mantissa), exponent: first.exponent },
    largestLog2: 0,
  };
  state.largestLog2 = log2Size(state.term);
  for (let k = start; k - start < MAX_TERMS; k += 1) {
    state.sum = addPairs(state.sum, state.term);
    const shifted = ddAdd(ddOf(v), ddOf(k + THREE_HALVES));
    const next = normalisedPair({
      pair: ddDivide(ddDivideBy(ddMultiply(state.term.pair, square), (k + THREE_HALVES) * sign), shifted),
      exponent: state.term.exponent + 2 * half.exponent,
    });
    if (!Number.isFinite(next.pair.hi)) return NO_SUM;
    const size = log2Size(next);
    state.largestLog2 = Math.max(state.largestLog2, size);
    if (k + v + THREE_HALVES > 0 && size < state.largestLog2 - NEGLIGIBLE_BITS && size < log2Size(state.term))
      return finished(addPairs(state.sum, next), state.largestLog2);
    state.term = next;
  }
  return NO_SUM;
}

/** K_v = H_v(x) − Y_v(x) ~ (1/π) Σₖ Γ(k + ½)(x/2)^(v−2k−1) / Γ(v + ½ − k) (DLMF 11.6.1), whose remainder is bounded
 *  by the first term left out only once at least v − ½ terms are taken; short of that its error is unknown. */
function struveLessBessel(v: number, x: number): Bounded {
  const half = x / 2;
  const power = scaledProduct(scaledPowOfPair(half, ddAdd(ddOf(v), ddOf(-1))), { mantissa: 1 / SQRT_PI, exponent: 0 });
  const first = plainValue(scaledProduct(power, scaledReciprocalGammaOfPair(ddAdd(ddOf(v), ddOf(HALF)))));
  const { sum, least, terms } = asymptoticSum(
    first,
    (k) => ((k + HALF) * (v - HALF - k)) / (half * half),
    () => 1,
    v - HALF,
  );
  return { value: sum, error: terms >= v - HALF || least === 0 ? least : Number.POSITIVE_INFINITY };
}

/** The answer if its error is within ASYMPTOTIC_TOLERANCE of its scale, else NaN: its size, or from OSCILLATING_FROM
 *  the larger of that and J and Y's envelope, the size of H's swing there. */
const accepted = (answer: Bounded, x: number): number => {
  const scale = x >= OSCILLATING_FROM ? Math.max(Math.abs(answer.value), besselEnvelope(x)) : Math.abs(answer.value);
  return answer.error <= ASYMPTOTIC_TOLERANCE * scale ? answer.value : Number.NaN;
};

/** (x/2)ᵏ/(k!(k + ½)) for k = 0 … count − 1, each from the last. */
function seriesWeights(x: number, count: number): number[] {
  const weights = [1 / HALF];
  for (let k = 1; k < count; k += 1) weights.push(((weights[k - 1] ?? 0) * (x / 2) * (k - HALF)) / (k * (k + HALF)));
  return weights;
}

/** H_v(x) as Y_v + K_v. */
function struveHAsymptotic(v: number, x: number): number {
  const rest = struveLessBessel(v, x);
  const bessel = besselYReal(v, x);
  return accepted({ value: bessel.value + rest.value, error: bessel.error + rest.error }, x);
}

/**
 * H_v(x) = √(x/2π) Σₖ (x/2)ᵏ/(k!(k + ½)) J_{v+½+k}(x) (DLMF 11.4.19), with the J by Miller's method: for v + ½ past x
 * every term is positive, so nothing cancels where the power series and Y_v + K_v both lose the answer to it.
 */
function struveHBesselSeries(v: number, x: number): number {
  const order = v + HALF;
  const { mu, steps } = { mu: order - Math.round(order), steps: Math.round(order) };
  const terms = Math.ceil(x) + BESSEL_SERIES_EXTRA;
  if (steps < 0 || steps + terms > MAX_MILLER) return Number.NaN;
  const { values, relative } = besselJLattice(mu, x, steps + terms);
  const weights = seriesWeights(x, terms);
  const products = weights.map((weight, k) => weight * (values[steps + k] ?? Number.NaN));
  const sum = ddValue(products.reduce((total, term) => ddAdd(total, ddOf(term)), ddOf(0)));
  const magnitude = products.reduce((total, term) => total + Math.abs(term), 0);
  const root = Math.sqrt(x / (2 * Math.PI));
  const tail = TAIL_FACTOR * Math.abs(products[products.length - 1] ?? Number.NaN);
  return accepted({ value: root * sum, error: root * (magnitude * (relative + PRODUCT_ROUNDINGS * ROUNDING) + tail) }, x);
}

/** H_v(x) or L_v(x) for x > 0; NaN where no method here knows it to about 1E-13 of its scale. */
function struvePositive(v: number, x: number, kind: StruveKind): number {
  const series = struveSeries(v, x, kind === "H" ? -1 : 1);
  if (series.cancellation <= CANCELLATION_LIMIT) return series.sum;
  if (kind === "L") return Number.NaN;
  const asymptotic = struveHAsymptotic(v, x);
  return Number.isNaN(asymptotic) ? struveHBesselSeries(v, x) : asymptotic;
}

/**
 * H_v(0) and L_v(0), which are equal: 0 for v > −1, 2/π at v = −1, 0 again at v = −3/2, −5/2, … (where the
 * functions are ±J and I of a positive half-integer order, DLMF 11.4.3, 11.4.4), and infinite at any other v < −1.
 */
export function struveAtZero(v: number): number {
  if (v > -1 || isNonPositiveInteger(v + THREE_HALVES)) return 0;
  return v === -1 ? TWO_OVER_PI : Number.NaN;
}

/**
 * STRUVE's rule: H_v(x) (kind "H") or L_v(x) (kind "L") for an order |v| ≤ MAX_ORDER and real x; for x < 0 only at a
 * whole v, by f(−x) = (−1)^(v+1)·f(x), since there the series' powers of x are whole. NaN (so #NUM!) outside that,
 * where the answer is infinite or past a double's range, or where no method here knows it.
 */
export function struveValue(v: number, x: number, kind: StruveKind): number {
  if (!Number.isFinite(v) || !Number.isFinite(x) || Math.abs(v) > MAX_ORDER) return Number.NaN;
  if (x < 0) return Number.isInteger(v) ? (v % 2 === 0 ? -1 : 1) * struveValue(v, -x, kind) : Number.NaN;
  return x === 0 ? struveAtZero(v) : struvePositive(v, x, kind);
}
