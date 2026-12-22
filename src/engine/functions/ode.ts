/**
 * ODE.SOLVE: not an Excel or Google Sheets function; integrates a system dy/dt = f(t, y) given as a LAMBDA of
 * t and the row y, as scipy's solve_ivp does with RK45 or DOP853, optionally stopping at or recording an
 * event's zeros. The rules live in ode-math.ts and
 * runge-kutta-math.ts.
 */

import { isCellArray } from "../cellArray";
import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";
import { tableCallee } from "./let-lambda";
import { ODE_METHODS, solveOde, type Derivatives, type OdeEvent, type OdeOptions } from "./ode-math";
import { allRead, booleanArg, isLeftOut, numberCellsArg, optionalNumberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

// solve_ivp's default tolerances.
const DEFAULT_RTOL = 1e-3;
const DEFAULT_ATOL = 1e-6;
const [SPAN_INDEX, START_INDEX, TIMES_INDEX, METHOD_INDEX, RTOL_INDEX, ATOL_INDEX] = [1, 2, 3, 4, 5, 6];
const [EVENT_INDEX, TERMINAL_INDEX, DIRECTION_INDEX] = [7, 8, 9];
const SPAN_LENGTH = 2;

/** Every cell of a numbers argument in reading order, or the first that is no number. */
const numbersArg = (args: string[], context: FunctionContext, index: number): Read<number[]> => allRead(numberCellsArg(args, context, index).flat());

/** What the LAMBDA answers: one number per component (any shape), its own error, or #VALUE! for anything else. */
export function derivativesAnswer(value: FormulaValue, count: number): Read<number[]> {
  if (isSpreadsheetErrorValue(value)) return value;
  const cells = isCellArray(value) ? value.flat() : [value];
  const error = cells.find(isSpreadsheetErrorValue);
  if (error) return error;
  const numbers = cells.filter((cell) => typeof cell === "number");
  return numbers.length === cells.length && cells.length === count ? numbers : VALUE_ERROR;
}

/** The LAMBDA of (t, y), y handed over as one row. */
function derivativesArg(args: string[], context: FunctionContext, count: number): Read<Derivatives> {
  const callee = tableCallee(requiredArg(context, args, 0), 2, context);
  return isSpreadsheetErrorValue(callee) ? callee : (t, y) => derivativesAnswer(callee([[[t]], [[...y]]]), count);
}

/** The event LAMBDA of (t, y), answering one number, with its terminal flag (TRUE by default) and direction; undefined when left out. */
function eventArg(args: string[], context: FunctionContext): Read<OdeEvent> | undefined {
  if (isLeftOut(args, EVENT_INDEX)) return undefined;
  const callee = tableCallee(requiredArg(context, args, EVENT_INDEX), 2, context);
  if (isSpreadsheetErrorValue(callee)) return callee;
  const terminal = booleanArg(args, context, TERMINAL_INDEX, true);
  if (isSpreadsheetErrorValue(terminal)) return terminal;
  const direction = optionalNumberArg(args, context, DIRECTION_INDEX, 0);
  if (isSpreadsheetErrorValue(direction)) return direction;
  const g = (t: number, y: readonly number[]): Read<number> => {
    const answer = derivativesAnswer(callee([[[t]], [[...y]]]), 1);
    return isSpreadsheetErrorValue(answer) ? answer : (answer[0] ?? VALUE_ERROR);
  };
  return { g, terminal, direction };
}

/** A tolerance that may be left out; one below 0 is #NUM!. */
function toleranceArg(args: string[], context: FunctionContext, index: number, fallback: number): Read<number> {
  const tolerance = optionalNumberArg(args, context, index, fallback);
  return isSpreadsheetErrorValue(tolerance) || tolerance >= 0 ? tolerance : NUM_ERROR;
}

/** method, rtol, atol, t_eval and the event. */
function optionsArg(args: string[], context: FunctionContext): Read<OdeOptions> {
  const method = wordArg(args, context, METHOD_INDEX, ODE_METHODS, "rk45");
  if (isSpreadsheetErrorValue(method)) return method;
  const rtol = toleranceArg(args, context, RTOL_INDEX, DEFAULT_RTOL);
  if (isSpreadsheetErrorValue(rtol)) return rtol;
  const atol = toleranceArg(args, context, ATOL_INDEX, DEFAULT_ATOL);
  if (isSpreadsheetErrorValue(atol)) return atol;
  const event = eventArg(args, context);
  if (event && isSpreadsheetErrorValue(event)) return event;
  const withEvent = event ? { method, rtol, atol, event } : { method, rtol, atol };
  if (isLeftOut(args, TIMES_INDEX)) return withEvent;
  const times = numbersArg(args, context, TIMES_INDEX);
  return isSpreadsheetErrorValue(times) ? times : { ...withEvent, times };
}

interface OdeProblem {
  f: Derivatives;
  span: number[];
  start: number[];
  options: OdeOptions;
}

/** The first error in validation order: span, y0, the span's length (#VALUE!), the LAMBDA, then the options. */
function problemArgs(args: string[], context: FunctionContext): Read<OdeProblem> {
  const span = numbersArg(args, context, SPAN_INDEX);
  if (isSpreadsheetErrorValue(span)) return span;
  const start = numbersArg(args, context, START_INDEX);
  if (isSpreadsheetErrorValue(start)) return start;
  if (span.length !== SPAN_LENGTH) return VALUE_ERROR;
  const f = derivativesArg(args, context, start.length);
  if (isSpreadsheetErrorValue(f)) return f;
  const options = optionsArg(args, context);
  return isSpreadsheetErrorValue(options) ? options : { f, span, start, options };
}

// ODE.SOLVE(lambda, t_span, y0, [t_eval], [method], [rtol], [atol], [event], [terminal], [direction]): a row per time
// (or per event), t then each component.
const odeSolveHandler: FunctionHandler = (args, context) => {
  const problem = problemArgs(args, context);
  if (isSpreadsheetErrorValue(problem)) return problem;
  const [t0 = 0, tf = 0] = problem.span;
  const rows = solveOde(problem.f, t0, tf, problem.start, problem.options);
  return isSpreadsheetErrorValue(rows) ? rows : rows.map(({ t, y }) => [t].concat(y));
};

functionRegistry.register({
  name: "ODE.SOLVE",
  handler: odeSolveHandler,
  minArgs: 3,
  maxArgs: 10,
  category: "Mathematical",
  spills: true,
  description:
    'Solves dy/dt = f(t, y) from y0 over t_span {t0, tf} with an adaptive Runge-Kutta method, as scipy\'s solve_ivp: lambda is LAMBDA(t, y, …) taking y as a row and answering the derivatives; spills t and each component at each time of t_eval (or at each step); method "RK45" (the default) or "DOP853"; rtol 1E-3 and atol 1E-6 by default; event, a LAMBDA(t, y, …) answering one number, stops the integration at its first zero (found by Brent\'s method on the step\'s dense output) and ends the answer with that row, or with terminal FALSE answers one row per zero over the span instead (#N/A for none); direction 1 or -1 counts only rising or falling zeros; #NUM! when the step size underflows (not an Excel function)',
  examples: [
    "ODE.SOLVE(LAMBDA(t, y, -0.5*y), {0, 10}, 2, SEQUENCE(11, 1, 0))",
    'ODE.SOLVE(LAMBDA(t, y, HSTACK(INDEX(y, 2), -INDEX(y, 1))), {0, 6}, {1, 0}, , "DOP853", 1E-8, 1E-10)',
    "ODE.SOLVE(LAMBDA(t, y, HSTACK(INDEX(y, 2), -9.81)), {0, 100}, {0, 10}, , , , , LAMBDA(t, y, INDEX(y, 1)), TRUE, -1)",
  ],
});
