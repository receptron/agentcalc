/**
 * Expression constructors that never fold two numbers or merge powers, so every number written is one the caller chose
 * and no floating-point step changes it. Only exact identities are taken: ±0, ×0, ×1, ÷1, ^1 and a double negation. Pure.
 */

import { testsAsZero } from "../subnormalFlush";
import { takesMultiplyLoop } from "../subnormalPower";
import type { Expr } from "./symbolic-expression";
import { SignedWriter, isNumber } from "./symbolic-signed-writer";

const FLUSHED_OPERATORS: ReadonlySet<string> = new Set(["*", "/"]);

// The engine flushes a power only when it takes it as a loop of multiplies (subnormalPower.ts).
const isLoopPower = (node: Expr): boolean =>
  node.kind === "arithmetic" && node.operator === "^" && node.right.kind === "number" && takesMultiplyLoop(node.right.value);

/** Whether the engine's unary minus negates `node` at every value: it leaves one testing as zero unchanged (unaryMinus.ts). */
export function negatesExactly(node: Expr): boolean {
  if (node.kind === "number") return node.value === 0 || !testsAsZero(node.value);
  // Products, quotients and loop powers hold no subnormal (subnormalFlush.ts), nor does the negation of such a node.
  if (node.kind === "negate") return negatesExactly(node.operand);
  return isLoopPower(node) || (node.kind === "arithmetic" && FLUSHED_OPERATORS.has(node.operator));
}

// A body's minus on a value the engine's minus can leave unchanged must stay where the body writes it.
const keepsMinus = (factor: Expr): boolean => factor.kind === "negate" && !negatesExactly(factor.operand);

export class ExactWriter extends SignedWriter {
  add = (left: Expr, right: Expr): Expr =>
    this.zeroSum(left, right) ?? (right.kind === "negate" ? this.store.arithmetic("-", left, right.operand) : this.store.arithmetic("+", left, right));

  subtract = (left: Expr, right: Expr): Expr =>
    this.zeroDifference(left, right) ?? (right.kind === "negate" ? this.store.arithmetic("+", left, right.operand) : this.store.arithmetic("-", left, right));

  divide = (left: Expr, right: Expr): Expr => {
    if (isNumber(right, 1)) return left;
    if (left.kind === "negate") return this.negate(this.divide(left.operand, right));
    if (right.kind === "negate") return this.negate(this.divide(left, right.operand));
    return this.store.arithmetic("/", left, right);
  };

  /** `factor` times `expr` on the given side, `factor` from the body: a minus the rule wrote on `expr` still moves out. */
  multiplyFactor = (factor: Expr, expr: Expr, side: "left" | "right"): Expr => {
    if (!keepsMinus(factor)) return side === "left" ? this.multiply(factor, expr) : this.multiply(expr, factor);
    if (isNumber(expr, 0)) return expr;
    if (isNumber(expr, 1)) return factor;
    if (expr.kind === "negate" && !isNumber(expr.operand, 1)) return this.negate(this.multiplyFactor(factor, expr.operand, side));
    return side === "left" ? this.store.arithmetic("*", factor, expr) : this.store.arithmetic("*", expr, factor);
  };

  /** `expr` over `divisor`, `divisor` from the body: a minus the rule wrote on `expr` still moves out. */
  divideByFactor = (expr: Expr, divisor: Expr): Expr => {
    if (!keepsMinus(divisor)) return this.divide(expr, divisor);
    if (expr.kind === "negate") return this.negate(this.divideByFactor(expr.operand, divisor));
    return this.store.arithmetic("/", expr, divisor);
  };

  power = (base: Expr, exponent: Expr): Expr => (isNumber(exponent, 1) ? base : this.store.arithmetic("^", base, exponent));

  call = (name: string, ...args: Expr[]): Expr => this.store.call(name, args);

  protected joinProduct(left: Expr, right: Expr): Expr {
    return this.store.arithmetic("*", left, right);
  }
}

/** Σ terms split in halves, so a sum of many terms stays shallow: its depth grows with the logarithm of the count. */
export function balancedSum(algebra: ExactWriter, terms: readonly Expr[]): Expr {
  const [only] = terms;
  if (terms.length <= 1) return only ?? algebra.number(0);
  const middle = Math.ceil(terms.length / 2);
  return algebra.add(balancedSum(algebra, terms.slice(0, middle)), balancedSum(algebra, terms.slice(middle)));
}

/** The balanced sum of the terms when every one was written and there is at least one; else null. */
export function sumOfAll(algebra: ExactWriter, terms: readonly (Expr | null)[]): Expr | null {
  const known = terms.filter((term): term is Expr => term !== null);
  return known.length === terms.length && known.length > 0 ? balancedSum(algebra, known) : null;
}
