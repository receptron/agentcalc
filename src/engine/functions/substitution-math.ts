/**
 * The condition behind INTEG.TEXT's substitution rule: ∫r(x)·f(g(x)) dx = k·F(g(x)) with F′ = f exactly when the
 * polynomial factor r is a constant multiple k of g′ (t = g(x), dt = g′(x) dx). Pure.
 */

import type { Fraction } from "./rational-math";
import { divide, leading, polyDerivative, polyScale, polySubtract, trim, type RationalPolynomial } from "./rational-polynomial-math";

// A g of degree 1 is the core table's linear u, whose rules already divide by the slope.
const LEAST_INNER_LENGTH = 3;

/** Whether g, trimmed, has degree 2 or more: the inner functions this rule takes. */
export const isSubstitutedInner = (g: RationalPolynomial): boolean => trim(g).length >= LEAST_INNER_LENGTH;

/** k with r = k·g′ for a g of degree 2 or more and a nonzero r; else null. */
export function substitutionScale(r: RationalPolynomial, g: RationalPolynomial): Fraction | null {
  const [factor, inner] = [trim(r), trim(g)];
  const slope = polyDerivative(inner);
  if (!isSubstitutedInner(inner) || factor.length !== slope.length) return null;
  const k = divide(leading(factor), leading(slope));
  return polySubtract(factor, polyScale(slope, k)).length === 0 ? k : null;
}
