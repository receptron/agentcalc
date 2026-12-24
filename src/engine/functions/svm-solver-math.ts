/**
 * libsvm's Solver (scikit-learn 1.10.0's fork, svm.cpp) for C-SVC and ε-SVR: SMO with WSS3's second-order working set
 * selection, shrinking every min(l, 1000) iterations, unshrinking once near the stop, gradient reconstruction and rho
 * from the free variables. Each variable is a training row with a sign; Q(i, j) is sign·sign·K(row, row) with K held as
 * float32 as libsvm's Qfloat cache holds it, while QD, the gradient and α stay double. Every α starts at 0, so the
 * gradient starts at p. Work is charged to a budget, and a solve that exhausts it answers undefined. Pure.
 */

// libsvm's TAU: the curvature taken when a pair's is not positive.
const TAU = 1e-12;
// libsvm shrinks every min(l, SHRINK_PERIOD) iterations.
const SHRINK_PERIOD = 1000;
// Unshrinking happens once the violation falls within this many times eps.
const UNSHRINK_FACTOR = 10;
const LOWER = 0;
const UPPER = 1;
const FREE = 2;

/** The kernel over the training rows: float32 values off the diagonal's double ones. */
export interface TrainingKernel {
  /** K(a, b) rounded to float32, as libsvm caches Q. */
  rounded: (a: number, b: number) => number;
  /** K(a, a) in double, libsvm's QD. */
  diagonal: (a: number) => number;
}

/** A budget of work units, spent as the solver scans. */
export interface Budget {
  left: number;
}

/** One problem: each variable's kernel row and sign, its linear term p, the box C and the stopping tolerance. */
export interface SolverProblem {
  rows: readonly number[];
  signs: readonly number[];
  p: readonly number[];
  cost: number;
  eps: number;
}

/** α in the variables' order, rho and the iterations taken. */
export interface SolverSolution {
  alpha: number[];
  rho: number;
  iterations: number;
}

/** The solver's state, permuted as libsvm permutes it when shrinking. */
interface Solver {
  l: number;
  cost: number;
  eps: number;
  rows: Int32Array;
  y: Int8Array;
  p: Float64Array;
  alpha: Float64Array;
  status: Uint8Array;
  activeSet: Int32Array;
  G: Float64Array;
  Gbar: Float64Array;
  qd: Float64Array;
  activeSize: number;
  unshrink: boolean;
  kernel: TrainingKernel;
  budget: Budget;
}

/** get_Q: Q(i, j) for j below len, sign·sign·K as float32. */
function column(s: Solver, i: number, len: number): Float64Array {
  s.budget.left -= len;
  const out = new Float64Array(len);
  const [row, sign] = [s.rows[i] ?? 0, s.y[i] ?? 0];
  out.forEach((_, j) => (out[j] = sign * (s.y[j] ?? 0) * s.kernel.rounded(row, s.rows[j] ?? 0)));
  return out;
}

function updateStatus(s: Solver, i: number): void {
  const alpha = s.alpha[i] ?? 0;
  s.status[i] = alpha >= s.cost ? UPPER : alpha <= 0 ? LOWER : FREE;
}

const isUpper = (s: Solver, i: number): boolean => s.status[i] === UPPER;
const isLower = (s: Solver, i: number): boolean => s.status[i] === LOWER;
const isFree = (s: Solver, i: number): boolean => s.status[i] === FREE;

function swapIn(array: Float64Array | Int32Array | Int8Array | Uint8Array, i: number, j: number): void {
  const held = array[i] ?? 0;
  array[i] = array[j] ?? 0;
  array[j] = held;
}

/** Solver::swap_index with the kernel's: every per-variable array swaps its i and j. */
function swapIndex(s: Solver, i: number, j: number): void {
  [s.rows, s.y, s.p, s.alpha, s.status, s.activeSet, s.G, s.Gbar, s.qd].forEach((array) => swapIn(array, i, j));
}

/** The state at the start: α 0 at its lower bound, so G = p and Ḡ = 0; the diagonal read is charged. */
function started(problem: SolverProblem, kernel: TrainingKernel, budget: Budget): Solver {
  const l = problem.rows.length;
  budget.left -= l;
  const rows = Int32Array.from(problem.rows);
  return {
    l,
    cost: problem.cost,
    eps: problem.eps,
    rows,
    y: Int8Array.from(problem.signs),
    p: Float64Array.from(problem.p),
    alpha: new Float64Array(l),
    status: new Uint8Array(l).fill(LOWER),
    activeSet: Int32Array.from({ length: l }, (_, i) => i),
    G: Float64Array.from(problem.p),
    Gbar: new Float64Array(l),
    qd: Float64Array.from(rows, (row) => kernel.diagonal(row)),
    activeSize: l,
    unshrink: false,
    kernel,
    budget,
  };
}

/** WSS3's first index: the last variable of largest −y·G among those that may move up. */
function firstOfPair(s: Solver): { gmax: number; at: number } {
  const best = { gmax: -Infinity, at: -1 };
  for (let t = 0; t < s.activeSize; t++) {
    const yG = s.y[t] === 1 ? -(s.G[t] ?? 0) : (s.G[t] ?? 0);
    const movable = s.y[t] === 1 ? !isUpper(s, t) : !isLower(s, t);
    if (movable && yG >= best.gmax) Object.assign(best, { gmax: yG, at: t });
  }
  return best;
}

/** One candidate j's decrease of the objective with i, as select_working_set forms it. */
function objectiveDrop(s: Solver, i: number, j: number, gradDiff: number, qi: Float64Array): number {
  const signed = 2.0 * (s.y[i] ?? 0) * (qi[j] ?? 0);
  const quad = s.y[j] === 1 ? (s.qd[i] ?? 0) + (s.qd[j] ?? 0) - signed : (s.qd[i] ?? 0) + (s.qd[j] ?? 0) + signed;
  return quad > 0 ? -(gradDiff * gradDiff) / quad : -(gradDiff * gradDiff) / TAU;
}

/** select_working_set: the pair (i, j) to move, or null once the violation is within eps. */
function workingSet(s: Solver): [number, number] | null {
  s.budget.left -= 2 * s.activeSize;
  const { gmax, at: i } = firstOfPair(s);
  const qi = i === -1 ? new Float64Array(0) : column(s, i, s.activeSize);
  const second = { gmax2: -Infinity, at: -1, dropMin: Infinity };
  for (let j = 0; j < s.activeSize; j++) {
    const up = s.y[j] === 1;
    if (up ? isLower(s, j) : isUpper(s, j)) continue;
    const g = s.G[j] ?? 0;
    const gradDiff = up ? gmax + g : gmax - g;
    if ((up ? g : -g) >= second.gmax2) second.gmax2 = up ? g : -g;
    if (!(gradDiff > 0)) continue;
    const drop = objectiveDrop(s, i, j, gradDiff, qi);
    if (drop <= second.dropMin) Object.assign(second, { at: j, dropMin: drop });
  }
  return gmax + second.gmax2 < s.eps || second.at === -1 ? null : [i, second.at];
}

/** The pair's new α for labels of different signs, clipped to the box as libsvm clips it. */
function differentSigns(s: Solver, i: number, j: number, qij: number): void {
  // libsvm doubles Q_i[j] in float before adding QD, so it can overflow where a double would not.
  const quad = (s.qd[i] ?? 0) + (s.qd[j] ?? 0) + Math.fround(2 * qij);
  const delta = (-(s.G[i] ?? 0) - (s.G[j] ?? 0)) / (quad <= 0 ? TAU : quad);
  const diff = (s.alpha[i] ?? 0) - (s.alpha[j] ?? 0);
  s.alpha[i] = (s.alpha[i] ?? 0) + delta;
  s.alpha[j] = (s.alpha[j] ?? 0) + delta;
  if (diff > 0 ? (s.alpha[j] ?? 0) < 0 : (s.alpha[i] ?? 0) < 0) {
    [s.alpha[i], s.alpha[j]] = diff > 0 ? [diff, 0] : [0, -diff];
  }
  if (diff > 0 ? (s.alpha[i] ?? 0) > s.cost : (s.alpha[j] ?? 0) > s.cost) {
    [s.alpha[i], s.alpha[j]] = diff > 0 ? [s.cost, s.cost - diff] : [s.cost + diff, s.cost];
  }
}

/** The pair's new α for labels of the same sign, clipped to the box as libsvm clips it. */
function sameSigns(s: Solver, i: number, j: number, qij: number): void {
  const quad = (s.qd[i] ?? 0) + (s.qd[j] ?? 0) - Math.fround(2 * qij);
  const delta = ((s.G[i] ?? 0) - (s.G[j] ?? 0)) / (quad <= 0 ? TAU : quad);
  const sum = (s.alpha[i] ?? 0) + (s.alpha[j] ?? 0);
  s.alpha[i] = (s.alpha[i] ?? 0) - delta;
  s.alpha[j] = (s.alpha[j] ?? 0) + delta;
  if (sum > s.cost ? (s.alpha[i] ?? 0) > s.cost : (s.alpha[j] ?? 0) < 0) {
    [s.alpha[i], s.alpha[j]] = sum > s.cost ? [s.cost, sum - s.cost] : [sum, 0];
  }
  if (sum > s.cost ? (s.alpha[j] ?? 0) > s.cost : (s.alpha[i] ?? 0) < 0) {
    [s.alpha[i], s.alpha[j]] = sum > s.cost ? [sum - s.cost, s.cost] : [0, sum];
  }
}

/** Ḡ after a variable left or reached its upper bound. */
function moveGbar(s: Solver, i: number, wasUpper: boolean): void {
  if (wasUpper === isUpper(s, i)) return;
  const qi = column(s, i, s.l);
  const sign = wasUpper ? -1 : 1;
  qi.forEach((q, k) => (s.Gbar[k] = sign < 0 ? (s.Gbar[k] ?? 0) - s.cost * q : (s.Gbar[k] ?? 0) + s.cost * q));
}

/** One SMO step on (i, j): α moved and clipped, G updated over the active set, the statuses and Ḡ after them. */
function step(s: Solver, i: number, j: number): void {
  const [qi, qj] = [column(s, i, s.activeSize), column(s, j, s.activeSize)];
  const [oldI, oldJ] = [s.alpha[i] ?? 0, s.alpha[j] ?? 0];
  if (s.y[i] !== s.y[j]) differentSigns(s, i, j, qi[j] ?? 0);
  else sameSigns(s, i, j, qi[j] ?? 0);
  const [deltaI, deltaJ] = [(s.alpha[i] ?? 0) - oldI, (s.alpha[j] ?? 0) - oldJ];
  for (let k = 0; k < s.activeSize; k++) s.G[k] = (s.G[k] ?? 0) + ((qi[k] ?? 0) * deltaI + (qj[k] ?? 0) * deltaJ);
  const [wasUpperI, wasUpperJ] = [isUpper(s, i), isUpper(s, j)];
  updateStatus(s, i);
  updateStatus(s, j);
  moveGbar(s, i, wasUpperI);
  moveGbar(s, j, wasUpperJ);
}

/** reconstruct_gradient: G of the shrunk variables from Ḡ, p and the free variables, by the cheaper of two loops. */
function reconstructGradient(s: Solver): void {
  if (s.activeSize === s.l || s.budget.left < 0) return;
  s.budget.left -= s.l;
  for (let j = s.activeSize; j < s.l; j++) s.G[j] = (s.Gbar[j] ?? 0) + (s.p[j] ?? 0);
  const free = Array.from({ length: s.activeSize }, (_, j) => j).filter((j) => isFree(s, j));
  if (free.length * s.l > 2 * s.activeSize * (s.l - s.activeSize)) {
    for (let i = s.activeSize; i < s.l && s.budget.left >= 0; i++) {
      const qi = column(s, i, s.activeSize);
      free.forEach((j) => (s.G[i] = (s.G[i] ?? 0) + (s.alpha[j] ?? 0) * (qi[j] ?? 0)));
    }
    return;
  }
  free.forEach((i) => {
    if (s.budget.left < 0) return;
    const qi = column(s, i, s.l);
    const alphaI = s.alpha[i] ?? 0;
    for (let j = s.activeSize; j < s.l; j++) s.G[j] = (s.G[j] ?? 0) + alphaI * (qi[j] ?? 0);
  });
}

/** do_shrinking's two maxima: the largest violations upward and downward. */
function violations(s: Solver): { gmax1: number; gmax2: number } {
  const most = { gmax1: -Infinity, gmax2: -Infinity };
  for (let i = 0; i < s.activeSize; i++) {
    const g = s.G[i] ?? 0;
    const positive = s.y[i] === 1;
    if (!isUpper(s, i) && positive && -g >= most.gmax1) most.gmax1 = -g;
    if (!isLower(s, i) && positive && g >= most.gmax2) most.gmax2 = g;
    if (!isUpper(s, i) && !positive && -g >= most.gmax2) most.gmax2 = -g;
    if (!isLower(s, i) && !positive && g >= most.gmax1) most.gmax1 = g;
  }
  return most;
}

/** be_shrunk: a variable at a bound whose gradient already keeps it there. */
function shrinkable(s: Solver, i: number, gmax1: number, gmax2: number): boolean {
  const g = s.G[i] ?? 0;
  if (isUpper(s, i)) return s.y[i] === 1 ? -g > gmax1 : -g > gmax2;
  if (isLower(s, i)) return s.y[i] === 1 ? g > gmax2 : g > gmax1;
  return false;
}

/** do_shrinking: unshrink once near the stop, then move each shrinkable variable behind the active set. */
function shrink(s: Solver): void {
  s.budget.left -= s.activeSize;
  const { gmax1, gmax2 } = violations(s);
  if (!s.unshrink && gmax1 + gmax2 <= s.eps * UNSHRINK_FACTOR) {
    s.unshrink = true;
    reconstructGradient(s);
    s.activeSize = s.l;
  }
  s.budget.left -= s.activeSize;
  for (let i = 0; i < s.activeSize; i++) {
    if (!shrinkable(s, i, gmax1, gmax2)) continue;
    s.activeSize--;
    while (s.activeSize > i) {
      if (!shrinkable(s, s.activeSize, gmax1, gmax2)) {
        swapIndex(s, i, s.activeSize);
        break;
      }
      s.activeSize--;
    }
  }
}

/** calculate_rho: the mean of y·G over free variables, else the middle of the bounds the others set. */
function rhoOf(s: Solver): number {
  s.budget.left -= s.activeSize;
  const bounds = { ub: Infinity, lb: -Infinity, free: 0, sum: 0 };
  for (let i = 0; i < s.activeSize; i++) {
    const yG = (s.y[i] ?? 0) * (s.G[i] ?? 0);
    const upper = isUpper(s, i);
    if (!upper && !isLower(s, i)) Object.assign(bounds, { free: bounds.free + 1, sum: bounds.sum + yG });
    // LIBSVM's min and max keep the current bound only when it compares below or above, so a NaN gives way.
    else if (upper === (s.y[i] === -1)) bounds.ub = bounds.ub < yG ? bounds.ub : yG;
    else bounds.lb = bounds.lb > yG ? bounds.lb : yG;
  }
  return bounds.free > 0 ? bounds.sum / bounds.free : (bounds.ub + bounds.lb) / 2;
}

/** The next working set, reconstructing the whole gradient once before giving up; null at the optimum. */
function nextPair(s: Solver, counter: { left: number }): [number, number] | null {
  const pair = workingSet(s);
  if (pair || s.budget.left < 0) return pair;
  reconstructGradient(s);
  s.activeSize = s.l;
  const retried = workingSet(s);
  if (retried) counter.left = 1;
  return retried;
}

/** Solver::Solve: α, rho and the iterations; undefined when the work charged passes the budget, at any point. */
export function solveSmo(problem: SolverProblem, kernel: TrainingKernel, budget: Budget): SolverSolution | undefined {
  const s = started(problem, kernel, budget);
  const counter = { left: Math.min(s.l, SHRINK_PERIOD) + 1 };
  let iterations = 0;
  while (budget.left >= 0) {
    if (--counter.left === 0) {
      counter.left = Math.min(s.l, SHRINK_PERIOD);
      shrink(s);
    }
    const pair = nextPair(s, counter);
    if (!pair) break;
    iterations++;
    step(s, pair[0], pair[1]);
  }
  const rho = rhoOf(s);
  if (budget.left < 0) return undefined;
  const alpha = new Array<number>(s.l).fill(0);
  s.activeSet.forEach((original, i) => (alpha[original] = s.alpha[i] ?? 0));
  return { alpha, rho, iterations };
}
