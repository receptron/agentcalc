/**
 * SAMPLE: not an Excel function; a reproducible random subset of a table's rows, as pandas'
 * `DataFrame.sample(n, frac, replace, random_state)` draws it, the same rows for the same seed. The
 * rules live in sample-math.ts and mt19937.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { CALC_ERROR, NUM_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray } from "../types";
import { nextStream } from "./random";
import { MAX_SEED, sampledRows, sampleFits, sampleSeed, sampleSize } from "./sample-math";
import { booleanArg, cellGrid, isLeftOut, numberArg, type Read } from "./table-args";

/** The widest row: a ragged table spills as wide as that. */
const widthOf = (table: CellArray): number => table.reduce((widest, row) => Math.max(widest, row.length), 0);

const [TABLE_AT, SIZE_AT, SEED_AT, REPLACE_AT, HEADER_AT] = [0, 1, 2, 3, 4];

/** The seed: as sampleSeed reads it, or, left out, drawn from the cell's stream as RAND draws, so the
 *  rows hold still from one calculation to the next. */
function seedArg(args: string[], context: FunctionContext): Read<number> {
  if (isLeftOut(args, SEED_AT)) return Math.floor(nextStream(context)() * (MAX_SEED + 1));
  const value = numberArg(args, context, SEED_AT);
  return isSpreadsheetErrorValue(value) ? value : sampleSeed(value);
}

interface SampleSettings {
  nOrFrac: number;
  seed: number;
  replace: boolean;
  hasHeader: boolean;
}

/** n_or_frac, seed, replace and has_header, the first error among them. */
function settingsArg(args: string[], context: FunctionContext): Read<SampleSettings> {
  const nOrFrac = numberArg(args, context, SIZE_AT);
  const seed = seedArg(args, context);
  const replace = booleanArg(args, context, REPLACE_AT);
  const hasHeader = booleanArg(args, context, HEADER_AT);
  if (isSpreadsheetErrorValue(nOrFrac)) return nOrFrac;
  if (isSpreadsheetErrorValue(seed)) return seed;
  if (isSpreadsheetErrorValue(replace)) return replace;
  return isSpreadsheetErrorValue(hasHeader) ? hasHeader : { nOrFrac, seed, replace, hasHeader };
}

/** The drawn rows below the header when there is one; none drawn is the header alone, or #CALC!. */
function sampled(grid: CellArray, { nOrFrac, seed, replace, hasHeader }: SampleSettings): CellArray | SpreadsheetError {
  const [head, body] = hasHeader ? [grid.slice(0, 1), grid.slice(1)] : [[], grid];
  const size = sampleSize(nOrFrac, body.length, replace);
  if (isSpreadsheetErrorValue(size)) return size;
  if (!sampleFits(size, widthOf(grid), hasHeader)) return NUM_ERROR;
  const rows = sampledRows(body.length, size, replace, seed).map((row) => body[row] ?? []);
  return head.length + rows.length === 0 ? CALC_ERROR : [...head, ...rows];
}

// SAMPLE(table, n_or_frac, [seed], [replace], [has_header])
const sampleHandler: FunctionHandler = (args, context) => {
  const grid = cellGrid(args, context, TABLE_AT);
  const settings = settingsArg(args, context);
  return isSpreadsheetErrorValue(settings) ? settings : sampled(grid, settings);
};

functionRegistry.register({
  name: "SAMPLE",
  handler: sampleHandler,
  minArgs: 2,
  maxArgs: 5,
  description:
    "Draws a random subset of a table's rows, as pandas' DataFrame.sample: n rows (a whole number) or a fraction of them (a number that is not whole), without replacement (or with, replace TRUE), in pandas' order; the same seed (0 to 4294967295) gives the same rows as pandas' random_state; left out, the rows are seeded by the cell and hold still; has_header TRUE keeps the first row on top; spills (not an Excel function)",
  examples: ["SAMPLE(A1:C101, 10, 1, FALSE, TRUE)", "SAMPLE(A2:D500, 0.2, 42)", "SAMPLE(A2:B50, 100, 7, TRUE)"],
  category: "Lookup & Reference",
  spills: true,
});
