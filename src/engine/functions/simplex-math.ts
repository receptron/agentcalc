// A linear program solved by the two-phase simplex method on a dense tableau, with Bland's rule and a cap on pivots: the
// same problem always takes the same pivots and gives the same answer. Each cell carries a bound on its rounding. In the
// first solve the bounds decide no pivot; they say whether its answer meets every row. An answer in doubt is weighed
// against a second solve on the program shifted to unit scale (see simplex-choice-math.ts).

import { chosenResult, type Attempt, type Doubt } from "./simplex-choice-math";
import { isCertifiedRay } from "./simplex-certificate-math";
import { isFeasibleEnd } from "./simplex-feasibility-math";
import { dividedRow, eliminatedRow, isBeyondNoise, SURE, sumNoise } from "./simplex-noise-math";
import { programScaling, scaledProgram, unscaledRay, unscaledResult } from "./simplex-scaling-math";

/** One constraint: coefficients · x op rhs. */
export interface LinearRow {
  coefficients: number[];
  op: "<=" | ">=" | "=";
  rhs: number;
  /** The size of the terms the variables' lower bounds moved into the right side, so the row is judged at its stated size. */
  shiftedSize?: number;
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

/** How close to zero counts as zero in a pivot or a reduced cost; a phase-one total's and a row's share of slack. */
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
  return { ...row, coefficients: row.coefficients.map((value) => -value), op, rhs: -row.rhs };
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

/** Each starting row's error bounds: 0, as given. The rows share one row of zeros, which is never written. */
function initialNoise(rows: LinearRow[], width: number): number[][] {
  const exact = Array.from({ length: width + 1 }, () => 0);
  return rows.map(() => exact);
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
  return { tableau: { rows: tableauRows, basis, noise: initialNoise(rows, width) }, width, artificials, columns };
}

/** The tableau after a pivot on (row, column): that column made basic in that row, each cell's error bound carried. */
function pivot(tableau: Tableau, row: number, column: number): Tableau {
  const divided = dividedRow({ cells: tableau.rows[row] ?? [], noise: tableau.noise[row] ?? [] }, column);
  const updated = tableau.rows.map((cells, index) => (index === row ? divided : eliminatedRow({ cells, noise: tableau.noise[index] ?? [] }, column, divided)));
  return {
    ...tableau,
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

/** The error bound of a column's reduced cost: each basic cost times its cell's bound, and the rounding of the sum. */
function reducedCostNoise(tableau: Tableau, costs: number[], column: number): number {
  const basicCost = (index: number): number => costs[tableau.basis[index] ?? 0] ?? 0;
  const terms = [costs[column] ?? 0, ...tableau.rows.map((cells, index) => basicCost(index) * (cells[column] ?? 0))];
  return sumNoise(
    terms,
    tableau.noise.map((cells, index) => Math.abs(basicCost(index)) * (cells[column] ?? 0)),
  );
}

/** Which reduced cost counts as a gain: past the tolerance (the first solve), or also past its own rounding however
 *  small (the second, whose answer stands only where it surely gains). */
type GainRule = "tolerance" | "evidence";

/** Bland's entering column: the first allowed one that gains, or null at an optimum. */
function enteringColumn(tableau: Tableau, costs: number[], width: number, allowed: (column: number) => boolean, rule: GainRule): number | null {
  const gains = (cost: number, column: number): boolean =>
    cost > SIMPLEX_TOLERANCE || (rule === "evidence" && isBeyondNoise(cost, reducedCostNoise(tableau, costs, column)));
  const index = reducedCosts(tableau, costs, width).findIndex((cost, column) => allowed(column) && gains(cost, column));
  return index < 0 ? null : index;
}

/** Whether an allowed column may still gain at an optimum: surely, by no more than the tolerance, or by more than the
 *  tolerance once its reduced cost's rounding is allowed. */
function hasSmallGain(tableau: Tableau, costs: number[], width: number, allowed: (column: number) => boolean): boolean {
  return reducedCosts(tableau, costs, width).some((cost, column) => {
    if (!allowed(column)) return false;
    const noise = reducedCostNoise(tableau, costs, column);
    return isBeyondNoise(cost, noise) || cost + SURE * noise > SIMPLEX_TOLERANCE;
  });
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

/** How one solve runs: its gain rule and the work budget's stop. */
interface SolveRules {
  rule: GainRule;
  stopped: SimplexStop;
}

/** A phase's end; at a ray, the direction the entering column moves every column. */
type PhaseEnd = { kind: "optimal"; tableau: Tableau } | { kind: "unbounded"; ray: number[] } | { kind: "limit" };

/** The direction an entering column moves the columns: itself up by 1, each basic column down by its entry. */
function rayOf(tableau: Tableau, column: number, width: number): number[] {
  const ray = Array.from({ length: width }, (_, at): number => (at === column ? 1 : 0));
  tableau.basis.forEach((basic, row) => {
    ray[basic] = -(tableau.rows[row]?.[column] ?? 0);
  });
  return ray;
}

/** Pivots until no allowed column gains, at most SIMPLEX_PIVOTS of them and while `stopped` allows. */
function runPhase(start: Tableau, costs: number[], width: number, allowed: (column: number) => boolean, solve: SolveRules): PhaseEnd {
  const state = { tableau: start };
  for (let step = 0; step < SIMPLEX_PIVOTS; step += 1) {
    if (solve.stopped(tableauCells(state.tableau, width))) return { kind: "limit" };
    const column = enteringColumn(state.tableau, costs, width, allowed, solve.rule);
    if (column === null) return { kind: "optimal", tableau: state.tableau };
    const row = leavingRow(state.tableau, column, width);
    if (row === null) return { kind: "unbounded", ray: rayOf(state.tableau, column, width) };
    state.tableau = pivot(state.tableau, row, column);
  }
  return { kind: "limit" };
}

const withoutRow = (tableau: Tableau, row: number): Tableau => ({
  rows: tableau.rows.filter((_, at) => at !== row),
  basis: tableau.basis.filter((_, at) => at !== row),
  noise: tableau.noise.filter((_, at) => at !== row),
});

/** The tableau with no artificial column basic: each is pivoted out, or its row dropped when the row is redundant; null
 *  when `stopped` ends it. */
function withoutArtificials(tableau: Tableau, isArtificial: (column: number) => boolean, width: number, stopped: SimplexStop): Tableau | null {
  return tableau.basis.reduce<Tableau | null>((current, _, original) => {
    if (current === null) return null;
    const row = current.rows.length - (tableau.rows.length - original);
    if (!isArtificial(current.basis[row] ?? 0)) return current;
    const column = (current.rows[row] ?? []).findIndex((value, at) => at < width && !isArtificial(at) && Math.abs(value) > SIMPLEX_TOLERANCE);
    if (column < 0) return withoutRow(current, row);
    return stopped(tableauCells(current, width)) ? null : pivot(current, row, column);
  }, tableau);
}

/** The variables' values at a tableau: a basic one is its row's right-hand side, any other 0. */
function solutionOf(tableau: Tableau, variables: number, width: number): number[] {
  return Array.from({ length: variables }, (_, column) => {
    const row = tableau.basis.indexOf(column);
    return row < 0 ? 0 : (tableau.rows[row]?.[width] ?? 0);
  });
}

/** The structural variables' error bounds at a tableau: a basic one's right-hand side's bound, any other 0. */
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

/** Whether the structural values at a tableau meet every row: see `isFeasibleEnd`. */
function meetsRowsAt(rows: LinearRow[], tableau: Tableau, variables: number, width: number, total: number): boolean {
  const point = { x: solutionOf(tableau, variables, width), noise: noiseOf(tableau, variables, width) };
  return isFeasibleEnd(rows, point, total, SIMPLEX_TOLERANCE);
}

/** Phase one's total infeasibility: the artificials' values at its end. */
function artificialTotal(tableau: Tableau, artificials: number[], width: number): number {
  const values = solutionOf(tableau, width, width);
  return artificials.reduce((total, column) => total + (values[column] ?? 0), 0);
}

/** How far from zero a phase-one total may be and still count as feasible, by the size of the right-hand sides. */
const feasibilitySlack = (rows: LinearRow[]): number => SIMPLEX_TOLERANCE * Math.max(1, ...rows.map((row) => Math.abs(row.rhs)));

/** What a solve knows once phase one is done: the rows it judges, the columns, and phase one's total. */
interface PhaseOneEnd {
  rows: LinearRow[];
  width: number;
  columns: RowColumns[];
  isArtificial: (column: number) => boolean;
  total: number;
  /** Whether phase one's own point met every row; a ray found from one that did not proves no feasible point. */
  metRows: boolean;
}

/** Phase two from phase one's end, and its answer with what puts it in doubt. */
function phaseTwo(program: LinearProgram, start: PhaseOneEnd, tableau: Tableau, solve: SolveRules): Attempt {
  const variables = program.objective.length;
  const cleaned = withoutArtificials(tableau, start.isArtificial, start.width, solve.stopped);
  if (cleaned === null) return { result: { kind: "limit" }, doubt: "none" };
  const costs = Array.from({ length: start.width }, (_, column) => (column < variables ? (program.objective[column] ?? 0) : 0));
  const allowed = (column: number): boolean => !start.isArtificial(column);
  const end = runPhase(cleaned, costs, start.width, allowed, solve);
  if (end.kind === "limit") return { result: end, doubt: "none" };
  if (end.kind === "unbounded") {
    const ray = end.ray.slice(0, variables);
    if (!start.metRows) return { result: { kind: "unbounded" }, doubt: "unproven", ray };
    const sure = isCertifiedRay(program.rows, program.objective, ray);
    return { result: { kind: "unbounded" }, doubt: sure ? "none" : "ray", ray };
  }
  const result = optimumOf(program, end.tableau, costs, start.width, start.columns);
  if (!meetsRowsAt(start.rows, end.tableau, variables, start.width, start.total)) return { result, doubt: "misses" };
  return { result, doubt: hasSmallGain(end.tableau, costs, start.width, allowed) ? "gain" : "none" };
}

/** One two-phase solve of the program as it is given, and what puts its answer in doubt. Phase one is bounded, so a
 *  column it finds unbounded has an entry the tolerance hid: its answer is in doubt. */
function attempt(program: LinearProgram, solve: SolveRules): Attempt {
  const variables = program.objective.length;
  const rows = program.rows.map(nonNegativeRhs);
  const { tableau, width, artificials, columns } = initialTableau(rows, variables);
  const isArtificial = (column: number): boolean => artificials.includes(column);
  const phaseOneCosts = Array.from({ length: width }, (_, column) => (isArtificial(column) ? -1 : 0));
  const phaseOne = runPhase(tableau, phaseOneCosts, width, () => true, solve);
  if (phaseOne.kind === "unbounded") return { result: { kind: "limit" }, doubt: "infeasible" };
  if (phaseOne.kind !== "optimal") return { result: { kind: "limit" }, doubt: "none" };
  const total = artificialTotal(phaseOne.tableau, artificials, width);
  if (total > feasibilitySlack(rows)) {
    const doubt: Doubt = hasSmallGain(phaseOne.tableau, phaseOneCosts, width, () => true) ? "infeasible" : "none";
    return { result: { kind: "infeasible" }, doubt };
  }
  const metRows = meetsRowsAt(rows, phaseOne.tableau, variables, width, total);
  return phaseTwo(program, { rows, width, columns, isArtificial, total, metRows }, phaseOne.tableau, solve);
}

/** Maximise the program's objective over x ≥ 0: optimal with x, or why there is no optimum (limit when `stopped` says so).
 *  The program is solved as given; only an answer in doubt is weighed against a second solve at unit scale that also
 *  takes gains below the tolerance. */
export function solveLinear(program: LinearProgram, stopped: SimplexStop = () => false): LinearResult {
  const budget = { spent: false };
  const watched: SimplexStop = (cells) => (budget.spent = budget.spent || stopped(cells));
  const given = attempt(program, { rule: "tolerance", stopped: watched });
  if (given.doubt === "none" || budget.spent) return budget.spent ? { kind: "limit" } : given.result;
  const scaling = programScaling(program);
  const scaled = attempt(scaledProgram(program, scaling), { rule: "evidence", stopped: watched });
  if (budget.spent) return { kind: "limit" };
  const back = { result: unscaledResult(scaled.result, program, scaling), doubt: scaled.doubt, ray: scaled.ray && unscaledRay(scaled.ray, scaling) };
  return chosenResult(given, back, { rows: program.rows, objective: program.objective });
}
