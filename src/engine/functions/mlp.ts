/**
 * MLP and MLP.PREDICT: not Excel or Google Sheets functions; a multilayer perceptron as scikit-learn 1.10.0's
 * MLPClassifier / MLPRegressor(hidden_layer_sizes, activation, solver="lbfgs") trains it, from starting weights the
 * caller gives in place of its random ones. The data are read as TREE reads them (class-data-math.ts); the network is
 * trained in mlp-math.ts and laid out in mlp-table-math.ts. MLP.PREDICT retrains from the same arguments, as a sheet
 * holds no model between calls.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { classData, pointsOf, type ClassData } from "./class-data-math";
import { ACTIVATIONS, parameterCount, type MlpFit, type Network } from "./mlp-math";
import {
  hiddenSizes,
  isWithinBounds,
  mlpPrediction,
  mlpTable,
  MLP_OUTPUTS,
  MLP_PARTS,
  MLP_TASKS,
  networkOf,
  outcomeOf,
  startingWeights,
  targetsOf,
  trained,
  type Outcome,
} from "./mlp-table-math";
import { cellGrid, cellGridUnlessOversized, isLeftOut, type Read } from "./table-args";
import { wordArg } from "./wordArg";

/** Where a call's settings stand: MLP.PREDICT has new_x fifth, which moves the rest one place on. */
interface Places {
  activation: number;
  word: number;
  task: number;
}
const MLP_PLACES: Places = { activation: 4, word: 5, task: 6 };
const PREDICT_PLACES: Places = { activation: 5, word: 6, task: 7 };
const [X_INDEX, Y_INDEX, HIDDEN_INDEX, WEIGHTS_INDEX, NEW_INDEX] = [0, 1, 2, 3, 4];

interface Fitted {
  fit: MlpFit;
  network: Network;
  outcome: Outcome;
  data: ClassData;
  points: number[][];
}

/** The data, the outcome coded for the task, and the network the settings describe. */
function setUp(args: string[], context: FunctionContext, places: Places): Read<{ data: ClassData; outcome: Outcome; network: Network }> {
  const [task, activation] = [wordArg(args, context, places.task, MLP_TASKS, "classification"), wordArg(args, context, places.activation, ACTIVATIONS, "relu")];
  if (isSpreadsheetErrorValue(task)) return task;
  if (isSpreadsheetErrorValue(activation)) return activation;
  const data = classData(cellGrid(args, context, Y_INDEX), cellGrid(args, context, X_INDEX));
  if (isSpreadsheetErrorValue(data)) return data;
  if (data.rows.length === 0) return NUM_ERROR;
  const hidden = hiddenSizes(cellGridUnlessOversized(args, context, HIDDEN_INDEX));
  if (isSpreadsheetErrorValue(hidden)) return hidden;
  const outcome = outcomeOf(data, task);
  if (isSpreadsheetErrorValue(outcome)) return outcome;
  return { data, outcome, network: networkOf(data.rows[0]?.length ?? 0, hidden, outcome.classes, activation) };
}

/** The network trained, with the points `pointsFor` reads to predict at: #NUM! past the bounds on weights and work
 *  (checked before the weights are read or the outcome laid out) or for a result not finite. */
function fitted(args: string[], context: FunctionContext, places: Places, pointsFor: (data: ClassData) => Read<number[][]>): Read<Fitted> {
  const setting = setUp(args, context, places);
  if (isSpreadsheetErrorValue(setting)) return setting;
  const { data, outcome, network } = setting;
  const points = pointsFor(data);
  if (isSpreadsheetErrorValue(points)) return points;
  if (!isWithinBounds(network, data.rows.length, points.length)) return NUM_ERROR;
  const start = startingWeights(cellGridUnlessOversized(args, context, WEIGHTS_INDEX), parameterCount(network.sizes));
  if (isSpreadsheetErrorValue(start)) return start;
  const fit = trained(data.rows, targetsOf(outcome), network, start);
  return isSpreadsheetErrorValue(fit) ? fit : { fit, network, outcome, data, points };
}

// MLP(known_x, known_y, hidden, initial_weights, [activation], [part], [task])
const mlpHandler: FunctionHandler = (args, context) => {
  const part = wordArg(args, context, MLP_PLACES.word, MLP_PARTS, "weights");
  if (isSpreadsheetErrorValue(part)) return part;
  const result = fitted(args, context, MLP_PLACES, () => []);
  return isSpreadsheetErrorValue(result) ? result : mlpTable(result.fit, part);
};

/** The points to predict at: new_x read as TREE reads it, or the training rows when left out. */
function pointsArg(args: string[], context: FunctionContext, data: ClassData): Read<number[][]> {
  if (isLeftOut(args, NEW_INDEX)) return data.rows;
  return pointsOf(cellGrid(args, context, NEW_INDEX), data.rows[0]?.length ?? 0, data.byRows);
}

// MLP.PREDICT(known_x, known_y, hidden, initial_weights, [new_x], [activation], [output], [task])
const predictHandler: FunctionHandler = (args, context) => {
  const output = wordArg(args, context, PREDICT_PLACES.word, MLP_OUTPUTS, "predict");
  if (isSpreadsheetErrorValue(output)) return output;
  const result = fitted(args, context, PREDICT_PLACES, (data) => pointsArg(args, context, data));
  if (isSpreadsheetErrorValue(result)) return result;
  return mlpPrediction(result.fit, result.network, result.outcome.classes, result.points, output, result.data.byRows);
};

const READING =
  "known_x a column per variable (a row per variable when known_y is a row), known_y a label or value per row; a row with a blank cell is left out";
const SETTINGS =
  'hidden (hidden_layer_sizes) a row or column of whole numbers from 1 to 256, at most 8 layers; initial_weights a row or column of every coefficient, layer by layer and row by row (fan-in × fan-out), then every intercept, layer by layer, as scikit-learn packs them; activation "relu" (the default), "tanh", "logistic" or "identity"; task "classification" (the default) or "regression"; alpha 0.0001, at most 200 iterations';

[
  {
    name: "MLP",
    handler: mlpHandler,
    minArgs: 4,
    maxArgs: 7,
    description: `Multilayer perceptron trained by L-BFGS as scikit-learn's MLPClassifier / MLPRegressor(solver="lbfgs"): ${READING}; ${SETTINGS}; part "weights" (the default) spills the trained weights packed as initial_weights is, "loss" the final loss, "n_iter" the iterations, "converged" whether L-BFGS-B converged (not an Excel function)`,
    examples: ["MLP(B2:C40, D2:D40, 3, F2:F14)", 'MLP(B2:C40, D2:D40, {4,2}, F2:F26, "tanh", "loss")', 'MLP(B2:C40, D2:D40, 3, F2:F14, , , "regression")'],
  },
  {
    name: "MLP.PREDICT",
    handler: predictHandler,
    minArgs: 4,
    maxArgs: 8,
    description: `Predicts with a multilayer perceptron trained as MLP trains it: ${READING}; new_x a row per point (a column per point when known_y is a row), the known x when left out; ${SETTINGS}; output "predict" (the default) each point's class or value, "proba" a header row of the classes then each point's probabilities (classification only) (not an Excel function)`,
    examples: ["MLP.PREDICT(B2:C40, D2:D40, 3, F2:F14, B41:C50)", 'MLP.PREDICT(B2:C40, D2:D40, 3, F2:F14, B41:C50, , "proba")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
