/**
 * CEILING.MATH, FLOOR.MATH, CEILING.PRECISE, FLOOR.PRECISE and ISO.CEILING.
 */

import { functionRegistry, numberArgument, type FunctionDefinition, type FunctionHandler } from "../registry";
import { ceilingMath, ceilingPrecise, floorMath, floorPrecise } from "./rounding-math";

const DEFAULT_SIGNIFICANCE = 1;
const DEFAULT_MODE = 0;

/** An argument read as a number, or `fallback` when it is left out or written empty. */
const optionalNumber = (args: string[], index: number, fallback: number, context: Parameters<FunctionHandler>[1]): number => {
  const arg = args[index];
  return arg === undefined || arg.trim() === "" ? fallback : numberArgument(arg, context);
};

const withMode =
  (rule: (value: number, significance: number, mode: number) => number): FunctionHandler =>
  (args, context) =>
    rule(numberArgument(args[0] ?? "", context), optionalNumber(args, 1, DEFAULT_SIGNIFICANCE, context), optionalNumber(args, 2, DEFAULT_MODE, context));

const precise =
  (rule: (value: number, significance: number) => number): FunctionHandler =>
  (args, context) =>
    rule(numberArgument(args[0] ?? "", context), optionalNumber(args, 1, DEFAULT_SIGNIFICANCE, context));

const DEFINITIONS: FunctionDefinition[] = [
  {
    name: "CEILING.MATH",
    handler: withMode(ceilingMath),
    minArgs: 1,
    maxArgs: 3,
    description: "Rounds a number up to a multiple of significance; mode rounds a negative number away from zero",
    examples: ["CEILING.MATH(24.3, 5)", "CEILING.MATH(-5.5, 2, -1)"],
  },
  {
    name: "FLOOR.MATH",
    handler: withMode(floorMath),
    minArgs: 1,
    maxArgs: 3,
    description: "Rounds a number down to a multiple of significance; mode rounds a negative number toward zero",
    examples: ["FLOOR.MATH(24.3, 5)", "FLOOR.MATH(-5.5, 2, -1)"],
  },
  {
    name: "CEILING.PRECISE",
    handler: precise(ceilingPrecise),
    minArgs: 1,
    maxArgs: 2,
    description: "Rounds a number up to a multiple of significance, whatever the signs",
    examples: ["CEILING.PRECISE(4.3)", "CEILING.PRECISE(-4.3, 2)"],
  },
  {
    name: "ISO.CEILING",
    handler: precise(ceilingPrecise),
    minArgs: 1,
    maxArgs: 2,
    description: "Rounds a number up to a multiple of significance, whatever the signs (as CEILING.PRECISE)",
    examples: ["ISO.CEILING(4.3)", "ISO.CEILING(-4.3, 2)"],
  },
  {
    name: "FLOOR.PRECISE",
    handler: precise(floorPrecise),
    minArgs: 1,
    maxArgs: 2,
    description: "Rounds a number down to a multiple of significance, whatever the signs",
    examples: ["FLOOR.PRECISE(3.2)", "FLOOR.PRECISE(-3.2, -1)"],
  },
];

DEFINITIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Mathematical" }));
