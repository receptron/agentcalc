/**
 * WINSORIZE, BOXCOX and YEOJOHNSON: not Excel functions; scipy's `mstats.winsorize`, `boxcox` and
 * `yeojohnson` over a series read as ZSCORE reads it. The rules live in power-transforms-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { NUM_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { boxcoxLambda, yeojohnsonLambda } from "./power-lambda-math";
import { boxcox, winsorize, yeojohnson } from "./power-transforms-math";
import { numberArg, optionalNumberArg, type Read } from "./table-args";
import { alongSeries, seriesArg } from "./time-series";
import { wordArg } from "./wordArg";

const LOWER_AT = 1;
const UPPER_AT = 2;
const LAMBDA_AT = 1;
const PART_AT = 2;
type Part = "values" | "lambda";
const PARTS: readonly Part[] = ["values", "lambda"];

/** A limit in [0, 1] (#NUM! otherwise). */
const isLimit = (limit: number): boolean => limit >= 0 && limit <= 1;

/** WINSORIZE's limits: lower below 1 (scipy fails at 1), upper the lower when left out. */
function limitsArg(args: string[], context: FunctionContext): Read<[number, number]> {
  const lower = numberArg(args, context, LOWER_AT);
  if (isSpreadsheetErrorValue(lower)) return lower;
  const upper = optionalNumberArg(args, context, UPPER_AT, lower);
  if (isSpreadsheetErrorValue(upper)) return upper;
  return isLimit(lower) && lower < 1 && isLimit(upper) ? [lower, upper] : NUM_ERROR;
}

// WINSORIZE(data, lower, [upper])
const winsorizeHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const limits = limitsArg(args, context);
  return isSpreadsheetErrorValue(limits) ? limits : alongSeries(series, winsorize(series.values, ...limits));
};

/** A power transform: its rule at one lambda and its maximum-likelihood lambda. */
interface PowerTransform {
  at: (x: number, lambda: number) => number;
  bestLambda: (values: readonly number[]) => number | SpreadsheetError;
}

/** The lambda given, or the maximum-likelihood one when it is left out. */
function lambdaFor(args: string[], context: FunctionContext, values: readonly number[], transform: PowerTransform): Read<number> {
  if ((args[LAMBDA_AT]?.trim() ?? "") === "") return transform.bestLambda(values);
  return numberArg(args, context, LAMBDA_AT);
}

// BOXCOX / YEOJOHNSON(data, [lambda], [part])
const powerHandler =
  (transform: PowerTransform): FunctionHandler =>
  (args, context) => {
    const series = seriesArg(args, context, 0);
    if (isSpreadsheetErrorValue(series)) return series;
    const part = wordArg(args, context, PART_AT, PARTS, "values");
    if (isSpreadsheetErrorValue(part)) return part;
    const lambda = lambdaFor(args, context, series.values, transform);
    if (isSpreadsheetErrorValue(lambda) || part === "lambda") return lambda;
    return alongSeries(
      series,
      series.values.map((x) => transform.at(x, lambda)),
    );
  };

const PART_NOTE = 'part "values" (the default) spills the transformed values laid out as data, "lambda" answers the lambda used';

[
  {
    name: "WINSORIZE",
    handler: winsorizeHandler,
    minArgs: 2,
    maxArgs: 3,
    description:
      "The values with the floor(lower·n) smallest set to the smallest kept and the floor(upper·n) largest to the largest kept, as scipy's mstats.winsorize(a, limits=(lower, upper)); upper is lower when left out; spills laid out as data (not an Excel function)",
    examples: ["WINSORIZE(B2:B100, 0.05)", "WINSORIZE(B2:B100, 0, 0.1)"],
  },
  {
    name: "BOXCOX",
    handler: powerHandler({ at: boxcox, bestLambda: boxcoxLambda }),
    minArgs: 1,
    maxArgs: 3,
    description: `The Box-Cox transform (x^lambda − 1)/lambda, log x at lambda 0, as scipy's boxcox; lambda by maximum likelihood when left out (every value above 0); ${PART_NOTE} (not an Excel function)`,
    examples: ["BOXCOX(B2:B100)", "BOXCOX(B2:B100, 0.5)", 'BOXCOX(B2:B100, , "lambda")'],
  },
  {
    name: "YEOJOHNSON",
    handler: powerHandler({ at: yeojohnson, bestLambda: yeojohnsonLambda }),
    minArgs: 1,
    maxArgs: 3,
    description: `The Yeo-Johnson transform, Box-Cox's extension to 0 and negative values, as scipy's yeojohnson; lambda by maximum likelihood when left out; ${PART_NOTE} (not an Excel function)`,
    examples: ["YEOJOHNSON(B2:B100)", 'YEOJOHNSON(B2:B100, , "lambda")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
