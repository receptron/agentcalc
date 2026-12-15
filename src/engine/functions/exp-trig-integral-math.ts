/**
 * ∫EXP(u)·SIN(v) and ∫EXP(u)·COS(v) for linear u = a·x + b and v = c·x + d, by parts twice:
 * ∫e^u·sin v = e^u·(a·sin v − c·cos v)/(a² + c²) and ∫e^u·cos v = e^u·(c·sin v + a·cos v)/(a² + c²).
 * Every coefficient is an exact fraction. Pure.
 */

import type { Fraction } from "./rational-math";
import { add, divide, isZero, multiply, negate } from "./rational-polynomial-math";

export type TrigName = "SIN" | "COS";

export interface ExpTrigCoefficients {
  /** a² + c², the denominator of both coefficients. */
  norm: Fraction;
  /** The factor of EXP(u)·SIN(v). */
  sine: Fraction;
  /** The factor of EXP(u)·COS(v). */
  cosine: Fraction;
}

/** The SIN and COS factors of ∫EXP(u)·trig(v) for slopes a of u and c of v; null when both are 0. */
export function expTrigCoefficients(a: Fraction, c: Fraction, trig: TrigName): ExpTrigCoefficients | null {
  const norm = add(multiply(a, a), multiply(c, c));
  if (isZero(norm)) return null;
  const along = divide(a, norm);
  const across = divide(c, norm);
  return trig === "SIN" ? { norm, sine: along, cosine: negate(across) } : { norm, sine: across, cosine: along };
}
