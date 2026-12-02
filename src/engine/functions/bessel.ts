/**
 * BESSELI, BESSELJ, BESSELK and BESSELY. The values come from bessel-math.ts; this file reads the
 * arguments as the other engineering functions do.
 */

import { functionRegistry, requiredArg, type FunctionDefinition, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { besselI, besselJ, besselK, besselY, type BesselValue } from "./bessel-math";
import { strictNumber } from "./engineeringArguments";

/** A Bessel function of x and an integer order n: n is truncated, and below 0 is #NUM!, as is an x
 *  the function does not take and an answer it does not reach. */
const besselHandler =
  (value: (x: number, n: number) => BesselValue, needsPositiveX: boolean): FunctionHandler =>
  (args, context) => {
    const x = strictNumber(requiredArg(context, args, 0), context);
    if (isSpreadsheetErrorValue(x)) return x;
    const n = strictNumber(requiredArg(context, args, 1), context);
    if (isSpreadsheetErrorValue(n)) return n;
    if (n < 0 || (needsPositiveX && x <= 0)) return NUM_ERROR;
    const answer = value(x, Math.trunc(n));
    return answer === null || !Number.isFinite(answer) ? NUM_ERROR : answer;
  };

const DEFINITIONS: FunctionDefinition[] = [
  {
    name: "BESSELI",
    handler: besselHandler(besselI, false),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the modified Bessel function In(x)",
    examples: ["BESSELI(1.5, 1)"],
  },
  {
    name: "BESSELJ",
    handler: besselHandler(besselJ, false),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the Bessel function Jn(x)",
    examples: ["BESSELJ(1.9, 2)"],
  },
  {
    name: "BESSELK",
    handler: besselHandler(besselK, true),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the modified Bessel function Kn(x)",
    examples: ["BESSELK(1.5, 1)"],
  },
  {
    name: "BESSELY",
    handler: besselHandler(besselY, true),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the Bessel function Yn(x)",
    examples: ["BESSELY(2.5, 1)"],
  },
];

DEFINITIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Engineering" }));
