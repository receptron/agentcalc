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

/** A factor free of x applied to the integral, on the side the body writes it. */
export interface ConstantStep {
  constant: Expr;
  side: "left" | "right";
}

/**
 * The factors free of x of a product with x on both sides, in the order to apply them to the integral of the rest,
 * innermost first: each where the body applies it to its side, and the right side's before the left's, so
 * (a·x)·(b·(c·E)) gives c, b, then a. The signed reading looks through unary minuses as signedFactorsOf does.
 */
export function constantSteps(mentions: Mentions, node: Expr, throughMinus: boolean): ConstantStep[] {
  if (throughMinus && node.kind === "negate") return constantSteps(mentions, node.operand, throughMinus);
  if (node.kind !== "arithmetic" || node.operator !== "*" || !mentions(node)) return [];
  if (!mentions(node.left)) return [...constantSteps(mentions, node.right, throughMinus), { constant: node.left, side: "left" }];
  if (!mentions(node.right)) return [...constantSteps(mentions, node.left, throughMinus), { constant: node.right, side: "right" }];
  return [...constantSteps(mentions, node.right, throughMinus), ...constantSteps(mentions, node.left, throughMinus)];
}

/** `integral` with each step's factor applied in turn on its side. */
export const appliedConstants = (steps: readonly ConstantStep[], integral: Expr, multiply: (left: Expr, right: Expr) => Expr): Expr =>
  steps.reduce((inner, { constant, side }) => (side === "left" ? multiply(constant, inner) : multiply(inner, constant)), integral);
