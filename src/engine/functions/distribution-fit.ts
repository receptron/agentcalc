/**
 * DIST.FIT and KS.1SAMP: not Excel or Google Sheets functions; scipy.stats' `<dist>.fit` (with `floc`
 * for the positive families) and `kstest`. The rules live in distribution-fit-math.ts,
 * distribution-fit-families.ts and ks-one-sample-math.ts; the arguments in distribution-fit-args.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { familyArg, optionalNumbers, PARAMETERS_AT, sampleArg } from "./distribution-fit-args";
import { fitDistribution, fitRows, ksRows, testAgainst } from "./distribution-fit-math";
import { isLeftOut, numberArg } from "./table-args";

const LOC_AT = 2;
const FAMILIES_TEXT = '"norm", "lognorm", "expon", "gamma" or "weibull_min"';

// DIST.FIT(data, dist, [loc])
const distFitHandler: FunctionHandler = (args, context) => {
  const values = sampleArg(args, context);
  if (isSpreadsheetErrorValue(values)) return values;
  const family = familyArg(args, context);
  if (isSpreadsheetErrorValue(family)) return family;
  const loc = isLeftOut(args, LOC_AT) ? null : numberArg(args, context, LOC_AT);
  if (isSpreadsheetErrorValue(loc)) return loc;
  const fit = fitDistribution(values, family, loc);
  return isSpreadsheetErrorValue(fit) ? fit : fitRows(fit);
};

// KS.1SAMP(data, dist, [params])
const ksOneSampleHandler: FunctionHandler = (args, context) => {
  const values = sampleArg(args, context);
  if (isSpreadsheetErrorValue(values)) return values;
  const family = familyArg(args, context);
  if (isSpreadsheetErrorValue(family)) return family;
  const tuple = optionalNumbers(args, context, PARAMETERS_AT);
  const result = isSpreadsheetErrorValue(tuple) ? tuple : testAgainst(values, family, tuple);
  return isSpreadsheetErrorValue(result) ? result : ksRows(result);
};

[
  {
    name: "DIST.FIT",
    handler: distFitHandler,
    minArgs: 2,
    maxArgs: 3,
    description: `The maximum-likelihood fit of the numbers in data to dist, ${FAMILIES_TEXT}, as scipy.stats' fit: spills scipy's parameters in its order (the shape s, a or c if any, then loc and scale), loglik (the sum of the log-density) and aic (2k - 2 loglik, k the parameters fitted). norm fits loc and scale, or scale alone with loc given; the others hold loc at 0 or the loc given, as fit(data, floc=loc). Fewer than 2 numbers is #DIV/0!; a value at or below loc (below it for expon), or values all equal, is #NUM!; spills (not an Excel function)`,
    examples: ['DIST.FIT(A2:A200, "gamma")', 'DIST.FIT(A2:A200, "norm")', 'DIST.FIT(A2:A200, "lognorm", -1)'],
  },
  {
    name: "KS.1SAMP",
    handler: ksOneSampleHandler,
    minArgs: 2,
    maxArgs: 3,
    description: `The one-sample two-sided Kolmogorov-Smirnov test of the numbers in data against dist, ${FAMILIES_TEXT}, as scipy.stats.kstest with its exact distribution: spills statistic and pvalue. params are scipy's parameters in its order, loc included (norm: loc, scale; gamma: a, loc, scale); left out they are DIST.FIT's, and a p value against parameters fitted to the same data is too high (the Lilliefors problem), so a small one is still evidence against the fit and a large one is weaker than it looks; spills (not an Excel function)`,
    examples: ['KS.1SAMP(A2:A200, "norm", {0, 1})', 'KS.1SAMP(A2:A200, "gamma")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
