// A linear program some of whose expressions must be whole numbers, solved by branch and bound over
// the simplex: depth first, the lower branch first, so the same problem always gives the same answer.

import { sumOfProducts } from "./exact-residual-math";
import { solveLinear, type LinearProgram, type LinearResult, type LinearRow, type SimplexStop } from "./simplex-math";

/** How far from a whole number a value may be and still count as whole, and the most a node may beat the best by and
 *  still be pruned. */
const WHOLE_TOLERANCE = 1e-6;
/** A node beating the best by no more than this share of the terms it differs by is pruned as rounding. */
const PRUNE_SHARE = 1e-9;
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

/** Whether a node at x does not beat the best by more than rounding: the gain c·x − c·best worked exactly, against the
 *  fixed margin or a share of the terms it differs by, whichever is smaller. */
function isNoBetter(objective: number[], x: number[], best: number[]): boolean {
  const terms = objective.map((cost, at) => cost * ((x[at] ?? 0) - (best[at] ?? 0)));
  const gain = sumOfProducts(0, [...objective, ...objective.map((cost) => -cost)], [...x, ...best]);
  return gain <= Math.min(WHOLE_TOLERANCE, PRUNE_SHARE * terms.reduce((total, term) => total + Math.abs(term), 0));
}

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
  if (search.best !== null && isNoBetter(program.objective, result.x, search.best.x)) return;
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

/** Maximise the program with each of `wholes` · x a whole number, until `stopped` says so. An unbounded
 *  relaxation means the program is unbounded only when some whole point is feasible, so that is checked. */
export function solveWhole(program: LinearProgram, wholes: number[][], stopped: SimplexStop = () => false): LinearResult {
  if (wholes.length === 0) return solveLinear(program, stopped);
  const result = branchAndBound(program, wholes, stopped);
  if (result.kind !== "unbounded") return result;
  const feasible = branchAndBound({ objective: program.objective.map(() => 0), rows: program.rows }, wholes, stopped);
  return feasible.kind === "optimal" ? result : feasible;
}
