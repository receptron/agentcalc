/**
 * Binomial and Poisson terms in the saddle-point form of C. Loader (2000), "Fast and Accurate Computation
 * of Binomial Probabilities": with δ(n) = ln n! − (n + ½) ln n + n − ln √(2π) the Stirling remainder and
 * D(x; M) = x ln(x / M) + M − x the deviance,
 *   b(x; n, p) = e^(δ(n) − δ(x) − δ(n − x) − D(x; np) − D(n − x; nq)) · √(n / (2π x (n − x))),
 *   e^(−λ) λˣ / x! = e^(−δ(x) − D(x; λ)) / √(2π x).
 * Every exponent is small near the mode, so nothing cancels where the term is largest.
 */

import { log1pmx } from "./log1pmx";
import { negativeBinomialHalfDeviance } from "./nb-deviance-math";
import { logGamma, stirlingCorrection, stirlingCorrectionRiseOverB } from "./special-functions";
import { logGammaOnePlusOverB, logGammaRiseOverB, SMALL_SHAPE } from "./small-shape-past-turn-math";

const HALF = 0.5;
const LN_2PI = Math.log(2 * Math.PI);
const SQRT_2PI = Math.sqrt(2 * Math.PI);
const SMALLEST_NORMAL = 2.2250738585072014e-308;

// δ(k / 2) for k = 1 … 30, computed at 50 digits from ln Γ(n + 1) − (n + ½) ln n + n − ½ ln 2π.
const HALF_INTEGER_REMAINDERS = [
  0.15342640972002736, 0.08106146679532726, 0.05481412105191765, 0.0413406959554093, 0.03316287351993629, 0.02767792568499834, 0.023746163656297496,
  0.020790672103765093, 0.018488450532673187, 0.016644691189821193, 0.015134973221917378, 0.013876128823070748, 0.012810465242920227, 0.01189670994589177,
  0.011104559758206917, 0.010411265261972096, 0.009799416126158804, 0.009255462182712733, 0.008768700134139386, 0.00833056343336287, 0.00793411456431402,
  0.007573675487951841, 0.007244554301320383, 0.00694284010720953, 0.006665247032707682, 0.006408994188004207, 0.006171712263039458, 0.0059513701127588475,
  0.0057462165130101155, 0.005554733551962801,
];
const TABLE_END = 15;
// From here the Stirling series in special-functions.ts holds δ to a double's precision.
const SERIES_FROM = 10;
const STEP_TOLERANCE = Number.EPSILON / 4;
const MAX_STEP_TERMS = 40;

/** δ(y) − δ(y + 1) = (y + ½) ln(1 + 1/y) − 1 = artanh(u)/u − 1 = Σ_{k≥1} u^(2k) / (2k + 1), u = 1 / (2y + 1). */
function remainderStep(y: number): number {
  const uSquared = 1 / ((2 * y + 1) * (2 * y + 1));
  const state = { power: 1, sum: 0 };
  for (let k = 1; k < MAX_STEP_TERMS; k += 1) {
    state.power *= uSquared;
    const term = state.power / (2 * k + 1);
    state.sum += term;
    if (term <= state.sum * STEP_TOLERANCE) break;
  }
  return state.sum;
}

/** δ(n) for 1 < n < 10 off the table: the positive steps up to 10, then the series. */
function remainderBySteps(n: number): number {
  const state = { y: n, sum: 0 };
  while (state.y < SERIES_FROM) {
    state.sum += remainderStep(state.y);
    state.y += 1;
  }
  return state.sum + stirlingCorrection(state.y);
}

/** δ(n) = ln n! − (n + ½) ln n + n − ln √(2π) for n > 0 (Loader 2000, the Stirling remainder). */
function stirlingRemainder(n: number): number {
  if (n > TABLE_END) return stirlingCorrection(n);
  const doubled = 2 * n;
  if (Number.isInteger(doubled) && doubled >= 1) return HALF_INTEGER_REMAINDERS[doubled - 1] ?? Number.NaN;
  if (n >= SERIES_FROM) return stirlingCorrection(n);
  // Below 1 the steps converge slowly and the terms cancel only mildly.
  if (n < 1) return logGamma(n + 1) - (n + HALF) * Math.log(n) + n - HALF * LN_2PI;
  return remainderBySteps(n);
}

/** ln(x / M), through the logs apart when the ratio leaves the normal doubles. */
function logRatio(x: number, mean: number): number {
  const ratio = x / mean;
  return ratio >= SMALLEST_NORMAL && Number.isFinite(ratio) ? Math.log(ratio) : Math.log(x) - Math.log(mean);
}

/** D(x; np) = x·ln(x / np) + np − x for x > 0, np > 0, accurate when x is close to np (no cancellation),
 *  and without overflow for arguments up to the largest double. */
export function deviance(x: number, np: number): number {
  if (x === 0) return np;
  // D = −x·(ln(1 + t) − t) at t = (np − x)/x, np − x exact here (Sterbenz); D ≥ 0, so abs only turns −0 into 0.
  if (np >= HALF * x && np <= 2 * x) return Math.abs(x * log1pmx((np - x) / x));
  return x * logRatio(x, np) + (np - x);
}

/** ln b(0; n, ·) = n·ln(base), from whichever of base and its complement is smaller, the more accurate. */
function logEdgePower(n: number, base: number, complement: number): number {
  if (n === 0) return 0;
  if (base === 0) return Number.NEGATIVE_INFINITY;
  return base <= complement ? n * Math.log(base) : n * Math.log1p(-complement);
}

/** ½ ln(n / (x·rest)) for n = x + rest, as ½ ln(1 + small/big) − ½ ln(small): no product to overflow. */
function logRootOfSides(x: number, rest: number): number {
  const [small, big] = x < rest ? [x, rest] : [rest, x];
  return HALF * (Math.log1p(small / big) - Math.log(small));
}

/** The saddle-point exponent δ(n) − δ(x) − δ(rest) − D(x; np) − D(rest; nq), from the two deviances. */
const saddleExponent = (x: number, rest: number, n: number, deviances: number): number =>
  stirlingRemainder(n) - stirlingRemainder(x) - stirlingRemainder(rest) - deviances;

/** ln(C(n, x) pˣ qⁿ⁻ˣ) for whole 0 ≤ x ≤ n, with q = 1 − p given by the caller (either may be the more
 *  accurate), and n − x where the caller has it more accurately than its difference; −Infinity for a term of 0 (x
 *  outside 0…n, or p = 0 with x > 0, or q = 0 with x < n). */
export function binomialLogTerm(x: number, n: number, p: number, q: number, failures?: number): number {
  if (Number.isNaN(x) || Number.isNaN(n)) return Number.NaN;
  if (x < 0 || x > n) return Number.NEGATIVE_INFINITY;
  if (x === 0) return logEdgePower(n, q, p);
  if (x === n && !(failures !== undefined && failures > 0)) return logEdgePower(n, p, q);
  if (p === 0 || q === 0) return Number.NEGATIVE_INFINITY;
  const rest = failures ?? n - x;
  return binomialLogTermOfDeviances(x, rest, n, deviance(x, n * p) + deviance(rest, n * q));
}

/** ln(C(n, x) pˣ qⁿ⁻ˣ) for 0 < x < n with `rest` failures, from D(x; np) + D(rest; nq) where the caller has them more
 *  accurately than from np and nq. */
export const binomialLogTermOfDeviances = (x: number, rest: number, n: number, deviances: number): number =>
  saddleExponent(x, rest, n, deviances) + logRootOfSides(x, rest) - HALF * LN_2PI;

/** ln C(a + b, b) for the smaller count b ≤ SMALL_SHAPE, as b·((ln Γ(1 + a + b) − ln Γ(1 + a))/b − ln Γ(1 + b)/b): no
 *  log-gammas at nearly equal arguments are subtracted. */
function smallLogChoose(x: number, rest: number): number {
  const [small, large] = x < rest ? [x, rest] : [rest, x];
  return small * (logGammaRiseOverB(1 + large, small, stirlingCorrectionRiseOverB) - logGammaOnePlusOverB(small));
}

/** ln(C(x + rest, x) pˣ q^rest) where the smaller of x and rest is at most SMALL_SHAPE, from the log-binomial
 *  coefficient and the two weighted log probabilities: there the saddle point's Stirling remainders grow like
 *  −½ ln of that count and cancel to the term's size. */
export const smallCountLogTerm = (x: number, rest: number, p: number, q: number): number =>
  smallLogChoose(x, rest) + logEdgePower(x, p, q) + logEdgePower(rest, q, p);

/** C(n, x) pˣ qⁿ⁻ˣ, as binomialLogTerm. */
export const binomialTerm = (x: number, n: number, p: number, q: number): number => Math.exp(binomialLogTerm(x, n, p, q));

/** D(count; (x + rest)·share) without forming x + rest: D is homogeneous, D(c; M) = 2·D(c/2; M/2). */
const devianceOfSides = (count: number, x: number, rest: number, share: number): number => 2 * deviance(HALF * count, HALF * x * share + HALF * rest * share);

/** The same term for x successes and `rest` failures (both ≥ 1) whose total x + rest is past the largest
 *  double or does not hold both counts exactly: never form x + rest. */
export function binomialTermOfSides(x: number, rest: number, p: number, q: number): number {
  if (p === 0 || q === 0) return 0;
  const deviances = devianceOfSides(x, x, rest, p) + devianceOfSides(rest, x, rest, q);
  // δ(n) is about 1/(12n), so n rounded (or past the largest double, where δ is 0) loses nothing.
  const exponent = saddleExponent(x, rest, x + rest, deviances);
  const [small, big] = x < rest ? [x, rest] : [rest, x];
  return (Math.exp(exponent) * Math.sqrt(1 + small / big)) / (Math.sqrt(small) * SQRT_2PI);
}

/** ln((y + s)/s) = ln(1 + αy), formed from α so it is kept where s = 1/α passes the largest double; from the logs
 *  apart where αy does. */
function logTotalOverSize(y: number, alpha: number): number {
  const product = alpha * y;
  return Number.isFinite(product) ? Math.log1p(product) : Math.log(alpha) + Math.log(y);
}

/** ln(1 + αμ)/α, a zero count's −log mass: μ where αμ is below the normal doubles (the ratio ln(1 + v)/v rounds to 1
 *  there), and from the logs apart where αμ is past the largest. */
function zeroCountLoss(mean: number, alpha: number): number {
  const product = alpha * mean;
  if (product < SMALLEST_NORMAL) return mean;
  return Number.isFinite(product) ? Math.log1p(product) / alpha : (Math.log(alpha) + Math.log(mean)) / alpha;
}

/** ln of the negative binomial's mass at y = 0 or y ≥ 1 with mean μ and α > 0, as R's dnbinom_mu forms it: s/(y + s)
 *  times b(s; y + s, s/(s + μ)), s = 1/α, whose two deviances sum to the negative binomial's half deviance. That
 *  deviance is taken from y, μ and α themselves, so no count is rebuilt from a rounded share and nothing cancels. */
export function negativeBinomialLogTerm(y: number, mean: number, alpha: number): number {
  if (y === 0) return -zeroCountLoss(mean, alpha);
  const halfDeviance = negativeBinomialHalfDeviance(y, mean, alpha);
  const size = 1 / alpha;
  // δ(y + s) − δ(s) is about −y/(12s²), so y + s rounded, or past the largest double, loses nothing.
  const exponent = stirlingRemainder(y + size) - stirlingRemainder(size) - stirlingRemainder(y) - halfDeviance;
  // −½ ln(sy/(y + s)) − ln((y + s)/s) = −½ ln y − ½ ln((y + s)/s).
  return exponent - HALF * (LN_2PI + Math.log(y) + logTotalOverSize(y, alpha));
}

/** ln Γ(1 + y)/y for y > 0, through its series where y is small, so a tiny count keeps its digits. */
const logGammaOnePlusOverY = (y: number): number => (y <= SMALL_SHAPE ? logGammaOnePlusOverB(y) : logGamma(1 + y) / y);

/** ln(e^(−μ)·μʸ / Γ(1 + y)) for y > 0 from ln μ, as y·(ln μ − ln Γ(1 + y)/y) − μ: where y is below 1 the saddle
 *  point's Stirling remainder grows like −½ ln y and cancels to the term's size, and where μ is below the normal
 *  doubles only ln μ keeps its digits. */
export const poissonLogTermOfLogMean = (y: number, logMean: number, mean: number): number => y * (logMean - logGammaOnePlusOverY(y)) - mean;

/** ln(e^(−mean)·meanˣ / Γ(1 + x)) for x ≥ 0 and mean > 0, without cancellation when x and mean are large or x is a
 *  fraction below 1. */
export function poissonLogTerm(x: number, mean: number): number {
  if (x < 0) return Number.NEGATIVE_INFINITY;
  if (mean === 0) return x === 0 ? 0 : Number.NEGATIVE_INFINITY;
  if (x === 0) return -mean;
  if (x < 1) return poissonLogTermOfLogMean(x, Math.log(mean), mean);
  return -stirlingRemainder(x) - deviance(x, mean) - HALF * (LN_2PI + Math.log(x));
}

/** e^(−mean)·meanˣ / x! for whole x ≥ 0 and mean ≥ 0; no overflow or NaN for x or mean near the largest double. */
export function poissonTerm(x: number, mean: number): number {
  if (x < 0) return 0;
  if (mean === 0) return x === 0 ? 1 : 0;
  if (x === 0) return Math.exp(-mean);
  return Math.exp(-stirlingRemainder(x) - deviance(x, mean)) / (SQRT_2PI * Math.sqrt(x));
}
