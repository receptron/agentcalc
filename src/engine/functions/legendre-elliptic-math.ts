/**
 * LEGENDRE, ELLIPK and ELLIPE's numerics: the Legendre polynomial Pₙ(x) (scipy.special.eval_legendre at
 * a whole n) by its three-term recurrence, and the complete elliptic integrals K(m) and E(m) in the
 * parameter m (scipy.special.ellipk, ellipe) by the arithmetic-geometric mean. Pure.
 */

const MAX_AGM_STEPS = 64;
// Once cₙ is this small beside the mean, the next is below a double's digits (the AGM halves its
// difference's square), so the mean has settled and later squares add nothing.
const AGM_SETTLED = 1e-9;
const HALF = 0.5;
// The recurrence takes n steps, so a larger degree has no answer (NaN) rather than a sheet that never finishes.
const MAX_DEGREE = 1_000_000;

/** Pₙ(x) for a whole n ≥ 0 by (k + 1)Pₖ₊₁ = (2k + 1)x·Pₖ − k·Pₖ₋₁. */
function legendreRecurrence(n: number, x: number): number {
  const state = { previous: 1, current: x };
  for (let k = 1; k < n; k += 1) {
    const next = ((2 * k + 1) * x * state.current - k * state.previous) / (k + 1);
    state.previous = state.current;
    state.current = next;
  }
  return n === 0 ? 1 : state.current;
}

/** LEGENDRE: Pₙ(x) for a whole n, a negative n read as −n − 1 (P₋ₙ₋₁ = Pₙ), as scipy; NaN for a fractional n or a degree past MAX_DEGREE. */
export function legendre(n: number, x: number): number {
  const degree = n < 0 ? -n - 1 : n;
  return Number.isInteger(n) && degree <= MAX_DEGREE ? legendreRecurrence(degree, x) : Number.NaN;
}

/** The arithmetic-geometric mean of 1 and √(1 − m), with Σ 2ⁿ⁻¹cₙ² (c₀² = m) for E. */
function agm(m: number): { mean: number; squares: number } {
  const state = { a: 1, b: Math.sqrt(1 - m), squares: HALF * m, weight: HALF };
  for (let step = 0; step < MAX_AGM_STEPS; step += 1) {
    const c = HALF * (state.a - state.b);
    [state.a, state.b] = [HALF * (state.a + state.b), Math.sqrt(state.a * state.b)];
    state.weight *= 2;
    state.squares += state.weight * c * c;
    if (Math.abs(c) <= AGM_SETTLED * state.a) break;
  }
  return { mean: state.a, squares: state.squares };
}

/** K(m) = ∫₀^(π/2) dθ/√(1 − m·sin²θ), m < 1, as scipy.special.ellipk: +∞ at 1, NaN above. */
export function ellipticK(m: number): number {
  if (m === 1) return Number.POSITIVE_INFINITY;
  if (!(m < 1)) return Number.NaN;
  return Math.PI / (2 * agm(m).mean);
}

/** E(m) = ∫₀^(π/2) √(1 − m·sin²θ) dθ, m ≤ 1, as scipy.special.ellipe: 1 at m = 1, NaN above. */
export function ellipticE(m: number): number {
  if (m === 1) return 1;
  if (!(m < 1)) return Number.NaN;
  const { mean, squares } = agm(m);
  return (Math.PI / (2 * mean)) * (1 - squares);
}
