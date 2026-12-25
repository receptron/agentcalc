/**
 * The first argument of a catcher (IFERROR, IFNA) that is one reference call (INDEX, OFFSET, INDIRECT), as the catcher's
 * decision evaluated it while a reader whose whole argument is the catcher read it ahead: one value kept in that reader's
 * scope (readAheadValues.ts) so the catcher's own calculation of the same occurrence takes it, and a draw in it is drawn once.
 */
import type { CellCoordinates } from "./cellCoordinates";
import { isCellArray } from "./cellArray";
import { isSpreadsheetError, isSpreadsheetErrorValue } from "./spreadsheet-errors";
import { keepSingleReadAhead, peekSingleReadAhead, readAheadKey, takeSingleReadAhead } from "./readAheadValues";
import type { Attempted } from "./decidingOperands";
import type { ArrayOperand } from "./arrayExpression";
import type { FormulaValue } from "./types";
import { callParts } from "./unionCalls";
import { argumentStarts } from "./argumentStarts";

const CATCHERS: ReadonlySet<string> = new Set(["IFERROR", "IFNA"]);
const REFERENCE_CALL = /^(?:INDEX|OFFSET|INDIRECT)\s*\(/i;

const NUMBER_OR_LOGICAL = /^(?:[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:E[-+]?\d+)?|TRUE|FALSE|)$/i;

/** Whether the catcher's fallback is one number or logical literal, or left out. A failure handed on as a value lets the
 *  catcher be taken over a fallback that answers a table where the failure thrown would have stopped it. */
const hasPlainFallback = (args: readonly string[]): boolean => args.length === 2 && NUMBER_OR_LOGICAL.test((args[1] ?? "").trim());

/** Whether the catcher may answer its fallback for the first argument's value `value`: an error, or text spelling one. */
const mayFallBack = (value: FormulaValue): boolean => isSpreadsheetErrorValue(value) || isSpreadsheetError(value);

/** The name a catcher's kept first argument is keyed under, apart from the keys of the call's own operands. */
export const caughtKeyName = (name: string): string => `CAUGHT ${name}`;

const keyOf = (name: string, args: readonly string[]): string => readAheadKey(caughtKeyName(name), args, 0);

/** Whether `text` is one INDEX, OFFSET or INDIRECT call and nothing else. */
const isReferenceCall = (text: string): boolean => REFERENCE_CALL.test(text.trim()) && argumentStarts(text.trim()) !== null;

/** Keeps the evaluation `attempted` of the catcher `call`'s first argument, where that argument is one reference call, its
 *  evaluation answered one value, and that value no error or its fallback plain: a table is taken element by element, and a
 *  throw ends the decision before it. */
export function keepCaughtArgument(
  cell: CellCoordinates | undefined,
  call: { name: string; args: readonly string[]; text: string },
  attempted: Attempted,
): void {
  const [first = ""] = call.args;
  if (!CATCHERS.has(call.name.toUpperCase()) || !isReferenceCall(first)) return;
  if (!("value" in attempted) || isCellArray(attempted.value)) return;
  if (mayFallBack(attempted.value) && !hasPlainFallback(call.args)) return;
  keepSingleReadAhead(cell, keyOf(call.name, call.args), attempted.value, call.text);
}

/** The evaluation of a catcher's first argument its decision kept for this calculation of it, taken now; else undefined. */
export const takeCaughtArgument = (cell: CellCoordinates | undefined, name: string, args: readonly string[]): { value: FormulaValue } | undefined =>
  CATCHERS.has(name.toUpperCase()) ? takeSingleReadAhead(cell, keyOf(name, args)) : undefined;

/** For the catcher `call` taken element by element, the evaluation its decision kept at the operand that is its whole first
 *  argument, left kept for the catcher's handler should the call fall back to it; undefined for every other operand. */
export function caughtOperands(cell: CellCoordinates | undefined, call: string, operands: readonly ArrayOperand[]): (FormulaValue | undefined)[] | undefined {
  const parts = callParts(call);
  const [first] = argumentStarts(call.trim()) ?? [];
  if (parts === null || first === undefined || !CATCHERS.has(parts.name.toUpperCase())) return undefined;
  const kept = peekSingleReadAhead(cell, keyOf(parts.name, parts.args));
  if (kept === undefined) return undefined;
  const lead = call.length - call.trimStart().length;
  return operands.map(({ kind, start, text }) => (kind === "call" && start - lead === first && text.trim() === parts.args[0]?.trim() ? kept.value : undefined));
}
