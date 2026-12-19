/**
 * Building expressions with DERIV.TEXT's small rule set: constant folding, the 0 and 1 identities, a sign
 * pulled out of a product, and like powers collected (x*x is x^2, x^2*x^3 is x^5). The result is correct but
 * not fully simplified. Every rule keeps the value at every point where the unsimplified form has one,
 * except x/x and x-x, which (as in sympy) become 1 and 0. SECH(g) cancels COSH(g), which is never 0. Pure.
 */

import type { Expr, ExprStore } from "./symbolic-expression";

/** Folds a constant only when the answer is a finite number and, for / and ^, an integer, so no digits are lost. */
const folded = (value: number, mustBeInteger: boolean): number | null => (Number.isFinite(value) && (!mustBeInteger || Number.isInteger(value)) ? value : null);

type Operation = Extract<Expr, { kind: "arithmetic" }>;
/** The node when it is an `operator` operation, else null. */
const operation = (node: Expr, operator: string): Operation | null => (node.kind === "arithmetic" && node.operator === operator ? node : null);

const numberOf = (node: Expr): number | null => (node.kind === "number" ? node.value : null);
const isNumber = (node: Expr, value: number): boolean => numberOf(node) === value;

/** A factor as base^exponent with a numeric exponent: x is x^1. */
function asPower(node: Expr): { base: Expr; exponent: number } {
  if (node.kind === "arithmetic" && node.operator === "^" && node.right.kind === "number") return { base: node.left, exponent: node.right.value };
  return { base: node, exponent: 1 };
}

export class Algebra {
  constructor(readonly store: ExprStore) {}

  number = (value: number): Expr => (value < 0 ? this.store.negateNode(this.store.number(-value)) : this.store.number(value));

  negate = (operand: Expr): Expr => {
    if (operand.kind === "negate") return operand.operand;
    if (isNumber(operand, 0)) return operand;
    return this.store.negateNode(operand);
  };

  add = (left: Expr, right: Expr): Expr => {
    if (isNumber(left, 0)) return right;
    if (isNumber(right, 0)) return left;
    if (right.kind === "negate") return this.subtract(left, right.operand);
    const sum = this.foldNumbers(left, right, (a, b) => a + b, false);
    return sum ?? this.store.arithmetic("+", left, right);
  };

  subtract = (left: Expr, right: Expr): Expr => {
    if (isNumber(right, 0)) return left;
    if (isNumber(left, 0)) return this.negate(right);
    if (left === right) return this.store.number(0);
    if (right.kind === "negate") return this.add(left, right.operand);
    const difference = this.foldNumbers(left, right, (a, b) => a - b, false);
    return difference ?? this.store.arithmetic("-", left, right);
  };

  multiply = (left: Expr, right: Expr): Expr => {
    if (isNumber(left, 0) || isNumber(right, 0)) return this.store.number(0);
    if (isNumber(left, 1)) return right;
    if (isNumber(right, 1)) return left;
    if (left.kind === "negate") return this.negate(this.multiply(left.operand, right));
    if (right.kind === "negate") return this.negate(this.multiply(left, right.operand));
    return this.foldNumbers(left, right, (a, b) => a * b, false) ?? this.product(left, right);
  };

  divide = (left: Expr, right: Expr): Expr => {
    if (isNumber(right, 1)) return left;
    if (isNumber(left, 0)) return left;
    if (left === right) return this.store.number(1);
    if (left.kind === "negate") return this.negate(this.divide(left.operand, right));
    if (right.kind === "negate") return this.negate(this.divide(left, right.operand));
    return this.foldNumbers(left, right, (a, b) => a / b, true) ?? this.quotient(left, right);
  };

  power = (base: Expr, exponent: Expr): Expr => {
    if (isNumber(exponent, 0)) return this.store.number(1);
    if (isNumber(exponent, 1)) return base;
    if (isNumber(base, 1)) return base;
    const foldedPower = this.foldNumbers(base, exponent, (a, b) => a ** b, true);
    if (foldedPower) return foldedPower;
    // (b^m)^n is b^(m·n) for a whole n wherever b^m has a value.
    const inner = operation(base, "^");
    if (inner && inner.right.kind === "number" && exponent.kind === "number" && Number.isInteger(exponent.value)) {
      return this.power(inner.left, this.number(inner.right.value * exponent.value));
    }
    return this.store.arithmetic("^", base, exponent);
  };

  call = (name: string, ...args: Expr[]): Expr => this.store.call(name, args);

  /** Both numbers folded into one, or null. */
  private foldNumbers(left: Expr, right: Expr, combine: (a: number, b: number) => number, mustBeInteger: boolean): Expr | null {
    const [a, b] = [numberOf(left), numberOf(right)];
    const value = a === null || b === null ? null : folded(combine(a, b), mustBeInteger);
    return value === null ? null : this.number(value);
  }

  /** A product read left to right, numbers to the front, like powers collected and a reciprocal made a quotient. */
  private product(left: Expr, right: Expr): Expr {
    if (right.kind === "number") return this.multiply(right, left);
    const [rightProduct, rightQuotient, leftQuotient, leftProduct] = [operation(right, "*"), operation(right, "/"), operation(left, "/"), operation(left, "*")];
    if (rightProduct) return this.multiply(this.multiply(left, rightProduct.left), rightProduct.right);
    if (rightQuotient) return this.divide(this.multiply(left, rightQuotient.left), rightQuotient.right);
    if (leftQuotient) return this.divide(this.multiply(leftQuotient.left, right), leftQuotient.right);
    if (leftProduct && this.coshPower(leftProduct.right).base === this.coshPower(right).base)
      return this.multiply(leftProduct.left, this.multiply(leftProduct.right, right));
    const [first, second] = [asPower(left), asPower(right)];
    if (first.base === second.base) return this.power(first.base, this.number(first.exponent + second.exponent));
    return this.cancelled(left, right) ?? this.store.arithmetic("*", left, right);
  }

  /** A factor as a power, SECH(g) read as COSH(g)^-1. */
  private coshPower(node: Expr): { base: Expr; exponent: number } {
    const power = asPower(node);
    return power.base.kind === "call" && power.base.name === "SECH" ? { base: this.store.call("COSH", power.base.args), exponent: -power.exponent } : power;
  }

  /** SECH(g)^a*COSH(g)^b as one power of the larger, or 1, as main's COSH(g)^b/COSH(g)^a cancels; else null. */
  private cancelled(left: Expr, right: Expr): Expr | null {
    const [first, second] = [this.coshPower(left), this.coshPower(right)];
    if (first.base !== second.base || first.base.kind !== "call") return null;
    const exponent = first.exponent + second.exponent;
    if (exponent === 0) return this.store.number(1);
    return exponent > 0 ? this.power(first.base, this.number(exponent)) : this.power(this.store.call("SECH", first.base.args), this.number(-exponent));
  }

  /** A quotient with like powers cancelled into one power. */
  private quotient(left: Expr, right: Expr): Expr {
    const [top, bottom] = [asPower(left), asPower(right)];
    if (top.base === bottom.base) return this.power(top.base, this.number(top.exponent - bottom.exponent));
    const leftQuotient = operation(left, "/");
    if (leftQuotient) return this.divide(leftQuotient.left, this.multiply(leftQuotient.right, right));
    return this.store.arithmetic("/", left, right);
  }
}
