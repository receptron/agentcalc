/**
 * Whether a TAYLOR quotient q = a/b keeps its normal coefficients where a coefficient of a or b that reads 0 or below the
 * normal doubles may have lost its value to underflow. The division takes such a coefficient as exact, and a small b₀
 * lifts what it lost into normal coefficients: x·x at 1E−200 keeps 0 for its constant 1E−400, and x·x/x then answers
 * 0, 2, −1E200. Each lost value is bounded by UNDERFLOW_LOSS, and its effect carried through q·b = a to every
 * coefficient:
 *   Δq_k (|b₀| − Δb₀) ≤ Δa_k + Δb₀|q_k| + Σ_{j≥1} ((|b_j| + Δb_j) Δq_{k−j} + Δb_j |q_{k−j}|),
 * worked on logs of magnitudes so no step leaves the doubles. Pure.
 */

import { signedLogSum, signedLogTimes, toSignedLog, ZERO_LOG, type SignedLog } from "./signed-log-math";
import type { Series } from "./taylor-series-math";

const SMALLEST_NORMAL = 2 ** -1022;
// A Cauchy sum of up to TAYLOR's 51 products, each rounded once into the subnormal range, loses under 64 half-steps of its grid.
const UNDERFLOW_LOSS = toSignedLog(2 ** -1069);
// A normal coefficient stands where what the lost values could move it is at most this fraction of itself.
const LIMIT = toSignedLog(2 ** -40);
// The bound is worked in rounded logarithms; this keeps it above what it bounds.
const MARGIN = toSignedLog(1 + 2 ** -20);
// b₀'s own loss must leave at least this much of it for the first-order bound to hold.
const HALF = toSignedLog(1 / 2);

const at = (series: Series, k: number): number => series[k] ?? 0;
const magnitude = (value: number): SignedLog => toSignedLog(Math.abs(value));
const lost = (value: number): SignedLog => (Math.abs(value) < SMALLEST_NORMAL ? UNDERFLOW_LOSS : ZERO_LOG);
const below = (left: SignedLog, right: SignedLog): boolean => left.sign === 0 || (right.sign !== 0 && left.log <= right.log);

/** Δq_k for every k, or null where b₀ itself may be lost to underflow by half of itself or more. */
function quotientSpreads(a: Series, b: Series, q: Series): SignedLog[] | null {
  const [b0, lostB0] = [magnitude(at(b, 0)), lost(at(b, 0))];
  const halfB0 = signedLogTimes(b0, HALF);
  if (!below(lostB0, halfB0)) return null;
  const divisor = signedLogSum([b0, { sign: -lostB0.sign, log: lostB0.log }]);
  return q.reduce<SignedLog[]>((spreads, qk, k) => {
    const later = Array.from({ length: k }, (_, i) => i + 1).flatMap((j) => laterTerms(b, q, spreads, j, k));
    const numerator = signedLogSum([lost(at(a, k)), signedLogTimes(lostB0, magnitude(qk)), ...later]);
    spreads.push(signedLogTimes(signedLogTimes(numerator, MARGIN), { sign: 1, log: -divisor.log }));
    return spreads;
  }, []);
}

/** (|b_j| + Δb_j) Δq_{k−j} and Δb_j |q_{k−j}|. */
function laterTerms(b: Series, q: Series, spreads: readonly SignedLog[], j: number, k: number): SignedLog[] {
  const lostBj = lost(at(b, j));
  const bj = signedLogSum([magnitude(at(b, j)), lostBj]);
  return [signedLogTimes(bj, spreads[k - j] ?? ZERO_LOG), signedLogTimes(lostBj, magnitude(at(q, k - j)))];
}

/** Whether every normal coefficient of q is within LIMIT of itself whatever a and b lost to underflow. A coefficient that
 *  is 0 or below the normal doubles is left as it stands, as a product's is: a true 0 there is common and its spread
 *  cannot tell it from a lost one. */
export function keepsUnderflowedDigits(a: Series, b: Series, q: Series): boolean {
  const spreads = quotientSpreads(a, b, q);
  if (spreads === null) return false;
  return q.every((qk, k) => Math.abs(qk) < SMALLEST_NORMAL || !Number.isFinite(qk) || below(spreads[k] ?? ZERO_LOG, signedLogTimes(LIMIT, magnitude(qk))));
}
