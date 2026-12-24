/**
 * SVM's spills, as scikit-learn 1.10.0's SVC / SVR expose a fit: support_, support_vectors_, dual_coef_ and intercept_
 * (both negated for two classes, as scikit-learn flips them), n_support_ and n_iter_; and SVM.PREDICT's predictions and
 * decision values. The work a call may take is bounded before training starts. Pure.
 */

import { fitsInSheet } from "../cellArray";
import { CALC_ERROR, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { sortedCodes, type ClassData } from "./class-data-math";
import type { Matrix } from "./matrix-math";
import type { Label } from "./metric-pairs-math";
import { gramWork, trainingKernel, type KernelSetting } from "./svm-kernel-math";
import { decisionValues, fitSvc, fitSvr, ovrDecision, votedClass, type SvmModel } from "./svm-math";
import type { Read } from "./table-args";

export const SVM_TASKS = ["classification", "regression"] as const;
export type SvmTask = (typeof SVM_TASKS)[number];
export const SVM_PARTS = ["support", "support_vectors", "dual_coef", "intercept", "n_support", "n_iter"] as const;
export type SvmPart = (typeof SVM_PARTS)[number];
export const SVM_OUTPUTS = ["predict", "decision"] as const;
export type SvmOutput = (typeof SVM_OUTPUTS)[number];

// The Gram matrix is held whole, so the rows it spans are bounded; the work any call may take is bounded too.
export const MAX_ROWS = 2 ** 11;
export const MAX_WORK = 2 ** 28;

/** A fit with what reading it needs: the classes (null for regression) and the rows it was trained on. */
export interface SvmFit {
  model: SvmModel;
  classes: Label[] | null;
  rows: Matrix;
  setting: KernelSetting;
}

/** The most predicting at `points` points can cost: each point's kernel with every row, its walk over every pair's
 *  support (each row in classes − 1 pairs) and its one-vs-rest scores. */
export const predictionWork = (rows: number, columns: number, classes: number, points: number): number =>
  points * (rows * (columns + 1) + (classes - 1) * rows + classes * classes);

/** Whether a fit over `rows` rows of `columns` columns and `classes` classes (1 for regression) can start, and
 *  predicting at `points` points can finish. */
export const isWithinBounds = (rows: number, columns: number, classes: number, points: number): boolean =>
  rows <= MAX_ROWS && gramWork(rows, columns) <= MAX_WORK && predictionWork(rows, columns, classes, points) <= MAX_WORK;

/** Whether training on `data` for the task and predicting at `points` points stays within the bounds, the classes
 *  counted as the fit codes them (SORT's identity) and only once the rows are known to be few enough to code. */
export function fitsBounds(data: ClassData, task: SvmTask, points: number): boolean {
  if (data.rows.length > MAX_ROWS) return false;
  const classes = task === "classification" ? sortedCodes(data.labels).classes.length : 1;
  return isWithinBounds(data.rows.length, data.rows[0]?.length ?? 0, classes, points);
}

/** The model trained for the task, or #NUM! for one class, a budget run out or a result not finite; text targets for
 *  regression are #VALUE!. */
export function trainedSvm(data: ClassData, task: SvmTask, cost: number, setting: KernelSetting): Read<SvmFit> {
  const budget = { left: MAX_WORK - gramWork(data.rows.length, data.rows[0]?.length ?? 0) };
  const kernel = trainingKernel(setting, data.rows);
  const fitted = (model: SvmModel | undefined, classes: Label[] | null): Read<SvmFit> => {
    const finite = model && model.rho.every(Number.isFinite) && model.coefficients.every((row) => row.every(Number.isFinite));
    return model && finite ? { model, classes, rows: data.rows, setting } : NUM_ERROR;
  };
  if (task === "classification") {
    const { codes, classes } = sortedCodes(data.labels);
    return classes.length < 2 ? NUM_ERROR : fitted(fitSvc(codes, classes.length, cost, kernel, budget), classes);
  }
  const values = data.labels.filter((label): label is number => typeof label === "number");
  return values.length === data.labels.length ? fitted(fitSvr(values, cost, kernel, budget), null) : VALUE_ERROR;
}

/** libsvm's rho as scikit-learn's intercept: −rho, never −0, flipped back for two classes. */
const interceptOf = (rho: number, flipped: boolean): number => (flipped ? -(rho !== 0 ? -rho : 0) : rho !== 0 ? -rho : 0);

const column = (values: readonly CellValue[]): Read<CellArray> =>
  values.length === 0 ? CALC_ERROR : fitsInSheet(values.length, 1) ? values.map((value) => [value]) : NUM_ERROR;

const table = (rows: CellValue[][]): Read<CellArray> =>
  (rows[0]?.length ?? 0) === 0 ? CALC_ERROR : fitsInSheet(rows.length, rows[0]?.length ?? 0) ? rows : NUM_ERROR;

/** SVM's spill for `part`. */
export function svmTable(fit: SvmFit, part: SvmPart): Read<CellArray> {
  const { model } = fit;
  const flipped = model.classes === 2;
  if (part === "support") return column(model.support);
  if (part === "support_vectors") return table(model.support.map((row) => [...(fit.rows[row] ?? [])]));
  if (part === "dual_coef") return table(model.coefficients.map((row) => row.map((value) => (flipped ? -value : value))));
  if (part === "intercept") return column(model.rho.map((rho) => interceptOf(rho, flipped)));
  if (part === "n_support") return column(model.counts);
  return column(model.iterations);
}

/** A point's decision as scikit-learn reports it from its pairwise values: −value for two classes, each class's
 *  one-vs-rest score past that. */
const decisionOf = (fit: SvmFit, values: readonly number[]): number[] =>
  fit.model.classes === 2 ? [-(values[0] ?? 0)] : ovrDecision(fit.model.classes, values);

/** A point's prediction from its pairwise values: the value for regression, else the class the votes choose. */
function predictionOf(fit: SvmFit, values: readonly number[]): CellValue {
  if (fit.classes === null) return values[0] ?? 0;
  return fit.classes[votedClass(fit.model.classes, values)] ?? "";
}

/** Whether the spill for `output` at `count` points fits in the sheet. */
function spillFits(fit: SvmFit, count: number, output: SvmOutput, byRows: boolean): boolean {
  if (output === "decision" && fit.model.classes > 2) return fitsInSheet(count + 1, fit.model.classes);
  return fitsInSheet(byRows ? 1 : count, byRows ? count : 1);
}

/** Each point's cells, decoded from its pairwise values as soon as they are computed, so one point's are held at a
 *  time; undefined from the first point whose values or scores are not finite. */
function decodedPoints(fit: SvmFit, points: Matrix, output: SvmOutput): CellValue[][] | undefined {
  const decoded: CellValue[][] = [];
  const refused = points.some((point) => {
    const values = decisionValues(fit.model, fit.setting, fit.rows, point);
    if (!values.every(Number.isFinite)) return true;
    const cells = output === "predict" ? [predictionOf(fit, values)] : decisionOf(fit, values);
    if (!cells.every((cell) => typeof cell !== "number" || Number.isFinite(cell))) return true;
    decoded.push(cells);
    return false;
  });
  return refused ? undefined : decoded;
}

/** SVM.PREDICT's spill: each point's prediction; or its decision, a header row of the classes over the one-vs-rest
 *  scores past two classes. Decisions for regression are #VALUE!; a spill too large or a value not finite, #NUM!. */
export function svmPrediction(fit: SvmFit, points: Matrix, output: SvmOutput, byRows: boolean): Read<CellArray> {
  if (output === "decision" && fit.classes === null) return VALUE_ERROR;
  if (!spillFits(fit, points.length, output, byRows)) return NUM_ERROR;
  const decoded = decodedPoints(fit, points, output);
  if (!decoded) return NUM_ERROR;
  if (output === "decision" && fit.model.classes > 2) return [fit.classes ?? [], ...decoded];
  return byRows ? [decoded.map(([value]) => value ?? "")] : decoded;
}
