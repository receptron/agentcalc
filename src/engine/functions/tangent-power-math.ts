/**
 * ∫fⁿ(u) du for f among TAN, COT, SEC, CSC and TANH and a whole n ≥ 1, by the reduction formulas that follow from
 * tan² = sec² − 1, cot² = csc² − 1, tanh² = 1 − sech² and, for SEC and CSC, by parts on secⁿ⁻²·sec²:
 *   ∫tanⁿ = tanⁿ⁻¹/(n − 1) − ∫tanⁿ⁻²,      ∫cotⁿ = −cotⁿ⁻¹/(n − 1) − ∫cotⁿ⁻²,     ∫tanhⁿ = −tanhⁿ⁻¹/(n − 1) + ∫tanhⁿ⁻²,
 *   ∫secⁿ = secⁿ⁻²·tan/(n − 1) + (n − 2)/(n − 1)·∫secⁿ⁻²,   ∫cscⁿ = −cscⁿ⁻²·cot/(n − 1) + (n − 2)/(n − 1)·∫cscⁿ⁻²,
 * brought down to ∫f⁰ = u or ∫f¹. Exact fractions throughout. Pure.
 */

import type { Fraction } from "./rational-math";
import { divide, fraction, isZero, multiply, ONE } from "./rational-polynomial-math";

export type PoweredTangent = "TAN" | "COT" | "SEC" | "CSC" | "TANH";

/** coefficient·f(u)^power, times the partner call (TAN for SEC, COT for CSC) where the function has one. */
export interface ReducedTerm {
  power: number;
  coefficient: Fraction;
}

export interface TangentPowerIntegral {
  /** The terms each reduction step leaves, highest power first. */
  terms: ReducedTerm[];
  /** The integral the reduction ends on: ∫f⁰ = u (order 0) or ∫f¹ (order 1), times coefficient; none when it is 0. */
  rest: { order: 0 | 1; coefficient: Fraction } | null;
}

/** Each step's sign on fⁿ⁻¹/(n − 1) and on the integral it leaves, and whether that integral carries (n − 2)/(n − 1). */
interface Reduction {
  term: 1 | -1;
  rest: 1 | -1;
  secant: boolean;
}

const REDUCTIONS: Readonly<Record<PoweredTangent, Reduction>> = {
  TAN: { term: 1, rest: -1, secant: false },
  COT: { term: -1, rest: -1, secant: false },
  TANH: { term: -1, rest: 1, secant: false },
  SEC: { term: 1, rest: 1, secant: true },
  CSC: { term: -1, rest: 1, secant: true },
};

/** One step from fⁿ with weight w: the term w·sign/(n − 1)·f^(n−1) (f^(n−2)·partner for SEC and CSC) and the next weight. */
function reducedStep(name: PoweredTangent, n: number, weight: Fraction): { term: ReducedTerm; next: Fraction } {
  const { term, rest, secant } = REDUCTIONS[name];
  const share = divide(weight, fraction(BigInt(n - 1)));
  const next = multiply(fraction(BigInt(rest)), secant ? multiply(share, fraction(BigInt(n - 2))) : weight);
  return { term: { power: secant ? n - 2 : n - 1, coefficient: multiply(share, fraction(BigInt(term))) }, next };
}

/** ∫fⁿ du for a whole n ≥ 1, as reduced terms and the base integral; null for n below 1 or not whole. */
export function tangentPowerIntegral(name: PoweredTangent, n: number): TangentPowerIntegral | null {
  if (!Number.isInteger(n) || n < 1) return null;
  const terms: ReducedTerm[] = [];
  const walk = (power: number, weight: Fraction): TangentPowerIntegral["rest"] => {
    if (isZero(weight)) return null;
    if (power <= 1) return { order: power === 0 ? 0 : 1, coefficient: weight };
    const { term, next } = reducedStep(name, power, weight);
    terms.push(term);
    return walk(power - 2, next);
  };
  const rest = walk(n, ONE);
  return { terms, rest };
}
