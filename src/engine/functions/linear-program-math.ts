/**
 * LINPROG's and MILP's program, as scipy's linprog and milp state it: minimise c·x subject to A_ub·x ≤ b_ub,
 * A_eq·x = b_eq and a box per variable, some variables whole. It is turned into the simplex's form (maximise over
 * columns that are 0 or more) and solved there, with branch and bound for the whole variables. Pure.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import { solveWhole } from "./branch-and-bound-math";
import { scaledUpProgram, unscaledPrices, type ScaledProgram } from "./linear-program-scaling-math";
import { solveLinear, type LinearResult, type LinearRow } from "./simplex-math";
import { meetsStatedProgram } from "./stated-program-math";

/** Rows of coefficients and their right sides. */
export interface LinearRows {
  coefficients: number[][];
  rhs: number[];
}

/** A variable's box; ±Infinity where it has no bound. */
export interface VariableBound {
  lower: number;
  upper: number;
}

export interface LinearProgramSpec {
  c: number[];
  inequalities: LinearRows;
  equalities: LinearRows;
  bounds: VariableBound[];
  whole: boolean[];
}

/** The optimum: x, c·x, and scipy's marginals (∂fun/∂b) for each inequality and equality row; none for a whole program. */
export interface LinearOptimum {
  x: number[];
  fun: number;
  ineqlin: number[];
  eqlin: number[];
}

// Cell updates a whole search may spend, each pivot counted as the tableau's cells: past this it is #NUM!, so a large
// branch and bound cannot hang a recalculation.
export const LINEAR_WORK_BUDGET = 100_000_000;

/** A variable as program columns: x = offset + Σ sign·y over its columns, each y 0 or more. */
interface VariableColumns {
  offset: number;
  columns: { index: number; sign: number }[];
}

/** A whole variable's box rounded inward, so its column is whole exactly when it is. */
const roundedInward = (bound: VariableBound, whole: boolean): VariableBound =>
  whole ? { lower: Math.ceil(bound.lower), upper: Math.floor(bound.upper) } : bound;

/** One variable's columns, starting at column `first`: from its lower bound, down from its upper, or free as y⁺ − y⁻. */
function columnsOfBound(bound: VariableBound, first: number): VariableColumns {
  if (Number.isFinite(bound.lower)) return { offset: bound.lower, columns: [{ index: first, sign: 1 }] };
  if (Number.isFinite(bound.upper)) return { offset: bound.upper, columns: [{ index: first, sign: -1 }] };
  return {
    offset: 0,
    columns: [
      { index: first, sign: 1 },
      { index: first + 1, sign: -1 },
    ],
  };
}

/** Every variable's columns, numbered in order. */
function variableColumns(bounds: VariableBound[]): VariableColumns[] {
  const next = { column: 0 };
  return bounds.map((bound) => {
    const variable = columnsOfBound(bound, next.column);
    next.column += variable.columns.length;
    return variable;
  });
}

const columnCount = (variables: VariableColumns[]): number => variables.reduce((count, variable) => count + variable.columns.length, 0);

/** Weights over variables as weights over columns. */
function overColumns(weights: number[], variables: VariableColumns[]): number[] {
  const row = Array.from({ length: columnCount(variables) }, () => 0);
  variables.forEach((variable, at) => variable.columns.forEach(({ index, sign }) => (row[index] = sign * (weights[at] ?? 0))));
  return row;
}

const dot = (weights: number[], values: number[]): number => weights.reduce((total, weight, at) => total + weight * (values[at] ?? 0), 0);

/** A row over variables as one over columns, its right side less what the offsets contribute. */
function shiftedRow(weights: number[], rhs: number, op: LinearRow["op"], variables: VariableColumns[]): LinearRow {
  const offsets = variables.map((variable) => variable.offset);
  return { coefficients: overColumns(weights, variables), op, rhs: rhs - dot(weights, offsets) };
}

/** Each box with both sides finite as the row y ≤ upper − lower on its column. */
function boxRows(bounds: VariableBound[], variables: VariableColumns[]): LinearRow[] {
  return bounds.flatMap((bound, at): LinearRow[] => {
    if (!Number.isFinite(bound.lower) || !Number.isFinite(bound.upper)) return [];
    const weights = bounds.map((_, other) => (other === at ? 1 : 0));
    return [{ coefficients: overColumns(weights, variables), op: "<=", rhs: bound.upper - bound.lower }];
  });
}

/** The program's rows: the inequalities, the equalities, then the boxes. */
function programRows(spec: LinearProgramSpec, bounds: VariableBound[], variables: VariableColumns[]): LinearRow[] {
  const rows = (given: LinearRows, op: LinearRow["op"]): LinearRow[] =>
    given.coefficients.map((weights, at) => shiftedRow(weights, given.rhs[at] ?? 0, op, variables));
  return [...rows(spec.inequalities, "<="), ...rows(spec.equalities, "="), ...boxRows(bounds, variables)];
}

/** The whole variables' expressions over columns, for branch and bound. */
const wholeExpressions = (spec: LinearProgramSpec, variables: VariableColumns[]): number[][] =>
  spec.whole.flatMap((whole, at) =>
    whole
      ? [
          overColumns(
            spec.c.map((_, other) => (other === at ? 1 : 0)),
            variables,
          ),
        ]
      : [],
  );

/** A stop that meters each pivot as `cells` updates and stops once the budget is spent. */
function budgetStop(cells: number, meter: WorkMeter): () => boolean {
  const spent = { cells: 0 };
  return () => {
    meter(cells);
    spent.cells += cells;
    return spent.cells > LINEAR_WORK_BUDGET;
  };
}

const unsigned = (value: number): number => (value === 0 ? 0 : value);

/** How far a point may miss a stated row, as a share of the row's own size. */
const STATED_TOLERANCE = 1e-9;

type OptimalResult = Extract<LinearResult, { kind: "optimal" }>;

/** Each variable's value from its columns, before whole ones are rounded. */
const pointOf = (variables: VariableColumns[], result: OptimalResult): number[] =>
  variables.map((variable) => variable.offset + variable.columns.reduce((total, { index, sign }) => total + sign * (result.x[index] ?? 0), 0));

/** The optimum over variables from the program's: x from the columns (whole ones rounded), c·x, and the marginals in
 *  the given program's units. */
function optimumOf(spec: LinearProgramSpec, variables: VariableColumns[], result: OptimalResult, scaled: ScaledProgram): LinearOptimum {
  const x = pointOf(variables, result).map((value, at) => unsigned(spec.whole[at] === true ? Math.round(value) : value));
  const marginals = unscaledPrices(result.prices?.rows ?? [], scaled).map((price) => unsigned(-price));
  const inequalityCount = spec.inequalities.coefficients.length;
  const ineqlin = spec.whole.some(Boolean) ? [] : marginals.slice(0, inequalityCount);
  const eqlin = spec.whole.some(Boolean) ? [] : marginals.slice(inequalityCount, inequalityCount + spec.equalities.coefficients.length);
  return { x, fun: unsigned(dot(spec.c, x)), ineqlin, eqlin };
}

/** The program solved: its optimum, or #NUM! when it is infeasible, unbounded, or past the work budget, or when both
 *  the simplex's point and the answer from it (whole variables rounded) miss a stated row or bound by more than that
 *  row's own share: the simplex's own test is scaled by the largest right side of all, which can excuse such a miss. */
export function solveLinearProgram(spec: LinearProgramSpec, meter: WorkMeter = unmetered): LinearOptimum | SpreadsheetError {
  const bounds = spec.bounds.map((bound, at) => roundedInward(bound, spec.whole[at] === true));
  if (bounds.some((bound) => !(bound.lower <= bound.upper))) return NUM_ERROR;
  const variables = variableColumns(bounds);
  const rows = programRows(spec, bounds, variables);
  const scaled = scaledUpProgram({ objective: overColumns(spec.c, variables).map((weight) => -weight), rows });
  const { program } = scaled;
  const stopped = budgetStop((rows.length + 1) * (columnCount(variables) + 2 * rows.length + 1), meter);
  const wholes = wholeExpressions(spec, variables);
  const result = wholes.length > 0 ? solveWhole(program, wholes, stopped) : solveLinear(program, stopped);
  if (result.kind !== "optimal") return NUM_ERROR;
  const optimum = optimumOf(spec, variables, result, scaled);
  const meets = (x: number[]): boolean => meetsStatedProgram(spec, x, STATED_TOLERANCE);
  const point = pointOf(variables, result);
  const rounded = optimum.x.some((value, at) => value !== point[at]);
  if (!meets(point) && !(rounded && meets(optimum.x))) return NUM_ERROR;
  return [...optimum.x, optimum.fun].every(Number.isFinite) ? optimum : NUM_ERROR;
}
