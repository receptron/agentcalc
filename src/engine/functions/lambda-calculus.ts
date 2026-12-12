/**
 * INTEGRATE, ROOT and DERIVATIVE: not Excel or Google Sheets functions; calculus on a function of one
 * variable given as a LAMBDA (or a one-argument function's name), as scipy's quad, brentq / root_scalar
 * and derivative do it. The rules live in lambda-quadrature-math.ts, brent-math.ts and richardson-math.ts.
 */

import { toScalarNumber } from "../numericCoercion";
import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";
import { brentRoot, BRENT_XTOL, secantRoot } from "./brent-math";
import { integrateFunction, type Sample } from "./lambda-quadrature-math";
import { tableCallee } from "./let-lambda";
import { derivativeAt, type DerivativeOrder } from "./richardson-math";
import { isLeftOut, numberArg, numberCellsArg, optionalNumberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

// quad's default epsabs and epsrel, √ε rounded as scipy writes it.
const QUAD_TOLERANCE = 1.49e-8;
// A limit this large or larger stands for infinity, as 1E+308 is the largest a cell can be written.
const INFINITE_LIMIT = 1e308;
const INFINITE_WORDS: Readonly<Record<string, number>> = { inf: Infinity, "+inf": Infinity, "-inf": -Infinity };
const [LOWER_INDEX, UPPER_INDEX, TOLERANCE_INDEX, PART_INDEX] = [1, 2, 3, 4];
const ORDER_INDEX = 2;

/** What the function answers for one value: a number, its own error, or #VALUE! for anything else. */
const numberAnswer = (value: FormulaValue): Read<number> => {
  if (isSpreadsheetErrorValue(value)) return value;
  if (typeof value !== "number") return VALUE_ERROR;
  return Number.isFinite(value) ? value : NUM_ERROR;
};

/** The first argument as a function of one number, called with one value at a time; #VALUE! when it is none. */
function functionArg(args: string[], context: FunctionContext): Read<Sample> {
  const callee = tableCallee(requiredArg(context, args, 0), 1, context);
  return isSpreadsheetErrorValue(callee) ? callee : (x) => numberAnswer(callee([[[x]]]));
}

/** A limit: a number, ±infinity from ±1E+308 on, or the text "inf" / "-inf" in any case. */
function limitArg(args: string[], context: FunctionContext, index: number): Read<number> {
  const value = context.evaluateFormula(requiredArg(context, args, index));
  const word = typeof value === "string" ? INFINITE_WORDS[value.trim().toLowerCase()] : undefined;
  if (word !== undefined) return word;
  const limit = isSpreadsheetErrorValue(value) ? value : toScalarNumber(value, context);
  if (isSpreadsheetErrorValue(limit)) return limit;
  return Math.abs(limit) >= INFINITE_LIMIT ? Math.sign(limit) * Infinity : limit;
}

/** A tolerance that may be left out; one at or below 0 is #NUM!. */
function toleranceArg(args: string[], context: FunctionContext, fallback: number): Read<number> {
  const tolerance = optionalNumberArg(args, context, TOLERANCE_INDEX, fallback);
  return isSpreadsheetErrorValue(tolerance) || tolerance > 0 ? tolerance : NUM_ERROR;
}

interface Integral {
  f: Sample;
  lower: number;
  upper: number;
  tolerance: number;
  part: "value" | "error";
}

/** INTEGRATE's arguments in order, or the first that is an error. */
function integralArgs(args: string[], context: FunctionContext): Read<Integral> {
  const f = functionArg(args, context);
  if (isSpreadsheetErrorValue(f)) return f;
  const lower = limitArg(args, context, LOWER_INDEX);
  if (isSpreadsheetErrorValue(lower)) return lower;
  const upper = limitArg(args, context, UPPER_INDEX);
  if (isSpreadsheetErrorValue(upper)) return upper;
  const tolerance = toleranceArg(args, context, QUAD_TOLERANCE);
  if (isSpreadsheetErrorValue(tolerance)) return tolerance;
  const part = wordArg(args, context, PART_INDEX, ["value", "error"], "value");
  return isSpreadsheetErrorValue(part) ? part : { f, lower, upper, tolerance, part };
}

// INTEGRATE(lambda, lower, upper, [tolerance], [part]): part "error" spills the value beside its error estimate.
const integrateHandler: FunctionHandler = (args, context) => {
  const read = integralArgs(args, context);
  if (isSpreadsheetErrorValue(read)) return read;
  const integral = integrateFunction(read.f, read.lower, read.upper, read.tolerance);
  if (isSpreadsheetErrorValue(integral)) return integral;
  return read.part === "value" ? integral.value : [[integral.value, integral.error]];
};

// ROOT(lambda, lower, upper, [tolerance]) by Brent's method; ROOT(lambda, guess) by the secant method.
const rootHandler: FunctionHandler = (args, context) => {
  const f = functionArg(args, context);
  if (isSpreadsheetErrorValue(f)) return f;
  const lower = numberArg(args, context, LOWER_INDEX);
  if (isSpreadsheetErrorValue(lower)) return lower;
  if (isLeftOut(args, UPPER_INDEX)) return isLeftOut(args, TOLERANCE_INDEX) ? secantRoot(f, lower) : VALUE_ERROR;
  const upper = numberArg(args, context, UPPER_INDEX);
  if (isSpreadsheetErrorValue(upper)) return upper;
  const tolerance = toleranceArg(args, context, BRENT_XTOL);
  return isSpreadsheetErrorValue(tolerance) ? tolerance : brentRoot(f, lower, upper, tolerance);
};

/** The order: 1 (left out) or 2; anything else is #NUM!. */
function orderArg(args: string[], context: FunctionContext): Read<DerivativeOrder> {
  const order = optionalNumberArg(args, context, ORDER_INDEX, 1);
  if (isSpreadsheetErrorValue(order)) return order;
  return order === 1 || order === 2 ? order : NUM_ERROR;
}

/** The derivative's value at one x, or the error that stops it. */
function derivativeValue(f: Sample, x: Read<number>, order: DerivativeOrder): Read<number> {
  if (isSpreadsheetErrorValue(x)) return x;
  const derivative = derivativeAt(f, x, order);
  return isSpreadsheetErrorValue(derivative) ? derivative : derivative.value;
}

// DERIVATIVE(lambda, x, [order]): an array of x answers each, in its shape.
const derivativeHandler: FunctionHandler = (args, context) => {
  const f = functionArg(args, context);
  if (isSpreadsheetErrorValue(f)) return f;
  const order = orderArg(args, context);
  if (isSpreadsheetErrorValue(order)) return order;
  const xs = numberCellsArg(args, context, 1);
  const values = xs.map((row) => row.map((x) => derivativeValue(f, x, order)));
  return values.length === 1 && values[0]?.length === 1 ? (values[0][0] ?? VALUE_ERROR) : values;
};

functionRegistry.register({
  name: "INTEGRATE",
  handler: integrateHandler,
  minArgs: 3,
  maxArgs: 5,
  category: "Mathematical",
  spills: true,
  description:
    'The integral of a LAMBDA of one variable from lower to upper (±1E+308 or "inf"/"-inf" for an infinite limit) by adaptive Gauss-Kronrod quadrature, as scipy\'s quad, to within tolerance (absolute and relative, 1.49E-8 by default); part "error" spills the value and its error estimate; #NUM! when it does not converge (not an Excel function)',
  examples: ["INTEGRATE(LAMBDA(x, EXP(-x^2)), -1, 1)", 'INTEGRATE(LAMBDA(x, 1/(1+x^2)), 0, "inf")', 'INTEGRATE(LAMBDA(x, SQRT(x)), 0, 4, , "error")'],
});

functionRegistry.register({
  name: "ROOT",
  handler: rootHandler,
  minArgs: 2,
  maxArgs: 4,
  category: "Mathematical",
  description:
    "A root of a LAMBDA of one variable: in a sign-changing bracket [lower, upper] by Brent's method, as scipy's brentq (to within tolerance, 2E-12 by default), or from one guess by the secant method, as root_scalar; #NUM! when the bracket has no sign change or the search does not converge (not an Excel function)",
  examples: ["ROOT(LAMBDA(x, x^2 - 2), 0, 2)", "ROOT(LAMBDA(x, COS(x) - x), 1)"],
});

functionRegistry.register({
  name: "DERIVATIVE",
  handler: derivativeHandler,
  minArgs: 2,
  maxArgs: 3,
  category: "Mathematical",
  spills: true,
  description:
    "The first (order 1, the default) or second (order 2) derivative of a LAMBDA of one variable at x, by Richardson extrapolation of central differences; an array of x answers each (not an Excel function)",
  examples: ["DERIVATIVE(LAMBDA(x, SIN(x)), 1)", "DERIVATIVE(LAMBDA(x, x^3), {1;2;3}, 2)"],
});
