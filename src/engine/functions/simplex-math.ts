// A linear program solved by the two-phase simplex method on a dense tableau, with Bland's rule so
// it never cycles: the same problem always takes the same pivots and gives the same answer. Each row carries a bound on
// its rounding, so a value that is small but sure (a row of tiny coefficients, a tiny cost) is not taken for zero.

import { meetsEveryRow } from "./simplex-feasibility-math";
import { dividedRow, eliminatedRow, isSurelyPositive, isTie, quotientNoise, sumNoise } from "./simplex-noise-math";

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

/** Past this a pivot entry or a reduced cost counts as nonzero whatever its error bound; a row may miss by this share of its terms. */
const SIMPLEX_TOLERANCE = 1e-9;
/** At most this many pivots in each phase. */
const SIMPLEX_PIVOTS = 5_000;

/** Rows with the right-hand side last; `basis[i]` is the column basic in row i; `noise` bounds each cell's rounding. */
interface Tableau {
  rows: number[][];
  basis: number[];
  noise: number[][];
}

/** Told each pivot's cost in tableau cells before it is made; true stops the search. */
export type SimplexStop = (cells: number) => boolean;

const tableauCells = (tableau: Tableau, width: number): number => tableau.rows.length * (width + 1);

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
  return { tableau: { rows: tableauRows, basis, noise: tableauRows.map((cells) => cells.map(() => 0)) }, width, artificials, columns };
}

/** The tableau after a pivot on (row, column): that column made basic in that row, each cell's error bound carried. */
function pivot(tableau: Tableau, row: number, column: number): Tableau {
  const divided = dividedRow({ cells: tableau.rows[row] ?? [], noise: tableau.noise[row] ?? [] }, column);
  const updated = tableau.rows.map((cells, index) => (index === row ? divided : eliminatedRow({ cells, noise: tableau.noise[index] ?? [] }, column, divided)));
  return {
    rows: updated.map((each) => each.cells),
    basis: tableau.basis.map((basic, index) => (index === row ? column : basic)),
    noise: updated.map((each) => each.noise),
  };
}

/** Each column's reduced cost for maximising `costs`: how much the objective gains per unit of it. */
function reducedCosts(tableau: Tableau, costs: number[], width: number): number[] {
  return Array.from({ length: width }, (_, column) =>
    tableau.rows.reduce((cost, cells, index) => cost - (costs[tableau.basis[index] ?? 0] ?? 0) * (cells[column] ?? 0), costs[column] ?? 0),
  );
}

/** The error bound of a column's reduced cost: each basic cost times its row's bound, and the rounding of the sum. */
function reducedCostNoise(tableau: Tableau, costs: number[], column: number): number {
  const basicCost = (index: number): number => costs[tableau.basis[index] ?? 0] ?? 0;
  const terms = [costs[column] ?? 0, ...tableau.rows.map((cells, index) => basicCost(index) * (cells[column] ?? 0))];
  return sumNoise(
    terms,
    tableau.noise.map((noise, index) => Math.abs(basicCost(index)) * (noise[column] ?? 0)),
  );
}

/** Bland's entering column: the first allowed one that surely gains, or null at an optimum. */
function enteringColumn(tableau: Tableau, costs: number[], width: number, allowed: (column: number) => boolean): number | null {
  const gains = (cost: number, column: number): boolean =>
    cost > SIMPLEX_TOLERANCE || (cost > 0 && isSurelyPositive(cost, reducedCostNoise(tableau, costs, column), SIMPLEX_TOLERANCE));
  const index = reducedCosts(tableau, costs, width).findIndex((cost, column) => allowed(column) && gains(cost, column));
  return index < 0 ? null : index;
}

/** One row's ratio in the ratio test, with its error bound. */
interface RatioCandidate {
  row: number;
  basic: number;
  ratio: { value: number; noise: number };
}

function ratioOf(tableau: Tableau, row: number, column: number, width: number): RatioCandidate {
  const rhs = { value: tableau.rows[row]?.[width] ?? 0, noise: tableau.noise[row]?.[width] ?? 0 };
  const entry = { value: tableau.rows[row]?.[column] ?? 0, noise: tableau.noise[row]?.[column] ?? 0 };
  return { row, basic: tableau.basis[row] ?? 0, ratio: { value: rhs.value / entry.value, noise: quotientNoise(rhs, entry) } };
}

/** The better of two rows for the ratio test: the surely smaller ratio, and between ratios equal within their rounding,
 *  the smaller basic column. */
function betterRatio(chosen: RatioCandidate | null, candidate: RatioCandidate): RatioCandidate {
  if (chosen === null) return candidate;
  if (isTie(candidate.ratio, chosen.ratio, SIMPLEX_TOLERANCE)) return candidate.basic < chosen.basic ? candidate : chosen;
  return candidate.ratio.value < chosen.ratio.value ? candidate : chosen;
}

/** The leaving row by the ratio test, ties to the smallest basic column; null when the column is unbounded. */
function leavingRow(tableau: Tableau, column: number, width: number): number | null {
  const candidates = tableau.rows.flatMap((cells, row) =>
    isSurelyPositive(cells[column] ?? 0, tableau.noise[row]?.[column] ?? 0, SIMPLEX_TOLERANCE) ? [ratioOf(tableau, row, column, width)] : [],
  );
  return candidates.reduce<RatioCandidate | null>(betterRatio, null)?.row ?? null;
}

type PhaseEnd = { kind: "optimal"; tableau: Tableau } | { kind: "unbounded" } | { kind: "limit" };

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

/** The tableau with each artificial still basic at 0: phase one judged what it holds to be rounding, and a value left there
 *  would move every other basic value when the artificial is pivoted out. */
const artificialsZeroed = (tableau: Tableau, isArtificial: (column: number) => boolean, width: number): Tableau => ({
  ...tableau,
  rows: tableau.rows.map((cells, index) => (isArtificial(tableau.basis[index] ?? 0) ? cells.map((value, at) => (at === width ? 0 : value)) : cells)),
});

const withoutRow = (tableau: Tableau, row: number): Tableau => ({
  rows: tableau.rows.filter((_, at) => at !== row),
  basis: tableau.basis.filter((_, at) => at !== row),
  noise: tableau.noise.filter((_, at) => at !== row),
});

/** The tableau with no artificial column basic: each is pivoted out, or its row dropped when the row is redundant; null
 *  when `stopped` ends it. */
function withoutArtificials(tableau: Tableau, isArtificial: (column: number) => boolean, width: number, stopped: SimplexStop): Tableau | null {
  return tableau.basis.reduce<Tableau | null>(
    (current, _, original) => {
      if (current === null) return null;
      const row = current.rows.length - (tableau.rows.length - original);
      if (!isArtificial(current.basis[row] ?? 0)) return current;
      const noise = current.noise[row] ?? [];
      const column = (current.rows[row] ?? []).findIndex(
        (value, at) => at < width && !isArtificial(at) && isSurelyPositive(Math.abs(value), noise[at] ?? 0, SIMPLEX_TOLERANCE),
      );
      if (column < 0) return withoutRow(current, row);
      return stopped(tableauCells(current, width)) ? null : pivot(current, row, column);
    },
    artificialsZeroed(tableau, isArtificial, width),
  );
}

/** The variables' values at a tableau: a basic one is its row's right-hand side, any other 0. */
function solutionOf(tableau: Tableau, variables: number, width: number): number[] {
  return Array.from({ length: variables }, (_, column) => {
    const row = tableau.basis.indexOf(column);
    return row < 0 ? 0 : (tableau.rows[row]?.[width] ?? 0);
  });
}

/** The structural variables' values at a tableau and each one's error bound: its row's bound when basic, else 0. */
function noiseOf(tableau: Tableau, variables: number, width: number): number[] {
  return Array.from({ length: variables }, (_, column) => {
    const row = tableau.basis.indexOf(column);
    return row < 0 ? 0 : (tableau.noise[row]?.[width] ?? 0);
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

/** Whether phase one ended at a point every row accepts in its own terms. */
function meetsRowsAt(rows: LinearRow[], tableau: Tableau, variables: number, width: number): boolean {
  return meetsEveryRow(rows, solutionOf(tableau, variables, width), noiseOf(tableau, variables, width), SIMPLEX_TOLERANCE);
}

/** Maximise the program's objective over x ≥ 0: optimal with x, or why there is no optimum (limit when `stopped` says so). */
export function solveLinear(program: LinearProgram, stopped: SimplexStop = () => false): LinearResult {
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
  if (!meetsRowsAt(rows, phaseOne.tableau, variables, width)) return { kind: "infeasible" };
  const start = withoutArtificials(phaseOne.tableau, isArtificial, width, stopped);
  if (start === null) return { kind: "limit" };
  const costs = Array.from({ length: width }, (_, column) => (column < variables ? (program.objective[column] ?? 0) : 0));
  const phaseTwo = runPhase(start, costs, width, (column) => !isArtificial(column), stopped);
  return phaseTwo.kind === "optimal" ? optimumOf(program, phaseTwo.tableau, costs, width, columns) : phaseTwo;
}
