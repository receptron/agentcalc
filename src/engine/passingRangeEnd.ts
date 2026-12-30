/**
 * Whether an aggregate's argument may be read with its catchers written as the cells they pass, in the argument's
 * turn (`A1:IFERROR(1/0,A3)` as `A1:A3`). Only this form is permitted, everything else read as before:
 * - the argument is one range chain whose ends are written cells or IFERROR / IFNA calls of two arguments;
 * - each such first argument is numbers and operators, perhaps with NA and SQRT: calculating it reads no cell and
 *   draws nothing;
 * - each such second is a plain reference whose cells hold written values: reading it reads no formula;
 * - the cell's own formula holds the argument and calls nothing but a few aggregates, the catchers, NA, SQRT and
 *   RAND, its other words all cells: no choice or reference call elsewhere is scheduled around the catcher.
 * Reading such a catcher in or out of its turn then calculates nothing that could answer differently.
 * Pure: the cell's own formula and whether a reference holds written values are injected.
 */

import { referenceEnds } from "./heldReferenceText";
import { isCellReferenceArgument } from "./cellReferenceArgument";
import { callParts } from "./unionCalls";
import { blankedLiterals } from "./percentOperator";
import { isPlainReference } from "./plainLetReference";
import { isRangeWithNonReferenceText } from "./registry";

/** What telling an argument needs: the formula the cell holds ("" when unknown), read only for a range chain, and
 *  whether a plain reference's cells hold only written values. */
export interface ChainReading {
  ownFormula: () => string;
  holdsWrittenValues: (reference: string) => boolean;
}

const CATCHER_ARGUMENTS = 2;
const FIRST_CALLS: ReadonlySet<string> = new Set(["NA", "SQRT"]);
const OWN_FORMULA_CALLS: ReadonlySet<string> = new Set(["SUM", "MAX", "MIN", "AVERAGE", "COUNT", "COUNTA", "IFERROR", "IFNA", "NA", "SQRT", "RAND"]);
const CALL_NAMED = /([\p{L}_][\p{L}\p{N}_.]*)\s*\(/gu;
const WORD = /[\p{L}_][\p{L}\p{N}_.$]*/gu;
const CELL_WORD = /^[A-Z]{1,3}\$?\d+$/i;
const SPACES = /\s+/g;

/** The words of `text` outside its calls' names, when every call it names is in `permitted`; else null. */
function wordsBesideCalls(text: string, permitted: ReadonlySet<string>): string[] | null {
  const blanked = blankedLiterals(text);
  const calls = Array.from(blanked.matchAll(CALL_NAMED), (match) => (match[1] ?? "").toUpperCase());
  if (!calls.every((name) => permitted.has(name))) return null;
  return Array.from(blanked.replace(CALL_NAMED, "(").matchAll(WORD), (match) => match[0]);
}

/** Whether `end` is an IFERROR or IFNA whose first reads no cell and draws nothing and whose second holds written values. */
function isSettledCatcher(end: string, reading: ChainReading): boolean {
  const call = callParts(end);
  // The own formula calls no other choosing call, so a call `callParts` reads here is IFERROR or IFNA.
  if (call === null || call.args.length !== CATCHER_ARGUMENTS) return false;
  const [first = "", second = ""] = call.args;
  const words = wordsBesideCalls(first, FIRST_CALLS);
  return words !== null && words.length === 0 && isPlainReference(second) && reading.holdsWrittenValues(second.trim());
}

/** Whether the cell's own formula holds `arg` and calls nothing beyond `OWN_FORMULA_CALLS`, its other words all cells. */
function ownFormulaPermits(arg: string, ownFormula: string): boolean {
  const flat = (text: string): string => text.replace(SPACES, "").toUpperCase();
  const words = wordsBesideCalls(ownFormula, OWN_FORMULA_CALLS);
  return words !== null && words.every((word) => CELL_WORD.test(word)) && flat(arg) !== "" && flat(ownFormula).includes(flat(arg));
}

/** Whether `arg` is one range chain with an end that is no reference, read as the module header permits. */
export function readsCatcherChain(arg: string, reading: ChainReading): boolean {
  if (!isRangeWithNonReferenceText(arg) || !ownFormulaPermits(arg, reading.ownFormula())) return false;
  return referenceEnds(arg).every((end) => isCellReferenceArgument(end) || isSettledCatcher(end, reading));
}
