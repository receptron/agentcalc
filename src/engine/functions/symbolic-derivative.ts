/**
 * The derivative of an expression with respect to one parameter, by the textbook rules, built through
 * Algebra's simplifying constructors. Memoised per node, so shared subexpressions are differentiated once.
 * IF is differentiated branch by branch (its condition kept, a missing else branch's FALSE read as 0); ABS becomes SIGN(f)*f'; SIGN and comparisons,
 * piecewise constant, differentiate to 0. Pure.
 */

import { mentionsOf, type Expr } from "./symbolic-expression";
import type { Algebra } from "./symbolic-simplify";

type CallRule = (algebra: Algebra, args: Expr[], derivatives: Expr[]) => Expr;

/** f'·g(f) for a one-argument function whose derivative is g. */
const chain =
  (outer: (algebra: Algebra, f: Expr) => Expr): CallRule =>
  (algebra, [f], [df]) =>
    f === undefined || df === undefined ? algebra.number(0) : algebra.multiply(outer(algebra, f), df);

/** f'·g(f) with f' first, so an outside factor meets f' before g(f): as f'/g(f) is read. */
const chainScaledFirst =
  (outer: (algebra: Algebra, f: Expr) => Expr): CallRule =>
  (algebra, [f], [df]) =>
    f === undefined || df === undefined ? algebra.number(0) : algebra.multiply(df, outer(algebra, f));

/** f'/g(f). */
const chainOver =
  (denominator: (algebra: Algebra, f: Expr) => Expr): CallRule =>
  (algebra, [f], [df]) =>
    f === undefined || df === undefined ? algebra.number(0) : algebra.divide(df, denominator(algebra, f));

const one = (algebra: Algebra): Expr => algebra.number(1);
const squared = (algebra: Algebra, f: Expr): Expr => algebra.power(f, algebra.number(2));
const rootOf = (algebra: Algebra, f: Expr): Expr => algebra.call("SQRT", f);

/** d LN(f)/LN(b) for LOG with a base (10 when left out). */
const logarithmRule: CallRule = (algebra, [f, base], derivatives) => {
  const lnBase = algebra.call("LN", base ?? algebra.number(10));
  const [df, dBase] = derivatives;
  if (f === undefined || df === undefined) return algebra.number(0);
  if (base === undefined || dBase === undefined || isZero(dBase)) return algebra.divide(df, algebra.multiply(f, lnBase));
  const quotient = algebra.divide(algebra.call("LN", f), lnBase);
  const dLnF = algebra.divide(df, f);
  const dLnBase = algebra.divide(dBase, base);
  return algebra.divide(algebra.subtract(dLnF, algebra.multiply(quotient, dLnBase)), lnBase);
};

const CALL_RULES: Readonly<Record<string, CallRule>> = {
  EXP: chain((algebra, f) => algebra.call("EXP", f)),
  LN: chainOver((_algebra, f) => f),
  LOG: logarithmRule,
  LOG10: logarithmRule,
  SQRT: chainOver((algebra, f) => algebra.multiply(algebra.number(2), rootOf(algebra, f))),
  SIN: chain((algebra, f) => algebra.call("COS", f)),
  COS: chain((algebra, f) => algebra.negate(algebra.call("SIN", f))),
  TAN: chainOver((algebra, f) => squared(algebra, algebra.call("COS", f))),
  COT: chain((algebra, f) => algebra.negate(algebra.divide(one(algebra), squared(algebra, algebra.call("SIN", f))))),
  SEC: chain((algebra, f) => algebra.multiply(algebra.call("SEC", f), algebra.call("TAN", f))),
  CSC: chain((algebra, f) => algebra.negate(algebra.multiply(algebra.call("CSC", f), algebra.call("COT", f)))),
  ASIN: chainOver((algebra, f) => rootOf(algebra, algebra.subtract(one(algebra), squared(algebra, f)))),
  ACOS: chain((algebra, f) => algebra.negate(algebra.divide(one(algebra), rootOf(algebra, algebra.subtract(one(algebra), squared(algebra, f)))))),
  ATAN: chainOver((algebra, f) => algebra.add(one(algebra), squared(algebra, f))),
  SINH: chain((algebra, f) => algebra.call("COSH", f)),
  COSH: chain((algebra, f) => algebra.call("SINH", f)),
  // SECH(f)^2, not 1/COSH(f)^2: COSH^2 overflows where the derivative is a finite 0.
  TANH: chainScaledFirst((algebra, f) => squared(algebra, algebra.call("SECH", f))),
  // TANH(f) before f': a repeated slope can overflow before TANH, which is at most 1, reduces it.
  SECH: (algebra, [f], [df]) =>
    f === undefined || df === undefined
      ? algebra.number(0)
      : algebra.negate(algebra.multiply(algebra.multiply(algebra.call("TANH", f), df), algebra.call("SECH", f))),
  ASINH: chainOver((algebra, f) => rootOf(algebra, algebra.add(squared(algebra, f), one(algebra)))),
  ACOSH: chainOver((algebra, f) => rootOf(algebra, algebra.subtract(squared(algebra, f), one(algebra)))),
  ATANH: chainOver((algebra, f) => algebra.subtract(one(algebra), squared(algebra, f))),
  ABS: chain((algebra, f) => algebra.call("SIGN", f)),
  SIGN: (algebra) => algebra.number(0),
  PI: (algebra) => algebra.number(0),
  POWER: (algebra, [base, exponent], [dBase, dExponent]) =>
    base === undefined || exponent === undefined || dBase === undefined || dExponent === undefined
      ? algebra.number(0)
      : powerRule(algebra, base, exponent, dBase, dExponent),
  IF: (algebra, [condition, whenTrue], [, dTrue, dFalse]) =>
    condition === undefined || whenTrue === undefined || dTrue === undefined
      ? algebra.number(0)
      : algebra.call("IF", condition, dTrue, dFalse ?? algebra.number(0)),
};

/** d(f^g): g·f^(g−1)·f' for a constant exponent, f^g·LN(f)·g' for a constant base, both otherwise. */
function powerRule(algebra: Algebra, base: Expr, exponent: Expr, dBase: Expr, dExponent: Expr): Expr {
  const whole = algebra.power(base, exponent);
  if (isZero(dExponent)) return algebra.multiply(algebra.multiply(exponent, algebra.power(base, algebra.subtract(exponent, one(algebra)))), dBase);
  // 0^g is 0 wherever it has a value (g > 0), so its derivative is 0, not 0^g·LN(0)·g'.
  if (isZero(base)) return algebra.number(0);
  const exponentPart = algebra.multiply(algebra.multiply(whole, algebra.call("LN", base)), dExponent);
  if (isZero(dBase)) return exponentPart;
  return algebra.add(exponentPart, algebra.multiply(whole, algebra.divide(algebra.multiply(exponent, dBase), base)));
}

const isZero = (node: Expr): boolean => node.kind === "number" && node.value === 0;

// A parameter spelled SECH would capture the SECH the TANH rule writes, so there the rule keeps 1/COSH(f)^2.
const TANH_THROUGH_COSH: CallRule = chainOver((algebra, f) => squared(algebra, algebra.call("COSH", f)));

/** How TANH's derivative is written: through SECH, finite where COSH's square overflows, or as main wrote it. */
export type TanhSpelling = "sech" | "cosh";

/** The rule for a call named `name`, given the parameter names (upper case) the text must not capture. */
const callRule = (name: string, parameters: ReadonlySet<string>, spelling: TanhSpelling): CallRule | undefined =>
  name === "TANH" && (spelling === "cosh" || parameters.has("SECH")) ? TANH_THROUGH_COSH : CALL_RULES[name];

/** The derivative of `root` with respect to the parameter `name`; `parameters` (upper case) are the names the text
 *  is read with, which a call it writes must not be spelled like. */
export function derivative(algebra: Algebra, root: Expr, name: string, parameters: ReadonlySet<string> = new Set(), spelling: TanhSpelling = "sech"): Expr {
  const memo = new Map<number, Expr>();
  const mentions = mentionsOf(name);
  const differentiate = (node: Expr): Expr => {
    const known = memo.get(node.id);
    if (known) return known;
    const result = mentions(node) ? differentiated(algebra, node, differentiate, parameters, spelling) : algebra.number(0);
    memo.set(node.id, result);
    return result;
  };
  return differentiate(root);
}

/** One rule applied, the children's derivatives taken by `differentiate`. */
function differentiated(algebra: Algebra, node: Expr, differentiate: (node: Expr) => Expr, parameters: ReadonlySet<string>, spelling: TanhSpelling): Expr {
  switch (node.kind) {
    case "variable":
      return algebra.number(1);
    case "negate":
      return algebra.negate(differentiate(node.operand));
    case "arithmetic":
      return arithmeticRule(algebra, node.operator, node.left, node.right, differentiate);
    case "call":
      return (callRule(node.name, parameters, spelling) ?? ((a: Algebra) => a.number(0)))(algebra, node.args, node.args.map(differentiate));
    default:
      return algebra.number(0);
  }
}

function arithmeticRule(algebra: Algebra, operator: string, left: Expr, right: Expr, differentiate: (node: Expr) => Expr): Expr {
  const [dLeft, dRight] = [differentiate(left), differentiate(right)];
  switch (operator) {
    case "+":
      return algebra.add(dLeft, dRight);
    case "-":
      return algebra.subtract(dLeft, dRight);
    case "*":
      return algebra.add(algebra.multiply(dLeft, right), algebra.multiply(left, dRight));
    case "/":
      return quotientRule(algebra, left, right, dLeft, dRight);
    default:
      return powerRule(algebra, left, right, dLeft, dRight);
  }
}

/** f'/g for a constant denominator, (f'g − fg')/g² otherwise. */
function quotientRule(algebra: Algebra, left: Expr, right: Expr, dLeft: Expr, dRight: Expr): Expr {
  if (isZero(dRight)) return algebra.divide(dLeft, right);
  const numerator = algebra.subtract(algebra.multiply(dLeft, right), algebra.multiply(left, dRight));
  return algebra.divide(numerator, algebra.power(right, algebra.number(2)));
}
