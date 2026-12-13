/**
 * ERFINV, ERFCINV, ERFCX and DAWSON's numerics (scipy.special.erfinv, erfcinv, erfcx and dawsn), on the
 * engine's erf and erfc. The inverses solve erf(x) = y and erfc(x) = z by Newton's method, which is
 * monotone from the starts chosen because erf is concave for x > 0 and ln erfc is concave: erfinv near 0
 * on erf itself, and every other case on ln erfc(x) = ln z with x ≥ 0, where 1 − y is exact. ERFCX is
 * e^(x²)·erfc(x), from erfc's continued fraction (A&S 7.1.14) for x ≥ 0.75. Dawson's integral
 * F(x) = e^(−x²)∫₀ˣ e^(t²) dt is e^(−x²)·Σ x^(2n+1)/(n!(2n + 1)) up to |x| = 6, summed in double-double,
 * and its asymptotic series (1/2x)·Σ (2k − 1)!!/(2x²)ᵏ past it (DLMF 7.5.1, 7.12.1). Pure.
 */

import { ddAdd, ddDivideBy, ddMultiply, ddOf, ddProduct, ddValue } from "./double-double-math";
import { erf, erfc, erfcFraction, expMinusSquare, FRACTION_FROM as ERFC_FRACTION_FROM } from "./engineering-math";

const ROOT_PI = Math.sqrt(Math.PI);
const HALF = 0.5;
const MAX_STEPS = 200;
const SETTLED = 1e-16;
const DAWSON_SERIES_UPTO = 6;
const MAX_TERMS = 400;
const NEGLIGIBLE = 2 ** -110;
const ASYMPTOTIC_NEGLIGIBLE = 1e-18;
// Below 1, rounding x² moves e^(x²) by under half a unit.
const EXACT_SQUARE_FROM = 1;

/** e^(x²), with x² carried exactly where its rounding would cost digits. */
const expSquare = (x: number): number => (Math.abs(x) < EXACT_SQUARE_FROM ? Math.exp(x * x) : 1 / expMinusSquare(Math.abs(x)));

/** e^(x²)·erfc(x); +∞ where it overflows (x below about −26.6). */
export function erfcx(x: number): number {
  if (Number.isNaN(x)) return x;
  if (x >= ERFC_FRACTION_FROM) return 1 / (ROOT_PI * erfcFraction(x));
  if (x >= 0) return Math.exp(x * x) * erfc(x);
  return 2 * expSquare(x) - erfcx(-x);
}

/** ln erfc(x) for x ≥ 0, finite past where erfc underflows. */
const logErfc = (x: number): number => Math.log(erfcx(x)) - x * x;

/** Newton's iteration x ← x − g(x)/g′(x) from `start` until a step no longer moves x. */
function newton(start: number, step: (x: number) => number): number {
  const state = { x: start };
  for (let iteration = 0; iteration < MAX_STEPS; iteration += 1) {
    const next = state.x - step(state.x);
    const settled = Math.abs(next - state.x) <= SETTLED * Math.abs(next);
    state.x = next;
    if (settled || !Number.isFinite(next)) break;
  }
  return state.x;
}

/** The x ≥ 0 with erfc(x) = z, 0 < z ≤ 1/2: on ln erfc from √(−ln z), which erfc(x) ≤ e^(−x²) puts above the root. */
const erfcinvTail = (z: number): number => newton(Math.sqrt(-Math.log(z)), (x) => (logErfc(x) - Math.log(z)) / (-2 / (ROOT_PI * erfcx(x))));

/** The x with erf(x) = y, |y| ≤ 1/2: on erf from y·√π/2, which erf(x) ≤ 2x/√π puts below the root. */
const erfinvCentral = (y: number): number => (y === 0 ? y : newton((y * ROOT_PI) / 2, (x) => (erf(x) - y) / ((2 / ROOT_PI) * Math.exp(-x * x))));

/** The x with erf(x) = y for −1 < y < 1; ±∞ at ±1, NaN outside. */
export function erfinv(y: number): number {
  if (!(Math.abs(y) <= 1)) return Number.NaN;
  if (Math.abs(y) === 1) return y * Number.POSITIVE_INFINITY;
  if (Math.abs(y) <= HALF) return erfinvCentral(y);
  return Math.sign(y) * erfcinvTail(1 - Math.abs(y));
}

/** The x with erfc(x) = z for 0 < z < 2; +∞ at 0, −∞ at 2, NaN outside. */
export function erfcinv(z: number): number {
  if (!(z >= 0 && z <= 2)) return Number.NaN;
  if (z === 0) return Number.POSITIVE_INFINITY;
  if (z === 2) return Number.NEGATIVE_INFINITY;
  if (z > 1) return -erfcinv(2 - z);
  return z <= HALF ? erfcinvTail(z) : erfinvCentral(1 - z);
}

/** e^(−x²)·Σ x^(2n+1)/(n!(2n + 1)) for 0 ≤ x ≤ DAWSON_SERIES_UPTO. */
function dawsonSeries(x: number): number {
  const square = ddProduct(x, x);
  const state = { power: ddOf(x), sum: ddOf(x) };
  for (let n = 1; n <= MAX_TERMS; n += 1) {
    state.power = ddDivideBy(ddMultiply(state.power, square), n);
    const term = ddDivideBy(state.power, 2 * n + 1);
    state.sum = ddAdd(state.sum, term);
    if (Math.abs(term.hi) < NEGLIGIBLE * Math.abs(state.sum.hi)) break;
  }
  return x < EXACT_SQUARE_FROM ? Math.exp(-x * x) * ddValue(state.sum) : expMinusSquare(x) * ddValue(state.sum);
}

/** (1/2x)·Σ (2k − 1)!!/(2x²)ᵏ while the terms fall. */
function dawsonAsymptotic(x: number): number {
  const state = { term: 1, sum: 1 };
  for (let k = 1; k <= MAX_TERMS; k += 1) {
    const next = (state.term * (2 * k - 1)) / (2 * x * x);
    if (next >= state.term || next < ASYMPTOTIC_NEGLIGIBLE) break;
    state.term = next;
    state.sum += next;
  }
  return state.sum / (2 * x);
}

/** Dawson's integral F(x), odd. */
export function dawson(x: number): number {
  if (Number.isNaN(x)) return x;
  const magnitude = Math.abs(x);
  const value = magnitude <= DAWSON_SERIES_UPTO ? dawsonSeries(magnitude) : dawsonAsymptotic(magnitude);
  return x < 0 ? -value : value;
}
