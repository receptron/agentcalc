/**
 * LINPROG and MILP: not Excel or Google Sheets functions; a linear program and a mixed-integer one as scipy's
 * linprog and milp state them, solved live in the sheet by the simplex and branch and bound the Solver tool uses.
 * The rules live in linear-program-math.ts and linear-program-args.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { CellArray, FormulaValue } from "../types";
import { integralityArg, lineArg } from "./linear-program-args";
import { solveLinearProgram, type LinearOptimum } from "./linear-program-math";
import { programArgs } from "./linear-program-table-args";
import { booleanArg, isLeftOut, tableArg, type Read } from "./table-args";

const LAST_INDEX = 6;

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
