/**
 * QUADPROG: not an Excel or Google Sheets function; a convex quadratic program, minimise ½·xᵀ·Q·x + c·x under
 * LINPROG's rows and bounds, solved live in the sheet. The rule lives in quadratic-program-math.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellArray } from "../types";
import { lineArg, matrixArg } from "./linear-program-args";
import { programArgs } from "./linear-program-table-args";
import { solveQuadraticProgram, type QuadraticOptimum } from "./quadratic-program-math";
import { tableArg } from "./table-args";

/** x, then the objective: down a column when c is one, else along a row. */
function spilled(cTable: CellArray, optimum: QuadraticOptimum): CellArray {
  const line = [...optimum.x, optimum.fun];
  return cTable.length > 1 ? line.map((value) => [value]) : [line];
}

const quadprogHandler: FunctionHandler = (args, context) => {
  const programArgsAfterQ = args.slice(1);
  const cTable = tableArg(programArgsAfterQ, context, 0);
  const c = lineArg(cTable);
  if (isSpreadsheetErrorValue(c)) return c;
  if (c.length === 0) return VALUE_ERROR;
  const qTable = tableArg(args, context, 0);
  if (qTable.length !== c.length) return VALUE_ERROR;
  const q = matrixArg(qTable, c.length);
  if (isSpreadsheetErrorValue(q)) return q;
  const spec = programArgs(programArgsAfterQ, context, c);
  if (isSpreadsheetErrorValue(spec)) return spec;
  const optimum = solveQuadraticProgram({ ...spec, q }, { certifyRoundingRelease: true });
  return isSpreadsheetErrorValue(optimum) ? optimum : spilled(cTable, optimum);
};

functionRegistry.register({
  name: "QUADPROG",
  handler: quadprogHandler,
  minArgs: 2,
  maxArgs: 7,
  category: "Mathematical",
  spills: true,
  description:
    'A convex quadratic program: minimise ½·xᵀ·Q·x + c·x subject to A_ub·x ≤ b_ub and A_eq·x = b_eq (either pair may be left out), x within bounds, Q symmetric positive semidefinite with one row and column per x. The arguments after Q are LINPROG\'s: bounds left out, every x 0 or more; one value, every lower bound; a (lower, upper) pair for every x, or one pair per x in n rows; a blank, "inf"/"-inf" or ±1E+308 is no bound (a lower bound of "inf" or an upper of "-inf" is #VALUE!). Blank cells are 0. Spills x, then the objective, along c\'s orientation; solved by an active-set search. #N/A when infeasible, #NUM! when unbounded, when Q is not positive semidefinite, or past the move or work budget of the search, #VALUE! when sizes disagree or Q is not symmetric; deciding entries more than about 1E8 apart, or within about 1E±150 of overflow or underflow, may answer as a nearby program would, and a row slack by less than about 1E-10 × its coefficient ratio of its terms may be read as active (not an Excel function)',
  examples: ["QUADPROG({2,0;0,2}, {-2,-5}, {1,2}, {3})", "QUADPROG(2*COVMATRIX(B2:F253), {0,0,0,0,0}, , , {1,1,1,1,1}, 1, {0,1})"],
});
