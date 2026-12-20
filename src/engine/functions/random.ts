/**
 * RAND, RANDBETWEEN and RANDARRAY. Each call draws from a stream seeded by the sheet, the cell and
 * how many random calls the cell's formula has made before it, in the order they are evaluated
 * (random-math.ts), so the numbers hold still from one calculation to the next.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import type { CellCoordinates } from "../cellCoordinates";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { hashKey, randomBetween, randomTable, uniformStream } from "./random-math";
import { allRead, booleanArg, numberArg, optionalNumberArg } from "./table-args";
import { snappedToWhole } from "../digitCount";
import { secondFailureFirst } from "./engineeringArguments";

// How many random calls each cell's formula has made in this calculation. A cell being calculated is
// a fresh object each time, so the count starts again with every calculation.
const callsMade = new WeakMap<CellCoordinates, number>();

/** How many random calls the formula being calculated has made before this one. A formula calculated
 *  outside a cell has nowhere to keep a count, so each of its calls is the first: it never changes. */
function callsBefore(cell: CellCoordinates | undefined): number {
  if (!cell) return 0;
  const made = callsMade.get(cell) ?? 0;
  callsMade.set(cell, made + 1);
  return made;
}

/** The stream for the next random call of the formula being calculated. */
export function nextStream(context: FunctionContext): () => number {
  const ordinal = callsBefore(context.currentCell);
  const { row, col } = context.currentCell ?? { row: -1, col: -1 };
  return uniformStream(hashKey(`${context.currentSheet ?? ""}\u0000${row}\u0000${col}\u0000${ordinal}`));
}

/** What `evaluate` answers, and whether it drew, with the formula's draws left where they stood: the draws it took are
 *  given back, so a formula's later calls draw as if it had never run. Outside a cell there is no count, so it is left alone and `drew` is false. */
export function withDrawsGivenBack<T>(cell: CellCoordinates | undefined, evaluate: () => T): { readonly answer: T; readonly drew: boolean } {
  const made = cell ? callsMade.get(cell) : undefined;
  try {
    const answer = evaluate();
    return { answer, drew: cell !== undefined && callsMade.get(cell) !== made };
  } finally {
    if (cell && made === undefined) callsMade.delete(cell);
    if (cell && made !== undefined) callsMade.set(cell, made);
  }
}

const randHandler: FunctionHandler = (_args, context) => nextStream(context)();

/** RANDBETWEEN: top's failure ahead of bottom's, as Excel has it (`RANDBETWEEN(1/0,"x")` is #VALUE!). */
const randBetweenHandler: FunctionHandler = (args, context) => {
  const bounds = secondFailureFirst(numberArg(args, context, 0), numberArg(args, context, 1));
  if (isSpreadsheetErrorValue(bounds)) return bounds;
  const [bottom, top] = bounds;
  return randomBetween(bottom, top, nextStream(context)());
};

const randArrayHandler: FunctionHandler = (args, context) => {
  const numbers = allRead([
    optionalNumberArg(args, context, 0, 1),
    optionalNumberArg(args, context, 1, 1),
    optionalNumberArg(args, context, 2, 0),
    optionalNumberArg(args, context, 3, 1),
  ]);
  if (!Array.isArray(numbers)) return numbers;
  const wholeNumbers = booleanArg(args, context, 4);
  if (isSpreadsheetErrorValue(wholeNumbers)) return wholeNumbers;
  const [rows = 1, columns = 1, min = 0, max = 1] = numbers;
  return randomTable(snappedToWhole(rows), snappedToWhole(columns), min, max, wholeNumbers, nextStream(context));
};

const RANDOM_FUNCTIONS = [
  {
    name: "RAND",
    handler: randHandler,
    minArgs: 0,
    maxArgs: 0,
    description: "Returns a random number from 0 up to 1, the same at each calculation of the workbook (seeded by the cell)",
    examples: ["RAND()", "RAND() * 100"],
    spills: false,
  },
  {
    name: "RANDBETWEEN",
    handler: randBetweenHandler,
    minArgs: 2,
    maxArgs: 2,
    description: "Returns a random whole number from bottom to top, both included, the same at each calculation (seeded by the cell)",
    examples: ["RANDBETWEEN(1, 6)", "RANDBETWEEN(-10, 10)"],
    spills: false,
  },
  {
    name: "RANDARRAY",
    handler: randArrayHandler,
    minArgs: 0,
    maxArgs: 5,
    description: "Returns a table of random numbers (rows, columns, min, max, whole_number), the same at each calculation (seeded by the cell); spills",
    examples: ["RANDARRAY(5, 2)", "RANDARRAY(10, 1, 1, 6, TRUE)"],
    spills: true,
  },
];

RANDOM_FUNCTIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Mathematical" }));
