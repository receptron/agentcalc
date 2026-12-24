/**
 * MINIMIZE, MINIMIZE.SCALAR, MAXIMIZE and MAXIMIZE.SCALAR: not Excel or Google Sheets functions; the optimum of a
 * LAMBDA, as scipy's minimize and minimize_scalar find it, live in the sheet rather than written back by the
 * Solver. The rules live in minimize-math.ts, brent-minimize-math.ts, bounded-quasi-newton-math.ts and nelder-mead-math.ts.
 */

import { BLANK_ELEMENT } from "../blankElement";
import { isBlankBound } from "./boundBlank";
import { isCellArray, scalarOf } from "../cellArray";
import { toScalarNumber } from "../numericCoercion";
import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellArray, CellValue, FormulaValue } from "../types";
import { tableCallee } from "./let-lambda";
import type { Box } from "./nelder-mead-math";
import { constraintArgs, shapedTable } from "./minimize-constraint-args";
import { checkedBox, chosenMethod, MINIMIZE_METHODS, minimizeScalar, minimizeVector, type Sense, type VectorMinimum } from "./minimize-math";
import {
  allRead,
  cellGridKeepingBlanks,
  isLeftOut,
  isOneCellReference,
  optionalNumberArg,
  cellsBlanksMarked,
  referenceCellsBlanksMarked,
  tableArg,
  type Read,
} from "./table-args";
import { infiniteWord } from "./infinite-words";
import { wordArg } from "./wordArg";

// minimize_scalar's Brent xtol, also the bounded method's xatol here (fminbound's own 1E-5 is coarser than a sheet shows).
const SCALAR_TOLERANCE = 1.48e-8;
// A bound this large or larger stands for none, as 1E+308 is the largest a cell can be written.
export const INFINITE_BOUND = 1e308;
const [LOWER_INDEX, UPPER_INDEX, TOLERANCE_INDEX] = [1, 2, 3];
const [START_INDEX, LOWER_BOUNDS_INDEX, UPPER_BOUNDS_INDEX, METHOD_INDEX] = [1, 2, 3, 4];
// f, start, the two bounds and method, then A_ub, b_ub, A_eq, b_eq, g_ub and g_eq.
const VECTOR_MAX_ARGS = 11;

/** What the LAMBDA answers: a number (alone or in a 1×1 array), its own error, or #VALUE! for anything else. */
function objectiveAnswer(value: FormulaValue): Read<number> {
  const cell = isCellArray(value) && value.length === 1 && value[0]?.length === 1 ? value[0][0] : value;
  if (isSpreadsheetErrorValue(cell)) return cell;
  return typeof cell === "number" && Number.isFinite(cell) ? cell : VALUE_ERROR;
}

/** The first argument as a function of one table, called with `shape` (rows × columns) filled from x in reading order. */
function objectiveArg(args: string[], context: FunctionContext, columns: number): Read<(x: number[]) => Read<number>> {
  const callee = tableCallee(requiredArg(context, args, 0), 1, context);
  if (isSpreadsheetErrorValue(callee)) return callee;
  return (x) => objectiveAnswer(callee([shapedTable(x, columns)]));
}

/** A start cell: a number, its own error, or #VALUE! for anything else. */
export const startCell = (cell: CellValue): Read<number> => (isSpreadsheetErrorValue(cell) || typeof cell === "number" ? cell : VALUE_ERROR);

/** A bound cell: a number (±1E+308 and beyond for none), "inf"/"-inf", or blank (a cell or a call's blank element) for none; empty text is #VALUE!. */
function boundCell(cell: CellValue, context: FunctionContext, none: number): Read<number> {
  if (isBlankBound(cell)) return none;
  const word = typeof cell === "string" ? infiniteWord(cell) : undefined;
  if (word !== undefined) return word;
  const bound = isSpreadsheetErrorValue(cell) ? cell : toScalarNumber(cell, context);
  if (isSpreadsheetErrorValue(bound)) return bound;
  return Math.abs(bound) >= INFINITE_BOUND ? Math.sign(bound) * Infinity : bound;
}

/** One side's bounds, one per coordinate: the start's shape, or one value for all; another shape is #N/A. */
function boundsArg(args: string[], context: FunctionContext, index: number, start: CellArray, none: number): Read<number[]> {
  if (isLeftOut(args, index)) return start.flat().map(() => none);
  const table = cellsBlanksMarked(args, context, index, cellGridKeepingBlanks);
  const cells = table.flat();
  if (cells.length === 1) return allRead(start.flat().map(() => boundCell(cells[0] ?? BLANK_ELEMENT, context, none)));
  const sameShape = table.length === start.length && table.every((row, at) => row.length === (start[at]?.length ?? 0));
  return sameShape ? allRead(cells.map((cell) => boundCell(cell, context, none))) : NA_ERROR;
}

/** The box, or none when both sides are left out. */
function boxArg(args: string[], context: FunctionContext, start: CellArray): Read<Box | undefined> {
  if (isLeftOut(args, LOWER_BOUNDS_INDEX) && isLeftOut(args, UPPER_BOUNDS_INDEX)) return undefined;
  const lower = boundsArg(args, context, LOWER_BOUNDS_INDEX, start, -Infinity);
  if (isSpreadsheetErrorValue(lower)) return lower;
  const upper = boundsArg(args, context, UPPER_BOUNDS_INDEX, start, Infinity);
  return isSpreadsheetErrorValue(upper) ? upper : checkedBox(lower, upper);
}

/** `line` spilled down a column when the start is one, else along a row. */
export const alongStart = (start: CellArray, line: number[]): CellArray => (start.length > 1 && start[0]?.length === 1 ? line.map((value) => [value]) : [line]);

/** x, then f(x) and the evaluations used. */
const spilled = (start: CellArray, minimum: VectorMinimum): CellArray => alongStart(start, [...minimum.x, minimum.value, minimum.evaluations]);

const minimizeHandler =
  (sense: Sense): FunctionHandler =>
  (args, context) => {
    const startTable = tableArg(args, context, START_INDEX);
    const start = allRead(startTable.flat().map(startCell));
    if (isSpreadsheetErrorValue(start)) return start;
    const f = objectiveArg(args, context, startTable[0]?.length ?? 1);
    if (isSpreadsheetErrorValue(f)) return f;
    const bounds = boxArg(args, context, startTable);
    if (isSpreadsheetErrorValue(bounds)) return bounds;
    const method = isLeftOut(args, METHOD_INDEX) ? undefined : wordArg(args, context, METHOD_INDEX, MINIMIZE_METHODS, "nelder-mead");
    if (isSpreadsheetErrorValue(method)) return method;
    const constraints = constraintArgs(args, context, start.length, startTable[0]?.length ?? 1);
    if (isSpreadsheetErrorValue(constraints)) return constraints;
    const chosen = chosenMethod(method, bounds, constraints !== undefined);
    if (isSpreadsheetErrorValue(chosen)) return chosen;
    const minimum = minimizeVector({ f, start, bounds, method: chosen, sense, constraints });
    return isSpreadsheetErrorValue(minimum) ? minimum : spilled(startTable, minimum);
  };

/** One end of MINIMIZE.SCALAR's interval: a reference to one blank cell, or a call answering a blank (TAKE), stays blank
 *  (no bound), where evaluating it reads 0. A range of several cells is evaluated as before, without a second read. */
function endCell(args: string[], context: FunctionContext, index: number): CellValue {
  const arg = requiredArg(context, args, index).trim();
  const oneCell = isOneCellReference(arg) ? referenceCellsBlanksMarked(arg, context) : undefined;
  if (oneCell !== undefined) return oneCell[0]?.[0] ?? BLANK_ELEMENT;
  return context.evaluateKeepingBlanks ? scalarOf(context.evaluateKeepingBlanks(arg)) : context.evaluateFormula(arg);
}

/** MINIMIZE.SCALAR's interval: none, or both ends (both of them no bound is none, as for MINIMIZE); one alone is #VALUE!. */
function intervalArg(args: string[], context: FunctionContext): Read<readonly [number, number] | undefined> {
  const [lowerLeftOut, upperLeftOut] = [isLeftOut(args, LOWER_INDEX), isLeftOut(args, UPPER_INDEX)];
  if (lowerLeftOut && upperLeftOut) return undefined;
  if (lowerLeftOut || upperLeftOut) return VALUE_ERROR;
  const lower = boundCell(endCell(args, context, LOWER_INDEX), context, -Infinity);
  if (isSpreadsheetErrorValue(lower)) return lower;
  const upper = boundCell(endCell(args, context, UPPER_INDEX), context, Infinity);
  if (isSpreadsheetErrorValue(upper)) return upper;
  return lower <= upper && !Number.isFinite(lower) && !Number.isFinite(upper) ? undefined : [lower, upper];
}

const scalarHandler =
  (sense: Sense): FunctionHandler =>
  (args, context) => {
    const callee = tableCallee(requiredArg(context, args, 0), 1, context);
    if (isSpreadsheetErrorValue(callee)) return callee;
    const interval = intervalArg(args, context);
    if (isSpreadsheetErrorValue(interval)) return interval;
    const tolerance = optionalNumberArg(args, context, TOLERANCE_INDEX, SCALAR_TOLERANCE);
    if (isSpreadsheetErrorValue(tolerance)) return tolerance;
    if (!(tolerance > 0)) return NUM_ERROR;
    const minimum = minimizeScalar((x) => objectiveAnswer(callee([[[x]]])), interval, tolerance, sense);
    return isSpreadsheetErrorValue(minimum) ? minimum : [[minimum.x, minimum.value]];
  };

const vectorDescription = (word: string, sign: string): string =>
  `The x that ${word}s a LAMBDA of one argument, a table shaped as start, from start, as scipy's minimize${sign}: spills x, then f(x) and the evaluations used (down a column when start is one); lower_bounds and upper_bounds (one value for all, "inf"/"-inf" or blank for none) keep x in a box; method "nelder-mead" (the default without bounds), "bfgs", "l-bfgs-b" (the default with bounds) or "slsqp" (the default with constraints, the only method that takes them); after method, the constraints A_ub·x ≤ b_ub and A_eq·x = b_eq over x in reading order, then LAMBDAs g_ub and g_eq of x for g_ub(x) ≤ 0 and g_eq(x) = 0 (scipy's "ineq" is ≥ 0); #N/A when the constraints cannot be met (with a LAMBDA constraint, where the search stalls short of them); #NUM! when the search does not converge or the subproblem stops with an error of scipy's that it detects (not an Excel function)`;

const scalarDescription = (word: string, sign: string, noun: string): string =>
  `The x that ${word}s a LAMBDA of one variable, and f(x), spilled side by side, as scipy's minimize_scalar${sign}: by Brent's method from a bracket grown out of (0, 1), or within [lower, upper] by the bounded method; tolerance 1.48E-8 by default; #NUM! when there is no ${noun} to find or the search does not converge (not an Excel function)`;

const register = (name: string, handler: FunctionHandler, scalar: boolean, examples: string[], description: string): void =>
  functionRegistry.register({
    name,
    handler,
    minArgs: scalar ? 1 : 2,
    maxArgs: scalar ? 4 : VECTOR_MAX_ARGS,
    category: "Mathematical",
    spills: true,
    description,
    examples,
  });

register(
  "MINIMIZE",
  minimizeHandler(1),
  false,
  [
    "MINIMIZE(LAMBDA(p, (INDEX(p,1)-1)^2 + 100*(INDEX(p,2)-INDEX(p,1)^2)^2), {-1.2, 1})",
    'MINIMIZE(LAMBDA(p, SUMSQ(p - {3, -1})), {0, 0}, {0, 0}, {2, 2}, "l-bfgs-b")',
    "MINIMIZE(LAMBDA(p, SUMSQ(p)), {3, -1}, , , , , , {1, 1}, 1)",
    "MINIMIZE(LAMBDA(p, 100*(INDEX(p,2)-INDEX(p,1)^2)^2 + (1-INDEX(p,1))^2), {0, 0}, , , , {1, 2}, 1)",
    "MINIMIZE(LAMBDA(p, INDEX(p,1) + INDEX(p,2)), {0.5, 0}, , , , , , , , LAMBDA(p, SUMSQ(p) - 1))",
  ],
  vectorDescription("minimise", ""),
);
register("MAXIMIZE", minimizeHandler(-1), false, ["MAXIMIZE(LAMBDA(p, -SUMSQ(p - {1, 2})), {0, 0})"], vectorDescription("maximise", " of −f"));
register(
  "MINIMIZE.SCALAR",
  scalarHandler(1),
  true,
  ["MINIMIZE.SCALAR(LAMBDA(x, (x-2)^2 + 1))", "MINIMIZE.SCALAR(LAMBDA(x, SIN(x)), 0, 6)"],
  scalarDescription("minimise", "", "minimum"),
);
register("MAXIMIZE.SCALAR", scalarHandler(-1), true, ["MAXIMIZE.SCALAR(LAMBDA(x, x*EXP(-x)), 0, 5)"], scalarDescription("maximise", " of −f", "maximum"));
