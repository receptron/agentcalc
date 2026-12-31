/**
 * CURVEFIT: not an Excel or Google Sheets function; nonlinear least squares as scipy's curve_fit (Levenberg–
 * Marquardt) fits a named model or a LAMBDA of x and the parameters, spilling each parameter's estimate and
 * standard error. The rules live in levenberg-marquardt.ts, curvefit-models.ts, curvefit-starts.ts and
 * curvefit-math.ts.
 */

import { hasInvalidParameter, parseLambda } from "../nameBinding";
import { isRangeNumber } from "../numericCoercion";
import { stripOuterParens } from "../outerParens";
import { functionRegistry, isFunctionValueName, requiredArg, toNumber, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NAME_ERROR, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";
import { curveFitTable } from "./curvefit-math";
import { curveAt, CURVE_MODELS, MODEL_NAMES, type ModelName } from "./curvefit-models";
import { defaultStart } from "./curvefit-starts";
import { answeredNumbers } from "./lambda-numbers";
import { tableCallee } from "./let-lambda";
import { leastSquares } from "./levenberg-marquardt";
import { fitTablesOf, gridArg, laidOutFit } from "./linest";
import { regressionData } from "./linest-math";
import { isLeftOut, referenceSize, type Read } from "./table-args";
import { blockFirstError, isSparse, type CellBlock } from "./cellBlock";
import { gridUnlessOversized } from "./oversizedBlock";
import { wordArg } from "./wordArg";

const MODEL_INDEX = 2;
const INITIAL_INDEX = 3;

interface CurveData {
  xs: number[];
  ys: number[];
}

/** A model over the data's x: its parameters' names, its values at given parameters, and its default start. */
interface FittedModel {
  names: string[];
  valuesAt: (parameters: readonly number[]) => Read<number[]>;
  start: number[];
}

/** known_y and known_x as LINEST reads them, with one x variable; more is #VALUE!. */
function curveData(args: string[], context: FunctionContext): Read<CurveData> {
  const grids = laidOutFit(fitTablesOf(requiredArg(context, args, 0), requiredArg(context, args, 1), context));
  if (isSpreadsheetErrorValue(grids)) return grids;
  const data = regressionData(grids.yGrid, grids.xGrid);
  if (isSpreadsheetErrorValue(data)) return data;
  const [xs, ...more] = data.columns;
  return xs && more.length === 0 ? { xs, ys: data.ys } : VALUE_ERROR;
}

/** What a LAMBDA answers for x: one number per x, or one number for every x; an error is itself, anything else #VALUE!. */
function curveValues(value: FormulaValue, count: number): Read<number[]> {
  const numbers = answeredNumbers(value);
  if (isSpreadsheetErrorValue(numbers)) return numbers;
  if (numbers.length !== count && numbers.length !== 1) return VALUE_ERROR;
  return numbers.length === count ? numbers : Array.from({ length: count }, () => numbers[0] ?? 0);
}

/** A LAMBDA(x, p1, …, curve), called with x as one column: the parameters after x, starting from 1s as scipy's do. */
function lambdaModel(arg: string, parameterNames: string[], data: CurveData, context: FunctionContext): Read<FittedModel> {
  const callee = tableCallee(arg, parameterNames.length + 1, context);
  if (isSpreadsheetErrorValue(callee)) return callee;
  const column = data.xs.map((x) => [x]);
  return {
    names: parameterNames,
    valuesAt: (parameters) => curveValues(callee([column, ...parameters.map((value) => [[value]])]), data.xs.length),
    start: parameterNames.map(() => 1),
  };
}

const namedModel = (name: ModelName, data: CurveData): FittedModel => ({
  names: CURVE_MODELS[name].names,
  valuesAt: (parameters) => curveAt(CURVE_MODELS[name], data.xs, parameters),
  start: defaultStart(name, data.xs, data.ys),
});

/** The model argument: a LAMBDA of x and at least one parameter, or one of the model names in any case. A
 *  function's name, which says nothing of its parameters, is #VALUE!, as one is where a value is read; a LAMBDA with a
 *  parameter that is no valid name is #NAME?, as its call is. */
function modelArg(args: string[], context: FunctionContext, data: CurveData): Read<FittedModel> {
  const written = stripOuterParens(requiredArg(context, args, MODEL_INDEX).trim());
  if (hasInvalidParameter(written)) return NAME_ERROR;
  const lambda = parseLambda(written);
  if (lambda) {
    const [, ...parameters] = lambda.params.map(({ name }) => name);
    return parameters.length > 0 ? lambdaModel(written, parameters, data, context) : VALUE_ERROR;
  }
  // The model has no default: left out, it reads as a word that is none of the names.
  if (isLeftOut(args, MODEL_INDEX) || isFunctionValueName(written)) return VALUE_ERROR;
  const name = wordArg(args, context, MODEL_INDEX, MODEL_NAMES, "exp");
  return isSpreadsheetErrorValue(name) ? name : namedModel(name, data);
}

/** initial as gridArg reads it, except a reference too large to lay out, kept as its stored cells: such a block never
 *  holds one cell per parameter. */
function startBlock(arg: string, context: FunctionContext): CellBlock {
  const reference = arg.trim();
  return gridUnlessOversized(
    referenceSize(reference),
    () => context.getSparseRangeValues?.(reference),
    () => gridArg(arg, context),
  );
}

/** initial: one number per parameter, or the model's own start when left out; any other count or cell is #VALUE!. */
function startArg(args: string[], context: FunctionContext, model: FittedModel): Read<number[]> {
  if (isLeftOut(args, INITIAL_INDEX)) return model.start;
  const block = startBlock(requiredArg(context, args, INITIAL_INDEX), context);
  if (isSparse(block)) return blockFirstError(block) ?? VALUE_ERROR;
  const cells = block.flat();
  const error = cells.find(isSpreadsheetErrorValue);
  if (error) return error;
  return cells.length === model.names.length && cells.every(isRangeNumber) ? cells.map(toNumber) : VALUE_ERROR;
}

/** The fit from `start`: the model's own error where it fails there, #NUM! where it is no finite number or the search does not settle. */
function fitFrom(model: FittedModel, data: CurveData, start: number[]): FormulaValue {
  const first = model.valuesAt(start);
  if (isSpreadsheetErrorValue(first)) return first;
  if (!first.every(Number.isFinite)) return NUM_ERROR;
  const fit = leastSquares((parameters) => {
    const values = model.valuesAt(parameters);
    return isSpreadsheetErrorValue(values) ? null : values.map((value, row) => value - (data.ys[row] ?? 0));
  }, start);
  return isSpreadsheetErrorValue(fit) ? fit : curveFitTable(model.names, fit);
}

// CURVEFIT(known_y, known_x, model, [initial]); fewer points than parameters is #NUM!, as scipy refuses them.
const curveFitHandler: FunctionHandler = (args, context) => {
  const data = curveData(args, context);
  if (isSpreadsheetErrorValue(data)) return data;
  const model = modelArg(args, context, data);
  if (isSpreadsheetErrorValue(model)) return model;
  const start = startArg(args, context, model);
  if (isSpreadsheetErrorValue(start)) return start;
  return data.ys.length < model.names.length ? NUM_ERROR : fitFrom(model, data, start);
};

functionRegistry.register({
  name: "CURVEFIT",
  handler: curveFitHandler,
  minArgs: 3,
  maxArgs: 4,
  category: "Statistical",
  spills: true,
  description:
    'Fits a curve by nonlinear least squares, as scipy\'s curve_fit (Levenberg–Marquardt): model "exp" (a·e^(b·x)), "exp_offset" (a·e^(b·x)+c), "power" (a·x^b), "logistic" (L/(1+e^(−k·(x−x0)))), "gompertz" (a·e^(−b·e^(−c·x))) or a LAMBDA(x, p1, …, curve); spills each parameter with its estimate and standard error, from initial or a linearised start; #NUM! when it does not converge (not an Excel function)',
  examples: ['CURVEFIT(B2:B20, A2:A20, "logistic")', 'CURVEFIT(B2:B20, A2:A20, "exp", {1, 0.5})', "CURVEFIT(B2:B20, A2:A20, LAMBDA(x, a, b, a / (1 + b * x)))"],
});
