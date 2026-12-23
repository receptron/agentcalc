/**
 * Gray's test (Gray 1988) that one cause's cumulative incidence is the same in every group, as R cmprsk's
 * cuminc reports it with rho = 0 and no strata. Each group's subdistribution risk set is
 * R_k = n_k(1 - F_k(t-))/S_k(t-); the score of group k is Σ d1_k - d1·R_k/ΣR, and its covariance is Gray's
 * estimate, with cmprsk's correction for tied events. The test is s' V⁻¹ s over the groups but the last.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { competingSteps, type CompetingStep, type CompetingSubject } from "./competing-risks-math";
import { chiSquareUpper } from "./distribution-families-math";
import { dot } from "./linear-algebra-math";
import { decompose, solve, type Matrix } from "./matrix-math";
import { sum } from "./survival-math";
import { singularValues } from "./svd-math";

export interface GrayTest {
  chisq: number;
  pvalue: number;
  df: number;
}

/** What carries from one time to the next: each group's F(t-) and S(t-), the pooled F(t-), and the sums. */
interface GrayState {
  incidence: number[];
  survival: number[];
  pooled: number;
  c: Matrix;
  v3: number[];
  v2: Matrix;
  v: Matrix;
  score: number[];
}

/** One time's quantities: each group's S(t) and F(t), Σ n_k/S_k(t-), Σ R_k and the pooled F(t). */
interface Moment {
  survivalAfter: number[];
  incidenceAfter: number[];
  weight: number;
  riskSum: number;
  pooledAfter: number;
}

/** R's qr tolerance, which cmprsk's rank check uses: a covariance whose singular values span more is singular. */
const RANK_TOLERANCE = 1e-7;

const square = (rows: number, columns: number): Matrix => Array.from({ length: rows }, () => Array.from({ length: columns }, () => 0));

/** The moment at one step, over the groups with someone at risk. */
function momentOf(state: GrayState, { atRisk, cause, competing }: CompetingStep): Moment {
  const at = (values: readonly number[], group: number): number => values[group] ?? 0;
  const live = atRisk.map((count) => count > 0);
  const survivalAfter = state.survival.map((s, k) => (live[k] ? (s * (at(atRisk, k) - at(cause, k) - at(competing, k))) / at(atRisk, k) : s));
  const incidenceAfter = state.incidence.map((f, k) => (live[k] ? f + (at(state.survival, k) * at(cause, k)) / at(atRisk, k) : f));
  const weight = sum(atRisk.map((n, k) => (live[k] ? n / at(state.survival, k) : 0)));
  const riskSum = sum(atRisk.map((n, k) => (live[k] ? (n * (1 - at(state.incidence, k))) / at(state.survival, k) : 0)));
  return { survivalAfter, incidenceAfter, weight, riskSum, pooledAfter: state.pooled + sum(cause) / weight };
}

/** Gray's a(i, j) at this step: t_i(δ_ij - t_j/Σt), t_k = n_k/S_k(t-), 0 for a group with no one at risk. */
function coefficients(state: GrayState, atRisk: readonly number[], weight: number): Matrix {
  const shares = atRisk.map((n, k) => (n > 0 ? n / (state.survival[k] ?? 1) : 0));
  return shares.map((rowShare, i) => shares.map((share, j) => rowShare * ((i === j ? 1 : 0) - share / weight)));
}

/** Adds this step's a·d1/(Σt(1 - F(t-))) to c, and its score terms. */
function addScoreAndC(state: GrayState, step: CompetingStep, moment: Moment, a: Matrix): void {
  const events = sum(step.cause);
  if (events > 0) {
    const scale = events / (moment.weight * (1 - state.pooled));
    state.c = state.c.map((row, i) => row.map((value, j) => value + (a[i]?.[j] ?? 0) * scale));
  }
  state.score = state.score.map((value, i) => {
    const n = step.atRisk[i] ?? 0;
    if (n <= 0) return value;
    const risk = (n * (1 - (state.incidence[i] ?? 0))) / (state.survival[i] ?? 1);
    return value + (step.cause[i] ?? 0) - (events * risk) / moment.riskSum;
  });
}

/** Adds one group's term to v3, v2 and v, with u_i = rowTerm(i) and v2 moving by sign·u_i·t4·t3. */
function addTerm(state: GrayState, k: number, t4: number, t3: number, rowTerm: (i: number) => number, sign: number): void {
  state.v3[k] = (state.v3[k] ?? 0) + t4 * t4 * t3;
  const terms = state.score.map((_value, i) => rowTerm(i));
  terms.forEach((t1, i) => {
    const row = state.v2[i];
    if (row) row[k] = (row[k] ?? 0) + sign * t1 * t4 * t3;
    state.v[i] = (state.v[i] ?? []).map((value, j) => value + t1 * (terms[j] ?? 0) * t3);
  });
}

/** The cause's events at this step: each group at risk adds its term, tied events corrected by 1 - (d1 - 1)/(Σt·S_k(t-) - 1). */
function addCauseTerms(state: GrayState, step: CompetingStep, moment: Moment, a: Matrix): void {
  const events = sum(step.cause);
  if (events <= 0) return;
  step.atRisk.forEach((n, k) => {
    if (n <= 0) return;
    const survivalBefore = state.survival[k] ?? 1;
    const after = moment.survivalAfter[k] ?? 0;
    const t4 = after > 0 ? 1 - (1 - moment.pooledAfter) / after : 1;
    const tie = events > 1 ? 1 - (events - 1) / (moment.weight * survivalBefore - 1) : 1;
    const t3 = (tie * survivalBefore * events) / (moment.weight * n);
    addTerm(state, k, t4, t3, (i) => (a[i]?.[k] ?? 0) - t4 * (state.c[i]?.[k] ?? 0), 1);
  });
}

/** Other causes' events at this step: each group with one adds its term, ties corrected by 1 - (d2 - 1)/(n - 1). */
function addCompetingTerms(state: GrayState, step: CompetingStep, moment: Moment): void {
  step.competing.forEach((events, k) => {
    const after = moment.survivalAfter[k] ?? 0;
    if (after <= 0 || events <= 0) return;
    const n = step.atRisk[k] ?? 0;
    const survivalBefore = state.survival[k] ?? 1;
    const t4 = (1 - moment.pooledAfter) / after;
    const tie = events > 1 ? 1 - (events - 1) / (n - 1) : 1;
    const t3 = (tie * survivalBefore * survivalBefore * events) / (n * n);
    addTerm(state, k, t4, t3, (i) => t4 * (state.c[i]?.[k] ?? 0), -1);
  });
}

/** The state after one step. */
function advanced(state: GrayState, step: CompetingStep): GrayState {
  const moment = momentOf(state, step);
  const a = coefficients(state, step.atRisk, moment.weight);
  addScoreAndC(state, step, moment, a);
  addCauseTerms(state, step, moment, a);
  addCompetingTerms(state, step, moment);
  return { ...state, incidence: moment.incidenceAfter, survival: moment.survivalAfter, pooled: moment.pooledAfter };
}

/** The covariance V = v + Σ_k c_ik c_jk v3_k + c_ik v2_jk + c_jk v2_ik. */
function covariance({ v, c, v3, v2 }: GrayState): Matrix {
  return v.map((row, i) =>
    row.map((value, j) => value + sum(v3.map((w, k) => (c[i]?.[k] ?? 0) * ((c[j]?.[k] ?? 0) * w + (v2[j]?.[k] ?? 0)) + (c[j]?.[k] ?? 0) * (v2[i]?.[k] ?? 0)))),
  );
}

/** Whether the covariance's singular values stay within RANK_TOLERANCE of the largest. */
function isFullRank(matrix: Matrix): boolean {
  const values = singularValues(matrix);
  if (isSpreadsheetErrorValue(values)) return false;
  const largest = Math.max(...values);
  return largest > 0 && values.every((value) => value > largest * RANK_TOLERANCE);
}

/** Gray's test over `groupCount` groups: #DIV/0! for fewer than two groups or a singular covariance. */
export function grayTest(subjects: readonly CompetingSubject[], groupCount: number): GrayTest | SpreadsheetError {
  const df = groupCount - 1;
  if (df < 1) return DIV_ZERO_ERROR;
  const start: GrayState = {
    incidence: Array.from({ length: groupCount }, () => 0),
    survival: Array.from({ length: groupCount }, () => 1),
    pooled: 0,
    c: square(groupCount, groupCount),
    v3: Array.from({ length: groupCount }, () => 0),
    v2: square(df, groupCount),
    v: square(df, df),
    score: Array.from({ length: df }, () => 0),
  };
  const final = competingSteps(subjects, groupCount).reduce(advanced, start);
  const matrix = covariance(final);
  const decomposition = isFullRank(matrix) ? decompose(matrix) : null;
  if (decomposition === null) return DIV_ZERO_ERROR;
  const chisq = dot(final.score, solve(decomposition, final.score));
  return { chisq, pvalue: chiSquareUpper(Math.max(0, chisq), df), df };
}
