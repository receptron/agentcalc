/**
 * AIRY's numerics: Ai, Ai′, Bi and Bi′ for real x (scipy.special.airy). Up to |x| = 9 from the Maclaurin
 * series Ai = c₁f − c₂g, Bi = √3(c₁f + c₂g) (DLMF 9.4.1–9.4.4), summed in double-double because Ai(9)
 * is the difference of two sums e^36 times larger; past it from the asymptotic expansions in
 * ζ = (2/3)|x|^(3/2) with the coefficients uₖ and vₖ (DLMF 9.7.2, 9.7.5–9.7.12), whose least term is
 * then below e^(−2ζ) ≈ 2e−16. ζ and the phase ζ − π/4 are carried in pairs, so far out the oscillation
 * keeps its digits. Pure.
 */

import {
  ddAdd,
  ddCos,
  ddDivideBy,
  ddMultiply,
  ddNegate,
  ddOf,
  ddProduct,
  ddReduceTwoPi,
  ddSin,
  ddSqrt,
  ddValue,
  type DoubleDouble,
} from "./double-double-math";

export interface AiryValues {
  ai: number;
  aip: number;
  bi: number;
  bip: number;
}

// Ai(0) = 1/(3^(2/3)Γ(2/3)) and −Ai′(0) = 1/(3^(1/3)Γ(1/3)), and √3, as pairs (mpmath at 60 digits).
const C1: DoubleDouble = { hi: 0.3550280538878172, lo: 2.05233632436212e-17 };
const C2: DoubleDouble = { hi: 0.2588194037928068, lo: -2.522243111610832e-17 };
const ROOT3: DoubleDouble = { hi: 1.7320508075688772, lo: 1.0035084221806903e-16 };
const QUARTER_PI: DoubleDouble = { hi: 0.7853981633974483, lo: 3.061616997868383e-17 };
const ROOT_PI = Math.sqrt(Math.PI);
const SERIES_UP_TO = 9;
const MAX_TERMS = 300;
// A term this far below the largest one seen no longer moves a double-double sum.
const NEGLIGIBLE = 2 ** -110;
const ASYMPTOTIC_TERMS = 60;
const ASYMPTOTIC_NEGLIGIBLE = 1e-18;
// Past this ζ, e^±ζ leaves the normal range on its own: it is applied in two halves.
const EXP_HALVES_FROM = 700;

interface MaclaurinSums {
  f: DoubleDouble;
  fp: DoubleDouble;
  g: DoubleDouble;
  gp: DoubleDouble;
}

const magnitude = (value: DoubleDouble): number => Math.abs(value.hi);

/** f, f′, g and g′ of DLMF 9.4.2–9.4.3, each term from the last by x³ over two whole factors. */
function maclaurin(x: number): MaclaurinSums {
  const cube = ddMultiply(ddProduct(x, x), ddOf(x));
  const terms = { f: ddOf(1), fp: ddDivideBy(ddProduct(x, x), 2), g: ddOf(x), gp: ddOf(1) };
  const sums: MaclaurinSums = { f: ddOf(1), fp: terms.fp, g: ddOf(x), gp: ddOf(1) };
  const largest = { value: Math.max(1, Math.abs(x), magnitude(terms.fp)) };
  for (let k = 1; k <= MAX_TERMS; k += 1) {
    const step = (term: DoubleDouble, a: number, b: number): DoubleDouble => ddDivideBy(ddDivideBy(ddMultiply(term, cube), a), b);
    terms.f = step(terms.f, 3 * k - 1, 3 * k);
    terms.g = step(terms.g, 3 * k, 3 * k + 1);
    terms.gp = step(terms.gp, 3 * k, 3 * k - 2);
    if (k > 1) terms.fp = step(terms.fp, 3 * k - 1, 3 * k - 3);
    sums.f = ddAdd(sums.f, terms.f);
    sums.g = ddAdd(sums.g, terms.g);
    sums.gp = ddAdd(sums.gp, terms.gp);
    if (k > 1) sums.fp = ddAdd(sums.fp, terms.fp);
    const biggest = Math.max(magnitude(terms.f), magnitude(terms.g), magnitude(terms.fp), magnitude(terms.gp));
    largest.value = Math.max(largest.value, biggest);
    if (biggest < NEGLIGIBLE * largest.value) break;
  }
  return sums;
}

/** c₁·a ± c₂·b as a double. */
const combine = (a: DoubleDouble, b: DoubleDouble, sign: number): DoubleDouble => {
  const second = ddMultiply(C2, b);
  return ddAdd(ddMultiply(C1, a), sign > 0 ? second : ddNegate(second));
};

function airyBySeries(x: number): AiryValues {
  const { f, fp, g, gp } = maclaurin(x);
  return {
    ai: ddValue(combine(f, g, -1)),
    aip: ddValue(combine(fp, gp, -1)),
    bi: ddValue(ddMultiply(ROOT3, combine(f, g, 1))),
    bip: ddValue(ddMultiply(ROOT3, combine(fp, gp, 1))),
  };
}

/** uₖ and vₖ = −(6k + 1)/(6k − 1)·uₖ, uₖ from uₖ₋₁ by (6k − 5)(6k − 3)(6k − 1)/((2k − 1)·216k). */
const COEFFICIENTS = ((): { u: number[]; v: number[] } => {
  const u = [1];
  Array.from({ length: ASYMPTOTIC_TERMS }, (_, index) => index + 1).forEach((k) =>
    u.push(((u[k - 1] ?? 0) * (6 * k - 5) * (6 * k - 3) * (6 * k - 1)) / ((2 * k - 1) * 216 * k)),
  );
  return { u, v: u.map((uk, k) => (k === 0 ? 1 : (-(6 * k + 1) / (6 * k - 1)) * uk)) };
})();

/** Σ sign(k)·cₖ/ζᵏ over the k `pick` keeps, until the terms stop falling or no longer count. */
function asymptoticSum(coefficients: readonly number[], zeta: number, pick: (k: number) => boolean, sign: (k: number) => number): number {
  const state = { sum: 0, previous: Number.POSITIVE_INFINITY };
  for (let k = 0; k < coefficients.length; k += 1) {
    if (!pick(k)) continue;
    const term = (coefficients[k] ?? 0) / zeta ** k;
    if (Math.abs(term) > state.previous) break;
    state.sum += sign(k) * term;
    state.previous = Math.abs(term);
    if (Math.abs(term) < ASYMPTOTIC_NEGLIGIBLE * Math.abs(state.sum)) break;
  }
  return state.sum;
}

/** ζ = (2/3)z^(3/2) as a pair. */
const zetaOf = (z: number): DoubleDouble => ddDivideBy(ddMultiply(ddMultiply(ddOf(z), ddSqrt(z)), ddOf(2)), 3);

/** e^ζ·scale without overflowing before the product does. */
function growing(zeta: DoubleDouble, scale: number): number {
  const correction = scale * (1 + zeta.lo);
  if (zeta.hi < EXP_HALVES_FROM) return Math.exp(zeta.hi) * correction;
  const half = Math.exp(zeta.hi / 2);
  return half * correction * half;
}

/** (before · e^−ζ · after) / divisor; e^−ζ is applied in two halves past EXP_HALVES_FROM so it does not round to a subnormal before the other factors. */
function decaying(zeta: DoubleDouble, before: number, after: number, divisor: number): number {
  const correction = 1 - zeta.lo;
  if (zeta.hi < EXP_HALVES_FROM) return (before * (Math.exp(-zeta.hi) * correction) * after) / divisor;
  const half = Math.exp(-zeta.hi / 2);
  return half * ((before * correction * after) / divisor) * half;
}

const ANY = (): boolean => true;
const ALTERNATING = (k: number): number => (k % 2 === 0 ? 1 : -1);
const PLUS = (): number => 1;

/** Ai, Ai′, Bi, Bi′ for x > SERIES_UP_TO (DLMF 9.7.5–9.7.8). */
function airyPositive(x: number): AiryValues {
  const zeta = zetaOf(x);
  const quarter = x ** 0.25;
  const { u, v } = COEFFICIENTS;
  return {
    ai: decaying(zeta, 1, asymptoticSum(u, zeta.hi, ANY, ALTERNATING), 2 * ROOT_PI * quarter),
    aip: decaying(zeta, -quarter, asymptoticSum(v, zeta.hi, ANY, ALTERNATING), 2 * ROOT_PI),
    bi: growing(zeta, asymptoticSum(u, zeta.hi, ANY, PLUS) / (ROOT_PI * quarter)),
    bip: growing(zeta, (quarter * asymptoticSum(v, zeta.hi, ANY, PLUS)) / ROOT_PI),
  };
}

const EVEN = (k: number): boolean => k % 2 === 0;
const ODD = (k: number): boolean => k % 2 === 1;
// (−1)^⌊k/2⌋: the even sums take k = 2j with (−1)^j, the odd sums k = 2j + 1 with (−1)^j.
const BY_PAIRS = (k: number): number => (Math.floor(k / 2) % 2 === 0 ? 1 : -1);

/** Ai, Ai′, Bi, Bi′ at x = −z for z > SERIES_UP_TO (DLMF 9.7.9–9.7.12). */
function airyNegative(z: number): AiryValues {
  const zeta = zetaOf(z);
  const phase = ddReduceTwoPi(ddAdd(zeta, ddNegate(QUARTER_PI)));
  const [cos, sin] = [ddCos(phase), ddSin(phase)];
  const quarter = z ** 0.25;
  const { u, v } = COEFFICIENTS;
  const [uEven, uOdd] = [asymptoticSum(u, zeta.hi, EVEN, BY_PAIRS), asymptoticSum(u, zeta.hi, ODD, BY_PAIRS)];
  const [vEven, vOdd] = [asymptoticSum(v, zeta.hi, EVEN, BY_PAIRS), asymptoticSum(v, zeta.hi, ODD, BY_PAIRS)];
  return {
    ai: (cos * uEven + sin * uOdd) / (ROOT_PI * quarter),
    aip: (quarter * (sin * vEven - cos * vOdd)) / ROOT_PI,
    bi: (-sin * uEven + cos * uOdd) / (ROOT_PI * quarter),
    bip: (quarter * (cos * vEven + sin * vOdd)) / ROOT_PI,
  };
}

const NOT_A_NUMBER: AiryValues = { ai: Number.NaN, aip: Number.NaN, bi: Number.NaN, bip: Number.NaN };

// Past this x, e^(−ζ) underflows and e^ζ overflows outright, and ζ itself would overflow by x ≈ 1E205.
const DECAYED_FROM = 200;
const DECAYED: AiryValues = { ai: 0, aip: 0, bi: Number.POSITIVE_INFINITY, bip: Number.POSITIVE_INFINITY };
// Below −PHASE_LIMIT the phase ζ ≈ (2/3)|x|^(3/2), carried in a pair, is no longer known to 1E-10.
const PHASE_LIMIT = 1e14;

/** Ai(x), Ai′(x), Bi(x) and Bi′(x); NaN or ±∞ where a value is past a double's range or its phase past a pair's. */
export function airy(x: number): AiryValues {
  if (Number.isNaN(x) || x < -PHASE_LIMIT) return { ...NOT_A_NUMBER };
  if (Math.abs(x) <= SERIES_UP_TO) return airyBySeries(x);
  if (x > DECAYED_FROM) return { ...DECAYED };
  return x > 0 ? airyPositive(x) : airyNegative(-x);
}
