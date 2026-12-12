/**
 * DIST, DIST.FIT and KS.1SAMP: not Excel or Google Sheets functions; scipy.stats' `pdf`, `cdf`, `sf` and
 * `ppf`, `<dist>.fit` (with `floc` for the positive families) and `kstest`. The rules live in distribution-fit-math.ts,
 * distribution-fit-families.ts and ks-one-sample-math.ts; the arguments in distribution-fit-args.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { finiteOrNum, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { calledParametersArg, familyArg, parametersArg, PARAMETERS_AT, sampleAndFamily } from "./distribution-fit-args";
import { DISTRIBUTION_KINDS, distributionValue, FIT_FAMILIES } from "./distribution-fit-families";
import { fitDistribution, fitRows, ksRows, testAgainst } from "./distribution-fit-math";
import { isLeftOut, numberArg } from "./table-args";
import { wordArg } from "./wordArg";

const LOC_AT = 2;
const [DIST_FAMILY_AT, DIST_X_AT, DIST_PARAMETERS_AT, DIST_KIND_AT] = [0, 1, 2, 3];
const FAMILIES_TEXT = `${FIT_FAMILIES.slice(0, -1)
  .map((family) => `"${family}"`)
  .join(", ")} or "${FIT_FAMILIES.at(-1) ?? ""}"`;

// DIST(dist, x, [params], [kind])
const distHandler: FunctionHandler = (args, context) => {
  const family = familyArg(args, context, DIST_FAMILY_AT);
  if (isSpreadsheetErrorValue(family)) return family;
  const x = numberArg(args, context, DIST_X_AT);
  if (isSpreadsheetErrorValue(x)) return x;
  const parameters = calledParametersArg(args, context, DIST_PARAMETERS_AT, family);
  if (isSpreadsheetErrorValue(parameters)) return parameters;
  const kind = wordArg(args, context, DIST_KIND_AT, DISTRIBUTION_KINDS, "pdf");
  return isSpreadsheetErrorValue(kind) ? kind : finiteOrNum(distributionValue(kind, family, parameters, x));
};

// DIST.FIT(data, dist, [loc])
const distFitHandler: FunctionHandler = (args, context) => {
  const sample = sampleAndFamily(args, context);
  if (isSpreadsheetErrorValue(sample)) return sample;
  const loc = isLeftOut(args, LOC_AT) ? null : numberArg(args, context, LOC_AT);
  if (isSpreadsheetErrorValue(loc)) return loc;
  const fit = fitDistribution(sample.values, sample.family, loc);
  return isSpreadsheetErrorValue(fit) ? fit : fitRows(fit);
};

// KS.1SAMP(data, dist, [params])
const ksOneSampleHandler: FunctionHandler = (args, context) => {
  const sample = sampleAndFamily(args, context);
  if (isSpreadsheetErrorValue(sample)) return sample;
  const tuple = parametersArg(args, context, PARAMETERS_AT);
  const result = isSpreadsheetErrorValue(tuple) ? tuple : testAgainst(sample.values, sample.family, tuple);
  return isSpreadsheetErrorValue(result) ? result : ksRows(result);
};

functionRegistry.register({
  name: "DIST",
  handler: distHandler,
  minArgs: 2,
  maxArgs: 4,
  category: "Statistical",
  description: `scipy.stats' density ("pdf", the default), CDF ("cdf"), survival function ("sf") or quantile ("ppf") of dist, ${FAMILIES_TEXT}, at x. params are scipy's parameters in its order (the shapes, if any, then loc and scale, which default to 0 and 1), or DIST.FIT's spill; genextreme's c is scipy's, minus the usual GEV xi. A scale that is not positive, a shape scipy refuses, or a quantile of p outside 0..1 or at an end the support does not reach, is #NUM!; x outside the support has density 0 (not an Excel function)`,
  examples: ['DIST("gumbel_r", 3, {1, 2}, "cdf")', 'DIST("logistic", 0.99, DIST.FIT(A2:A200, "logistic"), "ppf")', 'DIST("gamma", A2, {2.5, 0, 3})'],
});

[
  {
    name: "DIST.FIT",
    handler: distFitHandler,
    minArgs: 2,
    maxArgs: 3,
    description: `The maximum-likelihood fit of the numbers in data to dist, ${FAMILIES_TEXT}, as scipy.stats' fit: spills scipy's parameters in its order (the shapes if any, then loc and scale), loglik (the sum of the log-density) and aic (2k - 2 loglik, k the parameters fitted). norm, cauchy, laplace, logistic, uniform, gumbel_r, gumbel_l, t, triang, genextreme and truncnorm fit loc and scale, or scale alone with loc given; the others hold loc at 0 or the loc given, as fit(data, floc=loc). Fewer than 2 numbers is #DIV/0!; a value at or below loc (below it for expon and uniform), values all equal, or a fit that does not converge or has no maximum is #NUM!; spills (not an Excel function)`,
    examples: ['DIST.FIT(A2:A200, "gamma")', 'DIST.FIT(A2:A200, "norm")', 'DIST.FIT(A2:A200, "lognorm", -1)'],
  },
  {
    name: "KS.1SAMP",
    handler: ksOneSampleHandler,
    minArgs: 2,
    maxArgs: 3,
    description: `The one-sample two-sided Kolmogorov-Smirnov test of the numbers in data against dist, ${FAMILIES_TEXT}, as scipy.stats.kstest with its exact distribution: spills statistic and pvalue. params are scipy's parameters in its order, loc included (norm: loc, scale; gamma: a, loc, scale), each a number (#VALUE! otherwise); left out they are DIST.FIT's, and a p value against parameters fitted to the same data is too high (the Lilliefors problem), so a small one is still evidence against the fit and a large one is weaker than it looks; spills (not an Excel function)`,
    examples: ['KS.1SAMP(A2:A200, "norm", {0, 1})', 'KS.1SAMP(A2:A200, "gamma")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
