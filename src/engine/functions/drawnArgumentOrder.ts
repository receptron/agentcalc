/**
 * A lookup reads its options (a match type, a column, a mode) before the table it searches, but Excel calculates every
 * argument in written order, as LET binds them. A table a call answers that may answer anew (a draw, a workbook
 * function) is therefore read at its place, and the lookup's own reading of it takes that one reading.
 */
import { evaluatesAlike } from "../answersAlike";
import { isRangeLetFailure } from "../computedRangeReads";
import { handedDrawStarts } from "../drawnOperands";
import { answersTable, functionRegistry, type FunctionContext } from "../registry";
import type { CellValue } from "../types";

/** What one reading of a table gave: its cells, or what it threw. */
type TableReading = { cells: CellValue[][] } | { failure: unknown };

/** Whether `text` may answer anew when calculated again: it calls a draw or a workbook function, or hands a draw to a helper. */
const mayAnswerAnew = (text: string): boolean => !evaluatesAlike(text, (name) => functionRegistry.isBuiltIn(name)) || handedDrawStarts(text).size > 0;

function readingOf(read: () => CellValue[][]): TableReading {
  try {
    return { cells: read() };
  } catch (failure) {
    return { failure };
  }
}

/** The cells `reading` gave, or what it threw, thrown again where the lookup reads the table. */
function replayed(reading: TableReading): CellValue[][] {
  if ("cells" in reading) return reading.cells;
  throw reading.failure;
}

/** Whether argument `at` is read at its place: a table a call answers that may answer anew, with a later argument
 *  that may too, so only the order of the two can differ from the lookup's own reading. */
const readsInPlace = (args: readonly string[], at: number): boolean => {
  const arg = args[at] ?? "";
  return answersTable(arg) && mayAnswerAnew(arg) && args.slice(at + 1).some(mayAnswerAnew);
};

/** `context` with argument `at` read now when `readsInPlace`: the called-table reader, the one the lookups read such a
 *  table through, then answers that text with this one reading. Any other argument is left to the lookup's own reading. */
export function tableReadInPlace(args: readonly string[], context: FunctionContext, at: number): FunctionContext {
  const arg = args[at];
  const read = context.getCalledTableKeepingBlanks;
  if (arg === undefined || !read || !readsInPlace(args, at)) return context;
  const reading = readingOf(() => read(arg));
  // A kept LET's error fails the lookup here, before a later argument draws, as the same LET bound ahead does.
  if ("failure" in reading && isRangeLetFailure(reading.failure)) throw reading.failure;
  return { ...context, getCalledTableKeepingBlanks: (text) => (text === arg ? replayed(reading) : read(text)) };
}
