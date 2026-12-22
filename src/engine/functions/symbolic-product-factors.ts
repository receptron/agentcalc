/**
 * How INTEG.TEXT reads a product into factors: as written (factorsOf), or with each unary minus taken out as one
 * sign (signedFactorsOf), so -SIN(x)*COS(x) reads as −1 times SIN(x)·COS(x). A part free of x is one factor, minus
 * and all: the engine computes it whole, and split or with its sign moved it could underflow or round otherwise. Pure.
 */

import type { Expr } from "./symbolic-expression";

type Mentions = (node: Expr) => boolean;

/** The factors of nested products with x, left to right. */
export const factorsOf = (mentions: Mentions, node: Expr): Expr[] =>
  node.kind === "arithmetic" && node.operator === "*" && mentions(node) ? [...factorsOf(mentions, node.left), ...factorsOf(mentions, node.right)] : [node];

const writtenCount = (node: Expr): number => {
  if (node.kind === "negate") return writtenCount(node.operand);
  return node.kind === "arithmetic" && node.operator === "*" ? writtenCount(node.left) + writtenCount(node.right) : 1;
};

/** How many factors these are as written: a part free of x counts each factor of its products, a part with x one. */
export const writtenFactorCount = (mentions: Mentions, factors: readonly Expr[]): number =>
  factors.reduce((count, factor) => count + (mentions(factor) ? 1 : writtenCount(factor)), 0);

export interface SignedFactors {
  factors: Expr[];
  /** Whether any unary minus was taken out. */
  signed: boolean;
  /** Whether an odd number of them was, so the product is the negation of the factors' product. */
  negated: boolean;
}

/** The factors of nested products and negations with x, left to right, each unary minus on them taken out instead of kept. */
export function signedFactorsOf(mentions: Mentions, node: Expr): SignedFactors {
  if (!mentions(node)) return { factors: [node], signed: false, negated: false };
  if (node.kind === "negate") {
    const inner = signedFactorsOf(mentions, node.operand);
    return { factors: inner.factors, signed: true, negated: !inner.negated };
  }
  if (node.kind !== "arithmetic" || node.operator !== "*") return { factors: [node], signed: false, negated: false };
  const left = signedFactorsOf(mentions, node.left);
  const right = signedFactorsOf(mentions, node.right);
  const factors = [...left.factors, ...right.factors];
  return { factors, signed: left.signed || right.signed, negated: left.negated !== right.negated };
}

/**
 * The factors free of x of a product (as factorsOf reads it, or through its unary minuses as signedFactorsOf does),
 * multiplied as the body groups them, the factors with x left out: ((a·x)·b)·c gives (a·b)·c and a·(b·(c·x)) gives
 * a·(b·c). Null where there are none. Multiplied all at once in another grouping they could underflow or overflow.
 */
export function groupedConstants(mentions: Mentions, node: Expr, throughMinus: boolean, multiply: (left: Expr, right: Expr) => Expr): Expr | null {
  if (!mentions(node)) return node;
  if (throughMinus && node.kind === "negate") return groupedConstants(mentions, node.operand, throughMinus, multiply);
  if (node.kind !== "arithmetic" || node.operator !== "*") return null;
  const left = groupedConstants(mentions, node.left, throughMinus, multiply);
  const right = groupedConstants(mentions, node.right, throughMinus, multiply);
  if (left === null || right === null) return left ?? right;
  return multiply(left, right);
}
