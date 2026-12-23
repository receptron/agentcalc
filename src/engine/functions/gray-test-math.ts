/**
 * Gray's test (Gray 1988) that one cause's cumulative incidence is the same in every group, as R cmprsk's
 * cuminc reports it with rho = 0 and no strata. Each group's subdistribution risk set is
 * R_k = n_k(1 - F_k(t-))/S_k(t-); the score of group k is Σ d1_k - d1·R_k/ΣR, and its covariance is Gray's
 * estimate, with cmprsk's correction for tied events. cmprsk sums V in one pass as v + c v3 c' + c v2' + v2 c';
 * each of its terms is t3 w w' with w = a + t4 (c_final - c_t) (a cause) or t4 (c_final - c_t) (another cause), and V
 * is summed so here, backwards, so that a term whose c no longer moves is not two large terms cancelling. The scores
 * sum to 0, so the test s' V⁻¹ s is taken in orthonormal contrasts, where it is cmprsk's and its rank does not depend on
 * the groups' order.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { competingSteps, type CompetingStep, type CompetingSubject } from "./competing-risks-math";
import { chiSquareUpper } from "./distribution-families-math";
import { dot, transpose } from "./linear-algebra-math";
import { decompose, solve, type Matrix } from "./matrix-math";
import { sum } from "./survival-math";
import { singularValues } from "./svd-math";

export interface GrayTest {
  chisq: number;
  pvalue: number;
  df: number;
}

/** Each group's F(t-) and S(t-), the pooled F(t-), a bound on the pooled F's rounding, and the times before. */
interface Before {
  incidence: number[];
  survival: number[];
  pooled: number;
  rounding: number;
  times: number;
}

/** One time's quantities: each group's S(t) and F(t), Σ n_k/S_k(t-), Σ R_k and the pooled F(t). */
interface Moment {
  survivalAfter: number[];
  incidenceAfter: number[];
  weight: number;
  riskSum: number;
  pooledAfter: number;
  pooledRounding: number;
}

/** One time, with the state before it, its quantities and Gray's a(i, j) there. */
interface Visit {
  step: CompetingStep;
  before: Before;
  moment: Moment;
  a: Matrix;
}

/** The backward sums: c_final - c_t for the time being visited, V, and V over every term's absolute value. */
interface Backward {
  later: Matrix;
  covariance: Matrix;
  magnitude: Matrix;
}

/** R's qr tolerance, the one cmprsk's rank check uses, applied here to the singular values in the contrasts and to the
 *  magnitude of the terms that built them. */
const RANK_TOLERANCE = 1e-7;
/** (Subjects + 1) × groups³, the dense sums' work (each time adds a groups² term per group), beyond which the test is not attempted. */
const GRAY_WORK_LIMIT = 100_000_000;

const square = (size: number): Matrix => Array.from({ length: size }, () => Array.from({ length: size }, () => 0));

/** A first-order bound on the pooled F's rounding after a time: its addition, and d/Σt's, whose Σt sums `live`
 *  shares n_k/S_k in an order the groups' numbering sets, each S_k rounded up to twice per earlier time. */
function pooledRounding(before: Before, jump: number, pooled: number, live: number): number {
  return before.rounding + Number.EPSILON * (Math.abs(pooled) + (2 * (live + before.times) + 1) * Math.abs(jump));
}

/** The pooled F after a time and its rounding bound, F taken as exactly 1 within that bound so that the groups' order
 *  cannot leave it a few ulps off; cmprsk's Σ d/Σ(n_k/S_k) can pass 1, and is kept where it does by more. */
function pooledAfter(before: Before, events: number, weight: number, live: number): { pooled: number; rounding: number } {
  const jump = events / weight;
  const pooled = before.pooled + jump;
  const rounding = pooledRounding(before, jump, pooled, live);
  return { pooled: Math.abs(1 - pooled) <= rounding ? 1 : pooled, rounding };
}

/** The moment at one step, over the groups with someone at risk. */
function momentOf(before: Before, { atRisk, cause, competing }: CompetingStep): Moment {
  const at = (values: readonly number[], group: number): number => values[group] ?? 0;
  const live = atRisk.map((count) => count > 0);
  const survivalAfter = before.survival.map((s, k) => (live[k] ? (s * (at(atRisk, k) - at(cause, k) - at(competing, k))) / at(atRisk, k) : s));
  const incidenceAfter = before.incidence.map((f, k) => (live[k] ? f + (at(before.survival, k) * at(cause, k)) / at(atRisk, k) : f));
  const weight = sum(atRisk.map((n, k) => (live[k] ? n / at(before.survival, k) : 0)));
  const riskSum = sum(atRisk.map((n, k) => (live[k] ? (n * (1 - at(before.incidence, k))) / at(before.survival, k) : 0)));
  const pooled = pooledAfter(before, sum(cause), weight, live.filter(Boolean).length);
  return { survivalAfter, incidenceAfter, weight, riskSum, pooledAfter: pooled.pooled, pooledRounding: pooled.rounding };
}

/** Gray's a(i, j) at this step: t_i(δ_ij - t_j/Σt), t_k = n_k/S_k(t-), 0 for a group with no one at risk. */
function coefficients(before: Before, atRisk: readonly number[], weight: number): Matrix {
  const shares = atRisk.map((n, k) => (n > 0 ? n / (before.survival[k] ?? 1) : 0));
  return shares.map((rowShare, i) => shares.map((share, j) => rowShare * ((i === j ? 1 : 0) - share / weight)));
}

/** Every time, in order, with the state before it. */
function visitsOf(steps: readonly CompetingStep[], groupCount: number): Visit[] {
  const start: Before = {
    incidence: Array.from({ length: groupCount }, () => 0),
    survival: Array.from({ length: groupCount }, () => 1),
    pooled: 0,
    rounding: 0,
    times: 0,
  };
  const visits: Visit[] = [];
  steps.reduce((before, step) => {
    const moment = momentOf(before, step);
    visits.push({ step, before, moment, a: coefficients(before, step.atRisk, moment.weight) });
    return {
      incidence: moment.incidenceAfter,
      survival: moment.survivalAfter,
      pooled: moment.pooledAfter,
      rounding: moment.pooledRounding,
      times: before.times + 1,
    };
  }, start);
  return visits;
}

/** Each group's score Σ d1_k - d1·R_k/ΣR, R_k = n_k(1 - F_k(t-))/S_k(t-). */
function scoreOf(visits: readonly Visit[], groupCount: number): number[] {
  return visits.reduce(
    (score, { step, before, moment }) =>
      score.map((value, i) => {
        const n = step.atRisk[i] ?? 0;
        if (n <= 0) return value;
        const risk = (n * (1 - (before.incidence[i] ?? 0))) / (before.survival[i] ?? 1);
        return value + (step.cause[i] ?? 0) - (sum(step.cause) * risk) / moment.riskSum;
      }),
    Array.from({ length: groupCount }, () => 0),
  );
}

/** Adds t3 w w' to V, and |t3 w w'| to its magnitude. */
function addTerm(sums: Backward, t3: number, w: readonly number[]): void {
  sums.covariance = sums.covariance.map((row, i) => row.map((value, j) => value + t3 * (w[i] ?? 0) * (w[j] ?? 0)));
  sums.magnitude = sums.magnitude.map((row, i) => row.map((value, j) => value + Math.abs(t3 * (w[i] ?? 0) * (w[j] ?? 0))));
}

/** The cause's events at a time: each group at risk adds its term, tied events corrected by 1 - (d1 - 1)/(Σt·S_k(t-) - 1). */
function addCauseTerms(sums: Backward, { step, before, moment, a }: Visit): void {
  const events = sum(step.cause);
  if (events <= 0) return;
  step.atRisk.forEach((n, k) => {
    if (n <= 0) return;
    const survivalBefore = before.survival[k] ?? 1;
    const after = moment.survivalAfter[k] ?? 0;
    const t4 = after > 0 ? 1 - (1 - moment.pooledAfter) / after : 1;
    const tie = events > 1 ? 1 - (events - 1) / (moment.weight * survivalBefore - 1) : 1;
    const t3 = (tie * survivalBefore * events) / (moment.weight * n);
    addTerm(
      sums,
      t3,
      a.map((row, i) => (row[k] ?? 0) + t4 * (sums.later[i]?.[k] ?? 0)),
    );
  });
}

/** Other causes' events at a time: each group with one adds its term, ties corrected by 1 - (d2 - 1)/(n - 1). */
function addCompetingTerms(sums: Backward, { step, before, moment }: Visit): void {
  step.competing.forEach((events, k) => {
    const after = moment.survivalAfter[k] ?? 0;
    if (after <= 0 || events <= 0) return;
    const n = step.atRisk[k] ?? 0;
    const survivalBefore = before.survival[k] ?? 1;
    const t4 = (1 - moment.pooledAfter) / after;
    const tie = events > 1 ? 1 - (events - 1) / (n - 1) : 1;
    const t3 = (tie * survivalBefore * survivalBefore * events) / (n * n);
    addTerm(
      sums,
      t3,
      sums.later.map((row) => t4 * (row[k] ?? 0)),
    );
  });
}

/** c's move at a time, a·d1/(Σt(1 - F(t-))), only where a is not 0, as cmprsk adds it: a time without the cause
 *  moves nothing, where cmprsk's 0/0 fails once the pooled F is 1 with two groups live. */
function addLater(sums: Backward, { step, before, moment, a }: Visit): void {
  const events = sum(step.cause);
  if (events <= 0) return;
  const scale = events / (moment.weight * (1 - before.pooled));
  sums.later = sums.later.map((row, i) => row.map((value, j) => (a[i]?.[j] ? value + (a[i]?.[j] ?? 0) * scale : value)));
}

/** V and its magnitude, summed from the last time back, c_final - c_t growing by each time's move after its terms. */
function covarianceOf(visits: readonly Visit[], groupCount: number): Backward {
  const sums: Backward = { later: square(groupCount), covariance: square(groupCount), magnitude: square(groupCount) };
  [...visits].reverse().forEach((visit) => {
    addCauseTerms(sums, visit);
    addCompetingTerms(sums, visit);
    addLater(sums, visit);
  });
  return sums;
}

/** The orthonormal Helmert contrasts: ng - 1 columns orthogonal to the all-ones vector, the space the scores lie in. */
function contrasts(groupCount: number): Matrix {
  return Array.from({ length: groupCount }, (_row, i) =>
    Array.from({ length: groupCount - 1 }, (_column, j) => {
      const norm = Math.sqrt((j + 1) * (j + 2));
      if (i <= j) return 1 / norm;
      return i === j + 1 ? -(j + 1) / norm : 0;
    }),
  );
}

/** Pᵀ M P and Pᵀ s, the covariance and score in the contrasts, whose spectrum is the same whatever the groups' order. */
function inContrasts(matrix: Matrix, score: readonly number[], basis: Matrix): { matrix: Matrix; score: number[] } {
  const columns = transpose(basis);
  const projected = columns.map((left) =>
    columns.map((right) =>
      dot(
        left,
        matrix.map((row) => dot(row, right)),
      ),
    ),
  );
  return { matrix: projected, score: columns.map((column) => dot(column, score)) };
}

/** Whether every singular value of the covariance clears RANK_TOLERANCE times both the largest and the largest
 *  magnitude of the terms that built it, so that one made of rounding error alone is refused. */
function isFullRank(matrix: Matrix, magnitude: Matrix): boolean {
  if (!matrix.flat().every(Number.isFinite)) return false;
  const values = singularValues(matrix);
  if (isSpreadsheetErrorValue(values)) return false;
  const scale = Math.max(...values, ...magnitude.flat());
  return scale > 0 && values.every((value) => value > scale * RANK_TOLERANCE);
}

/** Whether Gray's dense sums over these subjects and groups fit GRAY_WORK_LIMIT. */
const fitsWork = (subjectCount: number, groupCount: number): boolean => (subjectCount + 1) * groupCount ** 3 <= GRAY_WORK_LIMIT;

/** Gray's test over `groupCount` groups: #DIV/0! for fewer than two groups, a cause that never happens or a singular
 *  covariance; #NUM! past the work limit. */
export function grayTest(subjects: readonly CompetingSubject[], groupCount: number): GrayTest | SpreadsheetError {
  const df = groupCount - 1;
  if (df < 1 || !subjects.some(({ exit }) => exit === "cause")) return DIV_ZERO_ERROR;
  if (!fitsWork(subjects.length, groupCount)) return NUM_ERROR;
  const visits = visitsOf(competingSteps(subjects, groupCount), groupCount);
  const sums = covarianceOf(visits, groupCount);
  const { matrix, score } = inContrasts(sums.covariance, scoreOf(visits, groupCount), contrasts(groupCount));
  const decomposition = isFullRank(matrix, sums.magnitude) ? decompose(matrix) : null;
  if (decomposition === null) return DIV_ZERO_ERROR;
  const chisq = dot(score, solve(decomposition, score));
  return { chisq, pvalue: chiSquareUpper(Math.max(0, chisq), df), df };
}
