/**
 * NORMSDIST, LOGNORMDIST, BETADIST, NEGBINOMDIST, HYPGEOMDIST and TDIST: Excel's compatibility names
 * whose arguments differ from the replacement each hands its work to.
 */

import { functionRegistry, numberArgument, requiredArg, type FunctionDefinition, type FunctionHandler } from "../registry";
import { NUM_ERROR } from "../spreadsheet-errors";
import { tdistFunctionFor, withFlag } from "./compat-statistics-math";

interface FlagCompat {
  name: string;
  replacement: string;
  position: number;
  flag: "TRUE" | "FALSE";
  minArgs: number;
  maxArgs: number;
}

const FLAG_COMPATS: readonly FlagCompat[] = [
  { name: "NORMSDIST", replacement: "NORM.S.DIST", position: 1, flag: "TRUE", minArgs: 1, maxArgs: 1 },
  { name: "LOGNORMDIST", replacement: "LOGNORM.DIST", position: 3, flag: "TRUE", minArgs: 3, maxArgs: 3 },
  { name: "BETADIST", replacement: "BETA.DIST", position: 3, flag: "TRUE", minArgs: 3, maxArgs: 5 },
  { name: "NEGBINOMDIST", replacement: "NEGBINOM.DIST", position: 3, flag: "FALSE", minArgs: 3, maxArgs: 3 },
  { name: "HYPGEOMDIST", replacement: "HYPGEOM.DIST", position: 4, flag: "FALSE", minArgs: 4, maxArgs: 4 },
];

const registered = (name: string): FunctionDefinition => {
  const definition = functionRegistry.get(name);
  if (!definition) throw new Error(`${name} is not registered`);
  return definition;
};

FLAG_COMPATS.forEach(({ name, replacement, position, flag, minArgs, maxArgs }) => {
  const target = registered(replacement);
  functionRegistry.register({
    ...target,
    name,
    handler: (args, context) => target.handler(withFlag(args, position, flag), context),
    minArgs,
    maxArgs,
    description: `Same as ${replacement} with cumulative ${flag}`,
    examples: [],
  });
});

/** TDIST(x, degrees_freedom, tails): the right tail for tails 1, both tails for 2; #NUM! for x below 0. */
const tdistHandler: FunctionHandler = (args, context) => {
  const [x, , tails] = [0, 1, 2].map((index) => numberArgument(requiredArg(context, args, index), context));
  const replacement = tdistFunctionFor(tails ?? Number.NaN);
  if (x < 0 || replacement === null) return NUM_ERROR;
  return registered(replacement).handler(args.slice(0, 2), context);
};

functionRegistry.register({
  name: "TDIST",
  handler: tdistHandler,
  minArgs: 3,
  maxArgs: 3,
  description: "Returns the Student's t-distribution: the right tail (tails 1) or both tails (tails 2)",
  examples: ["TDIST(1.96, 60, 2)"],
  category: "Statistical",
});
