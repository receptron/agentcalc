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

/** Whether a fit over `rows` rows of `columns` columns can start, and predicting at `points` points can finish. */
export const isWithinBounds = (rows: number, columns: number, points: number): boolean =>
  rows <= MAX_ROWS && gramWork(rows, columns) <= MAX_WORK && points * rows * (columns + 1) <= MAX_WORK;

/** The model trained for the task, or #NUM! for one class, a budget run out or a result not finite; text targets for
 *  regression are #VALUE!. */
export function trainedSvm(data: ClassData, task: SvmTask, cost: number, setting: KernelSetting): Read<SvmFit> {
  const budget = { left: MAX_WORK - gramWork(data.rows.length, data.rows[0]?.length ?? 0) };
  const kernel = trainingKernel(setting, data.rows);
  const fitted = (model: SvmModel | undefined, classes: Label[] | null): Read<SvmFit> => {
    const finite = model && [...model.rho, ...model.coefficients.flat()].every(Number.isFinite);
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

/** A point's decision as scikit-learn reports it: −value for two classes, each class's one-vs-rest score past that. */
function decisionOf(fit: SvmFit, point: readonly number[]): number[] {
  const values = decisionValues(fit.model, fit.setting, fit.rows, point);
  return fit.model.classes === 2 ? [-(values[0] ?? 0)] : ovrDecision(fit.model.classes, values);
}

/** A point's prediction: the value for regression, else the class the votes choose. */
function predictionOf(fit: SvmFit, point: readonly number[]): CellValue {
  const values = decisionValues(fit.model, fit.setting, fit.rows, point);
  if (fit.classes === null) return values[0] ?? 0;
  return fit.classes[votedClass(fit.model.classes, values)] ?? "";
}

/** One value per point, as a row when y was a row. */
function perPoint(values: CellValue[], byRows: boolean): Read<CellArray> {
  if (!fitsInSheet(byRows ? 1 : values.length, byRows ? values.length : 1)) return NUM_ERROR;
  return byRows ? [values] : values.map((value) => [value]);
}

/** SVM.PREDICT's spill: each point's prediction; or its decision, a header row of the classes over the one-vs-rest
 *  scores past two classes. Decisions for regression are #VALUE!. */
export function svmPrediction(fit: SvmFit, points: Matrix, output: SvmOutput, byRows: boolean): Read<CellArray> {
  if (output === "predict")
    return perPoint(
      points.map((point) => predictionOf(fit, point)),
      byRows,
    );
  if (fit.classes === null) return VALUE_ERROR;
  if (fit.model.classes === 2)
    return perPoint(
      points.map((point) => decisionOf(fit, point)[0] ?? 0),
      byRows,
    );
  const scores = points.map((point) => decisionOf(fit, point));
  return fitsInSheet(points.length + 1, fit.classes.length) ? [fit.classes, ...scores] : NUM_ERROR;
}
