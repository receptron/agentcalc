/**
 * BAYES.BINOMIAL, BAYES.POISSON, BAYES.NORMAL and BAYES.ABTEST: not Excel functions; conjugate posteriors
 * with credible intervals (scipy.stats beta, gamma and t), and the posterior comparison of two arms. The
 * rules live in conjugate-posterior-math.ts and ab-test-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { expectedLossOfB, liftInterval, probabilityBBetter } from "./ab-test-math";
import { LARGE_COUNT_QUADRATURE } from "./beta-quadrature-large-count-math";
import { ORDINARY_COUNT_QUADRATURE, type BetaQuadrature, type BetaShape } from "./beta-quadrature-math";
import { betaPosterior, betaShapes, gammaPosterior, isCount, normalPosterior, REFERENCE_NORMAL_PRIOR, type NormalPrior } from "./conjugate-posterior-math";
import { readRanges } from "./hypothesis-tests";
import { isLargeCount } from "./large-count-math";
import { rangeNumbers } from "./statistical";
import { allRead, isLeftOut, numberArg, optionalNumberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const UNIFORM_PRIOR = 1;
const FLAT_RATE = 0;
const DEFAULT_LEVEL = 0.95;
const AB_PARTS = ["prob_b_better", "expected_loss", "lift_interval"] as const;

/** A prior parameter: `fallback` left out; given, it must be above 0 (#NUM! otherwise). */
function priorArg(args: string[], context: FunctionContext, index: number, fallback: number): Read<number> {
  if (isLeftOut(args, index)) return fallback;
  const value = numberArg(args, context, index);
  return isSpreadsheetErrorValue(value) || value > 0 ? value : NUM_ERROR;
}

/** The two counts, the two prior parameters (`fallbacks` when left out) and the level. */
function countsPriorsLevel(args: string[], context: FunctionContext, fallbacks: [number, number]): Read<number[]> {
  const counts = [numberArg(args, context, 0), numberArg(args, context, 1)];
  const priors = [priorArg(args, context, 2, fallbacks[0]), priorArg(args, context, 3, fallbacks[1])];
  return allRead([...counts, ...priors, optionalNumberArg(args, context, 4, DEFAULT_LEVEL)]);
}

// BAYES.BINOMIAL(successes, trials, [prior_a], [prior_b], [level]): a, b, mean, lower, upper in a row.
const binomialHandler: FunctionHandler = (args, context) => {
  const numbers = countsPriorsLevel(args, context, [UNIFORM_PRIOR, UNIFORM_PRIOR]);
  if (isSpreadsheetErrorValue(numbers)) return numbers;
  const [successes = 0, trials = 0, priorA = 1, priorB = 1, level = DEFAULT_LEVEL] = numbers;
  const posterior = betaPosterior(successes, trials, [priorA, priorB], level);
  return isSpreadsheetErrorValue(posterior) ? posterior : [posterior];
};

// BAYES.POISSON(total_count, exposure, [prior_shape], [prior_rate], [level]): shape, rate, mean, lower, upper.
const poissonHandler: FunctionHandler = (args, context) => {
  const numbers = countsPriorsLevel(args, context, [UNIFORM_PRIOR, FLAT_RATE]);
  if (isSpreadsheetErrorValue(numbers)) return numbers;
  const [count = 0, exposure = 0, shape = 1, rate = 0, level = DEFAULT_LEVEL] = numbers;
  const posterior = gammaPosterior(count, exposure, [shape, rate], level);
  return isSpreadsheetErrorValue(posterior) ? posterior : [posterior];
};

/** The normal prior: each part left out takes the reference prior's value; κ0, α0 and β0 given must be above 0. */
function normalPriorArg(args: string[], context: FunctionContext): Read<NormalPrior> {
  const mean = optionalNumberArg(args, context, 1, REFERENCE_NORMAL_PRIOR.mean);
  const kappa = priorArg(args, context, 2, REFERENCE_NORMAL_PRIOR.kappa);
  const alpha = priorArg(args, context, 3, REFERENCE_NORMAL_PRIOR.alpha);
  const beta = priorArg(args, context, 4, REFERENCE_NORMAL_PRIOR.beta);
  const read = allRead([mean, kappa, alpha, beta]);
  if (isSpreadsheetErrorValue(read)) return read;
  const [priorMean = 0, priorKappa = 0, priorAlpha = 0, priorBeta = 0] = read;
  return { mean: priorMean, kappa: priorKappa, alpha: priorAlpha, beta: priorBeta };
}

// BAYES.NORMAL(data, [prior_mean], [prior_kappa], [prior_alpha], [prior_beta], [level]): μ, κ, α, β, lower, upper.
const normalHandler: FunctionHandler = (args, context) => {
  const ranges = readRanges(args, context, 1);
  if (!Array.isArray(ranges)) return ranges;
  const prior = normalPriorArg(args, context);
  if (isSpreadsheetErrorValue(prior)) return prior;
  const level = optionalNumberArg(args, context, 5, DEFAULT_LEVEL);
  if (isSpreadsheetErrorValue(level)) return level;
  const posterior = normalPosterior(rangeNumbers(ranges[0] ?? []), prior, level);
  return isSpreadsheetErrorValue(posterior) ? posterior : [posterior];
};

interface Arms {
  a: BetaShape;
  b: BetaShape;
  quadrature: BetaQuadrature;
}

/** The two arms' beta posteriors from their counts and the shared prior, and the quadrature their counts take;
 *  #NUM! for counts a binomial cannot have. */
function armsArg(args: string[], context: FunctionContext): Read<Arms> {
  const counts = allRead([0, 1, 2, 3].map((index) => numberArg(args, context, index)));
  const priors = allRead([priorArg(args, context, 4, UNIFORM_PRIOR), priorArg(args, context, 5, UNIFORM_PRIOR)]);
  if (isSpreadsheetErrorValue(counts)) return counts;
  if (isSpreadsheetErrorValue(priors)) return priors;
  const [successesA = 0, trialsA = 0, successesB = 0, trialsB = 0] = counts;
  const [priorA = 1, priorB = 1] = priors;
  const valid = [
    [successesA, trialsA],
    [successesB, trialsB],
  ].every(([s = 0, t = 0]) => isCount(s) && isCount(t) && s <= t);
  if (!valid) return NUM_ERROR;
  return armsOf([successesA, trialsA], [successesB, trialsB], [priorA, priorB]);
}

/** Both arms and their quadrature: past ordinary counts (`isLargeCount`) the failures are counted first and the
 *  large-count quadrature integrates; otherwise the shapes are summed left to right, as before that route existed. */
function armsOf(countsA: readonly [number, number], countsB: readonly [number, number], prior: readonly [number, number]): Arms {
  const largeCount = isLargeCount(countsA[1], countsB[1]);
  const arm = ([successes, trials]: readonly [number, number]): BetaShape => {
    if (!largeCount) return { alpha: prior[0] + successes, beta: prior[1] + trials - successes };
    const [alpha, beta] = betaShapes(successes, trials, prior);
    return { alpha, beta };
  };
  return { a: arm(countsA), b: arm(countsB), quadrature: largeCount ? LARGE_COUNT_QUADRATURE : ORDINARY_COUNT_QUADRATURE };
}

// BAYES.ABTEST(successes_a, trials_a, successes_b, trials_b, [prior_a], [prior_b], [part], [level]).
const abTestHandler: FunctionHandler = (args, context) => {
  const arms = armsArg(args, context);
  if (isSpreadsheetErrorValue(arms)) return arms;
  const part = wordArg(args, context, 6, AB_PARTS, "prob_b_better");
  if (isSpreadsheetErrorValue(part)) return part;
  const level = optionalNumberArg(args, context, 7, DEFAULT_LEVEL);
  if (isSpreadsheetErrorValue(level)) return level;
  if (!(level > 0 && level < 1)) return NUM_ERROR;
  const { a, b, quadrature } = arms;
  if (part === "prob_b_better") return probabilityBBetter(a, b, quadrature);
  if (part === "expected_loss") return expectedLossOfB(a, b, quadrature);
  const interval = liftInterval(a, b, level, quadrature);
  return isSpreadsheetErrorValue(interval) ? interval : [interval];
};

[
  {
    name: "BAYES.BINOMIAL",
    handler: binomialHandler,
    minArgs: 2,
    maxArgs: 5,
    description:
      "Returns the beta posterior of a rate from successes in trials under a Beta(prior_a, prior_b) prior (Beta(1, 1) by default): a, b, the mean and the equal-tailed credible interval at level (0.95 by default); spills a row (not an Excel function)",
    examples: ["BAYES.BINOMIAL(12, 40)", "BAYES.BINOMIAL(B2, C2, 2, 8, 0.9)"],
  },
  {
    name: "BAYES.POISSON",
    handler: poissonHandler,
    minArgs: 2,
    maxArgs: 5,
    description:
      "Returns the gamma posterior of a Poisson rate from a total count over an exposure under a Gamma(prior_shape, prior_rate) prior (shape 1 and the flat rate 0 by default): shape, rate, the mean and the equal-tailed credible interval at level; spills a row (not an Excel function)",
    examples: ["BAYES.POISSON(37, 12)", "BAYES.POISSON(B2, C2, 2, 1, 0.9)"],
  },
  {
    name: "BAYES.NORMAL",
    handler: normalHandler,
    minArgs: 1,
    maxArgs: 6,
    description:
      "Returns the normal-inverse-gamma posterior of normal data's mean and variance: μ, κ, α, β, and the mean's equal-tailed credible interval at level from its Student t marginal; priors left out are the reference prior, whose interval is the t interval; spills a row (not an Excel function)",
    examples: ["BAYES.NORMAL(A2:A30)", "BAYES.NORMAL(A2:A30, 10, 1, 2, 3, 0.9)"],
  },
  {
    name: "BAYES.ABTEST",
    handler: abTestHandler,
    minArgs: 4,
    maxArgs: 8,
    description:
      'Compares two arms\' beta posteriors (Beta(prior_a, prior_b) priors, Beta(1, 1) by default): part "prob_b_better" (the default) is P(B\'s rate > A\'s), "expected_loss" the rate expected to be lost by choosing B, E[max(pA − pB, 0)], and "lift_interval" the equal-tailed interval of pB / pA − 1 at level, spilled in a row (not an Excel function)',
    examples: ["BAYES.ABTEST(120, 1000, 145, 1000)", 'BAYES.ABTEST(B2, C2, B3, C3, 1, 1, "lift_interval")'],
  },
].forEach((definition) => functionRegistry.register({ spills: true, ...definition, category: "Statistical" }));
