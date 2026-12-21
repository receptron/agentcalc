// A linear program some of whose expressions must be whole numbers, solved by branch and bound over
// the simplex: depth first, the lower branch first, so the same problem always gives the same answer.

import { timesPowerOfTwo } from "./scaledNumber";
import { solveLinear, type LinearProgram, type LinearResult, type LinearRow, type SimplexStop } from "./simplex-math";
import { unitExponent } from "./simplex-scaling-math";

/** How far from a whole number a value may be and still count as whole. */
const WHOLE_TOLERANCE = 1e-6;
/** At most this many linear programs are solved for one problem. */
export const BRANCH_NODES = 1_000;

/** The best whole-number answer found, what ended it early, how many were solved, and those still to solve. */
interface Search {
  best: { x: number[]; value: number } | null;
  /** A program that ended the search: unbounded, or at the simplex's own limit. */
  ended: "unbounded" | "limit" | null;
  nodes: number;
  pending: LinearRow[][];
}

const dot = (coefficients: number[], x: number[]): number => coefficients.reduce((total, value, index) => total + value * (x[index] ?? 0), 0);

/** The first expression that is not whole at x, with its value, or null when all are. */
function fractional(wholes: number[][], x: number[]): { coefficients: number[]; value: number } | null {
  const found = wholes
    .map((coefficients) => ({ coefficients, value: dot(coefficients, x) }))
    .find(({ value }) => Math.abs(value - Math.round(value)) > WHOLE_TOLERANCE);
  return found ?? null;
}

/** One node: solve with its extra rows, keep a better whole answer, or queue its two branches. */
function visit(program: LinearProgram, wholes: number[][], search: Search, extra: LinearRow[], stopped: SimplexStop): void {
  search.nodes += 1;
  const result = solveLinear({ objective: program.objective, rows: [...program.rows, ...extra] }, stopped);
  if (result.kind === "unbounded" || result.kind === "limit") {
    search.ended = result.kind;
    search.pending = [];
  }
  if (result.kind !== "optimal") return;
  if (search.best !== null && result.value <= search.best.value + WHOLE_TOLERANCE) return;
  const split = fractional(wholes, result.x);
  if (split === null) {
    search.best = { x: result.x, value: result.value };
    return;
  }
  const below: LinearRow = { coefficients: split.coefficients, op: "<=", rhs: Math.floor(split.value) };
  const above: LinearRow = { coefficients: split.coefficients, op: ">=", rhs: Math.ceil(split.value) };
  search.pending.push([...extra, above], [...extra, below]);
}

/** The depth-first search over the program's branches, until it ends, runs out of nodes, or `stopped` says so. */
function branchAndBound(program: LinearProgram, wholes: number[][], stopped: SimplexStop): LinearResult {
  const search: Search = { best: null, ended: null, nodes: 0, pending: [[]] };
  while (search.pending.length > 0 && search.nodes < BRANCH_NODES && !stopped(0)) visit(program, wholes, search, search.pending.pop() ?? [], stopped);
  if (search.ended !== null) return { kind: search.ended };
  if (search.pending.length > 0) return { kind: "limit" };
  return search.best === null ? { kind: "infeasible" } : { kind: "optimal", ...search.best };
}

/** The search on the program as given: an unbounded relaxation means the program is unbounded only when some whole
 *  point is feasible, so that is checked. */
function searchWhole(program: LinearProgram, wholes: number[][], stopped: SimplexStop): LinearResult {
  const result = branchAndBound(program, wholes, stopped);
  if (result.kind !== "unbounded") return result;
  const feasible = branchAndBound({ objective: program.objective.map(() => 0), rows: program.rows }, wholes, stopped);
  return feasible.kind === "optimal" ? result : feasible;
}

/** Maximise the program with each of `wholes` · x a whole number, until `stopped` says so. The objective is first shifted
 *  by a power of two to a largest coefficient in [1, 2), so the fixed tolerance that prunes a node is relative to it. */
export function solveWhole(program: LinearProgram, wholes: number[][], stopped: SimplexStop = () => false): LinearResult {
  if (wholes.length === 0) return solveLinear(program, stopped);
  const exponent = unitExponent(program.objective);
  const objective = program.objective.map((cost) => timesPowerOfTwo(cost, exponent));
  const result = searchWhole({ objective, rows: program.rows }, wholes, stopped);
  return result.kind === "optimal" ? { ...result, value: dot(program.objective, result.x) } : result;
}
