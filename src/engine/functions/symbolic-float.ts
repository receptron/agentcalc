/**
 * A node written from numbers alone, evaluated in floating point step by step as the engine evaluates it, and whether
 * an exact reading of it agrees with that value. INTEG.TEXT reads constants exactly (0.1 + 0.2 as 3/10); where the
 * engine's own steps cancel or round to a different number ((0.1 + 0.2 − 0.3)·2⁵⁴ is 1, not 0), the exact reading
 * would integrate a different body. Each step is the engine's own: POWER's rules for ^, and a subnormal product or
 * quotient flushed to 0 while a sum or difference keeps one. Pure.
 */

import { power } from "../math-ops";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { flushedSubnormal } from "../subnormalFlush";
import { unaryMinus } from "../unaryMinus";
import type { Fraction } from "./rational-math";
import type { Expr } from "./symbolic-expression";

// An exact value and the engine's double agree when they differ by at most this, relative: a chain of steps that each
// round by half an ulp stays far inside it, while a cancellation that changes the leading digits does not.
const AGREEMENT = 1e-13;

/** The value of a node written from numbers alone where one of its steps is an error. */
export const STEP_ERROR = "error";

/** A node's value as the engine computes it: its number, STEP_ERROR, or null where it is not written from numbers alone. */
export type NumberTreeValue = number | typeof STEP_ERROR | null;

type Step = (a: number, b: number) => number | typeof STEP_ERROR;

const finiteStep = (value: number): number | typeof STEP_ERROR => (Number.isFinite(value) ? value : STEP_ERROR);

const ARITHMETIC_STEPS: Readonly<Record<string, Step>> = {
  "+": (a, b) => finiteStep(a + b),
  "-": (a, b) => finiteStep(a - b),
  "*": (a, b) => finiteStep(flushedSubnormal(a * b)),
  "/": (a, b) => finiteStep(flushedSubnormal(a / b)),
};

const powerStep: Step = (base, exponent) => {
  const value = power(base, exponent);
  return isSpreadsheetErrorValue(value) ? STEP_ERROR : finiteStep(value);
};

/** The base and exponent of a ^ node or a POWER call with two arguments, else null. */
export function powerParts(node: Expr): [Expr, Expr] | null {
  if (node.kind === "arithmetic" && node.operator === "^") return [node.left, node.right];
  const [base, exponent] = node.kind === "call" && node.name.toUpperCase() === "POWER" && node.args.length === 2 ? node.args : [];
  return base === undefined || exponent === undefined ? null : [base, exponent];
}

function joined(left: NumberTreeValue, right: NumberTreeValue, step: Step): NumberTreeValue {
  if (left === null || right === null) return null;
  return left === STEP_ERROR || right === STEP_ERROR ? STEP_ERROR : step(left, right);
}

// Nodes are interned and never change, so each node's value is worked out once however often the rules ask for it.
function cachedPerNode(compute: (node: Expr) => NumberTreeValue): (node: Expr) => NumberTreeValue {
  const cache = new WeakMap<Expr, NumberTreeValue>();
  return (node) => {
    if (cache.has(node)) return cache.get(node) ?? null;
    const value = compute(node);
    cache.set(node, value);
    return value;
  };
}
/** A node written from numbers alone, evaluated step by step as the engine does; null for any other node. */
function numberTreeValueOnce(node: Expr): NumberTreeValue {
  if (node.kind === "number") return finiteStep(node.value);
  if (node.kind === "negate") {
    const operand = numberTreeValue(node.operand);
    return typeof operand === "number" ? unaryMinus(operand) : operand;
  }
  const parts = powerParts(node);
  if (parts !== null) return joined(numberTreeValue(parts[0]), numberTreeValue(parts[1]), powerStep);
  if (node.kind !== "arithmetic") return null;
  const step = ARITHMETIC_STEPS[node.operator];
  return step === undefined ? null : joined(numberTreeValue(node.left), numberTreeValue(node.right), step);
}

/** The operand of V^1, 1·V or V·1; null for any other node. */
function unitOperand(node: Expr): Expr | null {
  const parts = powerParts(node);
  if (parts !== null) return numberTreeValue(parts[1]) === 1 ? parts[0] : null;
  if (node.kind !== "arithmetic" || node.operator !== "*") return null;
  if (numberTreeValue(node.left) === 1) return node.right;
  return numberTreeValue(node.right) === 1 ? node.left : null;
}

/**
 * A parameter written through first powers and unit products (x, x^1, 1·x, (x·1)^1) as x. The engine flushes a
 * subnormal result of x^1 or c·x, but leaves x alone as it is; such an argument is outside the identities, as
 * absorption at a large x is. Any other part is kept as written.
 */
function asParameter(node: Expr): Expr {
  const inner = unitOperand(node);
  const parameter = inner === null ? null : asParameter(inner);
  return parameter !== null && parameter.kind === "variable" ? parameter : node;
}

/** A node as c·V for c from numbers alone (a parameter alone as 1·x): the engine rounds and flushes c·V and −c·V alike. */
function scaledOperand(node: Expr): { scale: number; operand: Expr } | null {
  const isProduct = node.kind === "arithmetic" && node.operator === "*";
  const [left, right] = isProduct ? [numberTreeValue(node.left), numberTreeValue(node.right)] : [null, null];
  if (isProduct && typeof left === "number" && right === null) return { scale: left, operand: asParameter(node.right) };
  if (isProduct && typeof right === "number" && left === null) return { scale: right, operand: asParameter(node.left) };
  const parameter = asParameter(node);
  return parameter.kind === "variable" ? { scale: 1, operand: parameter } : null;
}

/** The parameter a node is written as alone (asParameter); null for any other node. */
function parameterOf(node: Expr): Expr | null {
  const scaled = scaledOperand(node);
  return scaled !== null && scaled.scale === 1 && scaled.operand.kind === "variable" ? scaled.operand : null;
}

// The engine's unary minus leaves a tiny positive value positive, so a + (−a) is 0 only for a parameter (see asParameter).
const isNegatedParameter = (a: Expr, b: Expr): boolean => b.kind === "negate" && parameterOf(a) !== null && parameterOf(a) === parameterOf(b.operand);

const isQuotient = (node: Expr): node is Arithmetic => node.kind === "arithmetic" && node.operator === "/";

/**
 * Whether a ± b is 0 wherever the engine has a value for it at a zero or normal x: a − a, x + (−x), c·V ∓ ±c·V of one V, or such numerators
 * over one divisor, as the engine divides a value and its negation to a result and its negation.
 */
function cancelsByIdentity(left: Expr, right: Expr, operator: string): boolean {
  if (operator === "-" && left === right) return true;
  if (operator === "+" && (isNegatedParameter(left, right) || isNegatedParameter(right, left))) return true;
  if (isQuotient(left) && isQuotient(right) && left.right === right.right) return cancelsByIdentity(left.left, right.left, operator);
  const [a, b] = [scaledOperand(left), scaledOperand(right)];
  if (a === null || b === null || a.operand !== b.operand) return false;
  return operator === "-" ? a.scale === b.scale : operator === "+" && a.scale === -b.scale;
}

type Arithmetic = Expr & { kind: "arithmetic" };

/** a·b or a/b with a factor or numerator 0, and a/a: the value the engine has for it wherever it has one, else null. */
function valueByIdentity(node: Arithmetic, left: NumberTreeValue, right: NumberTreeValue): number | null {
  const { operator } = node;
  if (operator === "*" && (left === 0 || right === 0)) return 0;
  if (operator === "/" && left === 0) return 0;
  if (operator === "/" && node.left === node.right) return 1;
  return (operator === "+" || operator === "-") && cancelsByIdentity(node.left, node.right, operator) ? 0 : null;
}

/** base^exponent of constants step by step, and V^0, which the engine has as 1 wherever it has a value. */
function powerValue(base: Expr, exponent: Expr): NumberTreeValue {
  const raised = constantValue(exponent);
  const value = joined(constantValue(base), raised, powerStep);
  return value === null && raised === 0 ? 1 : value;
}

/**
 * The engine's value for a node that is one constant wherever it has a value: written from numbers alone, or shown
 * constant by an identity each engine step keeps at every x (a − a, c·V − c·V, 0·f, a/a, f⁰), its constant parts
 * evaluated step by step. Null where no such identity holds, though the node may still read as a constant on paper.
 */
function constantValueOnce(node: Expr): NumberTreeValue {
  const own = numberTreeValue(node);
  if (own !== null) return own;
  if (node.kind === "negate") {
    const operand = constantValue(node.operand);
    return typeof operand === "number" ? unaryMinus(operand) : operand;
  }
  const parts = powerParts(node);
  if (parts !== null) return powerValue(parts[0], parts[1]);
  if (node.kind !== "arithmetic") return null;
  const [left, right] = [constantValue(node.left), constantValue(node.right)];
  const step = ARITHMETIC_STEPS[node.operator];
  const both = step === undefined ? null : joined(left, right, step);
  return both ?? valueByIdentity(node, left, right);
}

/** The engine's number for a node constant wherever it has a value (constantValue); null for any other, or an error. */
export function floatOf(node: Expr): number | null {
  const value = constantValue(node);
  return typeof value === "number" ? value : null;
}

/** Whether an exponent that is exactly whole is that whole number as the engine computes it too, as a power that is not
 *  whole can have no value at a negative base; one whose engine value is unknown, as where x cancels unproven, is not trusted. */
export const keepsWhole = (exact: Fraction, engine: number | null): boolean => exact.denominator !== 1n || engine === Number(exact.numerator);

/** The exact exponent where keepsWhole holds for it, else null. */
export const keptWhole = (exact: Fraction | null, engine: number | null): Fraction | null => (exact !== null && keepsWhole(exact, engine) ? exact : null);

/** Whether the exact value q and the engine's value agree: both 0, or within AGREEMENT of each other, relative. */
export function agreesWithEngine(q: Fraction, value: number): boolean {
  const exact = Number(q.numerator) / Number(q.denominator);
  if (exact === 0 || value === 0) return exact === value;
  return Number.isFinite(value) && Math.abs(value - exact) <= AGREEMENT * Math.abs(exact);
}

/** A node written from numbers alone, evaluated step by step as the engine does; null for any other node. */
export const numberTreeValue = cachedPerNode(numberTreeValueOnce);

/** The engine's value for a node that is one constant wherever it has a value (constantValueOnce), else null. */
export const constantValue = cachedPerNode(constantValueOnce);
