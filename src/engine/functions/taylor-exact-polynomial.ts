/**
 * Whether an expression is a polynomial in the variable written so that its Taylor series at 0 is formed without a
 * rounding: a left-associated sum or difference of terms, each a numeric literal, the variable, the variable to a literal positive
 * whole power, or a literal times one of those (on either side), every power at most once. Unary minus is allowed on a
 * literal, a power and a term, as it rounds nothing. Every coefficient of such a series is then one written literal.
 * Pure.
 */

import type { Expr } from "./symbolic-expression";

/** A literal: a number, or a number under unary minus. */
const isLiteral = (node: Expr): boolean => node.kind === "number" || (node.kind === "negate" && isLiteral(node.operand));

const isVariable = (node: Expr, variable: string): boolean => node.kind === "variable" && node.name.toUpperCase() === variable.toUpperCase();

/** The power of the variable a node is: 1 for the variable, n for variable^n with n a literal positive whole number. */
function powerOf(node: Expr, variable: string): number | null {
  if (isVariable(node, variable)) return 1;
  if (node.kind === "negate") return powerOf(node.operand, variable);
  if (node.kind !== "arithmetic" || node.operator !== "^" || !isVariable(node.left, variable)) return null;
  const exponent = node.right.kind === "number" ? node.right.value : Number.NaN;
  return Number.isSafeInteger(exponent) && exponent > 0 ? exponent : null;
}

/** The power of the variable a term carries: 0 for a literal; null for a node that is no term. */
function termPower(node: Expr, variable: string): number | null {
  if (isLiteral(node)) return 0;
  if (node.kind === "negate") return termPower(node.operand, variable);
  if (node.kind === "arithmetic" && node.operator === "*") {
    if (isLiteral(node.left)) return powerOf(node.right, variable);
    return isLiteral(node.right) ? powerOf(node.left, variable) : null;
  }
  return powerOf(node, variable);
}

/** The powers of a sum's terms, left to right; null where a part is no term. A sum nested as a right operand is
 *  refused, as its terms would be summed before they meet the rest. */
function sumPowers(node: Expr, variable: string): number[] | null {
  if (node.kind === "arithmetic" && (node.operator === "+" || node.operator === "-")) {
    const left = sumPowers(node.left, variable);
    const right = termPower(node.right, variable);
    return left === null || right === null ? null : [...left, right];
  }
  const power = termPower(node, variable);
  return power === null ? null : [power];
}

/** Whether `node` is such a polynomial in `variable`, each power of it written once. */
export function isExactPolynomial(node: Expr, variable: string): boolean {
  const powers = sumPowers(node, variable);
  return powers !== null && new Set(powers).size === powers.length;
}
