/**
 * TREATMENT.EFFECT's standard errors: statsmodels' TreatmentEffect stacks the estimating equations of the two potential
 * outcome means, the arm regressions the method uses and the logit's scores, all exactly identified, and takes their
 * HC0 sandwich G⁻¹ S G⁻ᵀ / n with S the moments' covariance. statsmodels differentiates the moments numerically; here
 * each observation's Jacobian is written out and summed in place, except each POM's derivatives in its arm's
 * coefficients, the population's mean basis, which are averaged whole. A contrast's variance is taken from each
 * observation's influence, c·G⁻¹(ψᵢ − ψ̄), before squaring, so that one POM's error does not come from subtracting
 * covariances far larger than it. Each arm's outcomes come in that arm's own units, 2^exponent: the equations are
 * equivariant in each arm's outcomes apart, so each POM's influence is in its arm's units, and units are brought
 * together only when a contrast combines them. Parameters are laid out POM0, POM1, then the blocks of `Layout`.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { inverse, type Matrix } from "./matrix-math";
import { dot } from "./projection";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";
import { exponentOf, normalisedScaled, weightedMean } from "./treatment-effect-scale-math";
import type { Method, Propensity, Weighted } from "./treatment-effect-weights-math";

/** One observation: its logit design row and each arm regression's (the constant first), outcome (in its arm's
 *  units), whether it is treated, its propensity, the two arm regressions' predictions, its population share, its IPW
 *  weight and its arm regression's weight. */
export interface Observation {
  z: number[];
  zArms: readonly [control: number[], treated: number[]];
  y: number;
  treated: boolean;
  propensity: Propensity;
  predictions: readonly [control: number, treated: number];
  share: number;
  inverseWeight: Weighted;
  armWeight: Weighted;
}

/** Where each block of parameters starts (null when the method has none) and how many there are in all. */
export interface Layout {
  control: number | null;
  treated: number | null;
  logit: number | null;
  size: number;
}

/** The parameters' layout for a method over a design of `width` columns. */
export function layoutOf(method: Method, width: number): Layout {
  const arms = method !== "ipw";
  const logit = method !== "ra";
  const logitAt = logit ? 2 + (arms ? 2 * width : 0) : null;
  return { control: arms ? 2 : null, treated: arms ? 2 + width : null, logit: logitAt, size: 2 + (arms ? 2 * width : 0) + (logit ? width : 0) };
}

/** What one observation adds to: its own moments, and the running sum of the Jacobian. */
interface Target {
  moments: number[];
  jacobian: Matrix;
}

/** Adds scale·left·rightᵀ into the block of the Jacobian whose corner is (row, col). */
function addOuter(
  { jacobian }: Target,
  [row, col]: readonly [number, number],
  [left, right]: readonly [readonly number[], readonly number[]],
  scale: number,
): void {
  left.forEach((u, i) => {
    const target = jacobian[row + i];
    if (target) right.forEach((v, j) => (target[col + j] = (target[col + j] ?? 0) + scale * u * v));
  });
}

/** Writes values into the moments from `at`. */
const place = ({ moments }: Target, at: number, values: readonly number[]): void => values.forEach((value, i) => (moments[at + i] = value));

/** p(1 − p), the propensity's derivative in the logit's linear predictor. */
const spread = ({ p, q }: Propensity): number => p * q;

/** The logit's score z(t − p), t − p being q for a treated row, and its derivative −p(1 − p)zzᵀ. */
function addLogit(target: Target, at: number, o: Observation): void {
  const residual = o.treated ? o.propensity.q : -o.propensity.p;
  place(
    target,
    at,
    o.z.map((x) => x * residual),
  );
  addOuter(target, [at, at], [o.z, o.z], -spread(o.propensity));
}

/** The row's own arm's weighted normal equations, v·(y − f)z, and their derivatives in that arm's coefficients and
 *  the logit's. */
function addArm(target: Target, layout: Layout, o: Observation): void {
  const at = o.treated ? layout.treated : layout.control;
  if (at === null) return;
  const [weight, slope] = o.armWeight;
  const z = o.zArms[Number(o.treated)];
  const residual = o.y - o.predictions[Number(o.treated)];
  place(
    target,
    at,
    z.map((x) => weight * residual * x),
  );
  addOuter(target, [at, at], [z, z], -weight);
  if (layout.logit !== null) addOuter(target, [at, layout.logit], [z, o.z], slope * spread(o.propensity) * residual);
}

/** IPW's: w(y − POMₜ) for the row's own arm t, the weighted mean's equation. */
function addIpwMeans(target: Target, layout: Layout, pom: readonly number[], o: Observation): void {
  const arm = Number(o.treated);
  const [weight, slope] = o.inverseWeight;
  const residual = o.y - (pom[arm] ?? 0);
  place(target, arm, [weight * residual]);
  addOuter(target, [arm, arm], [[1], [1]], -weight);
  addOuter(target, [arm, layout.logit ?? 0], [[1], o.z], slope * spread(o.propensity) * residual);
}

/** RA's and IPWRA's: each arm's prediction, weighted by the row's population share, less its POM. */
function addRegressionMeans(target: Target, _layout: Layout, pom: readonly number[], o: Observation): void {
  place(target, 0, [o.share * (o.predictions[0] - (pom[0] ?? 0)), o.share * (o.predictions[1] - (pom[1] ?? 0))]);
  addOuter(target, [0, 0], [[1, 0], [1]], -o.share);
  addOuter(target, [1, 1], [[1], [1]], -o.share);
}

/** AIPW's arm means at a row: each arm's prediction, the row's own arm's corrected by its residual over the
 *  probability of that arm. */
function augmentedMeans({ y, treated, propensity, predictions }: Observation): [number, number] {
  const [control, treatedMean] = predictions;
  return treated ? [control, treatedMean + (y - treatedMean) / propensity.p] : [control + (y - control) / propensity.q, treatedMean];
}

/** AIPW's: each augmented mean less its POM, with the derivatives of the corrected one. */
function addAugmentedMeans(target: Target, layout: Layout, pom: readonly number[], o: Observation): void {
  const means = augmentedMeans(o);
  const { p, q } = o.propensity;
  const residual = o.y - o.predictions[Number(o.treated)];
  place(target, 0, [means[0] - (pom[0] ?? 0), means[1] - (pom[1] ?? 0)]);
  addOuter(target, [0, 0], [[1, 0], [1]], -1);
  addOuter(target, [1, 1], [[1], [1]], -1);
  addOuter(target, [Number(o.treated), layout.logit ?? 0], [[1], o.z], o.treated ? (-residual * q) / p : (residual * p) / q);
}

/** Each arm's basis averaged over the rows with a weight for each, column by column. */
export const basisMeans = (observations: readonly Observation[], arm: number, weightOf: (o: Observation) => number): number[] =>
  (observations[0]?.zArms[arm] ?? []).map((_, j) =>
    weightedMean(
      observations.map((o) => o.zArms[arm]?.[j] ?? 0),
      observations.map(weightOf),
    ),
  );

/** How much each row's prediction from an arm counts in that arm's POM: RA's and IPWRA's population share, and for
 *  AIPW 1 less what the row's own-arm correction takes back. */
const PREDICTION_WEIGHTS: Record<Method, ((o: Observation) => number)[]> = {
  ipw: [],
  ra: [(o) => o.share, (o) => o.share],
  ipwra: [(o) => o.share, (o) => o.share],
  aipw: [(o) => (o.treated ? 1 : 1 - 1 / o.propensity.q), (o) => (o.treated ? 1 - 1 / o.propensity.p : 1)],
};

/** G's derivatives of each POM in its arm's coefficients, the mean of the weighted basis, written in whole rather than
 *  summed row by row so that far rows neither overflow nor cancel a near one away. */
function placeMeanDerivatives(mean: Matrix, method: Method, layout: Layout, observations: readonly Observation[]): void {
  PREDICTION_WEIGHTS[method].forEach((weightOf, arm) => {
    const at = arm === 0 ? layout.control : layout.treated;
    const row = mean[arm];
    if (at !== null && row) basisMeans(observations, arm, weightOf).forEach((value, j) => (row[at + j] = value));
  });
}

const MEANS: Record<Method, (target: Target, layout: Layout, pom: readonly number[], o: Observation) => void> = {
  ipw: addIpwMeans,
  ra: addRegressionMeans,
  ipwra: addRegressionMeans,
  aipw: addAugmentedMeans,
};

/** One observation's moments under the method, its Jacobian added to `jacobian`. */
function momentsOf(method: Method, layout: Layout, pom: readonly number[], o: Observation, jacobian: Matrix): number[] {
  const target = { moments: new Array<number>(layout.size).fill(0), jacobian };
  MEANS[method](target, layout, pom, o);
  addArm(target, layout, o);
  if (layout.logit !== null) addLogit(target, layout.logit, o);
  return target.moments;
}

/** Each observation's influence on POM0 and POM1: the first two entries of G⁻¹(ψᵢ − ψ̄), G the mean Jacobian. */
function influences(moments: readonly number[][], meanJacobian: Matrix): number[][] | SpreadsheetError {
  const n = moments.length;
  const inverted = inverse(meanJacobian);
  if (isSpreadsheetErrorValue(inverted)) return NUM_ERROR;
  const mean = meanJacobian.map((_, j) => moments.reduce((sum, row) => sum + (row[j] ?? 0), 0) / n);
  const rows = inverted.slice(0, 2);
  return moments.map((row) => {
    const centred = row.map((value, j) => value - (mean[j] ?? 0));
    return rows.map((inverseRow) => dot(inverseRow, centred));
  });
}

const largestOf = (values: readonly number[]): number => values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);

/** The power of two each POM's influences reach, in y's units; null for a POM the contrast leaves out or whose
 *  influences are all 0. */
const reaches = (influence: readonly number[][], contrast: readonly number[], exponents: readonly number[]): (number | null)[] =>
  contrast.map((c, arm) => {
    const column = influence.map((row) => row[arm] ?? 0);
    return c === 0 || largestOf(column) === 0 ? null : (exponents[arm] ?? 0) + exponentOf(column);
  });

/** The standard error of Σ cⱼ·POMⱼ, each POM's influences in its arm's units: √(Σᵢ IFᵢ²) / n in the units of the
 *  POM whose influences reach furthest, each IFᵢ divided by the largest before squaring so that small ones are not
 *  lost. */
function errorOf(influence: readonly number[][], contrast: readonly number[], exponents: readonly number[]): ScaledNumber {
  const reached = reaches(influence, contrast, exponents);
  const present = reached.filter((reach): reach is number => reach !== null);
  if (present.length === 0) return { mantissa: 0, exponent: 0 };
  const exponent = Math.max(...present);
  const inUnits = contrast.map((c, arm) => (reached[arm] === null ? 0 : timesPowerOfTwo(c, (exponents[arm] ?? 0) - exponent)));
  const each = influence.map((row) => dot(inUnits, row));
  const largest = largestOf(each);
  if (largest === 0) return { mantissa: 0, exponent };
  const norm = largest * Math.sqrt(each.reduce((sum, value) => sum + (value / largest) ** 2, 0));
  return normalisedScaled({ mantissa: norm / influence.length, exponent });
}

/** The standard errors of the effect (POM1 − POM0), POM0 and POM1, the arms' outcomes in units 2^exponents; #NUM!
 *  when G is singular or one is not finite. */
export function standardErrors(
  method: Method,
  layout: Layout,
  pom: readonly number[],
  observations: readonly Observation[],
  exponents: readonly [number, number],
): ScaledNumber[] | SpreadsheetError {
  const jacobian = Array.from({ length: layout.size }, () => new Array<number>(layout.size).fill(0));
  const moments = observations.map((o) => momentsOf(method, layout, pom, o, jacobian));
  const meanJacobian = jacobian.map((row) => row.map((value) => value / observations.length));
  placeMeanDerivatives(meanJacobian, method, layout, observations);
  const influence = influences(moments, meanJacobian);
  if (isSpreadsheetErrorValue(influence)) return influence;
  const contrasts = [
    [-1, 1],
    [1, 0],
    [0, 1],
  ];
  const errors = contrasts.map((contrast) => errorOf(influence, contrast, exponents));
  return errors.every((error) => Number.isFinite(error.mantissa)) ? errors : NUM_ERROR;
}
