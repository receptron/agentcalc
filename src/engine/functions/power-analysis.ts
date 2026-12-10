/**
 * POWER.TTEST and POWER.PROPORTIONS: not Excel or Google Sheets functions; statsmodels' power and
 * sample size for a two-sample t-test (TTestIndPower) and for two proportions (NormalIndPower of
 * Cohen's h), answering whichever of effect size, n per group and power is left out. The rules live
 * in power-analysis-math.ts, power-solve-math.ts and noncentral-t-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { ALTERNATIVES, normalPower, proportionEffectSize, tTestPower, type TestDesign } from "./power-analysis-math";
import { solvePower, type PowerQuestion } from "./power-solve-math";
import { isLeftOut, numberArg, optionalNumberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const DEFAULT_ALPHA = 0.05;
const DEFAULT_RATIO = 1;

/** Where each value sits among a function's arguments. */
interface Places {
  nobs: number;
  alpha: number;
  power: number;
}

/** A number that may be left out to be solved: null then. */
const solvedOrNumber = (args: string[], context: FunctionContext, index: number): Read<number | null> =>
  isLeftOut(args, index) ? null : numberArg(args, context, index);

/** Group 1's n, the level and the power, read at `places`; the first error among them is the answer. */
function nobsAlphaPower(args: string[], context: FunctionContext, places: Places): Read<{ nobs: number | null; alpha: number; power: number | null }> {
  const nobs = solvedOrNumber(args, context, places.nobs);
  if (isSpreadsheetErrorValue(nobs)) return nobs;
  const alpha = optionalNumberArg(args, context, places.alpha, DEFAULT_ALPHA);
  if (isSpreadsheetErrorValue(alpha)) return alpha;
  const power = solvedOrNumber(args, context, places.power);
  return isSpreadsheetErrorValue(power) ? power : { nobs, alpha, power };
}

const TTEST_PLACES = { effect: 0, nobs: 1, alpha: 2, power: 3, ratio: 4, alternative: 5 };

/** POWER.TTEST's ratio and alternative, with the level read before them. */
function tTestDesign(args: string[], context: FunctionContext, alpha: number): Read<TestDesign> {
  const ratio = optionalNumberArg(args, context, TTEST_PLACES.ratio, DEFAULT_RATIO);
  if (isSpreadsheetErrorValue(ratio)) return ratio;
  const alternative = wordArg(args, context, TTEST_PLACES.alternative, ALTERNATIVES, "two-sided");
  return isSpreadsheetErrorValue(alternative) ? alternative : { alpha, ratio, alternative };
}

// POWER.TTEST(effect_size, [nobs], [alpha], [power], [ratio], [alternative])
const tTestHandler: FunctionHandler = (args, context) => {
  const effect = solvedOrNumber(args, context, TTEST_PLACES.effect);
  if (isSpreadsheetErrorValue(effect)) return effect;
  const read = nobsAlphaPower(args, context, TTEST_PLACES);
  if (isSpreadsheetErrorValue(read)) return read;
  const design = tTestDesign(args, context, read.alpha);
  if (isSpreadsheetErrorValue(design)) return design;
  const question: PowerQuestion = { effect, nobs: read.nobs, power: read.power };
  return solvePower(question, design, tTestPower);
};

const PROPORTIONS_PLACES = { p1: 0, p2: 1, nobs: 2, alpha: 3, power: 4 };

const isProportion = (value: number): boolean => value >= 0 && value <= 1;

/** Cohen's h of the two proportions; #NUM! for one outside [0, 1]. */
function proportionsEffect(args: string[], context: FunctionContext): Read<number> {
  const p1 = numberArg(args, context, PROPORTIONS_PLACES.p1);
  if (isSpreadsheetErrorValue(p1)) return p1;
  const p2 = numberArg(args, context, PROPORTIONS_PLACES.p2);
  if (isSpreadsheetErrorValue(p2)) return p2;
  return isProportion(p1) && isProportion(p2) ? proportionEffectSize(p1, p2) : NUM_ERROR;
}

// POWER.PROPORTIONS(p1, p2, [nobs], [alpha], [power])
const proportionsHandler: FunctionHandler = (args, context): number | SpreadsheetError => {
  const effect = proportionsEffect(args, context);
  if (isSpreadsheetErrorValue(effect)) return effect;
  const read = nobsAlphaPower(args, context, PROPORTIONS_PLACES);
  if (isSpreadsheetErrorValue(read)) return read;
  const design: TestDesign = { alpha: read.alpha, ratio: DEFAULT_RATIO, alternative: "two-sided" };
  return solvePower({ effect, nobs: read.nobs, power: read.power }, design, normalPower);
};

[
  {
    name: "POWER.TTEST",
    handler: tTestHandler,
    minArgs: 1,
    maxArgs: 6,
    description:
      'statsmodels\' TTestIndPower.solve_power for a two-sample t-test: leave out exactly one of effect_size (Cohen\'s d), nobs (group 1\'s n) and power, and it is answered; alpha 0.05, ratio (group 2\'s n over group 1\'s) 1 and alternative "two-sided" by default ("larger", "smaller"); n is searched from 2 per group up (not an Excel function)',
    examples: ["POWER.TTEST(0.5, , 0.05, 0.8)", "POWER.TTEST(0.5, 50)"],
  },
  {
    name: "POWER.PROPORTIONS",
    handler: proportionsHandler,
    minArgs: 2,
    maxArgs: 5,
    description:
      "statsmodels' NormalIndPower.solve_power of proportion_effectsize(p1, p2) (Cohen's h), a two-sided test with equal groups: leave out exactly one of nobs (n per group) and power, and it is answered; alpha 0.05 by default (not an Excel function)",
    examples: ["POWER.PROPORTIONS(0.12, 0.10, , 0.05, 0.8)", "POWER.PROPORTIONS(0.12, 0.10, 4000)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
