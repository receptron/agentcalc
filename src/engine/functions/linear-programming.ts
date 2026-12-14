/**
 * LINPROG and MILP: not Excel or Google Sheets functions; a linear program and a mixed-integer one as scipy's
 * linprog and milp state them, solved live in the sheet by the simplex and branch and bound the Solver tool uses.
 * The rules live in linear-program-math.ts and linear-program-args.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { CellArray, FormulaValue } from "../types";
import { boundsArg, boundValue, integralityArg, lineArg, rowsArg } from "./linear-program-args";
import { solveLinearProgram, type LinearOptimum, type LinearProgramSpec } from "./linear-program-math";
import { booleanArg, cellGrid, isLeftOut, tableArg, type Read } from "./table-args";

const [A_UB_INDEX, B_UB_INDEX, A_EQ_INDEX, B_EQ_INDEX, BOUNDS_INDEX, LAST_INDEX] = [1, 2, 3, 4, 5, 6];
const NON_NEGATIVE = { lower: 0, upper: Infinity };

const optionalTable = (args: string[], context: FunctionContext, index: number): CellArray | undefined =>
  isLeftOut(args, index) ? undefined : tableArg(args, context, index);

/** The program's c, rows and bounds (every variable 0 or more when bounds are left out), all continuous. */
function programArgs(args: string[], context: FunctionContext, c: number[]): Read<LinearProgramSpec> {
  const at = (index: number): CellArray | undefined => optionalTable(args, context, index);
  const inequalities = rowsArg(at(A_UB_INDEX), at(B_UB_INDEX), c.length);
  if (isSpreadsheetErrorValue(inequalities)) return inequalities;
  const equalities = rowsArg(at(A_EQ_INDEX), at(B_EQ_INDEX), c.length);
  if (isSpreadsheetErrorValue(equalities)) return equalities;
  // A blank bound cell is no bound, so the bounds keep a reference's blanks, which tableArg reads as 0.
  const boundsTable = isLeftOut(args, BOUNDS_INDEX) ? undefined : cellGrid(args, context, BOUNDS_INDEX);
  const bounds = boundsTable === undefined ? c.map(() => NON_NEGATIVE) : boundsArg(boundsTable, c.length, boundValue);
  if (isSpreadsheetErrorValue(bounds)) return bounds;
  return { c, inequalities, equalities, bounds, whole: c.map(() => false) };
}

/** x, then the objective, then any marginals: down a column when c is one, else along a row. */
function spilled(cTable: CellArray, optimum: LinearOptimum, duals: boolean): CellArray {
  const line = [...optimum.x, optimum.fun, ...(duals ? [...optimum.ineqlin, ...optimum.eqlin] : [])];
  return cTable.length > 1 ? line.map((value) => [value]) : [line];
}

/** The program read and solved, `whole` marking its whole variables, spilled with the marginals when `duals`. */
function solved(args: string[], context: FunctionContext, whole: (count: number) => Read<boolean[]>, duals: Read<boolean>): FormulaValue {
  const cTable = tableArg(args, context, 0);
  const c = lineArg(cTable);
  if (isSpreadsheetErrorValue(c)) return c;
  const spec = programArgs(args, context, c);
  if (isSpreadsheetErrorValue(spec)) return spec;
  const flags = whole(c.length);
  if (isSpreadsheetErrorValue(flags)) return flags;
  if (isSpreadsheetErrorValue(duals)) return duals;
  const optimum = solveLinearProgram({ ...spec, whole: flags });
  return isSpreadsheetErrorValue(optimum) ? optimum : spilled(cTable, optimum, duals);
}

const linprogHandler: FunctionHandler = (args, context) =>
  solved(args, context, (count) => Array.from({ length: count }, () => false), booleanArg(args, context, LAST_INDEX));

const milpHandler: FunctionHandler = (args, context) => {
  const whole = (count: number): Read<boolean[]> =>
    isLeftOut(args, LAST_INDEX) ? Array.from({ length: count }, () => false) : integralityArg(tableArg(args, context, LAST_INDEX), count);
  return solved(args, context, whole, false);
};

const PROGRAM =
  'minimise c·x subject to A_ub·x ≤ b_ub and A_eq·x = b_eq (either pair may be left out), x within bounds: left out, every x 0 or more; one value, every lower bound; a (lower, upper) pair for every x, or one pair per x in n rows; a blank, "inf"/"-inf" or ±1E+308 is no bound. Blank cells in c, A and b are 0. Spills x, then the objective, along c\'s orientation';

functionRegistry.register({
  name: "LINPROG",
  handler: linprogHandler,
  minArgs: 1,
  maxArgs: 7,
  category: "Mathematical",
  spills: true,
  description: `A linear program as scipy's linprog(method="highs") states it: ${PROGRAM}; duals TRUE adds each inequality's and each equality's marginal (∂objective/∂b). #NUM! when infeasible or unbounded, #VALUE! when sizes disagree (not an Excel function)`,
  examples: ["LINPROG({-1,-2}, {1,1;1,3}, {4;6})", "LINPROG(B1:D1, B3:D6, F3:F6, , , 0, TRUE)"],
});

functionRegistry.register({
  name: "MILP",
  handler: milpHandler,
  minArgs: 1,
  maxArgs: 7,
  category: "Mathematical",
  spills: true,
  description: `A mixed-integer linear program as scipy's milp states it: ${PROGRAM}; integrality marks the whole variables (1) and the continuous ones (0), one value for all or one per x; solved exactly by branch and bound. #NUM! when infeasible, unbounded or past the work budget, #VALUE! when sizes disagree (not an Excel function)`,
  examples: ["MILP({-10,-13,-7,-8}, {3,4,2,3}, {7}, , , {0,1}, 1)", "MILP(B1:D1, B3:D6, F3:F6, , , 0, {1,1,0})"],
});
