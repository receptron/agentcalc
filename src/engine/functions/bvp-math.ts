/**
 * Two-point boundary-value problems y' = f(x, y), bc(y(a), y(b)) = 0, solved as scipy 1.18.1's solve_bvp
 * solves them without unknown parameters: 4th-order collocation (Lobatto IIIA) on a mesh, damped Newton with a
 * forward-difference Jacobian, the residual estimated on the cubic spline, and the mesh refined where it is
 * large. Pure: the two functions in, the solution's spline at the given mesh out (or the failure).
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import type { Derivatives } from "./ode-math";
import { sparseLu, sparseSolve, type SparseLu, type SparseRow } from "./sparse-lu-math";
import type { Read } from "./table-args";

/** The boundary residuals at y(a) and y(b), one per component, or the error the function answers. */
export type BoundaryResiduals = (ya: readonly number[], yb: readonly number[]) => Read<number[]>;

/** One row of values per mesh node, a value per component. */
type Nodes = number[][];

// solve_bvp's max_nodes: a mesh that would grow past it fails.
export const MAX_NODES = 1000;
// Calls of the two functions one solution may spend.
export const MAX_BVP_EVALUATIONS = 200_000;
// solve_bvp's max_iteration, and its floor on tol of 100ε.
const MAX_ITERATIONS = 10;
const MIN_TOL = 100 * Number.EPSILON;
// estimate_fun_jac's relative step, √ε.
const DIFFERENCE_STEP = Math.sqrt(Number.EPSILON);
// solve_newton's limits: Jacobians, iterations, Armijo's σ, the step's shrink τ and the trials of it.
const MAX_JACOBIANS = 4;
const MAX_NEWTON_ROUNDS = 8;
const ARMIJO_SIGMA = 0.2;
const STEP_SHRINK = 0.5;
const STEP_TRIALS = 4;
// solve_newton's collocation tolerance is 2/3 · h · 0.05 · tol per interval.
const RESIDUAL_SHARE = 2 / 3;
const RESIDUAL_FACTOR = 0.05;
// A residual this many times tol inserts two nodes into its interval rather than one.
const DOUBLE_INSERT = 100;
// estimate_rms_residuals: the Lobatto points' offset √(3/7)/2 and the quadrature's weights.
const LOBATTO_OFFSET = 0.5 * (3 / 7) ** 0.5;
const MIDDLE_WEIGHT = 32 / 45;
const LOBATTO_WEIGHT = 49 / 90;
// collocation_fun's middle point and r_middle = 1.5 · col_res / h.
const MIDDLE_SLOPE = 0.125;
const MIDDLE_RESIDUAL = 1.5;
const SIMPSON = 6;

interface Mesh {
  x: number[];
  h: number[];
  middle: number[];
}

interface Problem {
  f: Derivatives;
  bc: BoundaryResiduals;
  n: number;
  tol: number;
}

function meshOf(x: readonly number[]): Mesh {
  const h = x.slice(1).map((value, j) => value - (x[j] ?? 0));
  return { x: [...x], h, middle: h.map((step, j) => (x[j] ?? 0) + 0.5 * step) };
}

const at = (nodes: Nodes, j: number): number[] => nodes[j] ?? [];

/** The two functions metered and budgeted: #NUM! once the budget is spent or for a value that is no finite number. */
function budgeted(f: Derivatives, bc: BoundaryResiduals, meter: WorkMeter, budget: number): Pick<Problem, "f" | "bc"> {
  const spent = { evaluations: 0 };
  const checked = (answer: Read<number[]>): Read<number[]> => (isSpreadsheetErrorValue(answer) || answer.every(Number.isFinite) ? answer : NUM_ERROR);
  const spend = (): boolean => {
    spent.evaluations += 1;
    meter(1);
    return spent.evaluations <= budget;
  };
  return { f: (x, y) => (spend() ? checked(f(x, y)) : NUM_ERROR), bc: (ya, yb) => (spend() ? checked(bc(ya, yb)) : NUM_ERROR) };
}

/** f at each point. */
function valuesAt(f: Derivatives, xs: readonly number[], ys: Nodes): Read<Nodes> {
  const values: Nodes = [];
  for (const [j, x] of xs.entries()) {
    const value = f(x, at(ys, j));
    if (isSpreadsheetErrorValue(value)) return value;
    values.push(value);
  }
  return values;
}

interface Collocation {
  residuals: Nodes;
  middles: Nodes;
  f: Nodes;
  fMiddle: Nodes;
}

/** collocation_fun: the Lobatto IIIA residual of each interval, with f at the nodes and the middles. */
function collocation(problem: Problem, mesh: Mesh, y: Nodes): Read<Collocation> {
  const f = valuesAt(problem.f, mesh.x, y);
  if (isSpreadsheetErrorValue(f)) return f;
  const middles = mesh.h.map((h, j) =>
    at(y, j).map((value, i) => 0.5 * ((at(y, j + 1)[i] ?? 0) + value) - MIDDLE_SLOPE * h * ((at(f, j + 1)[i] ?? 0) - (at(f, j)[i] ?? 0))),
  );
  const fMiddle = valuesAt(problem.f, mesh.middle, middles);
  if (isSpreadsheetErrorValue(fMiddle)) return fMiddle;
  const residuals = mesh.h.map((h, j) =>
    at(y, j).map((value, i) => (at(y, j + 1)[i] ?? 0) - value - (h / SIMPSON) * ((at(f, j)[i] ?? 0) + (at(f, j + 1)[i] ?? 0) + 4 * (at(fMiddle, j)[i] ?? 0))),
  );
  return { residuals, middles, f, fMiddle };
}

/** ∂g/∂y by forward differences, a row per component of g: estimate_fun_jac's step √ε·(1 + |y|). */
function differenced(g: (y: readonly number[]) => Read<number[]>, y: readonly number[], g0: readonly number[]): Read<number[][]> {
  const columns: number[][] = [];
  for (const [b, value] of y.entries()) {
    const moved = y.with(b, value + DIFFERENCE_STEP * (1 + Math.abs(value)));
    const step = (moved[b] ?? 0) - value;
    const answer = g(moved);
    if (isSpreadsheetErrorValue(answer)) return answer;
    columns.push(answer.map((moving, a) => (moving - (g0[a] ?? 0)) / step));
  }
  return g0.map((_, a) => columns.map((column) => column[a] ?? 0));
}

/** ∂f/∂y at each point. */
function jacobiansAt(f: Derivatives, xs: readonly number[], ys: Nodes, f0: Nodes): Read<number[][][]> {
  const jacobians: number[][][] = [];
  for (const [j, x] of xs.entries()) {
    const jacobian = differenced((y) => f(x, y), at(ys, j), at(f0, j));
    if (isSpreadsheetErrorValue(jacobian)) return jacobian;
    jacobians.push(jacobian);
  }
  return jacobians;
}

const product = (a: readonly number[][], b: readonly number[][]): number[][] =>
  a.map((row) => (b[0] ?? []).map((_, c) => row.reduce((sum, value, k) => sum + value * (b[k]?.[c] ?? 0), 0)));

/** construct_global_jac's blocks of one interval: ∂residual/∂y at its left node (sign −1) or its right node (sign 1). */
function intervalBlock(h: number, node: number[][], middle: number[][], sign: number): number[][] {
  const coupled = product(middle, node);
  return node.map((row, a) =>
    row.map((value, b) => (a === b ? sign : 0) - (h / SIMPSON) * (value + 2 * (middle[a]?.[b] ?? 0)) + sign * ((h ** 2 / 12) * (coupled[a]?.[b] ?? 0))),
  );
}

/** A row of the system from blocks placed at their first columns. */
function systemRow(blocks: readonly { row: readonly number[]; column: number }[]): SparseRow {
  const row: SparseRow = new Map();
  blocks.forEach(({ row: values, column }) => values.forEach((value, b) => row.set(column + b, (row.get(column + b) ?? 0) + value)));
  return row;
}

interface Evaluated {
  y: Nodes;
  collocation: Collocation;
  bc: number[];
  /** The boundary residuals, then each interval's collocation residuals. */
  residual: number[];
}

/** The Newton system's Jacobian: the boundary rows first, then each interval's rows, a block per node. */
function systemJacobian(problem: Problem, mesh: Mesh, state: Evaluated): Read<SparseRow[]> {
  const { f, middles, fMiddle } = state.collocation;
  const nodes = jacobiansAt(problem.f, mesh.x, state.y, f);
  if (isSpreadsheetErrorValue(nodes)) return nodes;
  const centres = jacobiansAt(problem.f, mesh.middle, middles, fMiddle);
  if (isSpreadsheetErrorValue(centres)) return centres;
  const [ya, yb] = [at(state.y, 0), at(state.y, state.y.length - 1)];
  const byA = differenced((moved) => problem.bc(moved, yb), ya, state.bc);
  if (isSpreadsheetErrorValue(byA)) return byA;
  const byB = differenced((moved) => problem.bc(ya, moved), yb, state.bc);
  if (isSpreadsheetErrorValue(byB)) return byB;
  const last = (state.y.length - 1) * problem.n;
  const boundary = byA.map((row, a) =>
    systemRow([
      { row, column: 0 },
      { row: byB[a] ?? [], column: last },
    ]),
  );
  const intervals = mesh.h.flatMap((h, j) =>
    intervalRows(problem.n, j, intervalBlock(h, nodes[j] ?? [], centres[j] ?? [], -1), intervalBlock(h, nodes[j + 1] ?? [], centres[j] ?? [], 1)),
  );
  return [...boundary, ...intervals];
}

const intervalRows = (n: number, j: number, left: number[][], right: number[][]): SparseRow[] =>
  left.map((row, a) =>
    systemRow([
      { row, column: j * n },
      { row: right[a] ?? [], column: (j + 1) * n },
    ]),
  );

/** The residuals at y. */
function evaluated(problem: Problem, mesh: Mesh, y: Nodes): Read<Evaluated> {
  const found = collocation(problem, mesh, y);
  if (isSpreadsheetErrorValue(found)) return found;
  const bc = problem.bc(at(y, 0), at(y, y.length - 1));
  if (isSpreadsheetErrorValue(bc)) return bc;
  return { y, collocation: found, bc, residual: [...bc, ...found.residuals.flat()] };
}

interface Factored {
  lu: SparseLu;
  step: number[];
  cost: number;
}

const dot = (values: readonly number[]): number => values.reduce((sum, value) => sum + value * value, 0);

/** The Jacobian at the state factored, and the full Newton step from it; null when the Jacobian is singular. */
function factoredAt(problem: Problem, mesh: Mesh, state: Evaluated): Read<Factored | null> {
  const rows = systemJacobian(problem, mesh, state);
  if (isSpreadsheetErrorValue(rows)) return rows;
  // Initially a column's nonzeros lie in the boundary rows and the two intervals beside its node; elimination
  // only adds fill to rows already above that bound, so the bound holds throughout.
  const lu = sparseLu(rows, (column) => problem.n * (Math.floor(column / problem.n) + 2));
  if (lu === null) return null;
  const step = sparseSolve(lu, state.residual);
  return { lu, step, cost: dot(step) };
}

interface Damped {
  state: Evaluated;
  step: number[];
  cost: number;
  alpha: number;
}

/** solve_newton's line search: the step halved until the next step's size falls by Armijo's rule, or the trials run out. */
function dampedStep(problem: Problem, mesh: Mesh, state: Evaluated, factored: Factored): Read<Damped> {
  const trial = { alpha: 1 };
  for (const round of Array.from({ length: STEP_TRIALS + 1 }, (_, index) => index)) {
    const y = state.y.map((node, j) => node.map((value, i) => value - trial.alpha * (factored.step[j * problem.n + i] ?? 0)));
    const next = evaluated(problem, mesh, y);
    if (isSpreadsheetErrorValue(next)) return next;
    const step = sparseSolve(factored.lu, next.residual);
    const cost = dot(step);
    if (cost < (1 - 2 * trial.alpha * ARMIJO_SIGMA) * factored.cost || round === STEP_TRIALS) return { state: next, step, cost, alpha: trial.alpha };
    trial.alpha *= STEP_SHRINK;
  }
  return NUM_ERROR;
}

/** solve_newton's test: every collocation residual within 2/3·h·0.05·tol·(1 + |f middle|), every boundary one within tol. */
function converged(problem: Problem, mesh: Mesh, state: Evaluated): boolean {
  const { residuals, fMiddle } = state.collocation;
  const within = residuals.every((row, j) =>
    row.every((value, i) => Math.abs(value) < RESIDUAL_SHARE * (mesh.h[j] ?? 0) * RESIDUAL_FACTOR * problem.tol * (1 + Math.abs(at(fMiddle, j)[i] ?? 0))),
  );
  return within && state.bc.every((value) => Math.abs(value) < problem.tol);
}

interface NewtonRun {
  state: Evaluated;
  factored: Factored | null;
  jacobians: number;
  rounds: number;
}

/** solve_newton: damped Newton steps from y, a new Jacobian only after a damped step; singular, with the iterate
 *  reached, when a Jacobian is. */
function newtonSolve(problem: Problem, mesh: Mesh, y: Nodes): Read<{ y: Nodes; singular: boolean }> {
  const first = evaluated(problem, mesh, y);
  if (isSpreadsheetErrorValue(first)) return first;
  const run: NewtonRun = { state: first, factored: null, jacobians: 0, rounds: 0 };
  while (run.rounds < MAX_NEWTON_ROUNDS) {
    run.rounds += 1;
    const factored = run.factored ?? factoredAt(problem, mesh, run.state);
    if (isSpreadsheetErrorValue(factored)) return factored;
    if (factored === null) return { y: run.state.y, singular: true };
    if (run.factored === null) run.jacobians += 1;
    const damped = dampedStep(problem, mesh, run.state, factored);
    if (isSpreadsheetErrorValue(damped)) return damped;
    run.state = damped.state;
    if (run.jacobians === MAX_JACOBIANS || converged(problem, mesh, damped.state)) break;
    run.factored = damped.alpha === 1 ? { lu: factored.lu, step: damped.step, cost: damped.cost } : null;
  }
  return { y: run.state.y, singular: false };
}

/** create_spline's cubic per interval and component: [c0, c1, c2, c3] for c0·s³ + c1·s² + c2·s + c3. */
function splineOf(mesh: Mesh, y: Nodes, yp: Nodes): number[][][] {
  return mesh.h.map((h, j) =>
    at(y, j).map((value, i) => {
      const [slope, derivative] = [((at(y, j + 1)[i] ?? 0) - value) / h, at(yp, j)[i] ?? 0];
      const t = (derivative + (at(yp, j + 1)[i] ?? 0) - 2 * slope) / h;
      return [t / h, (slope - derivative) / h - t, derivative, value];
    }),
  );
}

/** PPoly's interval of a point: the last breakpoint at or before it, within the first and last intervals. */
function intervalOf(x: readonly number[], point: number): number {
  const after = x.findIndex((breakpoint) => breakpoint > point);
  const index = (after === -1 ? x.length : after) - 1;
  return Math.min(Math.max(index, 0), x.length - 2);
}

/** The spline's value (order 0) or slope (order 1) at a point, summed by rising powers of s as PPoly sums them. */
function splineAt(mesh: Mesh, spline: number[][][], point: number, order: number): number[] {
  const j = intervalOf(mesh.x, point);
  const s = point - (mesh.x[j] ?? 0);
  const [s2, s3] = [s * s, s * s * s];
  return (spline[j] ?? []).map(([c0 = 0, c1 = 0, c2 = 0, c3 = 0]) => (order === 0 ? c3 + c2 * s + c1 * s2 + c0 * s3 : c2 + c1 * s * 2 + c0 * s2 * 3));
}

/** Σᵢ (rᵢ / (1 + |fᵢ|))² over the components. */
const scaledSquares = (residual: readonly number[], f: readonly number[]): number =>
  residual.reduce((sum, value, i) => sum + (value / (1 + Math.abs(f[i] ?? 0))) ** 2, 0);

/** estimate_rms_residuals: each interval's relative residual of the spline, by Lobatto quadrature. */
function rmsResiduals(problem: Problem, mesh: Mesh, spline: number[][][], found: Collocation): Read<number[]> {
  const sides: number[][] = [];
  for (const sign of [1, -1]) {
    const points = mesh.middle.map((middle, j) => middle + sign * LOBATTO_OFFSET * (mesh.h[j] ?? 0));
    const f = valuesAt(
      problem.f,
      points,
      points.map((point) => splineAt(mesh, spline, point, 0)),
    );
    if (isSpreadsheetErrorValue(f)) return f;
    sides.push(
      points.map((point, j) =>
        scaledSquares(
          splineAt(mesh, spline, point, 1).map((slope, i) => slope - (at(f, j)[i] ?? 0)),
          at(f, j),
        ),
      ),
    );
  }
  return mesh.h.map((h, j) => {
    const middle = scaledSquares(
      at(found.residuals, j).map((value) => (MIDDLE_RESIDUAL * value) / h),
      at(found.fMiddle, j),
    );
    return (0.5 * (MIDDLE_WEIGHT * middle + LOBATTO_WEIGHT * ((sides[0]?.[j] ?? 0) + (sides[1]?.[j] ?? 0)))) ** 0.5;
  });
}

/** modify_mesh: a midpoint in each interval whose residual exceeds tol, two thirds-points where it reaches 100·tol. */
function refined(mesh: Mesh, rms: readonly number[], tol: number): number[] {
  const added = rms.flatMap((value, j) => {
    const [left, right] = [mesh.x[j] ?? 0, mesh.x[j + 1] ?? 0];
    if (value >= DOUBLE_INSERT * tol) return [(2 * left + right) / 3, (left + 2 * right) / 3];
    return value > tol ? [0.5 * (left + right)] : [];
  });
  return [...mesh.x, ...added].sort((a, b) => a - b);
}

/** Whether the mesh has two points or more, strictly increasing. */
export const meshFits = (x: readonly number[]): boolean => x.length >= 2 && x.every((value, j) => j === 0 || value > (x[j - 1] ?? value));

/** Who is told of each call, and how many calls the solution may spend. */
export interface BvpLimits {
  meter?: WorkMeter;
  budget?: number;
}

interface Round {
  y: Nodes;
  spline: number[][][];
  rms: number[];
  bcDone: boolean;
  singular: boolean;
}

/** One round of solve_bvp: Newton on the mesh, then the spline through its answer and the spline's residuals. */
function refinementRound(problem: Problem, mesh: Mesh, guess: Nodes): Read<Round> {
  const newton = newtonSolve(problem, mesh, guess);
  if (isSpreadsheetErrorValue(newton)) return newton;
  const found = collocation(problem, mesh, newton.y);
  if (isSpreadsheetErrorValue(found)) return found;
  const bc = problem.bc(at(newton.y, 0), at(newton.y, newton.y.length - 1));
  if (isSpreadsheetErrorValue(bc)) return bc;
  const spline = splineOf(mesh, newton.y, found.f);
  const rms = rmsResiduals(problem, mesh, spline, found);
  if (isSpreadsheetErrorValue(rms)) return rms;
  return { y: newton.y, spline, rms, bcDone: bc.every((value) => Math.abs(value) <= problem.tol), singular: newton.singular };
}

/** The solution of y' = f(x, y), bc(y(a), y(b)) = 0 from the guess (a row per point of x), as solve_bvp finds it:
 *  the spline at each point of x, a row of components. #NUM! where solve_bvp fails (a singular Jacobian, a mesh
 *  that would pass its node cap, boundary residuals above tol when the mesh settles on or after its last round),
 *  for a mesh solve_bvp refuses, and when the calls of the two functions pass the budget, which scipy has not. */
export function solveBvp(f: Derivatives, bc: BoundaryResiduals, x: readonly number[], guess: Nodes, tol: number, limits: BvpLimits = {}): Read<Nodes> {
  if (!meshFits(x) || x.length > MAX_NODES) return NUM_ERROR;
  const problem: Problem = {
    ...budgeted(f, bc, limits.meter ?? unmetered, limits.budget ?? MAX_BVP_EVALUATIONS),
    n: at(guess, 0).length,
    tol: Math.max(tol, MIN_TOL),
  };
  const run = { mesh: meshOf(x), y: guess, iteration: 0 };
  for (;;) {
    const round = refinementRound(problem, run.mesh, run.y);
    if (isSpreadsheetErrorValue(round)) return round;
    run.iteration += 1;
    if (round.singular) return NUM_ERROR;
    const next = refined(run.mesh, round.rms, problem.tol);
    if (next.length > MAX_NODES) return NUM_ERROR;
    const settled = next.length === run.mesh.x.length;
    if (settled && round.bcDone) return x.map((point) => splineAt(run.mesh, round.spline, point, 0));
    if (settled && run.iteration >= MAX_ITERATIONS) return NUM_ERROR;
    run.y = settled ? round.y : next.map((point) => splineAt(run.mesh, round.spline, point, 0));
    run.mesh = settled ? run.mesh : meshOf(next);
  }
}
