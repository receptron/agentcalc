/**
 * GAMMA, PERMUTATIONA and BINOM.DIST.RANGE.
 */

import { functionRegistry } from "../registry";
import { numberArgs, numericHandler } from "./distribution-args";
import { binomialRange, gammaOf, permutationsWithRepetition } from "./gamma-range-math";

const CATEGORY = "Statistical";

functionRegistry.register({
  name: "GAMMA",
  handler: numericHandler(1, ([x = 0]) => gammaOf(x)),
  minArgs: 1,
  maxArgs: 1,
  description: "Returns the gamma function value",
  examples: ["GAMMA(2.5)"],
  category: CATEGORY,
});

functionRegistry.register({
  name: "PERMUTATIONA",
  handler: numericHandler(2, ([number = 0, chosen = 0]) => permutationsWithRepetition(number, chosen)),
  minArgs: 2,
  maxArgs: 2,
  description: "Returns the number of arrangements of chosen items from number, repetition allowed",
  examples: ["PERMUTATIONA(3, 2)"],
  category: CATEGORY,
});

functionRegistry.register({
  name: "BINOM.DIST.RANGE",
  handler: (args, context) => {
    const values = numberArgs(args, context, args.length);
    if (!Array.isArray(values)) return values;
    const [trials = 0, probability = 0, low = 0, high] = values;
    return binomialRange(trials, probability, low, high);
  },
  minArgs: 3,
  maxArgs: 4,
  description: "Returns the probability of a number of successes, or a range of them, in binomial trials",
  examples: ["BINOM.DIST.RANGE(60, 0.75, 45, 50)"],
  category: CATEGORY,
});
