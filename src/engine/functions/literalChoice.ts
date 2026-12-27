/**
 * The reference a lookup array names through brackets and through IF or CHOOSE decided by a literal, and the argument
 * such a call picks, read from its text as the engine reads the formula (literals normalized, intersections resolved), so
 * naming it calculates nothing. Pure.
 */
import { coerceToBoolean } from "../coerce-boolean";
import { isOnExcelGrid } from "../excelGrid";
import { stripOuterParens } from "../outerParens";
import { isUnion } from "../referenceAreas";
import { splitSheetReference } from "../sheetReference";
import { isSoleReference } from "../spillCandidate";
import { callParts } from "../unionCalls";
import { adjacentCallParts } from "../writtenReferenceChoice";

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

/** The argument `text`, IF or CHOOSE written as one call, name and bracket adjacent, taking its registered arguments,
 *  picks by a written literal; null for any other text. */
export function literallyChosenArgument(text: string, takes: TakesArguments): string | null {
  const call = adjacentCallParts(text);
  return call === null || !takes(call.name, call.args.length) ? null : (literalBranch(call.name, call.args) ?? null);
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
