/**
 * A node written from numbers alone, evaluated in floating point step by step as the engine evaluates it, and whether
 * an exact reading of it agrees with that value. INTEG.TEXT reads constants exactly (0.1 + 0.2 as 3/10); where the
 * engine's own steps cancel or round to a different number ((0.1 + 0.2 − 0.3)·2⁵⁴ is 1, not 0), the exact reading
 * would integrate a different body. Pure.
 */

import type { Fraction } from "./rational-math";
import type { Expr } from "./symbolic-expression";

// An exact value and the engine's double agree when they differ by at most this, relative: a chain of steps that each
// round by half an ulp stays far inside it, while a cancellation that changes the leading digits does not.
const AGREEMENT = 1e-13;

const FLOAT_STEPS: Readonly<Record<string, (a: number, b: number) => number>> = {
  "+": (a, b) => a + b,
  "-": (a, b) => a - b,
  "*": (a, b) => a * b,
  "/": (a, b) => a / b,
};

/** The base and exponent of a ^ node or a POWER call with two arguments, else null. */
export function powerParts(node: Expr): [Expr, Expr] | null {
  if (node.kind === "arithmetic" && node.operator === "^") return [node.left, node.right];
  const [base, exponent] = node.kind === "call" && node.name.toUpperCase() === "POWER" && node.args.length === 2 ? node.args : [];
  return base === undefined || exponent === undefined ? null : [base, exponent];
}

const outsideNumber = (value: number | null, combine: (value: number) => number): number | null => (value === null ? null : combine(value));

// The smallest normal double; the engine flushes an arithmetic result below it to 0.
const SMALLEST_NORMAL = 2.2250738585072014e-308;

/** A step's result as the engine keeps it: null where the engine answers an error (not finite), 0 below SMALLEST_NORMAL. */
const engineStep = (value: number): number | null => (!Number.isFinite(value) ? null : Math.abs(value) < SMALLEST_NORMAL ? 0 : value);

/** A node written from numbers alone, evaluated in floating point as the engine does; null for anything else, or where a step is an error. */
export function floatOf(node: Expr): number | null {
  if (node.kind === "number") return node.value;
  if (node.kind === "negate") return outsideNumber(floatOf(node.operand), (value) => -value);
  const power = powerParts(node);
  const [base, exponent] = power === null ? [null, null] : [floatOf(power[0]), floatOf(power[1])];
  if (power !== null) return base === null || exponent === null || (base === 0 && exponent <= 0) ? null : engineStep(base ** exponent);
  if (node.kind !== "arithmetic") return null;
  const [left, right, step] = [floatOf(node.left), floatOf(node.right), FLOAT_STEPS[node.operator]];
  return left === null || right === null || step === undefined ? null : engineStep(step(left, right));
}

/** Whether the exact value q and the engine's value agree: both 0, or within AGREEMENT of each other, relative. */
export function agreesWithEngine(q: Fraction, value: number): boolean {
  const exact = Number(q.numerator) / Number(q.denominator);
  if (exact === 0 || value === 0) return exact === value;
  return Number.isFinite(value) && Math.abs(value - exact) <= AGREEMENT * Math.abs(exact);
}
