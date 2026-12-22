/**
 * SOLVE.SYSTEM: not an Excel or Google Sheets function; the x with F(x) = 0 for a LAMBDA answering one value per
 * equation, as scipy's `optimize.root` finds it (Powell's hybrid method, or Levenberg–Marquardt). The rules live
 * in solve-system-math.ts, powell-hybrid-math.ts and levenberg-marquardt.ts.
 */

import { isCellArray } from "../cellArray";
import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellArray, FormulaValue } from "../types";
import { tableCallee } from "./let-lambda";
import { alongStart, startCell } from "./minimize";
import { shapedTable } from "./minimize-constraint-args";
import { solvedSystem, SOLVE_METHODS, type SystemRoot } from "./solve-system-math";
import { allRead, optionalNumberArg, tableArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const [START_INDEX, METHOD_INDEX, TOLERANCE_INDEX] = [1, 2, 3];
// The residual norm a root of a square system must reach.
const DEFAULT_TOLERANCE = 1e-8;

/** What the LAMBDA answers: its numbers in reading order, the first error among them, or #VALUE! for anything else. */
function systemAnswer(value: FormulaValue): Read<number[]> {
  const cells = isCellArray(value) ? value.flat() : [value];
  const error = cells.find(isSpreadsheetErrorValue);
  if (error) return error;
  return allRead(cells.map((cell) => (typeof cell === "number" ? cell : VALUE_ERROR)));
}

/** The first argument as the system: called with a table shaped as start, filled from x in reading order. */
function systemArg(args: string[], context: FunctionContext, columns: number): Read<(x: number[]) => Read<number[]>> {
  const callee = tableCallee(requiredArg(context, args, 0), 1, context);
  if (isSpreadsheetErrorValue(callee)) return callee;
  return (x) => systemAnswer(callee([shapedTable(x, columns)]));
}

/** x, then the residuals and the evaluations used. */
const spilled = (start: CellArray, root: SystemRoot): CellArray => alongStart(start, [...root.x, ...root.residuals, root.evaluations]);

// SOLVE.SYSTEM(lambda, start, [method], [tolerance]).
const solveSystemHandler: FunctionHandler = (args, context) => {
  const startTable = tableArg(args, context, START_INDEX);
  const start = allRead(startTable.flat().map(startCell));
  if (isSpreadsheetErrorValue(start)) return start;
  const system = systemArg(args, context, startTable[0]?.length ?? 1);
  if (isSpreadsheetErrorValue(system)) return system;
  const method = wordArg(args, context, METHOD_INDEX, SOLVE_METHODS, "hybr");
  if (isSpreadsheetErrorValue(method)) return method;
  const tolerance = optionalNumberArg(args, context, TOLERANCE_INDEX, DEFAULT_TOLERANCE);
  if (isSpreadsheetErrorValue(tolerance)) return tolerance;
  if (!(tolerance > 0)) return NUM_ERROR;
  const root = solvedSystem({ system, start, method, tolerance });
  return isSpreadsheetErrorValue(root) ? root : spilled(startTable, root);
};

functionRegistry.register({
  name: "SOLVE.SYSTEM",
  handler: solveSystemHandler,
  minArgs: 2,
  maxArgs: 4,
  category: "Mathematical",
  spills: true,
  description:
    'The x with F(x) = 0 for a LAMBDA of one argument, a table shaped as start, answering one value per equation, as scipy\'s optimize.root: spills x, then the residuals and the evaluations used (down a column when start is one); method "hybr" (the default, Powell\'s hybrid method, as many equations as unknowns) or "lm" (Levenberg–Marquardt, at least as many; more answer the least-squares point); tolerance 1E-8 on the residual norm by default; #NUM! when the search on a square system does not reach a root (not an Excel function)',
  examples: [
    "SOLVE.SYSTEM(LAMBDA(v, VSTACK(INDEX(v,1)^2+INDEX(v,2)^2-4, INDEX(v,1)-INDEX(v,2))), {1;1})",
    'SOLVE.SYSTEM(LAMBDA(v, VSTACK(INDEX(v,1)+INDEX(v,2)-3, INDEX(v,1)-INDEX(v,2)-1, 2*INDEX(v,1)-4)), {0;0}, "lm")',
  ],
});
