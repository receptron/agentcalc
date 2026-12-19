/**
 * MAD, SEM, IQR, ENTROPY and VARIATION: not Excel or Google Sheets functions; scipy.stats'
 * median_abs_deviation, sem, iqr, entropy and variation. The data is read as AVERAGE reads it, blanks
 * and text in a range skipped; the rules live in robust-statistics-math.ts.
 */

import { functionRegistry, numberFromCalculated, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import { collectNumbersOrError, overNumbers } from "./statistical";
import { pairsFrom } from "./statistical-analysis";
import { isLeftOut, optionalNumberArg, type Read } from "./table-args";
import { coefficientOfVariation, entropy, interquartileRange, medianAbsoluteDeviation, NORMAL_MAD_SCALE, standardError } from "./robust-statistics-math";

const MAX_AGGREGATE_ARGS = 255;
const NORMAL_SCALE_WORD = "normal";

/** MAD's scale: 1 when left out, a number, or "normal" in any case; another word is #VALUE!. */
function scaleArg(args: string[], context: FunctionContext): Read<number> {
  if (isLeftOut(args, 1)) return 1;
  const arg = requiredArg(context, args, 1);
  const value = context.evaluateFormula(arg);
  if (isSpreadsheetErrorValue(value)) return value;
  if (typeof value !== "string") return numberFromCalculated(arg, value, context);
  return value.toLowerCase() === NORMAL_SCALE_WORD ? NORMAL_MAD_SCALE : VALUE_ERROR;
}

// MAD(data, [scale])
const madHandler: FunctionHandler = (args, context) => {
  const values = collectNumbersOrError([requiredArg(context, args, 0)], context);
  if (isSpreadsheetErrorValue(values)) return values;
  const scale = scaleArg(args, context);
  return isSpreadsheetErrorValue(scale) ? scale : medianAbsoluteDeviation(values, scale);
};

/** p alone read as AVERAGE reads it, or p and q paired by position as CORREL pairs them. */
function weightsArgs(args: string[], context: FunctionContext): Read<[number[], number[] | undefined]> {
  if (isLeftOut(args, 1)) {
    const p = collectNumbersOrError([requiredArg(context, args, 0)], context);
    return isSpreadsheetErrorValue(p) ? p : [p, undefined];
  }
  const pairs = pairsFrom(args, context);
  return isSpreadsheetErrorValue(pairs) ? pairs : [pairs.ys, pairs.xs];
}

// ENTROPY(p, [q], [base]): natural logarithms unless base is given.
const entropyHandler: FunctionHandler = (args, context) => {
  const weights = weightsArgs(args, context);
  if (isSpreadsheetErrorValue(weights)) return weights;
  const base = optionalNumberArg(args, context, 2, Math.E);
  return isSpreadsheetErrorValue(base) ? base : entropy(...weights, base);
};

[
  {
    name: "MAD",
    handler: madHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      'Returns the median absolute deviation, the median of each value\'s distance from the median, over scale (1, a number, or "normal" for a robust standard deviation), as scipy.stats.median_abs_deviation (not an Excel function)',
    examples: ["MAD(A2:A100)", 'MAD(A2:A100, "normal")'],
  },
  {
    name: "SEM",
    handler: overNumbers(standardError),
    minArgs: 1,
    maxArgs: MAX_AGGREGATE_ARGS,
    description: "Returns the standard error of the mean, the sample standard deviation over √n, as scipy.stats.sem (not an Excel function)",
    examples: ["SEM(A2:A100)"],
  },
  {
    name: "IQR",
    handler: overNumbers(interquartileRange),
    minArgs: 1,
    maxArgs: MAX_AGGREGATE_ARGS,
    description:
      "Returns the interquartile range, the third quartile less the first as QUARTILE.INC interpolates them, as scipy.stats.iqr (not an Excel function)",
    examples: ["IQR(A2:A100)"],
  },
  {
    name: "ENTROPY",
    handler: entropyHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      "Returns the Shannon entropy of the weights p, normalised to sum to 1, or with q the Kullback-Leibler divergence of p from q, in natural units unless base is given, as scipy.stats.entropy (not an Excel function)",
    examples: ["ENTROPY(B2:B10)", "ENTROPY(B2:B10, , 2)", "ENTROPY(B2:B10, C2:C10)"],
  },
  {
    name: "VARIATION",
    handler: overNumbers(coefficientOfVariation),
    minArgs: 1,
    maxArgs: MAX_AGGREGATE_ARGS,
    description: "Returns the coefficient of variation, the population standard deviation over the mean, as scipy.stats.variation (not an Excel function)",
    examples: ["VARIATION(A2:A100)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
