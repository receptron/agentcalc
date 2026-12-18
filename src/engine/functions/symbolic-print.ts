/**
 * An expression written back as formula text, bracketed only where Excel's precedence needs it. Excel's
 * unary minus binds tighter than ^, so a negated power is written -(x^2), and a power's base is bracketed
 * unless it is a single number, name or call. Binary operators read left to right, so a right operand of
 * the same precedence is bracketed. Pure.
 */

import type { Expr } from "./symbolic-expression";

const COMPARISON = 1;
const SUM = 2;
const PRODUCT = 3;
const POWER = 4;
const PREFIX = 5;
const ATOM = 6;

const OPERATOR_PRECEDENCE: Readonly<Record<string, number>> = { "+": SUM, "-": SUM, "*": PRODUCT, "/": PRODUCT, "^": POWER };

function precedenceOf(node: Expr): number {
  switch (node.kind) {
    case "comparison":
      return COMPARISON;
    case "arithmetic":
      return OPERATOR_PRECEDENCE[node.operator] ?? ATOM;
    case "negate":
      return PREFIX;
    default:
      return ATOM;
  }
}

/** The text of `node`, bracketed when its precedence is below `least`. */
function written(node: Expr, least: number, split: boolean): string {
  const text = bare(node, split);
  return precedenceOf(node) < least ? `(${text})` : text;
}

function bare(node: Expr, split: boolean): string {
  switch (node.kind) {
    case "number":
      return String(node.value);
    case "variable":
      return node.name;
    case "constant":
      return node.text;
    case "negate":
      return `-${written(node.operand, PREFIX, split)}`;
    case "comparison":
      return `${written(node.left, SUM, split)}${node.operator}${written(node.right, SUM, split)}`;
    case "arithmetic":
      return binary(node.operator, node.left, node.right, split);
    case "call":
      return `${node.name}(${node.args.map((arg) => written(arg, COMPARISON, split)).join(", ")})`;
  }
}

/** The SECH call `node` squares, if it is SECH(g)^2. */
const sechSquared = (node: Expr): Expr | null =>
  node.kind === "arithmetic" &&
  node.operator === "^" &&
  node.left.kind === "call" &&
  node.left.name === "SECH" &&
  node.right.kind === "number" &&
  node.right.value === 2
    ? node.left
    : null;

function binary(operator: string, left: Expr, right: Expr, split: boolean): string {
  const precedence = OPERATOR_PRECEDENCE[operator] ?? ATOM;
  if (operator === "^") return `${written(left, ATOM, split)}^${written(right, PREFIX, split)}`;
  // Read left to right, a*SECH(g)*SECH(g) and SECH(g)/a*SECH(g) scale before SECH(g)^2 alone would fall below the
  // normal doubles and be flushed.
  const scaledSech = split && operator === "*" ? sechSquared(right) : null;
  if (scaledSech) return `${written(left, PRODUCT, split)}*${bare(scaledSech, split)}*${bare(scaledSech, split)}`;
  const leadingSech = split && (operator === "*" || operator === "/") ? sechSquared(left) : null;
  if (leadingSech)
    return `${operator === "*" ? `${written(right, PRODUCT, split)}*` : ""}${bare(leadingSech, split)}${operator === "/" ? `/${written(right, PRODUCT + 1, split)}` : ""}*${bare(leadingSech, split)}`;
  const spaced = precedence === SUM ? ` ${operator} ` : operator;
  return `${written(left, precedence, split)}${spaced}${written(right, precedence + 1, split)}`;
}

/** The expression as formula text, a scaled SECH(g)^2 written as two factors (see `binary`). */
export const expressionText = (root: Expr): string => written(root, COMPARISON, true);
/** The expression as formula text, each SECH(g)^2 written as a power. */
export const compactExpressionText = (root: Expr): string => written(root, COMPARISON, false);
