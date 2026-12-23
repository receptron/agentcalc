/**
 * Gray's test (Gray 1988) that one cause's cumulative incidence is the same in every group, as R cmprsk's
 * cuminc reports it with rho = 0 and no strata. Each group's subdistribution risk set is
 * R_k = n_k(1 - F_k(t-))/S_k(t-); the score of group k is Σ d1_k - d1·R_k/ΣR, and its covariance is Gray's
 * estimate, with cmprsk's correction for tied events. The scores sum to 0, so the test s' V⁻¹ s is taken in
 * orthonormal contrasts, where it is cmprsk's and its rank does not depend on the groups' order.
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

/** Gray's c, v3, v2 and v sums. */
interface Sums {
  c: Matrix;
  v3: number[];
  v2: Matrix;
  v: Matrix;
}

/** What carries from one time to the next: each group's F(t-) and S(t-), the pooled F(t-), the sums, and the same sums
 *  over every term's absolute value, the scale their rounding error is measured against. */
interface GrayState extends Sums {
  incidence: number[];
  survival: number[];
  pooled: number;
  score: number[];
  magnitude: Sums;
}

/** One time's quantities: each group's S(t) and F(t), Σ n_k/S_k(t-), Σ R_k and the pooled F(t). */
interface Moment {
  survivalAfter: number[];
  incidenceAfter: number[];
  weight: number;
  riskSum: number;
  pooledAfter: number;
}

/** R's qr tolerance, the one cmprsk's rank check uses, applied here to the singular values in the contrasts and to the
 *  magnitude of the terms that built them. */
const RANK_TOLERANCE = 1e-7;
/** (Subjects + 1) × groups³, the dense sums' work (each cause's time adds a groups² term per group), beyond which the test is not attempted. */
const GRAY_WORK_LIMIT = 100_000_000;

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

/** matrix + size(a·scale), entry by entry, leaving an entry where a is 0. */
const plusScaled = (matrix: Matrix, a: Matrix, scale: number, size: (term: number) => number): Matrix =>
  matrix.map((row, i) => row.map((value, j) => (a[i]?.[j] ? value + size((a[i]?.[j] ?? 0) * scale) : value)));

/** Adds this step's a·d1/(Σt(1 - F(t-))) to c, and its score terms. */
function addScoreAndC(state: GrayState, step: CompetingStep, moment: Moment, a: Matrix): void {
  const events = sum(step.cause);
  // A time without the cause adds nothing, where cmprsk's 0/0 fails once the pooled F is 1 with two groups live; a 0 in a adds nothing, as in cmprsk.
  if (events > 0) {
    const scale = events / (moment.weight * (1 - state.pooled));
    state.c = plusScaled(state.c, a, scale, (term) => term);
    state.magnitude.c = plusScaled(state.magnitude.c, a, scale, Math.abs);
  }
  state.score = state.score.map((value, i) => {
    const n = step.atRisk[i] ?? 0;
    if (n <= 0) return value;
    const risk = (n * (1 - (state.incidence[i] ?? 0))) / (state.survival[i] ?? 1);
    return value + (step.cause[i] ?? 0) - (events * risk) / moment.riskSum;
  });
}

/** Adds u u' t3 to v and sign·u_i·t4·t3 to column k of v2. */
function addToV(sums: Sums, k: number, terms: readonly number[], sign: number, t4: number, t3: number): void {
  terms.forEach((t1, i) => {
    const row = sums.v2[i];
    if (row) row[k] = (row[k] ?? 0) + sign * t1 * t4 * t3;
    sums.v[i] = (sums.v[i] ?? []).map((value, j) => value + t1 * (terms[j] ?? 0) * t3);
  });
}

/** One group's u_i at this step, and the bound on its absolute value from the magnitudes. */
interface RowTerm {
  signed: (i: number) => number;
  size: (i: number) => number;
}

/** Adds one group's term to v3, v2 and v, with v2 moving by sign·u_i·t4·t3, and its absolute value to the magnitudes. */
function addTerm(state: GrayState, k: number, t4: number, t3: number, rowTerm: RowTerm, sign: number): void {
  state.v3[k] = (state.v3[k] ?? 0) + t4 * t4 * t3;
  state.magnitude.v3[k] = (state.magnitude.v3[k] ?? 0) + Math.abs(t4 * t4 * t3);
  const terms = state.score.map((_value, i) => rowTerm.signed(i));
  const sizes = state.score.map((_value, i) => rowTerm.size(i));
  addToV(state, k, terms, sign, t4, t3);
  addToV(state.magnitude, k, sizes, 1, Math.abs(t4), Math.abs(t3));
}

/** u_i = base(i) + sign·t4·c_ik, and its bound |base(i)| + |t4|·|c|_ik. */
function rowTerms(base: (i: number) => number, t4: number, state: GrayState, k: number, sign: number): RowTerm {
  return {
    signed: (i) => base(i) + sign * t4 * (state.c[i]?.[k] ?? 0),
    size: (i) => Math.abs(base(i)) + Math.abs(t4) * (state.magnitude.c[i]?.[k] ?? 0),
  };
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
    addTerm(
      state,
      k,
      t4,
      t3,
      rowTerms((i) => a[i]?.[k] ?? 0, t4, state, k, -1),
      1,
    );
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
    addTerm(
      state,
      k,
      t4,
      t3,
      rowTerms(() => 0, t4, state, k, 1),
      -1,
    );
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
function covariance({ v, c, v3, v2 }: Sums): Matrix {
  return v.map((row, i) =>
    row.map((value, j) => value + sum(v3.map((w, k) => (c[i]?.[k] ?? 0) * ((c[j]?.[k] ?? 0) * w + (v2[j]?.[k] ?? 0)) + (c[j]?.[k] ?? 0) * (v2[i]?.[k] ?? 0)))),
  );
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
  const values = singularValues(matrix);
  if (isSpreadsheetErrorValue(values)) return false;
  const scale = Math.max(...values, ...magnitude.flat());
  return scale > 0 && values.every((value) => value > scale * RANK_TOLERANCE);
}

/** The state before the first time, over `groupCount` groups. */
function startOf(groupCount: number): GrayState {
  const zeros = (): number[] => Array.from({ length: groupCount }, () => 0);
  const empty = (): Matrix => square(groupCount, groupCount);
  const sums = (): Sums => ({ c: empty(), v3: zeros(), v2: empty(), v: empty() });
  return { ...sums(), incidence: zeros(), survival: zeros().map(() => 1), pooled: 0, score: zeros(), magnitude: sums() };
}

/** Whether Gray's dense sums over these subjects and groups fit GRAY_WORK_LIMIT. */
const fitsWork = (subjectCount: number, groupCount: number): boolean => (subjectCount + 1) * groupCount ** 3 <= GRAY_WORK_LIMIT;

/** Gray's test over `groupCount` groups: #DIV/0! for fewer than two groups, a cause that never happens or a singular
 *  covariance; #NUM! past the work limit. */
export function grayTest(subjects: readonly CompetingSubject[], groupCount: number): GrayTest | SpreadsheetError {
  const df = groupCount - 1;
  if (df < 1 || !subjects.some(({ exit }) => exit === "cause")) return DIV_ZERO_ERROR;
  if (!fitsWork(subjects.length, groupCount)) return NUM_ERROR;
  const final = competingSteps(subjects, groupCount).reduce(advanced, startOf(groupCount));
  const { matrix, score } = inContrasts(covariance(final), final.score, contrasts(groupCount));
  const decomposition = isFullRank(matrix, covariance(final.magnitude)) ? decompose(matrix) : null;
  if (decomposition === null) return DIV_ZERO_ERROR;
  const chisq = dot(score, solve(decomposition, score));
  return { chisq, pvalue: chiSquareUpper(Math.max(0, chisq), df), df };
}
