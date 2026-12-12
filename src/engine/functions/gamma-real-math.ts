/**
 * Γ over the whole real line for the special functions: sin(πx) without π's rounding, Γ's sign and
 * log magnitude, ratios of Γ that pass through 0 at a pole, and B(a, b) as Cephes (scipy.special.beta)
 * forms it. Pure numerics.
 */

import { logBeta, logGamma, stirlingCorrection } from "./special-functions";
import { digamma } from "./tinyShapeBeta";

const HALF = 0.5;
const PERIOD = 2;
// Past this, Γ overflows a double (Cephes' MAXGAM), so B(a, b) is worked in logs.
const LARGEST_GAMMA_ARGUMENT = 171.6243769563027;
// Cephes' split for B(a, b) with one shape a million times the other.
const ASYMPTOTIC_RATIO = 1e6;
// From here Γ is Stirling's form; below, the recurrence brings x up to it.
const STIRLING_FROM = 10;
// Past this, x^(x − ½) overflows before e^x divides it, so the power is taken in two halves (Cephes' MAXSTIR).
const SPLIT_POWER_FROM = 143.01608;
const SQRT_TWO_PI = Math.sqrt(2 * Math.PI);
const QUARTER = 0.25;

export const isNonPositiveInteger = (x: number): boolean => x <= 0 && Number.isInteger(x);

/** sin(πx), reduced exactly first, so it is 0 at every integer and its sign is exact. */
export function sinPi(x: number): number {
  const remainder = x % PERIOD;
  const reduced = remainder > 1 ? remainder - PERIOD : remainder < -1 ? remainder + PERIOD : remainder;
  if (Number.isInteger(reduced)) return 0;
  const folded = reduced > HALF ? 1 - reduced : reduced < -HALF ? -1 - reduced : reduced;
  return Math.sin(Math.PI * folded);
}

/** cos(πx), as sin(π(x + ½)) reduced the same way. */
export const cosPi = (x: number): number => sinPi((x % PERIOD) + HALF);

/** ln |Γ(x)| for x not 0 or a negative integer; below 0 by reflection. */
export const logAbsGamma = (x: number): number => (x > 0 ? logGamma(x) : Math.log(Math.PI / Math.abs(sinPi(x))) - logGamma(1 - x));

/** The sign of Γ(x) for x not 0 or a negative integer. */
const gammaSign = (x: number): number => (x > 0 || sinPi(x) > 0 ? 1 : -1);

/** Γ(x) for x ≥ 10 by Stirling's form √(2π)·x^(x−½)·e^−x·e^(correction), as Cephes takes it: a power
 *  and an exponential each rounded once, where exp(ln Γ) would carry ln Γ's rounding times its size. */
function stirlingGamma(x: number): number {
  const scale = SQRT_TWO_PI * Math.exp(stirlingCorrection(x));
  if (x < SPLIT_POWER_FROM) return (scale * Math.pow(x, x - HALF)) / Math.exp(x);
  const half = Math.pow(x, HALF * x - QUARTER);
  return scale * half * (half / Math.exp(x));
}

/** Γ(x) over the real line to a few units in the last place: exact at a whole x, Stirling's form from 10
 *  up, the recurrence below it, reflection below 0; ±∞ at a pole or past a double's range. */
export function gammaAccurate(x: number): number {
  if (isNonPositiveInteger(x)) return Number.POSITIVE_INFINITY;
  if (x < 0) return Math.PI / (sinPi(x) * gammaAccurate(1 - x));
  if (Number.isInteger(x) && x < LARGEST_GAMMA_ARGUMENT)
    return Array.from({ length: x - 1 }, (_, index) => index + 1).reduce((product, factor) => product * factor, 1);
  if (x >= STIRLING_FROM) return stirlingGamma(x);
  const steps = Math.ceil(STIRLING_FROM - x);
  const divisor = Array.from({ length: steps }, (_, index) => x + index).reduce((product, factor) => product * factor, 1);
  return stirlingGamma(x + steps) / divisor;
}

/** Γ(n₁)·Γ(n₂)… / (Γ(d₁)·Γ(d₂)…): 0 when a denominator sits at a pole; NaN when a numerator does.
 *  From the Γ values themselves while they and the answer stay in range, else from their logs. */
export function gammaRatio(numerators: readonly number[], denominators: readonly number[]): number {
  if (denominators.some(isNonPositiveInteger)) return 0;
  if (numerators.some(isNonPositiveInteger)) return Number.NaN;
  const direct = numerators.reduce((product, x) => product * gammaAccurate(x), 1) / denominators.reduce((product, x) => product * gammaAccurate(x), 1);
  if (Number.isFinite(direct) && direct !== 0) return direct;
  const sign = [...numerators, ...denominators].reduce((product, x) => product * gammaSign(x), 1);
  const logMagnitude = numerators.reduce((sum, x) => sum + logAbsGamma(x), 0) - denominators.reduce((sum, x) => sum + logAbsGamma(x), 0);
  return sign * Math.exp(logMagnitude);
}

/** Cephes' B(a, b) at a negative integer a: finite only for an integer b with 1 − a − b > 0. */
// scipy's beta_negint works 1 − a and b as C ints: past their range it answers inf, as here.
const INT32_MAX = 2 ** 31 - 1;
const INT32_MIN = -(2 ** 31);

const isInt32 = (value: number): boolean => Number.isInteger(value) && value >= INT32_MIN && value <= INT32_MAX;

function betaAtNegativeInteger(a: number, b: number): number {
  if (!isInt32(1 - a) || !isInt32(b) || 1 - a - b <= 0) return Number.POSITIVE_INFINITY;
  return (b % PERIOD === 0 ? 1 : -1) * beta(1 - a - b, b);
}

/** B(a, b) from Γ's logs, for shapes past Γ's range or far apart: logBeta's split when both are positive. */
const betaFromLogs = (a: number, b: number): number => (a > 0 && b > 0 ? Math.exp(logBeta(a, b)) : gammaRatio([a, b], [a + b]));

// The asymptotic series' coefficients after its leading terms, as Cephes' lbeta_asymp.
const ASYMPTOTIC_SECOND = 12;

/** B(large, small) for large > 10⁶·|small|: Γ(small)·large^−small times Cephes' series in 1/large, whose
 *  terms keep the digits a ratio of Γ's logs near large·ln large would lose. */
function betaAsymptotic(large: number, small: number): number {
  const mixed = small * (1 - small);
  const correction = mixed / (2 * large) + (mixed * (1 - 2 * small)) / (ASYMPTOTIC_SECOND * large ** 2) - (mixed * mixed) / (ASYMPTOTIC_SECOND * large ** 3);
  return gammaSign(small) * Math.exp(logAbsGamma(small) - small * Math.log(large) + correction);
}

/** Γ(a)Γ(b)/Γ(a + b), dividing the pair whose sizes are closest first, as Cephes does. */
function betaFromGammas(a: number, b: number): number {
  const [gammaA, gammaB, gammaSum] = [gammaAccurate(a), gammaAccurate(b), gammaAccurate(a + b) * sumRoundingFactor(a, b)];
  if (Math.abs(Math.abs(gammaA) - Math.abs(gammaSum)) > Math.abs(Math.abs(gammaB) - Math.abs(gammaSum))) return (gammaB / gammaSum) * gammaA;
  return (gammaA / gammaSum) * gammaB;
}

/** Γ(a + b)/Γ(fl(a + b)) to first order, e^(ψ·δ) with δ the rounding a + b lost (Knuth's two-sum): for a
 *  large sum that rounding alone would move Γ by its ψ times a unit in the last place. */
function sumRoundingFactor(a: number, b: number): number {
  const sum = a + b;
  if (!(sum > 0)) return 1;
  const bPart = sum - a;
  const lost = a - (sum - bPart) + (b - bPart);
  return Math.exp(digamma(sum) * lost);
}

// Past this many unit steps B(large, small)'s logs cost fewer digits than the steps' rounding would.
const MOST_UPWARD_STEPS = 10_000;

/** B(large, small) for a small below zero as B(large, small + k)·∏ (large + small + j)/(small + j), the
 *  recurrence B(a, b) = B(a, b + 1)·(a + b)/b walked down from the first positive small + k; not finite when
 *  a step on the way leaves the double range, for the caller to fall back to the logs. */
function betaStepsUp(large: number, small: number): number {
  const steps = Math.ceil(-small);
  const start = beta(large, small + steps);
  return Array.from({ length: steps }, (_, index) => steps - 1 - index).reduce((value, j) => (value * (large + small + j)) / (small + j), start);
}

/** B(a, b) for a far below zero as B(1 − a − b, b)·sin π(a + b)/sin πa, with a's whole part taken out first so
 *  the sines see a + b's fraction rather than its rounding, and the logs of Γ(a) and Γ(a + b) never cancel. */
function betaReflected(a: number, b: number): number {
  const whole = Math.round(a);
  const fraction = a - whole;
  return beta(1 - whole - (fraction + b), b) * (sinPi(fraction + b) / sinPi(fraction));
}

/** B(a, b) = Γ(a)Γ(b)/Γ(a + b) over the real line, as scipy.special.beta: ±∞ at a pole of Γ(a) or Γ(b)
 *  that Γ(a + b) does not cancel, 0 where Γ(a + b) alone has one. */
export function beta(a: number, b: number): number {
  if (isNonPositiveInteger(a)) return betaAtNegativeInteger(a, b);
  if (isNonPositiveInteger(b)) return betaAtNegativeInteger(b, a);
  if (isNonPositiveInteger(a + b)) return 0;
  const [large, small] = Math.abs(a) >= Math.abs(b) ? [a, b] : [b, a];
  const farApart = Math.abs(large) > ASYMPTOTIC_RATIO * Math.abs(small) && large > ASYMPTOTIC_RATIO;
  const pastGamma = [a, b, a + b].some((x) => Math.abs(x) > LARGEST_GAMMA_ARGUMENT);
  if (large < 0 && (pastGamma || Math.abs(large) > ASYMPTOTIC_RATIO * Math.abs(small))) return betaReflected(large, small);
  if (farApart) return betaAsymptotic(large, small);
  const stepped = pastGamma && small < 0 && -small <= MOST_UPWARD_STEPS ? betaStepsUp(large, small) : Number.NaN;
  if (Number.isFinite(stepped)) return stepped;
  return pastGamma ? betaFromLogs(large, small) : betaFromGammas(large, small);
}
