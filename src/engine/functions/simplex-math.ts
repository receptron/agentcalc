// A linear program solved by the two-phase simplex method on a dense tableau, with Bland's rule so
// it never cycles: the same problem always takes the same pivots and gives the same answer. It works on the program
// shifted by powers of two to unit rows, columns and objective, so its tolerances are relative to each.

import { meetsEveryRow } from "./simplex-feasibility-math";
import { programScaling, scaledProgram, unscaledResult } from "./simplex-scaling-math";

/** One constraint: coefficients · x op rhs. */
export interface LinearRow {
  coefficients: number[];
  op: "<=" | ">=" | "=";
  rhs: number;
}

/** Maximise objective · x over x ≥ 0 subject to the rows. */
export interface LinearProgram {
  objective: number[];
  rows: LinearRow[];
}

/** At an optimum: each row's price, the objective's gain per unit its right-hand side rises, and each variable's reduced cost,
 *  its gain per unit the variable is forced up from 0. */
export interface LinearPrices {
  rows: number[];
  variables: number[];
}

export type LinearResult =
  { kind: "optimal"; x: number[]; value: number; prices?: LinearPrices } | { kind: "infeasible" } | { kind: "unbounded" } | { kind: "limit" };

/** How close to zero counts as zero in a pivot or a reduced cost of the scaled program, and a row's share of rounding. */
const SIMPLEX_TOLERANCE = 1e-9;
/** At most this many pivots in each phase. */
const SIMPLEX_PIVOTS = 5_000;

/** Rows with the right-hand side last; `basis[i]` is the column basic in row i. */
interface Tableau {
  rows: number[][];
  basis: number[];
}

/** A row made to have a right-hand side of 0 or more, its comparison turned round when it is flipped. */
function nonNegativeRhs(row: LinearRow): LinearRow {
  if (row.rhs >= 0) return row;
  const op = row.op === "<=" ? ">=" : row.op === ">=" ? "<=" : "=";
  return { coefficients: row.coefficients.map((value) => -value), op, rhs: -row.rhs };
}

/** Which extra columns each row takes: a slack (+1) or surplus (−1), and an artificial. */
interface RowColumns {
  slack: number | null;
  slackSign: number;
  artificial: number | null;
}

function extraColumns(rows: LinearRow[], variables: number): { columns: RowColumns[]; width: number; artificials: number[] } {
  const slackCount = rows.filter((row) => row.op !== "=").length;
  const state = { slack: variables, artificial: variables + slackCount };
  const columns = rows.map((row): RowColumns => {
    const slack = row.op === "=" ? null : state.slack++;
    const artificial = row.op === "<=" ? null : state.artificial++;
    return { slack, slackSign: row.op === ">=" ? -1 : 1, artificial };
  });
  const artificials = columns.flatMap((column) => (column.artificial === null ? [] : [column.artificial]));
  return { columns, width: state.artificial, artificials };
}

/** The starting tableau: each row's slack, or else its artificial, basic. */
function initialTableau(rows: LinearRow[], variables: number): { tableau: Tableau; width: number; artificials: number[]; columns: RowColumns[] } {
  const { columns, width, artificials } = extraColumns(rows, variables);
  const tableauRows = rows.map((row, index) => {
    const cells = Array.from({ length: width + 1 }, (_, column) => (column < variables ? (row.coefficients[column] ?? 0) : 0));
    const extra = columns[index];
    if (extra?.slack !== null && extra?.slack !== undefined) cells[extra.slack] = extra.slackSign;
    if (extra?.artificial !== null && extra?.artificial !== undefined) cells[extra.artificial] = 1;
    cells[width] = row.rhs;
    return cells;
  });
  const basis = columns.map((column) => column.artificial ?? column.slack ?? 0);
  return { tableau: { rows: tableauRows, basis }, width, artificials, columns };
}

/** The tableau after a pivot on (row, column): that column made basic in that row. */
function pivot(tableau: Tableau, row: number, column: number): Tableau {
  const pivotRow = tableau.rows[row] ?? [];
  const scale = pivotRow[column] ?? 1;
  const scaled = pivotRow.map((value) => value / scale);
  const rows = tableau.rows.map((cells, index) => {
    if (index === row) return scaled;
    const factor = cells[column] ?? 0;
    return factor === 0 ? cells : cells.map((value, at) => value - factor * (scaled[at] ?? 0));
  });
  return { rows, basis: tableau.basis.map((basic, index) => (index === row ? column : basic)) };
}

/** Each column's reduced cost for maximising `costs`: how much the objective gains per unit of it. */
function reducedCosts(tableau: Tableau, costs: number[], width: number): number[] {
  return Array.from({ length: width }, (_, column) =>
    tableau.rows.reduce((cost, cells, index) => cost - (costs[tableau.basis[index] ?? 0] ?? 0) * (cells[column] ?? 0), costs[column] ?? 0),
  );
}

/** Bland's entering column: the first allowed one that gains, or null at an optimum. */
function enteringColumn(tableau: Tableau, costs: number[], width: number, allowed: (column: number) => boolean): number | null {
  const index = reducedCosts(tableau, costs, width).findIndex((cost, column) => allowed(column) && cost > SIMPLEX_TOLERANCE);
  return index < 0 ? null : index;
}

/** The leaving row by the ratio test, ties to the smallest basic column; null when the column is unbounded. */
function leavingRow(tableau: Tableau, column: number, width: number): number | null {
  const candidates = tableau.rows.flatMap((cells, row) => {
    const entry = cells[column] ?? 0;
    return entry > SIMPLEX_TOLERANCE ? [{ row, ratio: (cells[width] ?? 0) / entry, basic: tableau.basis[row] ?? 0 }] : [];
  });
  const best = candidates.reduce<(typeof candidates)[number] | null>((chosen, candidate) => {
    if (chosen === null || candidate.ratio < chosen.ratio - SIMPLEX_TOLERANCE) return candidate;
    return Math.abs(candidate.ratio - chosen.ratio) <= SIMPLEX_TOLERANCE && candidate.basic < chosen.basic ? candidate : chosen;
  }, null);
  return best === null ? null : best.row;
}

type PhaseEnd = { kind: "optimal"; tableau: Tableau } | { kind: "unbounded" } | { kind: "limit" };

/** Told each pivot's cost in tableau cells before it is made; true stops the search. */
export type SimplexStop = (cells: number) => boolean;

const tableauCells = (tableau: Tableau, width: number): number => tableau.rows.length * (width + 1);

/** Pivots until no allowed column gains, at most SIMPLEX_PIVOTS of them and while `stopped` allows. */
function runPhase(start: Tableau, costs: number[], width: number, allowed: (column: number) => boolean, stopped: SimplexStop): PhaseEnd {
  const state = { tableau: start };
  for (let step = 0; step < SIMPLEX_PIVOTS; step += 1) {
    if (stopped(tableauCells(state.tableau, width))) return { kind: "limit" };
    const column = enteringColumn(state.tableau, costs, width, allowed);
    if (column === null) return { kind: "optimal", tableau: state.tableau };
    const row = leavingRow(state.tableau, column, width);
    if (row === null) return { kind: "unbounded" };
    state.tableau = pivot(state.tableau, row, column);
  }
  return { kind: "limit" };
}

/** The tableau with no artificial column basic: each is pivoted out, or its row dropped when the row is redundant. */
function withoutArtificials(tableau: Tableau, isArtificial: (column: number) => boolean, width: number): Tableau {
  return tableau.basis.reduce<Tableau>((current, _, original) => {
    const row = current.rows.length - (tableau.rows.length - original);
    const basic = current.basis[row] ?? 0;
    if (!isArtificial(basic)) return current;
    const cells = current.rows[row] ?? [];
    const column = cells.findIndex((value, at) => at < width && !isArtificial(at) && Math.abs(value) > SIMPLEX_TOLERANCE);
    if (column >= 0) return pivot(current, row, column);
    return { rows: current.rows.filter((__, at) => at !== row), basis: current.basis.filter((__, at) => at !== row) };
  }, tableau);
}

/** The variables' values at a tableau: a basic one is its row's right-hand side, any other 0. */
function solutionOf(tableau: Tableau, variables: number, width: number): number[] {
  return Array.from({ length: variables }, (_, column) => {
    const row = tableau.basis.indexOf(column);
    return row < 0 ? 0 : (tableau.rows[row]?.[width] ?? 0);
  });
}

/** Each row's price from the reduced cost of its slack, surplus or artificial column, negated for a row flipped to a right side of 0 or more. */
function rowPrices(costs: number[], columns: RowColumns[], flipped: boolean[]): number[] {
  return columns.map((column, index) => {
    const price = column.slack === null ? -(costs[column.artificial ?? -1] ?? 0) : -column.slackSign * (costs[column.slack] ?? 0);
    return flipped[index] === true ? -price : price;
  });
}

/** The optimum at the final tableau: the variables' values, the objective there, and the prices. */
function optimumOf(program: LinearProgram, tableau: Tableau, costs: number[], width: number, rowColumns: RowColumns[]): LinearResult {
  const variables = program.objective.length;
  const x = solutionOf(tableau, variables, width);
  const reduced = reducedCosts(tableau, costs, width);
  const prices = {
    rows: rowPrices(
      reduced,
      rowColumns,
      program.rows.map((row) => row.rhs < 0),
    ),
    variables: reduced.slice(0, variables),
  };
  return { kind: "optimal", x, value: x.reduce((total, value, index) => total + value * (program.objective[index] ?? 0), 0), prices };
}

/** The two phases on a program already scaled: infeasible when phase one ends at a point some row rejects in its own terms. */
function solveScaled(program: LinearProgram, stopped: SimplexStop): LinearResult {
  const variables = program.objective.length;
  const rows = program.rows.map(nonNegativeRhs);
  const { tableau, width, artificials, columns } = initialTableau(rows, variables);
  const isArtificial = (column: number): boolean => artificials.includes(column);
  const phaseOne = runPhase(
    tableau,
    Array.from({ length: width }, (_, column) => (isArtificial(column) ? -1 : 0)),
    width,
    () => true,
    stopped,
  );
  if (phaseOne.kind !== "optimal") return { kind: "limit" };
  if (!meetsEveryRow(rows, solutionOf(phaseOne.tableau, variables, width), SIMPLEX_TOLERANCE)) return { kind: "infeasible" };
  const costs = Array.from({ length: width }, (_, column) => (column < variables ? (program.objective[column] ?? 0) : 0));
  const phaseTwo = runPhase(withoutArtificials(phaseOne.tableau, isArtificial, width), costs, width, (column) => !isArtificial(column), stopped);
  return phaseTwo.kind === "optimal" ? optimumOf(program, phaseTwo.tableau, costs, width, columns) : phaseTwo;
}

/** Maximise the program's objective over x ≥ 0: optimal with x, or why there is no optimum (limit when `stopped` says so). */
export function solveLinear(program: LinearProgram, stopped: SimplexStop = () => false): LinearResult {
  const scaling = programScaling(program);
  return unscaledResult(solveScaled(scaledProgram(program, scaling), stopped), program, scaling);
}
