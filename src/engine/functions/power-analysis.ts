/**
 * POWER.TTEST, POWER.PROPORTIONS, POWER.ANOVA and POWER.CHISQ: not Excel or Google Sheets functions;
 * statsmodels' power and sample size for a two-sample t-test (TTestIndPower), two proportions
 * (NormalIndPower of Cohen's h), a one-way ANOVA (FTestAnovaPower) and a chi-square goodness-of-fit
 * test (GofChisquarePower), answering whichever of effect size, n and power is left out. The rules
 * live in power-analysis-math.ts, power-solve-math.ts, noncentral-t-math.ts and noncentral-tails-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import {
  ALTERNATIVES,
  SMALLEST_NOBS,
  anovaPowerAt,
  chiSquarePowerAt,
  effectOf,
  noncentralityOf,
  normalPower,
  proportionEffectSize,
  tTestPower,
  type PowerOf,
  type TestDesign,
} from "./power-analysis-math";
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

const CELLS_PLACES = { effect: 0, nobs: 1, alpha: 2, power: 3, cells: 4 };
// statsmodels' default k_groups and n_bins.
const DEFAULT_CELLS = 2;

/** k_groups or n_bins: a whole number of at least 2 (#NUM! otherwise), 2 when left out. */
function cellsArg(args: string[], context: FunctionContext): Read<number> {
  const cells = optionalNumberArg(args, context, CELLS_PLACES.cells, DEFAULT_CELLS);
  if (isSpreadsheetErrorValue(cells)) return cells;
  return Number.isInteger(cells) && cells >= DEFAULT_CELLS ? cells : NUM_ERROR;
}

/** A power (1 − power when `miss`) at a noncentrality, total n, level and count of groups or bins. */
type CellsPower = (noncentrality: number, nobs: number, alpha: number, cells: number, miss: boolean) => number;

// A target this close above alpha (relative to the smaller of alpha and 1 − alpha, the tail the critical value comes from) is within its rounding, so the noncentrality it asks for is not resolved.
const ALPHA_RESOLUTION = 1e-9;

// Any noncentrality the mixtures sum in a few terms: NaN power there is a critical value that cannot be had at this n, for every effect size.
const PROBE_NONCENTRALITY = 1;

/** Whether a solve asks for a power within ALPHA_RESOLUTION of alpha, above or below it; other malformed questions are left to solvePower. */
function unresolvedTarget({ effect, nobs, power }: PowerQuestion, alpha: number): boolean {
  const solving = power !== null && (effect === null) !== (nobs === null);
  return solving && power - alpha < ALPHA_RESOLUTION * Math.min(alpha, 1 - alpha);
}

/** The question solved: at a fixed n the power depends on the effect size only through λ = effect² n, so an effect size is solved as λ and answered from it, which keeps a large n from starting the search at a huge λ. */
export function cellsAnswer(question: PowerQuestion, design: TestDesign, powerOf: CellsPower, cells: number, smallestNobs: number): number | SpreadsheetError {
  if (unresolvedTarget(question, design.alpha)) return NUM_ERROR;
  const byEffect =
    (miss: boolean): PowerOf =>
    (effect, nobs, { alpha }) =>
      powerOf(noncentralityOf(effect, nobs), nobs, alpha, cells, miss);
  if (question.effect !== null) return solvePower(question, design, byEffect(false), { smallestNobs, missOf: byEffect(true) });
  const byNoncentrality =
    (miss: boolean): PowerOf =>
    (noncentrality, nobs, { alpha }) =>
      powerOf(noncentrality, nobs, alpha, cells, miss);
  if (question.nobs !== null && question.power !== null && Number.isNaN(powerOf(PROBE_NONCENTRALITY, question.nobs, design.alpha, cells, false)))
    return NUM_ERROR;
  const noncentrality = solvePower(question, design, byNoncentrality(false), { smallestNobs, missOf: byNoncentrality(true) });
  return typeof noncentrality === "number" ? effectOf(noncentrality, question.nobs ?? Number.NaN) : noncentrality;
}

/** POWER.ANOVA and POWER.CHISQ: (effect_size, [nobs], [alpha], [power], [k_groups or n_bins]), n searched from `smallestNobs(cells)` up. */
const cellsHandler =
  (powerOf: CellsPower, smallestNobs: (cells: number) => number): FunctionHandler =>
  (args, context) => {
    const effect = solvedOrNumber(args, context, CELLS_PLACES.effect);
    if (isSpreadsheetErrorValue(effect)) return effect;
    const read = nobsAlphaPower(args, context, CELLS_PLACES);
    if (isSpreadsheetErrorValue(read)) return read;
    const cells = cellsArg(args, context);
    if (isSpreadsheetErrorValue(cells)) return cells;
    const design: TestDesign = { alpha: read.alpha, ratio: DEFAULT_RATIO, alternative: "two-sided" };
    return cellsAnswer({ effect, nobs: read.nobs, power: read.power }, design, powerOf, cells, smallestNobs(cells));
  };

// statsmodels searches an ANOVA's total n from 2 per group up, and a goodness-of-fit n from 2 up.
const SMALLEST_PER_GROUP = 2;
const anovaSmallestNobs = (groups: number): number => SMALLEST_PER_GROUP * groups;
const chiSquareSmallestNobs = (): number => SMALLEST_NOBS;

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
  {
    name: "POWER.ANOVA",
    handler: cellsHandler(anovaPowerAt, anovaSmallestNobs),
    minArgs: 1,
    maxArgs: 5,
    description:
      "statsmodels' FTestAnovaPower.solve_power for a one-way ANOVA of k equal groups: leave out exactly one of effect_size (Cohen's f), nobs (the total n over all groups) and power, and it is answered; alpha 0.05 and k_groups 2 by default; n is searched from 2 per group up (not an Excel function)",
    examples: ["POWER.ANOVA(0.25, , 0.05, 0.8, 4)", "POWER.ANOVA(0.25, 120, 0.05, , 3)"],
  },
  {
    name: "POWER.CHISQ",
    handler: cellsHandler(chiSquarePowerAt, chiSquareSmallestNobs),
    minArgs: 1,
    maxArgs: 5,
    description:
      "statsmodels' GofChisquarePower.solve_power for a chi-square goodness-of-fit test over n_bins cells (n_bins − 1 degrees of freedom): leave out exactly one of effect_size (Cohen's w), nobs and power, and it is answered; alpha 0.05 and n_bins 2 by default (not an Excel function)",
    examples: ["POWER.CHISQ(0.3, , 0.05, 0.8, 4)", "POWER.CHISQ(0.3, 100, 0.05, , 4)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
