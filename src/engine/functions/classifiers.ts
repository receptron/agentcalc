/**
 * LDA, QDA, NAIVEBAYES, KNN and KNN.REGRESS: not Excel or Google Sheets functions; the classifiers that fit in
 * closed form, as scikit-learn 1.10.0 fits them. The rules live in discriminant-math.ts, naive-bayes-math.ts,
 * nearest-neighbours-math.ts and class-scores-math.ts; the data are read as MNLOGIT reads them (class-data-math.ts).
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { classData, pointsOf, sortedCodes, type ClassData } from "./class-data-math";
import { firstLargest, softmax } from "./class-scores-math";
import { fitLda, fitQda, ldaScores, ldaTransform, qdaScores, type CodedRows } from "./discriminant-math";
import type { Label } from "./metric-pairs-math";
import { fitNaiveBayes, naiveBayesScores } from "./naive-bayes-math";
import { NEIGHBOUR_WEIGHTS, nearestNeighbours, neighbourMean, neighbourProbabilities, type NeighbourWeights } from "./nearest-neighbours-math";
import { numberedNames } from "./pca-math";
import { cellBlock, isLeftOut, numberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const [X_INDEX, Y_INDEX, NEW_INDEX, K_INDEX] = [0, 1, 2, 3];
const OUTPUTS = ["predict", "proba", "transform"] as const;
type Output = (typeof OUTPUTS)[number];
const PROBABILITY_OUTPUTS = ["predict", "proba"] as const;

/** A model's answer at a point: each class's probability, or (LDA) its projection. */
interface Classifier {
  probabilities: (x: readonly number[]) => number[];
  transform?: (x: readonly number[]) => number[];
}

/** The training data and the points to answer at (the training rows when new_x is left out). */
function readData(args: string[], context: FunctionContext): Read<{ data: ClassData; points: number[][] }> {
  const data = classData(cellBlock(args, context, Y_INDEX), cellBlock(args, context, X_INDEX));
  if (isSpreadsheetErrorValue(data)) return data;
  if (isLeftOut(args, NEW_INDEX)) return { data, points: data.rows };
  const points = pointsOf(cellBlock(args, context, NEW_INDEX), data.rows[0]?.length ?? 0, data.byRows);
  return isSpreadsheetErrorValue(points) ? points : { data, points };
}

/** The labels predicted at the points, a column (a row when y is a row). */
const predicted = (labels: CellValue[], byRows: boolean): CellArray => (byRows ? [labels] : labels.map((label) => [label]));

/** The first class of largest probability; #NUM! when a probability is not finite (scikit-learn's NaN, as from overflow). */
const labelOf = (probabilities: number[], classes: Label[]): CellValue =>
  probabilities.every(Number.isFinite) ? (classes[firstLargest(probabilities)] ?? NUM_ERROR) : NUM_ERROR;

/** A classifier's spill: the predicted labels, a header of classes over each point's probabilities, or the projection (#NUM! with no direction). */
function answer(model: Classifier, classes: Label[], read: { data: ClassData; points: number[][] }, output: Output): Read<CellArray> {
  if (output === "transform" && model.transform) {
    const rows = read.points.map((point) => model.transform?.(point) ?? []);
    return rows[0]?.length ? [numberedNames("LD", rows[0].length), ...rows] : NUM_ERROR;
  }
  const probabilities = read.points.map(model.probabilities);
  if (output === "proba") return [classes, ...probabilities];
  return predicted(
    probabilities.map((each) => labelOf(each, classes)),
    read.data.byRows,
  );
}

type Fitter = (coded: CodedRows) => Read<Classifier>;

const ldaModel: Fitter = (coded) => {
  const fit = fitLda(coded);
  return isSpreadsheetErrorValue(fit) ? fit : { probabilities: (x) => softmax(ldaScores(fit, x)), transform: (x) => ldaTransform(fit, x) };
};

const qdaModel: Fitter = (coded) => {
  const fit = fitQda(coded);
  return isSpreadsheetErrorValue(fit) ? fit : { probabilities: (x) => softmax(qdaScores(fit, x)) };
};

const naiveBayesModel: Fitter = (coded) => {
  const fit = fitNaiveBayes(coded);
  return isSpreadsheetErrorValue(fit) ? fit : { probabilities: (x) => softmax(naiveBayesScores(fit, x)) };
};

/** A handler over a fitted classifier, the output read at `outputAt` from `outputs`. */
const classifierHandler =
  (fitter: Fitter, outputs: readonly Output[], outputAt: number): FunctionHandler =>
  (args, context) => {
    const output = wordArg(args, context, outputAt, outputs, "predict");
    if (isSpreadsheetErrorValue(output)) return output;
    const read = readData(args, context);
    if (isSpreadsheetErrorValue(read)) return read;
    const coded = sortedCodes(read.data.labels);
    const model = fitter({ rows: read.data.rows, codes: coded.codes, classes: coded.classes.length });
    return isSpreadsheetErrorValue(model) ? model : answer(model, coded.classes, read, output);
  };

/** KNN's k: a whole number from 1 to the training rows; else #NUM!. */
function neighbourCount(args: string[], context: FunctionContext, rows: number): Read<number> {
  const k = numberArg(args, context, K_INDEX);
  if (isSpreadsheetErrorValue(k)) return k;
  return Number.isInteger(k) && k >= 1 && k <= rows ? k : NUM_ERROR;
}

/** KNN's model over the training rows: k and the weights read, then each class's share of the neighbours' weight. */
function knnFitter(args: string[], context: FunctionContext): Fitter {
  return (coded) => {
    const k = neighbourCount(args, context, coded.rows.length);
    if (isSpreadsheetErrorValue(k)) return k;
    const weights = wordArg(args, context, K_INDEX + 1, NEIGHBOUR_WEIGHTS, "uniform");
    if (isSpreadsheetErrorValue(weights)) return weights;
    return { probabilities: (x) => neighbourProbabilities(nearestNeighbours(coded.rows, x, k, weights), coded.codes, coded.classes) };
  };
}

const knnHandler: FunctionHandler = (args, context) => classifierHandler(knnFitter(args, context), PROBABILITY_OUTPUTS, K_INDEX + 2)(args, context);

/** KNN.REGRESS: y must be numbers; each point's neighbours' weighted mean. */
const knnRegressHandler: FunctionHandler = (args, context) => {
  const read = readData(args, context);
  if (isSpreadsheetErrorValue(read)) return read;
  const y = read.data.labels.filter((label): label is number => typeof label === "number");
  if (y.length !== read.data.labels.length) return VALUE_ERROR;
  const k = neighbourCount(args, context, read.data.rows.length);
  if (isSpreadsheetErrorValue(k)) return k;
  const weights: Read<NeighbourWeights> = wordArg(args, context, K_INDEX + 1, NEIGHBOUR_WEIGHTS, "uniform");
  if (isSpreadsheetErrorValue(weights)) return weights;
  const values: CellValue[] = read.points.map((point) => neighbourMean(nearestNeighbours(read.data.rows, point, k, weights), y));
  return read.data.byRows ? [values] : values.map((value) => [value]);
};

const READING =
  "known_x a column per variable (or a row per variable when known_y is a row), known_y a label per row (numbers or text, the classes sorted as SORT sorts them); a row with a blank cell is left out; new_x a row per point, the known x when left out";

[
  {
    name: "LDA",
    handler: classifierHandler(ldaModel, OUTPUTS, NEW_INDEX + 1),
    minArgs: 2,
    maxArgs: 4,
    description: `Linear discriminant analysis as scikit-learn's LinearDiscriminantAnalysis(solver="svd"): ${READING}; output "predict" (the default) spills each point's class, "proba" a header row of the classes then each point's probabilities, "transform" each point's projection on the discriminant directions (LD1, LD2, …); one class is #DIV/0! (not an Excel function)`,
    examples: ["LDA(B2:D150, E2:E150, B151:D160)", 'LDA(B2:D150, E2:E150, , "transform")'],
  },
  {
    name: "QDA",
    handler: classifierHandler(qdaModel, PROBABILITY_OUTPUTS, NEW_INDEX + 1),
    minArgs: 2,
    maxArgs: 4,
    description: `Quadratic discriminant analysis as scikit-learn's QuadraticDiscriminantAnalysis: ${READING}; output "predict" (the default) or "proba"; a class whose covariance is not of full rank (no more rows than variables) is #NUM! (not an Excel function)`,
    examples: ["QDA(B2:D150, E2:E150, B151:D160)", 'QDA(B2:D150, E2:E150, B151:D160, "proba")'],
  },
  {
    name: "NAIVEBAYES",
    handler: classifierHandler(naiveBayesModel, PROBABILITY_OUTPUTS, NEW_INDEX + 1),
    minArgs: 2,
    maxArgs: 4,
    description: `Gaussian naive Bayes as scikit-learn's GaussianNB (var_smoothing 1E-9): ${READING}; output "predict" (the default) or "proba" (not an Excel function)`,
    examples: ["NAIVEBAYES(B2:D150, E2:E150, B151:D160)"],
  },
  {
    name: "KNN",
    handler: knnHandler,
    minArgs: 4,
    maxArgs: 6,
    description: `k-nearest neighbours classification as scikit-learn's KNeighborsClassifier (Euclidean distance, ties in distance by training order): ${READING}; k from 1 to the training rows (#NUM! otherwise); weights "uniform" (the default) or "distance"; output "predict" (the default) or "proba" (not an Excel function)`,
    examples: ["KNN(B2:D150, E2:E150, B151:D160, 5)", 'KNN(B2:D150, E2:E150, B151:D160, 5, "distance", "proba")'],
  },
  {
    name: "KNN.REGRESS",
    handler: knnRegressHandler,
    minArgs: 4,
    maxArgs: 5,
    description: `k-nearest neighbours regression as scikit-learn's KNeighborsRegressor: each point's neighbours' mean of known_y (numbers), weights "uniform" (the default) or "distance"; ${READING}; k from 1 to the training rows (#NUM! otherwise) (not an Excel function)`,
    examples: ["KNN.REGRESS(B2:C100, D2:D100, B101:C110, 3)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
