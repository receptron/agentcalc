/**
 * BINOM.TEST and PROPORTION.CI: not Excel or Google Sheets functions; scipy.stats.binomtest's exact
 * p value and statsmodels' proportion_confint, for rates from samples too small for the normal
 * approximation. The rules live in binomial-test-math.ts and proportion-interval-math.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { binomialTest } from "./binomial-test-math";
import { FISHER_ALTERNATIVES } from "./fisher-exact-math";
import { PROPORTION_METHODS, proportionInterval } from "./proportion-interval-math";
import { allRead, numberArg, optionalNumberArg } from "./table-args";
import { wordArg } from "./wordArg";

const EVEN_ODDS = 0.5;
const DEFAULT_ALPHA = 0.05;

// BINOM.TEST(successes, trials, [p], [alternative]): counts truncated as BINOM.DIST truncates them.
const binomialTestHandler: FunctionHandler = (args, context) => {
  const numbers = allRead([numberArg(args, context, 0), numberArg(args, context, 1), optionalNumberArg(args, context, 2, EVEN_ODDS)]);
  if (isSpreadsheetErrorValue(numbers)) return numbers;
  const alternative = wordArg(args, context, 3, FISHER_ALTERNATIVES, "two-sided");
  if (isSpreadsheetErrorValue(alternative)) return alternative;
  const [successes = 0, trials = 0, p = EVEN_ODDS] = numbers;
  return binomialTest(Math.trunc(successes), Math.trunc(trials), p, alternative);
};

// PROPORTION.CI(successes, trials, [alpha], [method]): lower and upper in a row.
const proportionIntervalHandler: FunctionHandler = (args, context) => {
  const numbers = allRead([numberArg(args, context, 0), numberArg(args, context, 1), optionalNumberArg(args, context, 2, DEFAULT_ALPHA)]);
  if (isSpreadsheetErrorValue(numbers)) return numbers;
  const method = wordArg(args, context, 3, PROPORTION_METHODS, "wilson");
  if (isSpreadsheetErrorValue(method)) return method;
  const [successes = 0, trials = 0, alpha = DEFAULT_ALPHA] = numbers;
  const interval = proportionInterval(successes, trials, alpha, method);
  return isSpreadsheetErrorValue(interval) ? interval : [interval];
};

[
  {
    name: "BINOM.TEST",
    handler: binomialTestHandler,
    minArgs: 2,
    maxArgs: 4,
    description:
      'Returns the exact binomial test\'s p value of successes in trials at the proportion p (0.5 by default), "two-sided" (the default), "less" or "greater", as scipy.stats.binomtest (not an Excel function)',
    examples: ["BINOM.TEST(7, 20, 0.5)", 'BINOM.TEST(B2, C2, 0.1, "greater")'],
  },
  {
    name: "PROPORTION.CI",
    handler: proportionIntervalHandler,
    minArgs: 2,
    maxArgs: 4,
    spills: true,
    description:
      'Returns the lower and upper limits of a proportion\'s confidence interval at 1 − alpha (alpha 0.05 by default), by "wilson" (the default), "beta" (Clopper-Pearson), "agresti_coull", "jeffreys" or "normal", as statsmodels\' proportion_confint; spills a row (not an Excel function)',
    examples: ["PROPORTION.CI(7, 20)", 'PROPORTION.CI(B2, C2, 0.1, "beta")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
