/**
 * How INTEG.TEXT reads a product into factors: as written (factorsOf), or with each unary minus taken out as one
 * sign (signedFactorsOf), so -SIN(x)*COS(x) reads as −1 times SIN(x)·COS(x). A part free of x is one factor, minus
 * and all: the engine computes it whole, and split or with its sign moved it could underflow or round otherwise. Pure.
 */

import type { Expr } from "./symbolic-expression";
import { numberTreeValue } from "./symbolic-float";
import type { Ratio } from "./symbolic-rational-reader";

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

/**
 * Whether a written 0 is a factor of the node's products (through a unary minus, or a quotient's numerator), so its
 * value is 0 wherever it has one; where another factor is an error, so is the node.
 */
export function hasZeroFactor(node: Expr): boolean {
  if (node.kind === "number") return node.value === 0;
  if (node.kind === "negate") return hasZeroFactor(node.operand);
  if (node.kind !== "arithmetic") return false;
  if (node.operator === "*") return hasZeroFactor(node.left) || hasZeroFactor(node.right);
  return node.operator === "/" && hasZeroFactor(node.left);
}

/** Whether a node is written as a polynomial, with no quotient, call or power but a whole one from 1: overflow aside, it has a value at every x. */
export function isWrittenPolynomial(node: Expr): boolean {
  if (node.kind === "number" || node.kind === "variable") return true;
  if (node.kind === "negate") return isWrittenPolynomial(node.operand);
  if (node.kind !== "arithmetic" || node.operator === "/") return false;
  if (node.operator !== "^") return isWrittenPolynomial(node.left) && isWrittenPolynomial(node.right);
  const exponent = numberTreeValue(node.right);
  return isWrittenPolynomial(node.left) && typeof exponent === "number" && Number.isInteger(exponent) && exponent >= 1;
}

/**
 * Whether a part is 0 wherever it has a value but may be an error somewhere: read as 0, unless written as a polynomial;
 * not read as a ratio, a written 0 among its factors. A ratio can lose a divisor's zeros (0/(1/x) reads as 0 over 1).
 */
export const isZeroWhereDefined = (node: Expr, ratio: Ratio | null): boolean =>
  ratio === null ? hasZeroFactor(node) : ratio.top.length === 0 && !isWrittenPolynomial(node);

/** How many factors a product has as written, through the unary minuses and quotients hasZeroFactor looks through. */
export function writtenProductSize(node: Expr): number {
  if (node.kind === "negate") return writtenProductSize(node.operand);
  if (node.kind !== "arithmetic") return 1;
  if (node.operator === "/") return writtenProductSize(node.left) + 1;
  return node.operator === "*" ? writtenProductSize(node.left) + writtenProductSize(node.right) : 1;
}

export interface ZeroReading {
  mentions: Mentions;
  read: (node: Expr) => Ratio | null;
  algebra: { multiply: (left: Expr, right: Expr) => Expr };
}

/** Whether the factors with x among `factors`, taken together, are 0 wherever they have a value. */
// Past `maxFactors` the product is not rebuilt: the rules decline it as they do any such product.
function isZeroTogether({ mentions, read, algebra }: ZeroReading, node: Expr, factors: Expr[], maxFactors: number): boolean {
  const varying = factors.filter(mentions);
  const whole = varying.length === 0 || varying.length > maxFactors ? null : varying.reduce(algebra.multiply);
  return whole !== null && whole !== node && isZeroWhereDefined(whole, read(whole));
}

/** The part a unary minus, a factor free of x or a divisor free of x wraps; null for any other node. */
function constantWrapped(mentions: Mentions, node: Expr): Expr | null {
  if (node.kind === "negate") return node.operand;
  if (node.kind !== "arithmetic") return null;
  if (node.operator === "/") return mentions(node.right) ? null : node.left;
  if (node.operator !== "*") return null;
  if (!mentions(node.left)) return node.right;
  return mentions(node.right) ? null : node.left;
}

/**
 * Whether a part is 0 wherever it has a value but may be an error: by itself, its factors with x taken together as
 * written or with each unary minus taken out (the rules read a product both ways), or the part a constant wraps (a
 * minus, a factor or a divisor free of x).
 */
export function isZeroPart(reading: ZeroReading, node: Expr, maxFactors: number): boolean {
  const { mentions, read } = reading;
  if (isZeroWhereDefined(node, read(node))) return true;
  const wrapped = constantWrapped(mentions, node);
  if (wrapped !== null) return isZeroPart(reading, wrapped, maxFactors);
  const asWritten = factorsOf(mentions, node);
  return isZeroTogether(reading, node, signedFactorsOf(mentions, node).factors, maxFactors) || isZeroTogether(reading, node, asWritten, maxFactors);
}
