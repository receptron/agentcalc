/**
 * ln[B(q, p + r) / B(q, p)] without differencing two large ln B values: past Stirling's reach each logarithm of a
 * ratio is taken through log1p, so its error is a few ulps of its largest part, not of ln B(q, p), which is of order the
 * shapes. That is an absolute error: an answer near 0 is not held relative to itself. Pure.
 */

import { logBeta, stirlingCorrection, STIRLING_FROM } from "./special-functions";

/** x / (y + z) for positive y and z, formed as a ratio to the larger where y + z passes the largest double. */
export function quotientOverSum(x: number, y: number, z: number): number {
  if (Number.isFinite(y + z)) return x / (y + z);
  const larger = Math.max(y, z);
  return x / larger / (1 + Math.min(y, z) / larger);
}

/** δ(p + r) + δ(q + p) − δ(p) − δ(q + p + r), each δ the Stirling remainder of ln Γ; 0 where its argument overflows. */
const stirlingRemainders = (q: number, p: number, r: number): number =>
  stirlingCorrection(p + r) + stirlingCorrection(q + p) - stirlingCorrection(p) - stirlingCorrection(q + p + r);

/** Stirling's main terms of ln Γ(p + r) + ln Γ(q + p) − ln Γ(p) − ln Γ(q + p + r), regrouped as
 *  (p − ½)·ln(1 + qr/(p(q + p + r))) − r·ln(1 + q/(p + r)) − q·ln(1 + r/(q + p)); the −x and ln √2π terms cancel exactly.
 *  The cross term is (q/p)·(r/(q + p + r)): a quotient over q would overflow beside a tiny q. */
function stirlingMainTerms(q: number, p: number, r: number): number {
  const cross = (q / p) * quotientOverSum(r, q, p + r);
  return (p - 0.5) * Math.log1p(cross) - r * Math.log1p(quotientOverSum(q, p, r)) - q * Math.log1p(quotientOverSum(r, q, p));
}

/** ln[B(q, p + r) / B(q, p)] for positive shapes. Below Stirling's reach in p the plain difference is taken, its
 *  error a few ulps of ln B(q, p); an r below p's last digit rounds away in p + r there, leaving 0. */
export function logBetaShiftRatio(q: number, p: number, r: number): number {
  if (p < STIRLING_FROM) return logBeta(q, p + r) - logBeta(q, p);
  return stirlingMainTerms(q, p, r) + stirlingRemainders(q, p, r);
}
