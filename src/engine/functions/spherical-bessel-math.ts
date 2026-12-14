/**
 * SPHBESSELJ and SPHBESSELY's numerics: the spherical Bessel functions jₙ(x) and yₙ(x) of a whole order
 * n ≥ 0 (scipy.special.spherical_jn and spherical_yn). yₙ by the recurrence
 * fₙ₊₁ = (2n + 1)/x·fₙ − fₙ₋₁ upward from y₀ = −cos x/x and y₁ (DLMF 10.49.4, 10.51.1), along which yₙ
 * grows. jₙ by its power series x^n/(2n + 1)!!·Σ (−x²/2)ᵏ/(k!(2n + 3)…(2n + 2k + 1)) (DLMF 10.53.1) where
 * x² ≤ 4n + 6 (the terms then cancel by e at most), by the recurrence upward from j₀ and j₁ where n ≤ x,
 * and otherwise by Miller's recurrence downward, scaled by Σ (2k + 1)jₖ² = 1 (DLMF 10.60.3), which holds
 * at every x and so has no zeros to stumble on. jₙ(−x) = (−1)ⁿjₙ(x), yₙ(−x) = (−1)ⁿ⁺¹yₙ(x). Pure.
 */

import { hankelApplies, hankelPair } from "./spherical-bessel-hankel-math";

const MAX_TERMS = 500;
const NEGLIGIBLE = 1e-17;
// Miller's recurrence starts this far above n (and past √(40n) more), where the answer is no longer moved.
const MILLER_MARGIN = 20;
const MILLER_SPREAD = 40;
// A downward value past this is rescaled, so a deep start does not overflow.
const RESCALE_ABOVE = 1e100;
// The power series's prefactor is carried as a mantissa times a power of this.
const SCALE = 2 ** 300;
// A recurrence step whose product passes the largest number though its difference does not is taken at a quarter.
const STEP_SHRINK = 4;

/** x^n/(2n + 1)!! as mantissa · SCALE^power, so a partial product past a double's range does not end it. */
function seriesPrefactor(n: number, x: number): { mantissa: number; power: number } {
  return Array.from({ length: n }, (_, index) => x / (2 * index + 3)).reduce(
    (product, factor) => {
      const mantissa = product.mantissa * factor;
      if (Math.abs(mantissa) > SCALE) return { mantissa: mantissa / SCALE, power: product.power + 1 };
      if (mantissa !== 0 && Math.abs(mantissa) < 1 / SCALE) return { mantissa: mantissa * SCALE, power: product.power - 1 };
      return { mantissa, power: product.power };
    },
    { mantissa: 1, power: 0 },
  );
}

/** value · SCALE^power, overflowing to ±∞ or underflowing to 0 on the way. */
function scaledBy(value: number, power: number): number {
  const step = power > 0 ? SCALE : 1 / SCALE;
  const state = { value, left: Math.abs(power) };
  while (state.left > 0 && state.value !== 0 && Number.isFinite(state.value)) [state.value, state.left] = [state.value * step, state.left - 1];
  return state.value;
}

/** jₙ(x) by its power series, the prefactor x^n/(2n + 1)!! built one factor at a time. */
function seriesJ(n: number, x: number): number {
  const prefactor = seriesPrefactor(n, x);
  const state = { term: 1, sum: 1 };
  for (let k = 1; k <= MAX_TERMS; k += 1) {
    state.term *= (-x * x) / 2 / k / (2 * n + 2 * k + 1);
    state.sum += state.term;
    if (Math.abs(state.term) <= NEGLIGIBLE * Math.abs(state.sum)) break;
  }
  return scaledBy(prefactor.mantissa * state.sum, prefactor.power);
}

/** c·current − previous, at a quarter scale (exact) when c·current alone overflows. */
export function recurrenceStep(c: number, current: number, previous: number): number {
  const direct = c * current - previous;
  if (Number.isFinite(direct)) return direct;
  return ((c / STEP_SHRINK) * current - previous / STEP_SHRINK) * STEP_SHRINK;
}

/** fₙ by the recurrence upward from f₀ and f₁. */
function upward(n: number, x: number, first: number, second: number): number {
  const state = { previous: first, current: second };
  for (let k = 1; k < n && Number.isFinite(state.current); k += 1) {
    const next = recurrenceStep((2 * k + 1) / x, state.current, state.previous);
    state.previous = state.current;
    state.current = next;
  }
  return n === 0 ? first : state.current;
}

const isOrder = (n: number): boolean => Number.isInteger(n) && n >= 0;

const j0 = (x: number): number => Math.sin(x) / x;
const j1 = (x: number): number => Math.sin(x) / (x * x) - Math.cos(x) / x;

/** jₙ(x) for n > x by Miller's recurrence, normalised by Σ (2k + 1)fₖ² and signed by j₀ or j₁. */
function millerJ(n: number, x: number): number {
  const start = n + MILLER_MARGIN + Math.ceil(Math.sqrt(MILLER_SPREAD * n));
  const state = { above: 0, current: 1, atN: 0, first: 0, sum: 0 };
  for (let k = start; k >= 0; k -= 1) {
    if (k === n) state.atN = state.current;
    if (k === 1) state.first = state.current;
    state.sum += (2 * k + 1) * state.current * state.current;
    const below = ((2 * k + 1) / x) * state.current - state.above;
    state.above = state.current;
    state.current = below;
    if (Math.max(Math.abs(state.above), Math.abs(state.current)) > RESCALE_ABOVE) {
      [state.above, state.current, state.atN, state.first] = [state.above, state.current, state.atN, state.first].map((value) => value / RESCALE_ABOVE);
      state.sum /= RESCALE_ABOVE * RESCALE_ABOVE;
    }
  }
  const zeroth = state.above;
  const scale = 1 / Math.sqrt(state.sum);
  const [exact, computed] = Math.abs(j0(x)) >= Math.abs(j1(x)) ? [j0(x), zeroth] : [j1(x), state.first];
  return Math.sign(exact) === Math.sign(computed) ? state.atN * scale : -state.atN * scale;
}

function jPositive(n: number, x: number): number {
  if (x * x <= 4 * n + 6) return seriesJ(n, x);
  if (hankelApplies(n, x)) return hankelPair(n, x).j;
  if (n <= x) return upward(n, x, j0(x), j1(x));
  return millerJ(n, x);
}

/** jₙ(x) for a whole n ≥ 0. */
export function sphericalJ(n: number, x: number): number {
  if (Number.isNaN(x) || !isOrder(n)) return Number.NaN;
  if (x === 0) return n === 0 ? 1 : 0;
  const value = jPositive(n, Math.abs(x));
  return x < 0 && n % 2 === 1 ? -value : value;
}

/** yₙ(x) for a whole n ≥ 0; −∞ at 0 and wherever it overflows. */
export function sphericalY(n: number, x: number): number {
  if (Number.isNaN(x) || !isOrder(n)) return Number.NaN;
  if (x === 0) return Number.NEGATIVE_INFINITY;
  const z = Math.abs(x);
  const y0 = -Math.cos(z) / z;
  const value = hankelApplies(n, z) ? hankelPair(n, z).y : upward(n, z, y0, y0 / z - Math.sin(z) / z);
  const signed = x < 0 && n % 2 === 0 ? -value : value;
  return Number.isFinite(signed) ? signed : Number.NEGATIVE_INFINITY;
}
