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
function written(node: Expr, least: number): string {
  const text = bare(node);
  return precedenceOf(node) < least ? `(${text})` : text;
}

function bare(node: Expr): string {
  switch (node.kind) {
    case "number":
      return String(node.value);
    case "variable":
      return node.name;
    case "constant":
      return node.text;
    case "negate":
      return `-${written(node.operand, PREFIX)}`;
    case "comparison":
      return `${written(node.left, SUM)}${node.operator}${written(node.right, SUM)}`;
    case "arithmetic":
      return binary(node.operator, node.left, node.right);
    case "call":
      return `${node.name}(${node.args.map((arg) => written(arg, COMPARISON)).join(", ")})`;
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

/** The factors of a product chain, left to right. */
const factorsOf = (node: Expr): readonly Expr[] =>
  node.kind === "arithmetic" && node.operator === "*" ? [...factorsOf(node.left), ...factorsOf(node.right)] : [node];

/** A product whose SECH squares are written last, one SECH at a time, after the other factors and `divisor`: read left to
 *  right, as 1/COSH(g)^2 divides last, the scale is applied while SECH(g)^2 alone could still fall below the normal
 *  doubles, and multiplying by SECH, at most 1, cannot overflow. */
function sechLast(factors: readonly Expr[], divisor: string): string {
  const sechs = factors.flatMap((factor) => sechSquared(factor) ?? []).flatMap((sech) => [bare(sech), bare(sech)]);
  const others = factors.filter((factor) => sechSquared(factor) === null).map((factor, index) => written(factor, index === 0 ? PRODUCT : PRODUCT + 1));
  const [lead = "", ...rest] = others.length === 0 ? sechs : [others.join("*"), ...sechs];
  return [`${lead}${divisor}`, ...rest].join("*");
}

function binary(operator: string, left: Expr, right: Expr): string {
  const precedence = OPERATOR_PRECEDENCE[operator] ?? ATOM;
  if (operator === "^") return `${written(left, ATOM)}^${written(right, PREFIX)}`;
  if (operator === "*" && factorsOf(left).concat(factorsOf(right)).some(sechSquared)) return sechLast(factorsOf(left).concat(factorsOf(right)), "");
  if (operator === "/" && factorsOf(left).some(sechSquared)) return sechLast(factorsOf(left), `/${written(right, PRODUCT + 1)}`);
  const spaced = precedence === SUM ? ` ${operator} ` : operator;
  return `${written(left, precedence)}${spaced}${written(right, precedence + 1)}`;
}

/** The expression as formula text, each SECH(g)^2 in a product written as two factors, last (see `sechLast`). */
export const expressionText = (root: Expr): string => written(root, COMPARISON);
