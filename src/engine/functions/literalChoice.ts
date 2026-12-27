/**
 * The reference a lookup array names through brackets and through IF or CHOOSE decided by a literal, read from its text
 * as the engine reads the formula (literals normalized, intersections resolved), so naming it calculates nothing. Pure.
 */
import { coerceToBoolean } from "../coerce-boolean";
import { isOnExcelGrid } from "../excelGrid";
import { stripOuterParens } from "../outerParens";
import { isUnion } from "../referenceAreas";
import { splitSheetReference } from "../sheetReference";
import { isSoleReference } from "../spillCandidate";
import { callParts } from "../unionCalls";

/** Whether the function `name` takes `count` arguments, as it is registered. */
export type TakesArguments = (name: string, count: number) => boolean;

const LOGICAL = /^(?:TRUE|FALSE)$/i;
// Signs, percents and text are calculations or conversions; an exponent stays, as the engine writes a long literal with one.
const UNSIGNED_NUMBER = /^(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?$/i;
const DIGITS = /^\d+$/;

/** The one on-grid reference `text` names through brackets, and IF or CHOOSE whose condition or index is a written
 *  literal, each call taking its registered arguments; null for anything that would need a calculation to tell. */
export function literallyChosenReference(text: string, takes: TakesArguments): string | null {
  const bare = stripOuterParens(text.trim()).trim();
  if (isGridReference(bare)) return bare;
  const call = callParts(bare);
  if (call === null || !takes(call.name, call.args.length)) return null;
  const branch = literalBranch(call.name, call.args);
  return branch === undefined ? null : literallyChosenReference(branch, takes);
}

/** The argument IF or CHOOSE picks by a written literal, or undefined. */
function literalBranch(name: string, args: readonly string[]): string | undefined {
  const [decider = "", ...choices] = args;
  if (name === "CHOOSE") return DIGITS.test(decider) && Number(decider) >= 1 ? choices[Number(decider) - 1] : undefined;
  const holds = name === "IF" ? literalCondition(decider) : null;
  return holds === null ? undefined : choices[holds ? 0 : 1];
}

/** A TRUE, FALSE or finite unsigned number as IF reads it (a subnormal number is FALSE), or null. */
function literalCondition(text: string): boolean | null {
  if (LOGICAL.test(text)) return text.toUpperCase() === "TRUE";
  const number = Number(text);
  return UNSIGNED_NUMBER.test(text) && Number.isFinite(number) ? coerceToBoolean(number) : null;
}

/** Whether `text` is one reference on one sheet, no union, every corner of it on Excel's grid. */
function isGridReference(text: string): boolean {
  if (!isSoleReference(text) || isUnion(text)) return false;
  const qualified = splitSheetReference(text);
  const reference = qualified?.ref ?? text;
  return !(qualified?.sheetName.includes(":") ?? false) && reference.split(":").every(isOnExcelGrid);
}

const CATCHERS: ReadonlySet<string> = new Set(["IFERROR", "IFNA"]);
const QUOTED_TEXT = /^"(?:[^"]|"")*"$/;

/** The one cell `text` names through brackets, IF or CHOOSE decided by a literal, and IFERROR or IFNA around such a
 *  text, each call taking its registered arguments; null for anything else. A catcher answers the cell when it holds
 *  no error, so an empty cell named here is what the call hands on. */
export function cellNamed(text: string, takes: TakesArguments): string | null {
  const bare = stripOuterParens(text.trim()).trim();
  if (isGridReference(bare)) return bare.includes(":") ? null : bare;
  const call = callParts(bare);
  if (call === null || !takes(call.name, call.args.length)) return null;
  const next = CATCHERS.has(call.name) ? call.args[0] : literalBranch(call.name, call.args);
  return next === undefined ? null : cellNamed(next, takes);
}

/** Whether `text` is a written number, logical value or text, which reads alike wherever it is read. */
export const isWrittenLiteral = (text: string): boolean => {
  const bare = text.trim();
  return UNSIGNED_NUMBER.test(bare) || LOGICAL.test(bare) || QUOTED_TEXT.test(bare);
};
