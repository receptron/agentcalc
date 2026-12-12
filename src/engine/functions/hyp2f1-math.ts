/**
 * HYP2F1's numerics: Gauss's hypergeometric ₂F₁(a, b; c; x) for real x < 1 (scipy.special.hyp2f1), and
 * at x = 1 by Gauss's sum. Each of the classical forms that converges at x is worked — the series in x,
 * Euler's and Pfaff's transformations (Abramowitz & Stegun 15.3.3–5) and the transformation to 1 − x
 * (15.3.6, with the ψ-sums of 15.3.10–11 where c − a − b is whole) — and the one whose terms cancel least
 * is taken. A terminating series (a or b a non-positive integer) answers at any x. NaN or ±∞ where there
 * is no finite real value. Pure.
 */

import { gammaRatio, isNonPositiveInteger } from "./gamma-real-math";
import { digammaReal } from "./zeta-math";
import { atNonPositiveC } from "./hyp2f1-pole-c";

// The most terms a series or a terminating polynomial is summed to; past it there is no answer (NaN).
const MAX_TERMS = 100_000;
const EPSILON = 1e-17;
// A series is worked only where its argument is at most this, so it converges in a few hundred terms.
const SERIES_REACH = 0.9;
// The plain series in x or z are also tried out to here, slowly, where a transformation may cancel badly.
const SLOW_SERIES_REACH = 0.999;
// The terminating series is taken in 1 − x past this.
const HALF = 0.5;
const EULER_GAMMA = 0.5772156649015329;

/** A value with the sum of its terms' sizes, whose ratio says how many digits cancelled, and how many terms it summed. */
interface Estimate {
  value: number;
  magnitude: number;
  terms: number;
}

const scaled = (estimate: Estimate, factor: number): Estimate => ({
  ...estimate,
  value: estimate.value * factor,
  magnitude: estimate.magnitude * Math.abs(factor),
});
const added = (left: Estimate, right: Estimate): Estimate => ({
  value: left.value + right.value,
  magnitude: left.magnitude + right.magnitude,
  terms: left.terms + right.terms,
});
const NO_ESTIMATE: Estimate = { value: Number.NaN, magnitude: Number.NaN, terms: 0 };
const ZERO_ESTIMATE: Estimate = { value: 0, magnitude: 0, terms: 0 };

/** The error a form is expected to carry, in last digits: its cancellation, grown by the rounding of each
 *  term summed (a random walk, so as the root of their count); Infinity when the value is not finite. */
function cancellation(estimate: Estimate): number {
  const ratio = (estimate.magnitude / Math.abs(estimate.value)) * Math.sqrt(Math.max(estimate.terms, 1));
  return Number.isFinite(estimate.value) && !Number.isNaN(ratio) ? ratio : Number.POSITIVE_INFINITY;
}

/** The series Σ (a)ₙ(b)ₙ/((c)ₙ n!) zⁿ, summed until its terms stop counting. */
function series(a: number, b: number, c: number, z: number): Estimate {
  const state = { term: 1, sum: 1, magnitude: 1 };
  for (let n = 0; n < MAX_TERMS; n += 1) {
    state.term *= ((a + n) * (b + n) * z) / ((c + n) * (n + 1));
    state.sum += state.term;
    state.magnitude += Math.abs(state.term);
    // The tail past a term is about term/(1 − |z|), so that is what must fall below the sum's last digit.
    if (state.term === 0 || Math.abs(state.term) <= EPSILON * (1 - Math.abs(z)) * Math.abs(state.sum))
      return { value: state.sum, magnitude: state.magnitude, terms: n + 1 };
  }
  return NO_ESTIMATE;
}

/** Whether c is a pole the terminating series with a non-positive integer a reaches before it stops. */
const poleComesFirst = (a: number, c: number): boolean => isNonPositiveInteger(c) && c > a;

/** The −a + 1 terms of the series for a non-positive integer a, at any x. */
function polynomial(a: number, b: number, c: number, x: number): number {
  const state = { term: 1, sum: 1 };
  for (let n = 0; n < -a; n += 1) {
    state.term *= ((a + n) * (b + n) * x) / ((c + n) * (n + 1));
    state.sum += state.term;
  }
  return state.sum;
}

/** (c − b)ₙ/(c)ₙ for n = −a: the factor 15.3.6 leaves a terminating series in 1 − x. */
const shiftedRatio = (a: number, b: number, c: number): number =>
  Array.from({ length: -a }, (_, k) => (c - b + k) / (c + k)).reduce((product, factor) => product * factor, 1);

/** The terminating series when a is a non-positive integer, at any x; NaN when c's pole comes first.
 *  Past x = ½ it is (c − b)ₙ/(c)ₙ · F(a, b; b − c − n + 1; 1 − x) (15.3.6 with 1/Γ(a) = 0), whose
 *  terms do not cancel as x nears 1, unless that series meets a pole of its own. */
function terminating(a: number, b: number, c: number, x: number): number {
  if (-a > MAX_TERMS || poleComesFirst(a, c)) return Number.NaN;
  const reflectedC = b - c + a + 1;
  if (x <= HALF || poleComesFirst(a, reflectedC)) return polynomial(a, b, c, x);
  return shiftedRatio(a, b, c) * polynomial(a, b, reflectedC, 1 - x);
}

/** 15.3.6 for a gap m = c − a − b that is not whole: the two series in w = 1 − z with their Γ factors. */
function towardOne(a: number, b: number, m: number, w: number): Estimate {
  const c = a + b + m;
  const first = scaled(series(a, b, 1 - m, w), gammaRatio([c, m], [b + m, a + m]));
  return added(first, scaled(series(b + m, a + m, m + 1, w), gammaRatio([c, -m], [a, b]) * Math.pow(w, m)));
}

/** 15.3.11's finite sum: Γ(m)Γ(a + b + m)/(Γ(a + m)Γ(b + m)) Σₙ₌₀^(m−1) (a)ₙ(b)ₙ/(n!(1 − m)ₙ) wⁿ. */
function wholeGapFiniteSum(a: number, b: number, m: number, w: number): Estimate {
  const state = { term: 1, sum: 0, magnitude: 0 };
  for (let n = 0; n < m; n += 1) {
    state.sum += state.term;
    state.magnitude += Math.abs(state.term);
    state.term *= ((a + n) * (b + n) * w) / ((n + 1) * (1 - m + n));
  }
  return m === 0 ? ZERO_ESTIMATE : scaled({ value: state.sum, magnitude: state.magnitude, terms: m }, gammaRatio([m, a + b + m], [a + m, b + m]));
}

/** 15.3.10–11's logarithmic sum: Σ (a+m)ₙ(b+m)ₙ/(n!(n+m)!) wⁿ [ln w − ψ(n+1) − ψ(n+m+1) + ψ(a+n+m) + ψ(b+n+m)]. */
function wholeGapLogSum(a: number, b: number, m: number, w: number): Estimate {
  const harmonicM = Array.from({ length: m }, (_, k) => 1 / (k + 1)).reduce((sum, value) => sum + value, 0);
  const state = { term: 1 / gammaRatio([m + 1], []), sum: 0, magnitude: 0, psiN: -EULER_GAMMA, psiNM: -EULER_GAMMA + harmonicM };
  const psi = { a: digammaReal(a + m), b: digammaReal(b + m) };
  for (let n = 0; n < MAX_TERMS; n += 1) {
    const term = state.term * (Math.log(w) - state.psiN - state.psiNM + psi.a + psi.b);
    state.sum += term;
    state.magnitude += Math.abs(term);
    if (n > 0 && Math.abs(term) <= EPSILON * Math.abs(state.sum)) return { value: state.sum, magnitude: state.magnitude, terms: n + 1 };
    state.term *= ((a + m + n) * (b + m + n) * w) / ((n + 1) * (n + m + 1));
    [state.psiN, state.psiNM] = [state.psiN + 1 / (n + 1), state.psiNM + 1 / (n + m + 1)];
    [psi.a, psi.b] = [psi.a + 1 / (a + m + n), psi.b + 1 / (b + m + n)];
  }
  return NO_ESTIMATE;
}

/** ₂F₁(a, b; a + b + m; z) for a whole m ≥ 0 (A&S 15.3.10–11), in w = 1 − z. */
function wholeGap(a: number, b: number, m: number, w: number): Estimate {
  const factor = (m % 2 === 0 ? -1 : 1) * Math.pow(w, m) * gammaRatio([a + b + m], [a, b]);
  return added(wholeGapFiniteSum(a, b, m, w), scaled(wholeGapLogSum(a, b, m, w), factor));
}

/** ₂F₁(a, b; a + b + m; 1 − w) for a gap m: 15.3.6, or 15.3.10–11 for a whole m (a negative one first made
 *  positive by Euler's transformation F = w^m F(b + m, a + m; c; z)). */
function atGap(a: number, b: number, m: number, w: number): Estimate {
  if (!Number.isInteger(m)) return towardOne(a, b, m, w);
  if (Math.abs(m) > MAX_TERMS) return NO_ESTIMATE;
  return m >= 0 ? wholeGap(a, b, m, w) : scaled(wholeGap(b + m, a + m, -m, w), Math.pow(w, m));
}

// A gap this close to a whole number makes 15.3.6's two terms cancel to nothing (Γ(m) and Γ(−m) blow up
// together), so it is reached by interpolating in the gap between nodes GAP_STEP apart about the whole
// number, the middle one by 15.3.10–11 and the others far enough off it to keep their digits.
const NEAR_WHOLE_GAP = 2e-3;
const GAP_STEP = 1e-3;
const GAP_NODES = [-4, -3, -2, -1, 0, 1, 2, 3, 4];

/** Lagrange's weight of node k at `offset`, the nodes k·GAP_STEP. */
const lagrangeWeight = (k: number, offset: number): number =>
  GAP_NODES.filter((j) => j !== k).reduce((weight, j) => (weight * (offset - j * GAP_STEP)) / ((k - j) * GAP_STEP), 1);

/** ₂F₁ at a gap within NEAR_WHOLE_GAP of a whole number, by interpolating across GAP_NODES. */
function nearWholeGap(a: number, b: number, m: number, w: number): Estimate {
  const whole = Math.round(m);
  return GAP_NODES.reduce((sum, k) => added(sum, scaled(atGap(a, b, whole + k * GAP_STEP, w), lagrangeWeight(k, m - whole))), ZERO_ESTIMATE);
}

/** ₂F₁ by the transformation to w = 1 − z. */
function oneMinus(a: number, b: number, c: number, w: number): Estimate {
  const m = c - a - b;
  const nearWhole = !Number.isInteger(m) && Math.abs(m - Math.round(m)) < NEAR_WHOLE_GAP;
  return nearWhole ? nearWholeGap(a, b, m, w) : atGap(a, b, m, w);
}

/** 15.3.7 for x < −1 and b − a not whole: two series in 1/x with their Γ factors and powers of −x. */
function reciprocal(a: number, b: number, c: number, x: number): Estimate {
  const first = scaled(series(a, 1 - c + a, 1 - b + a, 1 / x), gammaRatio([c, b - a], [b, c - a]) * Math.pow(-x, -a));
  return added(first, scaled(series(b, 1 - c + b, 1 - a + b, 1 / x), gammaRatio([c, a - b], [a, c - b]) * Math.pow(-x, -b)));
}

/** Every form that converges at x < 1, each with its factor: the series in x, Euler's, Pfaff's two in
 *  z = x/(x − 1), the transformation to 1 − x or 1 − z, and to 1/x. */
function candidates(a: number, b: number, c: number, x: number): Estimate[] {
  const w = 1 - x;
  const pfaffW = 1 / w;
  const z = -x * pfaffW;
  const forms: (() => Estimate)[] = [];
  if (Math.abs(x) <= SLOW_SERIES_REACH)
    forms.push(
      () => series(a, b, c, x),
      () => scaled(series(c - a, c - b, c, x), Math.pow(w, c - a - b)),
    );
  if (Math.abs(z) <= SLOW_SERIES_REACH)
    forms.push(
      () => scaled(series(a, c - b, c, z), Math.pow(pfaffW, a)),
      () => scaled(series(c - a, b, c, z), Math.pow(pfaffW, b)),
    );
  if (x > 0 && w <= SERIES_REACH) forms.push(() => oneMinus(a, b, c, w));
  if (-1 / x <= SERIES_REACH && x < 0 && !Number.isInteger(b - a)) forms.push(() => reciprocal(a, b, c, x));
  if (x < 0 && pfaffW <= SERIES_REACH)
    forms.push(
      () => scaled(oneMinus(a, c - b, c, pfaffW), Math.pow(pfaffW, a)),
      () => scaled(oneMinus(c - a, b, c, pfaffW), Math.pow(pfaffW, b)),
    );
  return forms.map((form) => form());
}

/** The form whose terms cancelled least. */
const leastCancelled = (estimates: readonly Estimate[]): number =>
  estimates.reduce((best, estimate) => (cancellation(estimate) < cancellation(best) ? estimate : best), NO_ESTIMATE).value;

/** ₂F₁ when Euler's or Pfaff's transformation turns it into a terminating series. */
function terminatingAfterTransformation(a: number, b: number, c: number, x: number): number | null {
  // Stop at whichever of c − a and c − b is a non-positive integer, the one nearer 0 when both are.
  const [kept, stopping] = isNonPositiveInteger(c - a) && !(isNonPositiveInteger(c - b) && c - b > c - a) ? [b, a] : [a, b];
  if (!isNonPositiveInteger(c - stopping)) return null;
  const w = 1 - x;
  if (x >= 0) return Math.pow(w, c - a - b) * terminating(c - stopping, c - kept, c, x);
  return Math.pow(1 / w, kept) * terminating(c - stopping, kept, c, x / (x - 1));
}

/** Gauss's sum at x = 1: Γ(c)Γ(c − a − b)/(Γ(c − a)Γ(c − b)), finite only for c − a − b > 0. */
const atOne = (a: number, b: number, c: number): number => (c - a - b > 0 ? gammaRatio([c, c - a - b], [c - a, c - b]) : Number.POSITIVE_INFINITY);

/** The series stopped at whichever of a and b is a non-positive integer, the one nearer 0 when both are. */
const stoppedSeries = (a: number, b: number, c: number, x: number): number =>
  isNonPositiveInteger(a) && (!isNonPositiveInteger(b) || a >= b) ? terminating(a, b, c, x) : terminating(b, a, c, x);

/** HYP2F1: ₂F₁(a, b; c; x), as scipy.special.hyp2f1 for real x: NaN past x = 1 and at a pole of c. */
export function hypergeometric2F1(a: number, b: number, c: number, x: number): number {
  // The series' first term, before any pole of c is reached: scipy answers 1 here too.
  if (x === 0) return 1;
  if (isNonPositiveInteger(c)) return atNonPositiveC(a, b, c, x, stoppedSeries);
  if (isNonPositiveInteger(a) || isNonPositiveInteger(b)) return stoppedSeries(a, b, c, x);
  if (!(x <= 1)) return Number.NaN;
  if (x === 1) return atOne(a, b, c);
  return terminatingAfterTransformation(a, b, c, x) ?? leastCancelled(candidates(a, b, c, x));
}
