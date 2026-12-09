/**
 * Circular references calculated by iteration, as Excel does with iterative calculation on: pass after
 * pass, each starting from the values the last one left, until no loop cell changes by more than the
 * maximum change or the maximum number of passes is reached. Pure: the pass is given.
 */
import type { CellValue, CircularCell } from "./types";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { IterationSettings } from "./iterationSettings";
import { readingOrder } from "./readTrace";

/** Each loop cell's value after a pass, by its workbook key. */
export type LoopValues = ReadonlyMap<string, CellValue>;

/** Whether the loops settled within the maximum change, and how many passes were run. */
export interface IterationOutcome {
  converged: boolean;
  iterations: number;
}

/** What one pass answers, and the loop cells' values it left. */
export interface PassResult<T> {
  result: T;
  values: LoopValues;
}

// A loop cell no pass has calculated reads 0, as a circular reference first closes on 0 in Excel.
const STARTING_VALUE = 0;

/** Whether `next` is within `maxChange` of `previous`: a number by its difference, anything else by staying the same. */
export function withinChange(previous: CellValue, next: CellValue, maxChange: number): boolean {
  if (typeof previous === "number" && typeof next === "number") return Math.abs(next - previous) <= maxChange;
  if (isSpreadsheetErrorValue(previous) && isSpreadsheetErrorValue(next)) return previous.code === next.code;
  return previous === next;
}

/** Whether every loop cell `next` holds is within `maxChange` of what it held before. */
export const settledWithin = (previous: LoopValues, next: LoopValues, maxChange: number): boolean =>
  [...next].every(([key, value]) => withinChange(previous.get(key) ?? STARTING_VALUE, value, maxChange));

/** `runPass` run from the starting values, each pass given the values the last one left, until a pass
 *  changes no loop cell by more than the maximum change, and never more than the maximum passes. */
export function iterated<T>(runPass: (previous: LoopValues) => PassResult<T>, settings: IterationSettings): { result: T; outcome: IterationOutcome } {
  let previous: LoopValues = new Map();
  let iterations = 0;
  // A loop: a recursion as deep as the maximum passes would sit under each pass's own deep calculation.
  for (;;) {
    const pass = runPass(previous);
    iterations += 1;
    const converged = settledWithin(previous, pass.values, settings.maxChange);
    if (converged || iterations >= settings.maxIterations) return { result: pass.result, outcome: { converged, iterations } };
    previous = pass.values;
  }
}

/** The order a pass calculates loop cells in: sheet by sheet in workbook order, as Microsoft documents,
 *  and within a sheet rows top to bottom, each row left to right. */
export const passOrder = (cells: Iterable<CircularCell>, sheets: readonly string[]): CircularCell[] => [...cells].toSorted(readingOrder(sheets));

/** What one pass of a calculation shares with the cells it calculates. */
export interface IterationPass {
  /** The values the last pass left. */
  previous: LoopValues;
  /** The loop cells by key, those found before and those this pass finds closing a loop; kept for the passes after. */
  loopCells: Map<string, CircularCell>;
  /** The values this pass gives the loop cells. */
  values: Map<string, CellValue>;
}
