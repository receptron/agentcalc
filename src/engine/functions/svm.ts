/**
 * SVM and SVM.PREDICT: not Excel or Google Sheets functions; a support vector machine as scikit-learn 1.10.0's SVC /
 * SVR(kernel, C, gamma) trains it through its fork of libsvm. The data are read as TREE reads them
 * (class-data-math.ts); the kernels are in svm-kernel-math.ts, the solver in svm-solver-math.ts, the one-vs-one models
 * in svm-math.ts and the spills in svm-table-math.ts. SVM.PREDICT retrains from the same arguments, as a sheet holds
 * no model between calls.
 */

import { requiredArg, functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { classData, pointsOf, type ClassData } from "./class-data-math";
import { gammaOf, GAMMA_WORDS, SVM_KERNELS, type KernelSetting, type SvmKernel } from "./svm-kernel-math";
import { isWithinBounds, svmPrediction, svmTable, trainedSvm, SVM_OUTPUTS, SVM_PARTS, SVM_TASKS, type SvmFit } from "./svm-table-math";
import { cellBlock, isLeftOut, optionalNumberArg, type Read } from "./table-args";
import { wordArg, wordFrom } from "./wordArg";

/** Where a call's settings stand: SVM.PREDICT has new_x third, which moves the rest one place on. */
interface Places {
  kernel: number;
  cost: number;
  gamma: number;
  word: number;
  task: number;
}
const SVM_PLACES: Places = { kernel: 2, cost: 3, gamma: 4, word: 5, task: 6 };
const PREDICT_PLACES: Places = { kernel: 3, cost: 4, gamma: 5, word: 6, task: 7 };
const [X_INDEX, Y_INDEX, NEW_INDEX] = [0, 1, 2];
const DEFAULT_COST = 1.0;

type GammaWord = (typeof GAMMA_WORDS)[number];

interface Settings {
  kernel: SvmKernel;
  cost: number;
  gamma: GammaWord | number;
}

interface Fitted {
  fit: SvmFit;
  data: ClassData;
  points: number[][];
}

/** gamma: "scale" (the default) or "auto" in any case, or a number from 0. */
function gammaArg(args: string[], context: FunctionContext, at: number): Read<GammaWord | number> {
  if (isLeftOut(args, at)) return "scale";
  const value = context.evaluateFormula(requiredArg(context, args, at));
  if (typeof value !== "number") return wordFrom(value, GAMMA_WORDS);
  return Number.isFinite(value) && value >= 0 ? value : NUM_ERROR;
}

/** The kernel, C and gamma's word, in argument order; C must be above 0. */
function settingsArg(args: string[], context: FunctionContext, places: Places): Read<Settings> {
  const kernel = wordArg(args, context, places.kernel, SVM_KERNELS, "rbf");
  if (isSpreadsheetErrorValue(kernel)) return kernel;
  const cost = optionalNumberArg(args, context, places.cost, DEFAULT_COST);
  if (isSpreadsheetErrorValue(cost)) return cost;
  if (!(cost > 0) || !Number.isFinite(cost)) return NUM_ERROR;
  const gamma = gammaArg(args, context, places.gamma);
  return isSpreadsheetErrorValue(gamma) ? gamma : { kernel, cost, gamma };
}

/** The model trained, with the points `pointsFor` reads to predict at: #NUM! past the bounds (checked before
 *  training), for no rows, or for a fit that runs out of work. */
function fitted(args: string[], context: FunctionContext, places: Places, pointsFor: (data: ClassData) => Read<number[][]>): Read<Fitted> {
  const settings = settingsArg(args, context, places);
  if (isSpreadsheetErrorValue(settings)) return settings;
  const task = wordArg(args, context, places.task, SVM_TASKS, "classification");
  if (isSpreadsheetErrorValue(task)) return task;
  const data = classData(cellBlock(args, context, Y_INDEX), cellBlock(args, context, X_INDEX));
  if (isSpreadsheetErrorValue(data)) return data;
  if (data.rows.length === 0) return NUM_ERROR;
  const points = pointsFor(data);
  if (isSpreadsheetErrorValue(points)) return points;
  const classes = task === "classification" ? new Set(data.labels).size : 1;
  if (!isWithinBounds(data.rows.length, data.rows[0]?.length ?? 0, classes, points.length)) return NUM_ERROR;
  const setting: KernelSetting = { kernel: settings.kernel, gamma: gammaOf(settings.gamma, data.rows) };
  const fit = trainedSvm(data, task, settings.cost, setting);
  return isSpreadsheetErrorValue(fit) ? fit : { fit, data, points };
}

// SVM(known_x, known_y, [kernel], [C], [gamma], [part], [task])
const svmHandler: FunctionHandler = (args, context) => {
  const part = wordArg(args, context, SVM_PLACES.word, SVM_PARTS, "support");
  if (isSpreadsheetErrorValue(part)) return part;
  const result = fitted(args, context, SVM_PLACES, () => []);
  return isSpreadsheetErrorValue(result) ? result : svmTable(result.fit, part);
};

/** The points to predict at: new_x read as TREE reads it, or the training rows when left out. */
function pointsArg(args: string[], context: FunctionContext, data: ClassData): Read<number[][]> {
  if (isLeftOut(args, NEW_INDEX)) return data.rows;
  return pointsOf(cellBlock(args, context, NEW_INDEX), data.rows[0]?.length ?? 0, data.byRows);
}

// SVM.PREDICT(known_x, known_y, [new_x], [kernel], [C], [gamma], [output], [task])
const predictHandler: FunctionHandler = (args, context) => {
  const output = wordArg(args, context, PREDICT_PLACES.word, SVM_OUTPUTS, "predict");
  if (isSpreadsheetErrorValue(output)) return output;
  const result = fitted(args, context, PREDICT_PLACES, (data) => pointsArg(args, context, data));
  if (isSpreadsheetErrorValue(result)) return result;
  return svmPrediction(result.fit, result.points, output, result.data.byRows);
};

const READING =
  "known_x a column per variable (a row per variable when known_y is a row), known_y a label or value per row; a row with a blank cell is left out";
const SETTINGS =
  'kernel "rbf" (the default), "linear" or "poly" (degree 3, coef0 0); C above 0, 1 by default; gamma "scale" (the default), "auto" or a number from 0; task "classification" (the default) or "regression" (epsilon 0.1); tol 0.001';

[
  {
    name: "SVM",
    handler: svmHandler,
    minArgs: 2,
    maxArgs: 7,
    description: `Support vector machine trained by libsvm as scikit-learn's SVC / SVR: ${READING}; ${SETTINGS}; part "support" (the default) spills the support vectors' row indices from 0 among the rows kept, "support_vectors" their rows, "dual_coef" the dual coefficients, "intercept" the intercepts, "n_support" the support vectors per class, "n_iter" the solver's iterations per pair of classes (not an Excel function)`,
    examples: ["SVM(B2:C40, D2:D40)", 'SVM(B2:C40, D2:D40, "linear", 10, , "dual_coef")', 'SVM(B2:C40, D2:D40, , , , "intercept", "regression")'],
  },
  {
    name: "SVM.PREDICT",
    handler: predictHandler,
    minArgs: 2,
    maxArgs: 8,
    description: `Predicts with a support vector machine trained as SVM trains it: ${READING}; new_x a row per point (a column per point when known_y is a row), the known x when left out; ${SETTINGS}; output "predict" (the default) each point's class or value by libsvm's one-vs-one votes, "decision" its decision value with two classes, or a header row of the classes then each point's one-vs-rest scores past two (classification only) (not an Excel function)`,
    examples: ["SVM.PREDICT(B2:C40, D2:D40, B41:C50)", 'SVM.PREDICT(B2:C40, D2:D40, B41:C50, "poly", 1, "auto", "decision")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
