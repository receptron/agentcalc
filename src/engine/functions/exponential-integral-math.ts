/**
 * EXPINT and EI's numerics: the exponential integrals E₁(x) = ∫ₓ^∞ e^−t/t dt (scipy.special.exp1) and
 * Ei(x) = −PV∫₋ₓ^∞ e^−t/t dt (scipy.special.expi), by their power series near 0, E₁'s continued
 * fraction and Ei's asymptotic series further out. NaN or ±∞ where scipy has no finite answer. Pure.
 */

const EULER_GAMMA = 0.5772156649015329;
const EPSILON = 1e-17;
const TINY = 1e-300;
const MAX_TERMS = 500;
// E₁ by its series up to here, by its continued fraction past it.
const E1_SERIES_UPTO = 1;
// Ei by its series up to here, by its asymptotic series past it (whose smallest term is then e^−x).
const EI_SERIES_UPTO = 40;

/** Σ sign^(k+1)·xᵏ/(k·k!) for k ≥ 1: the series part of E₁ (sign −1) and Ei (sign +1). */
function powerSeries(x: number, sign: number): number {
  const state = { power: 1, sum: 0 };
  for (let k = 1; k <= MAX_TERMS; k += 1) {
    state.power *= (sign * x) / k;
    const term = state.power / k;
    state.sum += term;
    if (Math.abs(term) <= EPSILON * Math.abs(state.sum)) break;
  }
  return sign * state.sum;
}

/** e^x·E₁(x) for x > 1 by Lentz's continued fraction 1/(x + 1 − 1²/(x + 3 − 2²/(x + 5 − …))). */
function scaledE1Fraction(x: number): number {
  const state = { b: x + 1, c: 1 / TINY, d: 1 / (x + 1), result: 1 / (x + 1) };
  for (let i = 1; i <= MAX_TERMS; i += 1) {
    const an = -i * i;
    state.b += 2;
    state.d = 1 / (an * state.d + state.b);
    state.c = state.b + an / state.c;
    const step = state.c * state.d;
    state.result *= step;
    if (Math.abs(step - 1) <= EPSILON) break;
  }
  return state.result;
}

/** E₁(x), as scipy.special.exp1: +∞ at 0, NaN below (complex there). */
export function exponentialIntegralE1(x: number): number {
  if (x === 0) return Number.POSITIVE_INFINITY;
  if (!(x > 0)) return Number.NaN;
  if (x <= E1_SERIES_UPTO) return -EULER_GAMMA - Math.log(x) + powerSeries(x, -1);
  return Math.exp(-x) * scaledE1Fraction(x);
}

/** eˣ/x·Σ k!/xᵏ, stopped at the smallest term, for Ei at a large x. */
function eiAsymptotic(x: number): number {
  const state = { term: 1, sum: 1 };
  for (let k = 1; k <= MAX_TERMS; k += 1) {
    const next = (state.term * k) / x;
    if (next >= state.term || next <= EPSILON * state.sum) break;
    state.term = next;
    state.sum += next;
  }
  return (Math.exp(x) / x) * state.sum;
}

// Ei's positive root nearest in doubles, and Ei there (mpmath at 50 digits); within ROOT_REACH of it the
// series is taken about the root, as γ + ln x and the series cancel there to nothing.
const EI_ROOT = 0.3725074107813666;
const EI_AT_ROOT = -5.1196989365556847e-17;
const ROOT_REACH = 0.1;

/** Ei(x) − Ei(r) = ln(x/r) + Σ (xᵏ − rᵏ)/(k·k!), each xᵏ − rᵏ built from x − r so none cancels. */
function eiAboutRoot(x: number): number {
  const difference = x - EI_ROOT;
  const state = { gap: difference, rootPower: 1, factorial: 1, sum: 0 };
  for (let k = 1; k <= MAX_TERMS; k += 1) {
    state.factorial *= k;
    const term = state.gap / (k * state.factorial);
    state.sum += term;
    if (Math.abs(term) <= EPSILON * Math.abs(state.sum)) break;
    state.rootPower *= EI_ROOT;
    state.gap = x * state.gap + difference * state.rootPower;
  }
  return EI_AT_ROOT + Math.log1p(difference / EI_ROOT) + state.sum;
}

/** Ei(x), as scipy.special.expi: −∞ at 0, −E₁(−x) below it. */
export function exponentialIntegralEi(x: number): number {
  if (x === 0) return Number.NEGATIVE_INFINITY;
  if (x < 0) return -exponentialIntegralE1(-x);
  if (Math.abs(x - EI_ROOT) < ROOT_REACH) return eiAboutRoot(x);
  if (x <= EI_SERIES_UPTO) return EULER_GAMMA + Math.log(x) + powerSeries(x, 1);
  return eiAsymptotic(x);
}
