/**
 * THEILSLOPES and SIEGELSLOPES: not Excel functions; scipy's robust lines `theilslopes(y, x, alpha)` and
 * `siegelslopes(y, x, method)` over known_y and known_x paired as SLOPE pairs them. The rules live in
 * robust-slopes-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { NA_ERROR, NUM_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import type { NumericPairs } from "./numericPairs";
import { SIEGEL_METHODS, siegel, theilSen } from "./robust-slopes-math";
import { pairsFrom } from "./statistical-analysis";
import { optionalNumberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const OPTION_AT = 2;
const DEFAULT_CONFIDENCE = 0.95;
/** Both rules take the slope of every pair of points; past this many points that is too much work for a cell. */
export const MAX_ROBUST_POINTS = 2000;

/** The paired points, at most MAX_ROBUST_POINTS of them (#NUM! past it). */
function robustPairs(args: string[], context: FunctionContext): Read<NumericPairs> {
  const pairs = pairsFrom(args, context);
  if (isSpreadsheetErrorValue(pairs)) return pairs;
  return pairs.ys.length > MAX_ROBUST_POINTS ? NUM_ERROR : pairs;
}

/** scipy's NaN (a confidence limit Sen's variance cannot give) as #N/A. */
const numberOrNa = (value: number): CellValue => (Number.isNaN(value) ? NA_ERROR : value);

/** The confidence level: 0.95 when left out, and strictly between 0 and 1 (#NUM! otherwise). */
function confidenceArg(args: string[], context: FunctionContext): Read<number> {
  const alpha = optionalNumberArg(args, context, OPTION_AT, DEFAULT_CONFIDENCE);
  return isSpreadsheetErrorValue(alpha) || (alpha > 0 && alpha < 1) ? alpha : NUM_ERROR;
}

// THEILSLOPES(known_y, known_x, [alpha])
const theilHandler: FunctionHandler = (args, context) => {
  const pairs = robustPairs(args, context);
  if (isSpreadsheetErrorValue(pairs)) return pairs;
  const alpha = confidenceArg(args, context);
  if (isSpreadsheetErrorValue(alpha)) return alpha;
  const line = theilSen(pairs.ys, pairs.xs, alpha);
  if (isSpreadsheetErrorValue(line)) return line;
  const answer: CellArray = [
    ["slope", "intercept", "low_slope", "high_slope"],
    [line.slope, line.intercept, numberOrNa(line.lowSlope), numberOrNa(line.highSlope)],
  ];
  return answer;
};

// SIEGELSLOPES(known_y, known_x, [method])
const siegelHandler: FunctionHandler = (args, context): CellArray | SpreadsheetError => {
  const pairs = robustPairs(args, context);
  if (isSpreadsheetErrorValue(pairs)) return pairs;
  const method = wordArg(args, context, OPTION_AT, SIEGEL_METHODS, "hierarchical");
  if (isSpreadsheetErrorValue(method)) return method;
  const line = siegel(pairs.ys, pairs.xs, method);
  return isSpreadsheetErrorValue(line)
    ? line
    : [
        ["slope", "intercept"],
        [line.slope, line.intercept],
      ];
};

[
  {
    name: "THEILSLOPES",
    handler: theilHandler,
    description:
      "The Theil-Sen line through known_y and known_x, as scipy's theilslopes: the median of the slopes of every pair of points with different x, the intercept as scipy's \"separate\" rule (median y less the slope times median x), and the slope's confidence limits at alpha (0.95 by default); spills a header and slope, intercept, low_slope, high_slope (not an Excel function)",
    examples: ["THEILSLOPES(B2:B50, A2:A50)", "THEILSLOPES(B2:B50, A2:A50, 0.9)"],
  },
  {
    name: "SIEGELSLOPES",
    handler: siegelHandler,
    description:
      'Siegel\'s repeated-medians line through known_y and known_x, as scipy\'s siegelslopes: the median over points of each point\'s median slope to the others; the intercept by method "hierarchical" (the default, the median of y less slope times x) or "separate"; spills a header and slope, intercept (not an Excel function)',
    examples: ["SIEGELSLOPES(B2:B50, A2:A50)", 'SIEGELSLOPES(B2:B50, A2:A50, "separate")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, minArgs: 2, maxArgs: 3, category: "Statistical", spills: true }));
