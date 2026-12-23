/**
 * The rules DERIV.TEXT's algebra and INTEG.TEXT's exact writer share: a negative number written as a negation, a double
 * negation undone, the ±0, ×0 and ×1 identities, and a sign pulled out of a product. Each writer joins what is left. Pure.
 */

import type { Expr, ExprStore } from "./symbolic-expression";

export const isNumber = (node: Expr, value: number): boolean => node.kind === "number" && node.value === value;

export abstract class SignedWriter {
  constructor(readonly store: ExprStore) {}

  number = (value: number): Expr => (value < 0 ? this.store.negateNode(this.store.number(-value)) : this.store.number(value));

  negate = (operand: Expr): Expr => {
    if (operand.kind === "negate") return operand.operand;
    return isNumber(operand, 0) ? operand : this.store.negateNode(operand);
  };

  multiply = (left: Expr, right: Expr): Expr => {
    if (isNumber(left, 0) || isNumber(right, 0)) return this.store.number(0);
    if (isNumber(left, 1)) return right;
    if (isNumber(right, 1)) return left;
    if (left.kind === "negate") return this.negate(this.multiply(left.operand, right));
    if (right.kind === "negate") return this.negate(this.multiply(left, right.operand));
    return this.joinProduct(left, right);
  };

  /** A product of two factors that are neither 0, 1 nor a negation. */
  protected abstract joinProduct(left: Expr, right: Expr): Expr;

  /** `left + right` when either is 0, else null. */
  protected zeroSum(left: Expr, right: Expr): Expr | null {
    if (isNumber(left, 0)) return right;
    return isNumber(right, 0) ? left : null;
  }

  /** `left - right` when either is 0, else null. */
  protected zeroDifference(left: Expr, right: Expr): Expr | null {
    if (isNumber(right, 0)) return left;
    return isNumber(left, 0) ? this.negate(right) : null;
  }
}
