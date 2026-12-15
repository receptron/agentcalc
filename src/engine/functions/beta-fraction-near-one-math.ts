/**
 * The continued fraction of I_x(a, b) where its usual evaluation cancels. Its odd coefficients are
 * −(a + m)(a + b + m) x / ((a + 2m)(a + 2m + 1)), close to −1 when a is large and x near 1, so every
 * 1 + (odd coefficient) in Lentz's recurrence cancels down to about 1 − x, and the digits lost grow with a.
 * Here 1 + odd is formed from 1 − x directly, with nothing to cancel while b stays below 2m + 1, and
 * Lentz's C − 1 and D − 1 are carried as products.
 */

const EPSILON = 1e-16;
const TINY = 1e-300;
const MAX_ITERATIONS = 2000;
// How many times its own size the usual first denominator's terms may be before the cancellation is worth avoiding:
// below it the usual form's loss is within the front's own rounding (measured against exact binomial sums), and its arithmetic is kept.
const CANCELLATION_FROM = 1024;

/** Lentz's guard: a denominator that reaches 0 is moved off it. */
const clamp = (value: number): number => (Math.abs(value) < TINY ? TINY : value);

interface LentzState {
  c: number;
  d: number;
  cMinus1: number;
  dMinus1: number;
  result: number;
}

/** 1 + (the m-th odd coefficient), from the complement: ((a + 2m)(a + 2m + 1) − (a + m)(a + b + m) x) / ((a + 2m)(a + 2m + 1)).
 *  At m = 0 it is the fraction's first denominator, 1 − (a + b) x / (a + 1), with the common factor a taken out. */
export function oddLevelFromComplement(m: number, complement: number, a: number, b: number): number {
  if (m === 0) return ((a + b) * complement + 1 - b) / (a + 1);
  return (a * (2 * m + 1 - b) + m * (3 * m + 2 - b) + (a + m) * (a + b + m) * complement) / ((a + 2 * m) * (a + 2 * m + 1));
}

/** Whether the fraction is taken from 1 − x. Its first denominator D = 1 − (a + b) x / (a + 1) is (a + b) x / (a + 1) minus 1
 *  in the usual form, and ((a + b)(1 − x) + (1 − b)) / (a + 1) from the complement: taken where the usual form's terms are
 *  many times D, so it cancels badly, and the complement's are the smaller. */
export function takesFractionFromComplement(x: number, complement: number, a: number, b: number): boolean {
  const denominator = Math.abs((a + 1) * oddLevelFromComplement(0, complement, a, b));
  const usualTerms = (a + b) * x;
  const complementTerms = (a + b) * complement + Math.abs(1 - b);
  return usualTerms > CANCELLATION_FROM * denominator && complementTerms < usualTerms;
}

/** One step of Lentz's recurrence for coefficient k, given 1 + k: C = 1 + k / C′ and D = 1 / (1 + k D′), with
 *  C − 1 = k / C′ and D − 1 = −k D′ D kept as products so neither 1 + k C′⁻¹ nor 1 + k D′ is formed by subtraction. */
function lentzStep(state: LentzState, k: number, onePlusK: number): number {
  const d = 1 / clamp(onePlusK + k * state.dMinus1);
  const c = clamp(onePlusK - (k * state.cMinus1) / state.c);
  state.dMinus1 = -k * state.d * d;
  state.cMinus1 = k / state.c;
  state.d = d;
  state.c = c;
  state.result *= d * c;
  return d * c;
}

/** The continued fraction 1 / (1 + d₁ / (1 + d₂ / …)) of I_x(a, b) = x^a (1 − x)^b / (a B(a, b)) · it, taken from x and 1 − x. */
export function betaFractionNearOne(x: number, complement: number, a: number, b: number): number {
  const first = (-(a + b) * x) / (a + 1);
  const d = 1 / clamp(oddLevelFromComplement(0, complement, a, b));
  const state: LentzState = { c: 1, d, cMinus1: 0, dMinus1: -first * d, result: d };
  for (let m = 1; m <= MAX_ITERATIONS; m += 1) {
    const even = (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m));
    lentzStep(state, even, 1 + even);
    const odd = (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    if (Math.abs(lentzStep(state, odd, oddLevelFromComplement(m, complement, a, b)) - 1) < EPSILON) return state.result;
  }
  return state.result;
}
