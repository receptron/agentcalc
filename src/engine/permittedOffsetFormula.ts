/**
 * The cell formulas in which an OFFSET over a drawn table is read in its own turn (drawingOffsetBase.ts): the OFFSET call
 * alone, or one reader of a range or reference with that call as its only computed argument, at a place it reads as a
 * range. Every other formula reads such an OFFSET as before, #VALUE! without drawing. The list says what is permitted
 * rather than what is not, so it refuses some formulas that would be read rightly: a wrapper, another draw or a second
 * computed argument each bring a reading order of their own.
 */

import { wholeCall } from "./heldDecisions";
import { rangeArgumentPlaces } from "./rangeArguments";
import { isWrittenValue } from "./writtenValue";
import { isSoleReference } from "./spillCandidate";
import { blankedLiterals } from "./percentOperator";
import { functionRegistry } from "./registry";
import { takesArgumentCount } from "./functionArity";

const [FEWEST_OFFSET_ARGUMENTS, MOST_OFFSET_ARGUMENTS] = [3, 5];
// A base calling one of these, or writing a range or array, may decide or name something more than once.
const UNPERMITTED_IN_BASE = /(?:IF|IFS|CHOOSE|SWITCH|IFERROR|IFNA|LET|LAMBDA|OFFSET|INDIRECT|INDEX|TRIMRANGE|ANCHORARRAY|XLOOKUP|LOOKUP)\s*\(|[:{]/i;
const REFERENCE_PLACES: Readonly<Record<string, readonly number[]>> = { ISREF: [0] };

/** Whether `arg` is a written value or a reference: read once, alike, and in no order of its own. */
const isPlainOperand = (arg: string): boolean => isWrittenValue(arg.trim()) || isSoleReference(arg.trim());

/** Whether `text` is one OFFSET call whose moves are plain and whose base is such a call or calls nothing listed. */
export function isPermittedOffsetCall(text: string): boolean {
  const call = wholeCall(text);
  if (call === null || call.name !== "OFFSET") return false;
  if (call.args.length < FEWEST_OFFSET_ARGUMENTS || call.args.length > MOST_OFFSET_ARGUMENTS) return false;
  const [base = "", ...moves] = call.args;
  return moves.every(isPlainOperand) && (isPermittedOffsetCall(base) || !UNPERMITTED_IN_BASE.test(blankedLiterals(base)));
}

/** Whether the built-in `name` takes `count` arguments. */
function takesItsCount(name: string, count: number): boolean {
  const definition = functionRegistry.get(name);
  return definition !== undefined && takesArgumentCount(definition, count);
}

/** Whether the cell formula `formula` is one in which such an OFFSET is read in its own turn. */
export function isPermittedOffsetFormula(formula: string): boolean {
  const text = formula.trim().replace(/^=/, "");
  if (isPermittedOffsetCall(text)) return true;
  const call = wholeCall(text);
  if (call === null || !takesItsCount(call.name, call.args.length)) return false;
  const places = [...rangeArgumentPlaces(call.name, call.args.length), ...(REFERENCE_PLACES[call.name] ?? [])];
  const offsets = call.args.filter((arg, place) => places.includes(place) && isPermittedOffsetCall(arg));
  return offsets.length === 1 && call.args.every((arg) => offsets.includes(arg) || isPlainOperand(arg));
}
