/** ln(1 + x) − x without the cancellation of computing the two apart: for x near 0 it is about −x²/2,
 *  and log1p(x) − x would keep only the digits of the difference. */

// Inside this range the series in r = x / (2 + x) converges quickly; outside, the subtraction loses little.
const SERIES_FROM = -0.79149064;
const SERIES_TO = 1;
const EPSILON = 1e-17;
const MAX_TERMS = 200;

/** Σₖ yᵏ / (2k + 3), the series of artanh past its first two terms. */
function oddReciprocalSeries(y: number): number {
  const state = { power: 1, sum: 0 };
  for (let k = 0; k < MAX_TERMS; k += 1) {
    const term = state.power / (2 * k + 3);
    state.sum += term;
    if (term <= EPSILON * state.sum) break;
    state.power *= y;
  }
  return state.sum;
}

/** ln(1 + x) − x for x > −1. With r = x / (2 + x), ln(1 + x) = 2 artanh r, and 2r − x = −r·x. */
export function log1pmx(x: number): number {
  if (x < SERIES_FROM || x > SERIES_TO) return Math.log1p(x) - x;
  const r = x / (2 + x);
  const y = r * r;
  return r * (2 * y * oddReciprocalSeries(y) - x);
}
