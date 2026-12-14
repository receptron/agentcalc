/**
 * Numbers held as a sign and the log of the magnitude, for products and sums whose terms lie past double range
 * while the result does not. Pure.
 */

export interface SignedLog {
  readonly sign: number;
  readonly log: number;
}

export const ZERO_LOG: SignedLog = { sign: 0, log: Number.NEGATIVE_INFINITY };

export const toSignedLog = (value: number): SignedLog => (value === 0 ? ZERO_LOG : { sign: Math.sign(value), log: Math.log(Math.abs(value)) });

/** The number, 0 (never −0) when it is below double range, ±Infinity past it, NaN for NaN. */
export const fromSignedLog = ({ sign, log }: SignedLog): number => {
  const magnitude = sign === 0 ? 0 : Math.exp(log);
  return magnitude === 0 ? 0 : sign * magnitude;
};

export const signedLogTimes = (left: SignedLog, right: SignedLog): SignedLog =>
  left.sign === 0 || right.sign === 0 ? ZERO_LOG : { sign: left.sign * right.sign, log: left.log + right.log };

/** Σ terms, scaled by the largest magnitude so the sum is formed within range. */
export const signedLogSum = (terms: readonly SignedLog[]): SignedLog => {
  const present = terms.filter((term) => term.sign !== 0);
  if (present.length === 0) return ZERO_LOG;
  const largest = Math.max(...present.map((term) => term.log));
  if (!Number.isFinite(largest)) return { sign: Number.NaN, log: largest };
  const scaled = present.reduce((total, term) => total + term.sign * Math.exp(term.log - largest), 0);
  return scaled === 0 ? ZERO_LOG : { sign: Math.sign(scaled), log: largest + Math.log(Math.abs(scaled)) };
};
