/**
 * ODE.BVP: not an Excel or Google Sheets function; solves a two-point boundary-value problem y' = f(x, y),
 * bc(y(a), y(b)) = 0 given as LAMBDAs, as scipy's solve_bvp does. The rules live in bvp-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellArray, FormulaValue } from "../types";
import { MAX_NODES, meshFits, solveBvp, type BoundaryResiduals } from "./bvp-math";
import { tableCallee } from "./let-lambda";
import { derivativesAnswer } from "./ode";
import type { Derivatives } from "./ode-math";
import { allRead, numberCellsArg, numbersArg, optionalNumberArg, type Read } from "./table-args";

// solve_bvp's default tol.
const DEFAULT_TOL = 1e-3;
const [BC_INDEX, MESH_INDEX, GUESS_INDEX, TOL_INDEX] = [1, 2, 3, 4];
// The most components a single-number guess is tried with.
const MAX_PROBED_COMPONENTS = 16;

type Callee = (tables: CellArray[]) => FormulaValue;

/** The smallest component count the LAMBDA answers one number per component for, at the first point and the guess;
 *  when none fits, the LAMBDA's own error if it answers the same one at every count, else #VALUE!. */
function componentCount(callee: Callee, x: number, value: number): Read<number> {
  const counts = Array.from({ length: MAX_PROBED_COMPONENTS }, (_, index) => index + 1);
  const answers = counts.map((count) => derivativesAnswer(callee([[[x]], [Array.from({ length: count }, () => value)]]), count));
  const fits = answers.findIndex((answer) => !isSpreadsheetErrorValue(answer));
  if (fits !== -1) return fits + 1;
  const codes = new Set(answers.map(String));
  const [first] = answers;
  return codes.size === 1 && first !== undefined && isSpreadsheetErrorValue(first) ? first : VALUE_ERROR;
}

/** The guess as a row per mesh point: one number for every component, one row of components, or a row per point. */
function guessRows(grid: number[][], mesh: readonly number[], callee: Callee): Read<number[][]> {
  const [first = [], ...rest] = grid;
  if (rest.length === 0 && first.length === 1) {
    const count = componentCount(callee, mesh[0] ?? 0, first[0] ?? 0);
    return isSpreadsheetErrorValue(count) ? count : mesh.map(() => Array.from({ length: count }, () => first[0] ?? 0));
  }
  if (grid.length === mesh.length) return grid;
  return rest.length === 0 ? mesh.map(() => [...first]) : VALUE_ERROR;
}

interface BvpProblem {
  f: Derivatives;
  bc: BoundaryResiduals;
  mesh: number[];
  guess: number[][];
  tol: number;
}

/** The two LAMBDAs, of (x, y) and of (ya, yb), each answering one number per component. */
function functionsOf(callee: Callee, bc: Callee, count: number): Pick<BvpProblem, "f" | "bc"> {
  return {
    f: (x, y) => derivativesAnswer(callee([[[x]], [[...y]]]), count),
    bc: (ya, yb) => derivativesAnswer(bc([[[...ya]], [[...yb]]]), count),
  };
}

/** The first error in validation order: the two LAMBDAs, the mesh, the guess, the tolerance (#NUM! below 0), a mesh
 *  solve_bvp refuses (#NUM!), then the guess's shape. */
function problemArgs(args: string[], context: FunctionContext): Read<BvpProblem> {
  const callee = tableCallee(requiredArg(context, args, 0), 2, context);
  if (isSpreadsheetErrorValue(callee)) return callee;
  const bc = tableCallee(requiredArg(context, args, BC_INDEX), 2, context);
  if (isSpreadsheetErrorValue(bc)) return bc;
  const mesh = numbersArg(args, context, MESH_INDEX);
  if (isSpreadsheetErrorValue(mesh)) return mesh;
  const grid = allRead(numberCellsArg(args, context, GUESS_INDEX).map(allRead));
  if (isSpreadsheetErrorValue(grid)) return grid;
  const tol = optionalNumberArg(args, context, TOL_INDEX, DEFAULT_TOL);
  if (isSpreadsheetErrorValue(tol)) return tol;
  if (tol < 0 || !meshFits(mesh) || mesh.length > MAX_NODES) return NUM_ERROR;
  const guess = guessRows(grid, mesh, callee);
  if (isSpreadsheetErrorValue(guess)) return guess;
  return { ...functionsOf(callee, bc, guess[0]?.length ?? 0), mesh, guess, tol };
}

// ODE.BVP(lambda, bc, x_mesh, y_guess, [tolerance]): a row per mesh point, x then each component.
const odeBvpHandler: FunctionHandler = (args, context) => {
  const problem = problemArgs(args, context);
  if (isSpreadsheetErrorValue(problem)) return problem;
  const rows = solveBvp(problem.f, problem.bc, problem.mesh, problem.guess, problem.tol);
  return isSpreadsheetErrorValue(rows) ? rows : rows.map((y, j) => [problem.mesh[j] ?? 0].concat(y));
};

functionRegistry.register({
  name: "ODE.BVP",
  handler: odeBvpHandler,
  minArgs: 4,
  maxArgs: 5,
  category: "Mathematical",
  spills: true,
  description:
    "Solves the boundary-value problem dy/dx = f(x, y), bc(y(a), y(b)) = 0 over x_mesh by 4th-order collocation with mesh refinement, as scipy's solve_bvp: lambda is LAMBDA(x, y, …) taking y as a row and answering the derivatives, bc is LAMBDA(ya, yb, …) answering one residual per component; y_guess is one number for every component, a row of components or a row per mesh point; spills x and each component at each point of x_mesh; tolerance 1E-3 by default; #NUM! when it does not converge within 1000 mesh nodes, the collocation system is singular or the mesh is not strictly increasing (not an Excel function)",
  examples: ["ODE.BVP(LAMBDA(x, y, HSTACK(INDEX(y, 2), -INDEX(y, 1))), LAMBDA(ya, yb, HSTACK(INDEX(ya, 1), INDEX(yb, 1) - 1)), SEQUENCE(11, 1, 0, 0.1), 0)"],
});
