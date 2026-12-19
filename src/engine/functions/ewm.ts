/**
 * EWM: not an Excel function; pandas' `Series.ewm(...)` mean, std and var over a row or a column, with
 * blank cells as pandas' NaN. The rules live in ewm-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { EWM_KINDS, EWM_STATISTICS, ewmPoints, exponentiallyWeighted, type EwmSettings } from "./ewm-math";
import { asSeries, lineWithMissingArg } from "./series-fill";
import { answersByGroup, pointsAt } from "./series-groups";
import { booleanArg, numberArg, optionalNumberArg, type Read } from "./table-args";
import { alongSeries } from "./time-series";
import { wordArg } from "./wordArg";

/** pandas' default min_periods, read as at least 1. */
const DEFAULT_MIN_PERIODS = 0;
const DECAY_AT = 1;
const KIND_AT = 2;
const STATISTIC_AT = 3;
const ADJUST_AT = 4;
const MIN_PERIODS_AT = 5;
const BY_AT = 6;

/** EWM's arguments after the series, in order; the first error among them is the answer. */
function ewmSettings(args: string[], context: FunctionContext): Read<EwmSettings> {
  const decay = numberArg(args, context, DECAY_AT);
  if (isSpreadsheetErrorValue(decay)) return decay;
  const kind = wordArg(args, context, KIND_AT, EWM_KINDS, "alpha");
  if (isSpreadsheetErrorValue(kind)) return kind;
  const statistic = wordArg(args, context, STATISTIC_AT, EWM_STATISTICS, "mean");
  if (isSpreadsheetErrorValue(statistic)) return statistic;
  const adjust = booleanArg(args, context, ADJUST_AT, true);
  if (isSpreadsheetErrorValue(adjust)) return adjust;
  const minPeriods = optionalNumberArg(args, context, MIN_PERIODS_AT, DEFAULT_MIN_PERIODS);
  if (isSpreadsheetErrorValue(minPeriods)) return minPeriods;
  return { decay, kind, statistic, adjust, minPeriods };
}

// EWM(values, decay, [kind], [function], [adjust], [min_periods], [by])
const ewmHandler: FunctionHandler = (args, context) => {
  const line = lineWithMissingArg(args, context, 0);
  if (isSpreadsheetErrorValue(line)) return line;
  const points = ewmPoints(line.cells);
  if (isSpreadsheetErrorValue(points)) return points;
  const settings = ewmSettings(args, context);
  if (isSpreadsheetErrorValue(settings)) return settings;
  const shape = { count: points.length, isRow: line.isRow };
  const answers = answersByGroup(args, context, BY_AT, shape, (positions) => exponentiallyWeighted(pointsAt(points, positions), settings));
  return isSpreadsheetErrorValue(answers) ? answers : alongSeries(asSeries(line), answers);
};

functionRegistry.register({
  name: "EWM",
  handler: ewmHandler,
  minArgs: 2,
  maxArgs: 7,
  category: "Statistical",
  spills: true,
  description:
    'The exponentially weighted "mean" (the default), "std" or "var" at each point of a series, as pandas\' ewm: decay is "alpha" (the default), "span", "com" or "halflife" by kind; adjust (TRUE by default) and min_periods as pandas; a blank cell is a missing point; with by (group keys, one per point), within its group; spills (not an Excel function)',
  examples: ['EWM(B2:B100, 3, "span")', 'EWM(B2:B100, 2, "halflife", "std")', "EWM(B2:B100, 0.5, , , FALSE)", 'EWM(C2:C100, 7, "span", , , , A2:A100)'],
});
