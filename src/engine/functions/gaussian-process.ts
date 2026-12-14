/**
 * GPR: not an Excel function; Gaussian process regression as scikit-learn 1.10.0's GaussianProcessRegressor
 * with kernel ConstantKernel() * k + WhiteKernel() and normalize_y=True: a hyperparameter given is held, one
 * left out is fitted. The rules live in gp-kernel-math.ts, gp-regression-math.ts and gp-fitting-math.ts.
 */

import { fitsInSheet } from "../cellArray";
import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR, finiteOrNum } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";
import { asScikitLearnKeepsThem, KERNEL_KINDS, MATERN_SMOOTHNESSES, type Adjustable, type KernelKind } from "./gp-kernel-math";
import { gpFitted, type HeldSettings } from "./gp-fitting-math";
import { gpPredictions, type GpFit } from "./gp-regression-math";
import { matrixArg } from "./matrix";
import type { Matrix } from "./matrix-math";
import { isLeftOut, numberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

type GprPart = "prediction" | "parameters";

const GPR_PARTS: readonly GprPart[] = ["prediction", "parameters"];

// The fit is cubic in the training points; past this many it is #NUM!.
export const MAX_TRAINING_POINTS = 500;
// Each prediction is a triangular solve, square in the training points; past this many multiply-adds in all,
// new points × training points², it is #NUM!.
export const MAX_PREDICTION_WORK = 2 ** 28;
// Fitting evaluates the likelihood and its gradient, each cubic in the points, tens of times; past this many points
// a hyperparameter left out is #NUM!.
export const MAX_FITTED_POINTS = 100;
// scikit-learn's Matern default ν.
const DEFAULT_SMOOTHNESS = 1.5;

const KERNEL_PLACE = 3;
const NOISE_PLACE = 4;
const PART_PLACE = 5;
const LENGTH_SCALE_PLACE = 6;
const AMPLITUDE_PLACE = 7;
const SHAPE_PLACE = 8;

interface Training {
  points: Matrix;
  values: number[];
  asked: Matrix;
}

/** y: one column or one row, every cell a number (#VALUE! otherwise, numeric text included). */
function valuesArg(args: string[], context: FunctionContext): Read<number[]> {
  const rows = matrixArg(args, context, 1);
  if (isSpreadsheetErrorValue(rows)) return rows;
  if (rows.every((row) => row.length === 1)) return rows.flat();
  return rows.length === 1 ? (rows[0] ?? []) : VALUE_ERROR;
}

/** x, y and new_x, each checked as soon as it is read: more than the limit of points is #NUM!, x and y of
 *  different counts #N/A, new_x of another width #N/A, more prediction work than the limit #NUM!. */
function trainingArgs(args: string[], context: FunctionContext): Read<Training> {
  const points = matrixArg(args, context, 0);
  if (isSpreadsheetErrorValue(points)) return points;
  if (points.length > MAX_TRAINING_POINTS) return NUM_ERROR;
  const values = valuesArg(args, context);
  if (isSpreadsheetErrorValue(values)) return values;
  if (values.length !== points.length) return NA_ERROR;
  const asked = matrixArg(args, context, 2);
  if (isSpreadsheetErrorValue(asked)) return asked;
  const width = points[0]?.length ?? 0;
  if (asked.some((row) => row.length !== width)) return NA_ERROR;
  return asked.length * points.length ** 2 > MAX_PREDICTION_WORK ? NUM_ERROR : { points, values, asked };
}

/** A hyperparameter: left out is null, to be fitted; `valid` decides #NUM!. */
function hyperparameterArg(args: string[], context: FunctionContext, at: number, valid: (value: number) => boolean): Read<number | null> {
  if (isLeftOut(args, at)) return null;
  const value = numberArg(args, context, at);
  if (isSpreadsheetErrorValue(value)) return value;
  return valid(value) && Number.isFinite(value) ? value : NUM_ERROR;
}

const isPositive = (value: number): boolean => value > 0;

/** The kernel's shape: none for the RBF (#VALUE! if given), Matérn's ν among 0.5, 1.5 and 2.5 (1.5 left out,
 *  never fitted), the rational quadratic's α above 0 (fitted when left out). */
function shapeArg(args: string[], context: FunctionContext, kind: KernelKind): Read<number | null> {
  if (kind === "rbf") return isLeftOut(args, SHAPE_PLACE) ? 0 : VALUE_ERROR;
  if (kind === "rational_quadratic") return hyperparameterArg(args, context, SHAPE_PLACE, isPositive);
  if (isLeftOut(args, SHAPE_PLACE)) return DEFAULT_SMOOTHNESS;
  return hyperparameterArg(args, context, SHAPE_PLACE, (value) => MATERN_SMOOTHNESSES.includes(value));
}

type Hyperparameters = Record<Adjustable, number | null>;

// scikit-learn's theta order.
const ADJUSTABLES: readonly Adjustable[] = ["amplitude", "shape", "lengthScale", "noise"];
// The value a free hyperparameter holds until the fit replaces it.
const UNFITTED = 1;

/** length_scale, amplitude and shape, in that order. */
function scalesArgs(args: string[], context: FunctionContext, kind: KernelKind): Read<Omit<Hyperparameters, "noise">> {
  const lengthScale = hyperparameterArg(args, context, LENGTH_SCALE_PLACE, isPositive);
  if (isSpreadsheetErrorValue(lengthScale)) return lengthScale;
  const amplitude = hyperparameterArg(args, context, AMPLITUDE_PLACE, isPositive);
  if (isSpreadsheetErrorValue(amplitude)) return amplitude;
  const shape = shapeArg(args, context, kind);
  return isSpreadsheetErrorValue(shape) ? shape : { lengthScale, amplitude, shape };
}

/** The given hyperparameters after scikit-learn's log/exp round trip, and the free ones named. */
function heldSettings(kind: KernelKind, given: Hyperparameters): HeldSettings {
  const settings = asScikitLearnKeepsThem({
    kind,
    amplitude: given.amplitude ?? UNFITTED,
    lengthScale: given.lengthScale ?? UNFITTED,
    shape: given.shape ?? UNFITTED,
    noise: given.noise ?? UNFITTED,
  });
  return { settings, free: ADJUSTABLES.filter((name) => given[name] === null) };
}

interface Model {
  held: HeldSettings;
  part: GprPart;
}

/** kernel, noise, part, then the scales, each read in its place so the first bad argument is the answer. */
function modelArgs(args: string[], context: FunctionContext): Read<Model> {
  const kind = wordArg(args, context, KERNEL_PLACE, KERNEL_KINDS, "rbf");
  if (isSpreadsheetErrorValue(kind)) return kind;
  const noise = hyperparameterArg(args, context, NOISE_PLACE, (value) => value >= 0);
  if (isSpreadsheetErrorValue(noise)) return noise;
  const part = wordArg(args, context, PART_PLACE, GPR_PARTS, "prediction");
  if (isSpreadsheetErrorValue(part)) return part;
  const scales = scalesArgs(args, context, kind);
  return isSpreadsheetErrorValue(scales) ? scales : { held: heldSettings(kind, { ...scales, noise }), part };
}

/** The hyperparameters and the log marginal likelihood, a labelled row each. */
function parameterRows(fit: GpFit): FormulaValue {
  const { kind, amplitude, lengthScale, shape, noise } = fit.settings;
  const shapeRow: [string, number][] = kind === "rbf" ? [] : [[kind === "matern" ? "nu" : "alpha", shape]];
  const rows: [string, number][] = [
    ["amplitude", amplitude],
    ["length_scale", lengthScale],
    ...shapeRow,
    ["noise", noise],
    ["log_marginal_likelihood", fit.logMarginalLikelihood],
  ];
  return rows.map(([name, value]) => [name, finiteOrNum(value)]);
}

// The prediction spills the mean and the standard deviation.
const PREDICTION_COLUMNS = 2;

// GPR(x, y, new_x, [kernel], [noise], [part], [length_scale], [amplitude], [shape])
const gprHandler: FunctionHandler = (args, context) => {
  const training = trainingArgs(args, context);
  if (isSpreadsheetErrorValue(training)) return training;
  const model = modelArgs(args, context);
  if (isSpreadsheetErrorValue(model)) return model;
  if (model.held.free.length > 0 && training.points.length > MAX_FITTED_POINTS) return NUM_ERROR;
  const fit = gpFitted(model.held, training.points, training.values);
  if (isSpreadsheetErrorValue(fit)) return fit;
  if (model.part === "parameters") return parameterRows(fit);
  if (!fitsInSheet(training.asked.length, PREDICTION_COLUMNS)) return NUM_ERROR;
  return gpPredictions(fit, training.asked).map(({ mean, deviation }) => [finiteOrNum(mean), finiteOrNum(deviation)]);
};

functionRegistry.register({
  name: "GPR",
  handler: gprHandler,
  minArgs: 3,
  maxArgs: 9,
  category: "Statistical",
  spills: true,
  description:
    'Gaussian process regression of y on the points x (a row each) as scikit-learn\'s GaussianProcessRegressor with ConstantKernel()*kernel+WhiteKernel() and normalize_y: kernel "rbf" (the default), "matern" (shape ν 0.5, 1.5 or 2.5) or "rational_quadratic" (shape α), each of noise, length_scale, amplitude and α held at the value given or, left out, fitted by maximising the log marginal likelihood (at most 100 points); part "prediction" (the default) spills the predictive mean and standard deviation at each row of new_x, "parameters" the hyperparameters and log marginal likelihood (not an Excel function)',
  examples: [
    'GPR(A2:A40, B2:B40, D2:D200, "rbf", 0.1, , 1.5, 2)',
    "GPR(A2:A40, B2:B40, D2:D200)",
    'GPR(A2:B40, C2:C40, E2:F20, "matern", 0.01, "parameters", 0.5, 1, 2.5)',
  ],
});
