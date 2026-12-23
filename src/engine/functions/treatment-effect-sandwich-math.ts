/**
 * TREATMENT.EFFECT's standard errors: statsmodels' TreatmentEffect stacks the estimating equations of the effect and
 * POM0, the arm regressions the method uses and the logit's scores, all exactly identified, and takes their HC0
 * sandwich G⁻¹ S G⁻ᵀ / n (the moments centred in S). statsmodels differentiates the moments numerically; here each
 * observation's Jacobian is written out. Parameters are laid out effect, POM0, then the blocks of `Layout`.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { inverse, type Matrix } from "./matrix-math";
import { dot } from "./projection";
import { IPW_WEIGHT, type ArmWeights, type Method, type Part } from "./treatment-effect-weights-math";

/** One observation: its design row (the constant first), outcome, treatment, propensity, the two arm regressions'
 *  predictions, its population share and the arm weights at its propensity. */
export interface Observation {
  z: number[];
  y: number;
  t: number;
  p: number;
  f0: number;
  f1: number;
  share: number;
  arms: ArmWeights;
}

/** Where each block of parameters starts (null when the method has none) and how many there are in all. */
export interface Layout {
  control: number | null;
  treated: number | null;
  logit: number | null;
  size: number;
}

/** An observation's moments and their Jacobian in the parameters. */
interface Contribution {
  moments: number[];
  jacobian: Matrix;
}

/** The parameters' layout for a method over a design of `width` columns. */
export function layoutOf(method: Method, width: number): Layout {
  const arms = method !== "ipw";
  const logit = method !== "ra";
  const control = arms ? 2 : null;
  const treated = arms ? 2 + width : null;
  const logitAt = logit ? 2 + (arms ? 2 * width : 0) : null;
  return { control, treated, logit: logitAt, size: 2 + (arms ? 2 * width : 0) + (logit ? width : 0) };
}

const zeros = (size: number): Matrix => Array.from({ length: size }, () => new Array<number>(size).fill(0));

/** Adds scale·left·rightᵀ into the block of `matrix` whose corner is (row, col). */
function addOuter(matrix: Matrix, [row, col]: readonly [number, number], [left, right]: readonly [readonly number[], readonly number[]], scale: number): void {
  left.forEach((u, i) => {
    const target = matrix[row + i];
    if (target) right.forEach((v, j) => (target[col + j] = (target[col + j] ?? 0) + scale * u * v));
  });
}

/** Writes values into `vector` from `at`. */
const place = (vector: number[], at: number, values: readonly number[]): void => values.forEach((value, i) => (vector[at + i] = value));

/** The logit's score z(t − p) and its derivative −p(1 − p)zzᵀ. */
function addLogit(target: Contribution, at: number, { z, t, p }: Observation): void {
  place(
    target.moments,
    at,
    z.map((x) => x * (t - p)),
  );
  addOuter(target.jacobian, [at, at], [z, z], -p * (1 - p));
}

/** One arm's weighted normal equations, inArm·v·(y − f)z, and their derivatives in its coefficients and the logit's. */
function addArm(
  target: Contribution,
  [at, logit]: readonly [number, number | null],
  [inArm, f, weighted]: readonly [number, number, readonly [number, number]],
  o: Observation,
): void {
  const [weight, slope] = weighted;
  place(
    target.moments,
    at,
    o.z.map((x) => inArm * weight * (o.y - f) * x),
  );
  addOuter(target.jacobian, [at, at], [o.z, o.z], -inArm * weight);
  if (logit !== null) addOuter(target.jacobian, [at, logit], [o.z, o.z], inArm * slope * o.p * (1 - o.p) * (o.y - f));
}

/** Both arms' regressions, when the method has them. */
function addArms(target: Contribution, layout: Layout, o: Observation): void {
  if (layout.control === null || layout.treated === null) return;
  addArm(target, [layout.control, layout.logit], [1 - o.t, o.f0, o.arms.control], o);
  addArm(target, [layout.treated, layout.logit], [o.t, o.f1, o.arms.treated], o);
}

/** IPW's weighted regression on [t, 1]: w(y − a·t − c)·[t, 1], w the part's IPW weight. */
function addIpwEffect(target: Contribution, layout: Layout, [effect, pom0, part]: readonly [number, number, Part], o: Observation): void {
  const [weight, slope] = IPW_WEIGHT[part](o.t, o.p);
  const residual = o.y - effect * o.t - pom0;
  const regressors = [o.t, 1];
  place(
    target.moments,
    0,
    regressors.map((x) => weight * residual * x),
  );
  addOuter(target.jacobian, [0, 0], [regressors, regressors], -weight);
  addOuter(target.jacobian, [0, layout.logit ?? 0], [regressors, o.z], slope * o.p * (1 - o.p) * residual);
}

/** RA's and IPWRA's: the share-weighted difference of the arms' predictions, and the control arm's prediction. */
function addRegressionEffect(target: Contribution, layout: Layout, [effect, pom0]: readonly [number, number], o: Observation): void {
  place(target.moments, 0, [o.share * (o.f1 - o.f0 - effect), o.share * (o.f0 - pom0)]);
  addOuter(target.jacobian, [0, 0], [[1, 0], [1]], -o.share);
  addOuter(target.jacobian, [1, 1], [[1], [1]], -o.share);
  addOuter(target.jacobian, [0, layout.treated ?? 0], [[1], o.z], o.share);
  addOuter(target.jacobian, [0, layout.control ?? 0], [[1, -1], o.z], -o.share);
}

/** AIPW's: each arm's prediction corrected by its residual over the propensity of being in that arm. */
function addAugmentedEffect(target: Contribution, layout: Layout, [effect, pom0]: readonly [number, number], o: Observation): void {
  const [treatedMean, controlMean] = [o.f1 + (o.t * (o.y - o.f1)) / o.p, o.f0 + ((1 - o.t) * (o.y - o.f0)) / (1 - o.p)];
  place(target.moments, 0, [treatedMean - controlMean - effect, controlMean - pom0]);
  addOuter(target.jacobian, [0, 0], [[1, 0], [1]], -1);
  addOuter(target.jacobian, [1, 1], [[1], [1]], -1);
  addOuter(target.jacobian, [0, layout.treated ?? 0], [[1], o.z], 1 - o.t / o.p);
  addOuter(target.jacobian, [0, layout.control ?? 0], [[1, -1], o.z], -(1 - (1 - o.t) / (1 - o.p)));
  const [treatedSlope, controlSlope] = [(-o.t * (o.y - o.f1) * (1 - o.p)) / o.p, ((1 - o.t) * (o.y - o.f0) * o.p) / (1 - o.p)];
  addOuter(target.jacobian, [0, layout.logit ?? 0], [[1], o.z], treatedSlope - controlSlope);
  addOuter(target.jacobian, [1, layout.logit ?? 0], [[1], o.z], controlSlope);
}

/** What the effect's equations are taken at: the method, the part, the effect and POM0. */
export interface Estimating {
  method: Method;
  part: Part;
  effect: number;
  pom0: number;
}

/** One observation's moments and Jacobian under the method. */
export function contribution({ method, part, effect, pom0 }: Estimating, layout: Layout, o: Observation): Contribution {
  const target = { moments: new Array<number>(layout.size).fill(0), jacobian: zeros(layout.size) };
  if (method === "ipw") addIpwEffect(target, layout, [effect, pom0, part], o);
  else if (method === "aipw") addAugmentedEffect(target, layout, [effect, pom0], o);
  else addRegressionEffect(target, layout, [effect, pom0], o);
  addArms(target, layout, o);
  if (layout.logit !== null) addLogit(target, layout.logit, o);
  return target;
}

/** The mean of a list of equal-length vectors. */
const meanOf = (vectors: readonly number[][], size: number): number[] =>
  Array.from({ length: size }, (_, j) => vectors.reduce((sum, vector) => sum + (vector[j] ?? 0), 0) / vectors.length);

/** S: the centred moments' mean outer product. */
function momentCovariance(contributions: readonly Contribution[], size: number): Matrix {
  const mean = meanOf(
    contributions.map((each) => each.moments),
    size,
  );
  const centred = contributions.map((each) => each.moments.map((value, j) => value - (mean[j] ?? 0)));
  return Array.from({ length: size }, (_, i) =>
    Array.from({ length: size }, (_cell, j) => centred.reduce((sum, row) => sum + (row[i] ?? 0) * (row[j] ?? 0), 0) / centred.length),
  );
}

/** The covariance of (effect, POM0): the first two rows of G⁻¹ S G⁻ᵀ / n; #NUM! when G is singular or it is not finite. */
export function effectCovariance(contributions: readonly Contribution[], size: number): Matrix | SpreadsheetError {
  const jacobian = Array.from({ length: size }, (_, i) =>
    meanOf(
      contributions.map((each) => each.jacobian[i] ?? []),
      size,
    ),
  );
  const inverted = inverse(jacobian);
  if (isSpreadsheetErrorValue(inverted)) return NUM_ERROR;
  const rows = inverted.slice(0, 2);
  const covariance = momentCovariance(contributions, size);
  const halves = rows.map((row) => covariance.map((column) => dot(row, column)));
  const answer = halves.map((half) => rows.map((row) => dot(half, row) / contributions.length));
  return answer.flat().every(Number.isFinite) ? answer : NUM_ERROR;
}
