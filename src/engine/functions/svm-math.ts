/**
 * libsvm's training and prediction as scikit-learn 1.10.0's SVC / SVR drive them (svm.cpp's svm_train and
 * svm_predict_values): C-SVC one-vs-one over the classes in order, the rows of each pair grouped by class with the
 * first class positive; ε-SVR as one problem over 2n variables. The model keeps libsvm's layout: the support vectors
 * grouped by class, (classes − 1) rows of coefficients over them, and rho per pair. Pure.
 */

import type { Matrix } from "./matrix-math";
import { kernelValue, type KernelSetting } from "./svm-kernel-math";
import { solveSmo, type Budget, type SolverProblem, type TrainingKernel } from "./svm-solver-math";

// scikit-learn's tol and SVR's epsilon.
const TOLERANCE = 1e-3;
const EPSILON = 0.1;

/** A trained model as libsvm holds it; `classes` is 0 for regression. */
export interface SvmModel {
  classes: number;
  support: number[];
  coefficients: number[][];
  counts: number[];
  rho: number[];
  iterations: number[];
}

/** The rows of each class, in their order, class by class: svm_group_classes' perm. */
function grouped(codes: readonly number[], classes: number): number[][] {
  const groups = Array.from({ length: classes }, (): number[] => []);
  codes.forEach((code, row) => groups[code]?.push(row));
  return groups;
}

/** One pair's solution as signed coefficients over its rows, or undefined when the budget ran out. */
function pairSolution(first: number[], second: number[], cost: number, kernel: TrainingKernel, budget: Budget) {
  const rows = [...first, ...second];
  const signs = rows.map((_, k) => (k < first.length ? 1 : -1));
  const problem: SolverProblem = { rows, signs, p: rows.map(() => -1), cost, eps: TOLERANCE };
  const solution = solveSmo(problem, kernel, budget);
  return solution && { alpha: Float64Array.from(solution.alpha, (alpha, k) => alpha * (signs[k] ?? 0)), rho: solution.rho, iterations: solution.iterations };
}

/** Visits every pair (i, j) with i < j in libsvm's order, with its index p, without listing them. */
function forEachPair(classes: number, visit: (i: number, j: number, p: number) => void): void {
  const index = { p: 0 };
  for (let i = 0; i < classes; i++) for (let j = i + 1; j < classes; j++) visit(i, j, index.p++);
}

/** Each pair's solution in libsvm's order, stopping at the first the budget cannot finish (then undefined). */
function solvedPairs(groups: number[][], cost: number, kernel: TrainingKernel, budget: Budget) {
  const solved: NonNullable<ReturnType<typeof pairSolution>>[] = [];
  const finished = groups.every((first, i) =>
    groups.slice(i + 1).every((second) => {
      const solution = pairSolution(first, second, cost, kernel, budget);
      if (solution) solved.push(solution);
      return solution !== undefined;
    }),
  );
  return finished ? solved : undefined;
}

type Solved = readonly { alpha: Float64Array }[];

/** Visits each row of pair p with its coefficient there: class i's rows first, then class j's. */
function forEachInPair(groups: number[][], i: number, j: number, alpha: Float64Array, visit: (row: number, value: number, c: number) => void): void {
  const firstSize = groups[i]?.length ?? 0;
  groups[i]?.forEach((row, k) => visit(row, alpha[k] ?? 0, i));
  groups[j]?.forEach((row, k) => visit(row, alpha[firstSize + k] ?? 0, j));
}

/** The support vectors class by class: each row any pair gave a nonzero coefficient. */
function supportOf(groups: number[][], solved: Solved): number[][] {
  const isSupport = new Uint8Array(groups.reduce((rows, group) => rows + group.length, 0));
  forEachPair(groups.length, (i, j, p) =>
    forEachInPair(groups, i, j, solved[p]?.alpha ?? new Float64Array(0), (row, value) => Math.abs(value) > 0 && (isSupport[row] = 1)),
  );
  return groups.map((group) => group.filter((row) => isSupport[row] === 1));
}

/** The coefficients in libsvm's layout: row j − 1 holds class i's in pair (i, j), row i holds class j's. */
function coefficientsOf(groups: number[][], supports: number[][], solved: Solved): number[][] {
  const positionOf = new Int32Array(groups.reduce((rows, group) => rows + group.length, 0)).fill(-1);
  supports.flat().forEach((row, at) => (positionOf[row] = at));
  const coefficients = Array.from({ length: groups.length - 1 }, () => new Array<number>(positionOf.length - positionOf.filter((at) => at < 0).length).fill(0));
  forEachPair(groups.length, (i, j, p) =>
    forEachInPair(groups, i, j, solved[p]?.alpha ?? new Float64Array(0), (row, value, c) => {
      const at = positionOf[row] ?? -1;
      if (at >= 0) (coefficients[c === i ? j - 1 : i] ?? [])[at] = value;
    }),
  );
  return coefficients;
}

/** C-SVC one-vs-one, as svm_train lays it out; undefined when the work budget runs out. */
export function fitSvc(codes: readonly number[], classes: number, cost: number, kernel: TrainingKernel, budget: Budget): SvmModel | undefined {
  const groups = grouped(codes, classes);
  const solved = solvedPairs(groups, cost, kernel, budget);
  if (!solved) return undefined;
  const supports = supportOf(groups, solved);
  const coefficients = coefficientsOf(groups, supports, solved);
  const [rho, iterations] = [solved.map((s) => s.rho), solved.map((s) => s.iterations)];
  return { classes, support: supports.flat(), coefficients, counts: supports.map((group) => group.length), rho, iterations };
}

/** ε-SVR over 2n variables, each row once up and once down; undefined when the work budget runs out. */
export function fitSvr(y: readonly number[], cost: number, kernel: TrainingKernel, budget: Budget): SvmModel | undefined {
  const rows = [...y.keys(), ...y.keys()];
  const signs = rows.map((_, k) => (k < y.length ? 1 : -1));
  const p = [...y.map((value) => EPSILON - value), ...y.map((value) => EPSILON + value)];
  const solution = solveSmo({ rows, signs, p, cost, eps: TOLERANCE }, kernel, budget);
  if (!solution) return undefined;
  const alpha = y.map((_, i) => (solution.alpha[i] ?? 0) - (solution.alpha[i + y.length] ?? 0));
  const support = [...y.keys()].filter((i) => Math.abs(alpha[i] ?? 0) > 0);
  const coefficients = [support.map((i) => alpha[i] ?? 0)];
  return { classes: 0, support, coefficients, counts: [support.length], rho: [solution.rho], iterations: [solution.iterations] };
}

/** svm_predict_values' decision values at x: one per pair for classification, the value for regression. */
export function decisionValues(model: SvmModel, setting: KernelSetting, rows: Matrix, x: readonly number[]): number[] {
  const kernel = model.support.map((row) => kernelValue(setting, x, rows[row] ?? []));
  if (model.classes === 0) {
    const sum = kernel.reduce((total, value, k) => total + (model.coefficients[0]?.[k] ?? 0) * value, 0);
    return [sum - (model.rho[0] ?? 0)];
  }
  const offsets = model.counts.map((_, c) => model.counts.slice(0, c).reduce((sum, count) => sum + count, 0));
  const values: number[] = [];
  forEachPair(model.classes, (i, j, p) => {
    const span = (c: number, row: number): number[] =>
      Array.from({ length: model.counts[c] ?? 0 }, (_, k) => (offsets[c] ?? 0) + k).map((at) => (model.coefficients[row]?.[at] ?? 0) * (kernel[at] ?? 0));
    const sum = [...span(i, j - 1), ...span(j, i)].reduce((total, term) => total + term, 0);
    values.push(sum - (model.rho[p] ?? 0));
  });
  return values;
}

/** The class libsvm's votes choose from the pairs' decision values: the first with the most votes. */
export function votedClass(classes: number, decisions: readonly number[]): number {
  const votes = new Array<number>(classes).fill(0);
  forEachPair(classes, (i, j, p) => (votes[(decisions[p] ?? 0) > 0 ? i : j] = (votes[(decisions[p] ?? 0) > 0 ? i : j] ?? 0) + 1));
  return votes.reduce((best, count, c) => (count > (votes[best] ?? 0) ? c : best), 0);
}

/** scikit-learn's _ovr_decision_function: each class's votes plus its summed confidences squeezed into (−⅓, ⅓). */
export function ovrDecision(classes: number, decisions: readonly number[]): number[] {
  const votes = new Array<number>(classes).fill(0);
  const sums = new Array<number>(classes).fill(0);
  forEachPair(classes, (i, j, p) => {
    const confidence = -(decisions[p] ?? 0);
    sums[i] = (sums[i] ?? 0) - confidence;
    sums[j] = (sums[j] ?? 0) + confidence;
    const winner = (decisions[p] ?? 0) < 0 ? j : i;
    votes[winner] = (votes[winner] ?? 0) + 1;
  });
  return votes.map((count, c) => count + (sums[c] ?? 0) / (3 * (Math.abs(sums[c] ?? 0) + 1)));
}
