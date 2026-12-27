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
// The calls a base may make: draws and arithmetic, none deciding, catching, naming a reference or rewritten ahead.
const PERMITTED_IN_BASE: ReadonlySet<string> = new Set([
  "RAND",
  "RANDBETWEEN",
  "RANDARRAY",
  "NA",
  "ABS",
  "SQRT",
  "LN",
  "EXP",
  "INT",
  "SIGN",
  "POWER",
  "MOD",
  "ROUND",
]);
const BASE_WORD = /(?<![\w.$])\$?[A-Z_][\w.$]*(?=\s*(\()?)/gi;
const LOGICAL = /^(?:TRUE|FALSE)$/i;
// A string literal as `blankedLiterals` leaves it: quotes around underscores, no word.
const BLANKED_STRING = /"_*"/g;
const PLAIN_BASE = /^[\w.$(),+\-*/^&<>=%\s"#!?]*$/;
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

/** Whether `text` is one OFFSET call whose moves are plain and whose base is such a call or a permitted base. */
export function isPermittedOffsetCall(text: string): boolean {
  const call = wholeCall(text);
  if (call === null || call.name !== "OFFSET") return false;
  if (call.args.length < FEWEST_OFFSET_ARGUMENTS || call.args.length > MOST_OFFSET_ARGUMENTS) return false;
  const [base = "", ...moves] = call.args;
  return moves.every(isPlainOperand) && (isPermittedOffsetCall(base) || isPermittedBase(base));
}

/** Whether `base` is written in ASCII with no range, array or sheet, and every word in it is a logical or a call
 *  PERMITTED_IN_BASE lists: a cell or name in it would let it answer a reference. */
function isPermittedBase(base: string): boolean {
  const blanked = blankedLiterals(base);
  if (!PLAIN_BASE.test(blanked)) return false;
  const words = blanked.replace(BLANKED_STRING, (literal) => " ".repeat(literal.length));
  return [...words.matchAll(BASE_WORD)].every(([word, opens]) => (opens === undefined ? LOGICAL.test(word) : PERMITTED_IN_BASE.has(word.toUpperCase())));
}

/** Whether the cell formula `formula`, written with no name standing for other text, is one in which such an OFFSET is
 *  read in its own turn. The whole formula is the call, unbracketed and unspaced at either end. */
export function isPermittedOffsetFormula(formula: string): boolean {
  const text = formula.replace(/^=/, "");
  if (text !== text.trim() || text.startsWith("(")) return false;
  if (isPermittedOffsetCall(text)) return true;
  const call = wholeCall(text);
  if (call === null || !(READERS[call.name] ?? []).includes(call.args.length)) return false;
  const [first = "", ...others] = call.args;
  return isPermittedOffsetCall(first) && others.every(isPlainOperand);
}
