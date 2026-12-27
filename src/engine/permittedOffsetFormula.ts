/**
 * The cell formulas in which an OFFSET over a drawn table is read in its own turn (drawingOffsetBase.ts): the OFFSET call
 * alone (or nested in OFFSET), or one of a few readers written as the whole formula with that call as its first
 * argument and every other argument a written value or one cell. Every other formula reads such an OFFSET as before,
 * #VALUE! without drawing. The list says what is permitted rather than what is not, so it refuses some formulas that
 * would be read rightly: a wrapper, another draw, a range or a second computed argument each bring a reading order of
 * their own, and a lookup may check its options before its table.
 */

import { wholeCall } from "./heldDecisions";
import { isWrittenValue } from "./writtenValue";
import { blankedLiterals } from "./percentOperator";

const [FEWEST_OFFSET_ARGUMENTS, MOST_OFFSET_ARGUMENTS] = [3, 5];
// A base calling one of these, or writing a range or array, may decide or name something more than once.
const UNPERMITTED_IN_BASE = /(?:IF|IFS|CHOOSE|SWITCH|IFERROR|IFNA|LET|LAMBDA|OFFSET|INDIRECT|INDEX|TRIMRANGE|ANCHORARRAY|XLOOKUP|LOOKUP)\s*\(|[:{]/i;
const CELL = /^\$?[A-Z]{1,3}\$?\d+$/i;
// Each reader's argument counts, the OFFSET call first.
const READERS: Readonly<Record<string, readonly number[]>> = {
  ROWS: [1],
  COLUMNS: [1],
  COUNTBLANK: [1],
  ISREF: [1],
  COUNTIF: [2],
  SUMIF: [2, 3],
  AVERAGEIF: [2, 3],
};

/** Whether `arg` is a written value or one cell: read once, alike, and in no order of its own. */
const isPlainOperand = (arg: string): boolean => isWrittenValue(arg.trim()) || CELL.test(arg.trim());

/** Whether `text` is one OFFSET call whose moves are plain and whose base is such a call or calls nothing listed. */
export function isPermittedOffsetCall(text: string): boolean {
  const call = wholeCall(text);
  if (call === null || call.name !== "OFFSET") return false;
  if (call.args.length < FEWEST_OFFSET_ARGUMENTS || call.args.length > MOST_OFFSET_ARGUMENTS) return false;
  const [base = "", ...moves] = call.args;
  return moves.every(isPlainOperand) && (isPermittedOffsetCall(base) || !UNPERMITTED_IN_BASE.test(blankedLiterals(base)));
}

/** Whether the cell formula `formula`, written with no name standing for other text, is one in which such an OFFSET is
 *  read in its own turn. The whole formula is the call, unbracketed. */
export function isPermittedOffsetFormula(formula: string): boolean {
  const text = formula.trim().replace(/^=/, "");
  if (text.startsWith("(")) return false;
  if (isPermittedOffsetCall(text)) return true;
  const call = wholeCall(text);
  if (call === null || !(READERS[call.name] ?? []).includes(call.args.length)) return false;
  const [first = "", ...others] = call.args;
  return isPermittedOffsetCall(first) && others.every(isPlainOperand);
}
