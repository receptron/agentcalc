/**
 * RANDOM.DRAW, SOBOL, HALTON and LHS: draws from a named family on numpy's legacy RandomState, element
 * for element what `simulate` and numpy draw, and the unscrambled low-discrepancy point sets of
 * scipy.stats.qmc, with a Latin hypercube beside them.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import { drawsOf, randomState } from "./numpy-legacy-draws-math";
import { haltonPoints, latinHypercube, sobolPoints, SOBOL_DIMENSIONS } from "./qmc-math";
import { DRAW_FAMILIES, drawnDistribution } from "./random-draw-math";
import { seedArg } from "./seed-arg";
import { cellGrid, numberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

/** The most cells one of these spills: points times dimensions. */
const MAX_CELLS = 1_000_000;

/** A whole count from 1 to `most` at `at`: a fraction is cut to its whole part, anything outside is #NUM!. */
function countArg(args: string[], context: FunctionContext, at: number, most: number): Read<number> {
  const value = numberArg(args, context, at);
  if (isSpreadsheetErrorValue(value)) return value;
  const count = Math.trunc(value);
  return count >= 1 && count <= most ? count : NUM_ERROR;
}

/** The parameter tuple: every cell a number, the first error cell the answer, any other cell #VALUE!. */
function paramsArg(args: string[], context: FunctionContext, at: number): Read<number[]> {
  const cells = cellGrid(args, context, at).flat();
  const failed = cells.find(isSpreadsheetErrorValue);
  if (failed !== undefined && isSpreadsheetErrorValue(failed)) return failed;
  const numbers = cells.filter((cell): cell is number => typeof cell === "number");
  return numbers.length === cells.length ? numbers : VALUE_ERROR;
}

// RANDOM.DRAW(family, params, n, [seed])
const drawHandler: FunctionHandler = (args, context) => {
  const family = wordArg(args, context, 0, DRAW_FAMILIES, "normal");
  if (isSpreadsheetErrorValue(family)) return family;
  const params = paramsArg(args, context, 1);
  if (isSpreadsheetErrorValue(params)) return params;
  const given = drawnDistribution(family, params);
  if (isSpreadsheetErrorValue(given)) return given;
  const count = countArg(args, context, 2, MAX_CELLS);
  if (isSpreadsheetErrorValue(count)) return count;
  const seed = seedArg(args, context, 3);
  return isSpreadsheetErrorValue(seed) ? seed : drawsOf(randomState(seed), given, count).map((draw) => [draw]);
};

/** d and n for a point set: d from 1 to `dimensions`, n from 1 to `points`, n·d cells at most MAX_CELLS. */
function shapeArgs(args: string[], context: FunctionContext, dimensions: number, points: number): Read<[number, number]> {
  const d = countArg(args, context, 0, dimensions);
  if (isSpreadsheetErrorValue(d)) return d;
  const n = countArg(args, context, 1, points);
  if (isSpreadsheetErrorValue(n)) return n;
  return n * d <= MAX_CELLS ? [d, n] : NUM_ERROR;
}

const pointSet =
  (dimensions: number, points: (d: number, n: number) => number[][]): FunctionHandler =>
  (args, context) => {
    const shape = shapeArgs(args, context, dimensions, MAX_CELLS);
    return isSpreadsheetErrorValue(shape) ? shape : points(...shape);
  };

// LHS(d, n, [seed])
const lhsHandler: FunctionHandler = (args, context) => {
  const shape = shapeArgs(args, context, MAX_CELLS, MAX_CELLS);
  if (isSpreadsheetErrorValue(shape)) return shape;
  const seed = seedArg(args, context, 2);
  return isSpreadsheetErrorValue(seed) ? seed : latinHypercube(...shape, seed);
};

const FAMILIES_TEXT = DRAW_FAMILIES.map((family) => `"${family}"`).join(", ");

const DEFINITIONS = [
  {
    name: "RANDOM.DRAW",
    handler: drawHandler,
    minArgs: 3,
    maxArgs: 4,
    description: `Draws n numbers from family (${FAMILIES_TEXT}) with params in simulate's order (normal: mean, sd; uniform: low, high; triangular and pert: low, mode, high; lognormal: mean, sigma; gamma: a, scale, [loc]; weibull: c, scale, [loc]; expon: scale, [loc]; beta: a, b, [loc, scale]), element for element numpy's RandomState(seed) and the simulate tool; the same seed (0 to 4294967295) gives the same draws; left out, they are seeded by the cell and hold still, as RAND's do. Parameters numpy refuses are #NUM!; spills a column (not an Excel function)`,
    examples: ['RANDOM.DRAW("gamma", {2, 3}, 1000, 42)', 'RANDOM.DRAW("normal", {0, 1}, 10)'],
  },
  {
    name: "SOBOL",
    handler: pointSet(SOBOL_DIMENSIONS, sobolPoints),
    minArgs: 2,
    maxArgs: 2,
    description: `The first n points of the unscrambled Sobol sequence in d dimensions (1 to ${SOBOL_DIMENSIONS}), as scipy.stats.qmc.Sobol(d, scramble=False).random(n): one point per row, starting at the origin; a power of 2 for n keeps the set balanced. d above ${SOBOL_DIMENSIONS} is #NUM!; spills (not an Excel function)`,
    examples: ["SOBOL(3, 64)", "SOBOL(2, 16)"],
  },
  {
    name: "HALTON",
    handler: pointSet(MAX_CELLS, haltonPoints),
    minArgs: 2,
    maxArgs: 2,
    description:
      "The first n points of the unscrambled Halton sequence in d dimensions (the van der Corput sequence in each of the first d primes), as scipy.stats.qmc.Halton(d, scramble=False).random(n): one point per row, starting at the origin; spills (not an Excel function)",
    examples: ["HALTON(2, 100)", "HALTON(5, 32)"],
  },
  {
    name: "LHS",
    handler: lhsHandler,
    minArgs: 2,
    maxArgs: 3,
    description:
      "A Latin hypercube of n points in d dimensions: each of the n equal slices of every dimension holds exactly one point, placed at random within it; the same seed (0 to 4294967295) gives the same points, and left out they are seeded by the cell and hold still; spills (not an Excel function)",
    examples: ["LHS(3, 20, 7)", "LHS(2, 10)"],
  },
];

DEFINITIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
