/** A random function's seed argument, read as SAMPLE reads it. */

import type { FunctionContext } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { nextStream } from "./random";
import { MAX_SEED, sampleSeed } from "./sample-math";
import { isLeftOut, numberArg, type Read } from "./table-args";

/** The seed at `at`: a whole number 0..2^32 − 1 (#NUM! outside), or, left out, drawn from the cell's stream
 *  as RAND draws, so the answer holds still from one calculation to the next. */
export function seedArg(args: string[], context: FunctionContext, at: number): Read<number> {
  if (isLeftOut(args, at)) return Math.floor(nextStream(context)() * (MAX_SEED + 1));
  const value = numberArg(args, context, at);
  return isSpreadsheetErrorValue(value) ? value : sampleSeed(value);
}
