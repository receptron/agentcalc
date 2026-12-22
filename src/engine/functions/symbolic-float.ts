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

/** A node written from numbers alone, evaluated step by step as the engine does; null for any other node. */
export function numberTreeValue(node: Expr): NumberTreeValue {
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

/** The engine's number for a node written from numbers alone; null for any other node, or where a step is an error. */
export function floatOf(node: Expr): number | null {
  const value = numberTreeValue(node);
  return typeof value === "number" ? value : null;
}

/** Whether an exponent that is exactly whole is that whole number as the engine computes it too, as its parity decides a
 *  negative base's sign and a power that is not whole has no value there; one not written from numbers alone keeps. */
export const keepsWhole = (exact: Fraction, engine: number | null): boolean =>
  exact.denominator !== 1n || engine === null || engine === Number(exact.numerator);

/** The exact exponent where keepsWhole holds for it, else null. */
export const keptWhole = (exact: Fraction | null, engine: number | null): Fraction | null => (exact !== null && keepsWhole(exact, engine) ? exact : null);

/** Whether the exact value q and the engine's value agree: both 0, or within AGREEMENT of each other, relative. */
export function agreesWithEngine(q: Fraction, value: number): boolean {
  const exact = Number(q.numerator) / Number(q.denominator);
  if (exact === 0 || value === 0) return exact === value;
  return Number.isFinite(value) && Math.abs(value - exact) <= AGREEMENT * Math.abs(exact);
}
