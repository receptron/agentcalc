/**
 * The arguments, as written, of the calls being calculated, within which no call is decided ahead
 * (`undecidedArgumentsOf`), with the cell calculating them: one entry per call open, innermost last. A reader is entered in place and left in a
 * `finally`, as read-ahead scopes are, so a chain of readers across cells costs no more stack.
 */
import { undecidedArgumentsOf } from "./ifDecisionsAhead";
import { logicalLiteralsAsBooleans } from "./logicalLiterals";
import { stripOuterParens } from "./outerParens";
import { percentAsDivision } from "./percentOperator";
import { withoutUnaryPlus } from "./unaryPlus";

/** The cell a reader is open in: a cell another cell reads keeps its own answer, whatever its caller writes. */
export interface ReaderCell {
  sheet?: string;
  row?: number;
  col?: number;
}

interface Reader {
  cell: string;
  args: readonly string[];
}

const readers: Reader[] = [];

const cellKey = ({ sheet, row, col }: ReaderCell): string => [sheet ?? "", row ?? "", col ?? ""].join("\u0000");

/** `text` as an argument and a call are compared: written as the evaluator reads a call (outer brackets, unary `+`,
 *  logicals and `%` as it rewrites them), case and spaces aside. */
const comparable = (text: string): string =>
  percentAsDivision(logicalLiteralsAsBooleans(withoutUnaryPlus(stripOuterParens(text.trim()))))
    .replace(/\s+/g, "")
    .toUpperCase();

/** Opens `formula` as a reader when it is a call with arguments; whether one was opened. */
export function enterUndecidingReader(formula: string, cell: ReaderCell): boolean {
  const args = undecidedArgumentsOf(formula);
  if (args.length > 0) readers.push({ cell: cellKey(cell), args: args.map(comparable) });
  return args.length > 0;
}

/** Closes the innermost reader. */
export function leaveUndecidingReader(): void {
  readers.pop();
}

/** Whether `call` is written within an argument of a reader open in `cell`, fail closed: any such argument holding
 *  its text. */
export const isUndecidedArgument = (call: string, cell: ReaderCell): boolean => {
  const written = comparable(call);
  const key = cellKey(cell);
  return readers.some((reader) => reader.cell === key && reader.args.some((arg) => arg.includes(written)));
};
