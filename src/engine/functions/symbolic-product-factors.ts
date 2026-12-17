/**
 * How INTEG.TEXT reads a product into factors: as written (factorsOf), or with each unary minus taken out as one
 * sign (signedFactorsOf), so -SIN(x)*COS(x) reads as −1 times SIN(x)·COS(x). Pure.
 */

import type { Expr } from "./symbolic-expression";

/** The factors of nested products, left to right. */
export const factorsOf = (node: Expr): Expr[] =>
  node.kind === "arithmetic" && node.operator === "*" ? [...factorsOf(node.left), ...factorsOf(node.right)] : [node];

export interface SignedFactors {
  factors: Expr[];
  /** Whether any unary minus was taken out. */
  signed: boolean;
  /** Whether an odd number of them was, so the product is the negation of the factors' product. */
  negated: boolean;
}

/** The factors of nested products and negations, left to right, each unary minus taken out instead of kept. */
export function signedFactorsOf(node: Expr): SignedFactors {
  if (node.kind === "negate") {
    const inner = signedFactorsOf(node.operand);
    return { factors: inner.factors, signed: true, negated: !inner.negated };
  }
  if (node.kind !== "arithmetic" || node.operator !== "*") return { factors: [node], signed: false, negated: false };
  const left = signedFactorsOf(node.left);
  const right = signedFactorsOf(node.right);
  const factors = [...left.factors, ...right.factors];
  return { factors, signed: left.signed || right.signed, negated: left.negated !== right.negated };
}
