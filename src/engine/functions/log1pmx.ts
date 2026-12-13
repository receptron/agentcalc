/**
 * ln(1 + x) − x without cancellation near 0. With r = x / (2 + x), 1 + x = (1 + r) / (1 − r), so
 * ln(1 + x) = 2 artanh r = 2 Σ r^(2k+1) / (2k + 1), and since x − 2r = r·x,
 *   ln(1 + x) − x = −r·x + 2r³ Σ_{k≥0} r^(2k) / (2k + 3),
 * whose second part is under a tenth of the first for |r| ≤ 1/3, so little cancels. Away from 0,
 * ln(1 + x) and x are far enough apart to be taken directly.
 */

// The artanh series is used for |r| ≤ 1/3 (x in [−½, 1]); outside, ln(1 + x) − x cancels at most about 3.6×.
const SERIES_RADIUS = 1 / 3;
const SERIES_TOLERANCE = Number.EPSILON / 4;
const MAX_TERMS = 40;

/** Σ_{k≥0} r^(2k) / (2k + 3) for r² ≤ 1/9, summed until a term no longer changes the sum. */
function oddReciprocalSeries(rSquared: number): number {
  const state = { power: 1, sum: 1 / 3 };
  for (let k = 1; k < MAX_TERMS; k += 1) {
    state.power *= rSquared;
    const term = state.power / (2 * k + 3);
    state.sum += term;
    if (term <= state.sum * SERIES_TOLERANCE) break;
  }
  return state.sum;
}

/** ln(1 + x) − x for x > −1, without the cancellation of computing the two apart near 0 (about −x²/2 there). */
export function log1pmx(x: number): number {
  if (x === Number.POSITIVE_INFINITY) return Number.NEGATIVE_INFINITY;
  const r = x / (2 + x);
  if (!(Math.abs(r) <= SERIES_RADIUS)) return Math.log1p(x) - x;
  return -r * x + 2 * r * r * r * oddReciprocalSeries(r * r);
}
