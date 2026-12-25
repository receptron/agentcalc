/**
 * The first argument of a catcher (IFERROR, IFNA) that is one reference call (INDEX, OFFSET, INDIRECT), as the catcher's
 * decision evaluated it while a reader read the catcher ahead: kept in that reader's scope (readAheadValues.ts) so the
 * catcher's own calculation of the same occurrence takes it, and a draw in the reference is drawn once.
 */
import type { CellCoordinates } from "./cellCoordinates";
import { isCellArray } from "./cellArray";
import { keepAttemptReadAhead, peekAttemptReadAhead, readAheadKey, takeAttemptReadAhead, type Attempted } from "./readAheadValues";
import type { ArrayOperand } from "./arrayExpression";
import { callParts } from "./unionCalls";
import { argumentStarts } from "./argumentStarts";

const CATCHERS: ReadonlySet<string> = new Set(["IFERROR", "IFNA"]);
const REFERENCE_CALL = /^(?:INDEX|OFFSET|INDIRECT)\s*\(/i;

const NUMBER_OR_LOGICAL = /^(?:[-+]?(?:\d+\.?\d*|\.\d+)(?:E[-+]?\d+)?|TRUE|FALSE|)$/i;

/** Whether the catcher's fallback is one number or logical literal, or left out. A failure handed on as a value lets the
 *  catcher be taken over a fallback that answers a table where the failure thrown would have stopped it. */
const hasPlainFallback = (args: readonly string[]): boolean => args.length === 2 && NUMBER_OR_LOGICAL.test((args[1] ?? "").trim());

const keyOf = (name: string, args: readonly string[]): string => readAheadKey(`CAUGHT ${name}`, args, 0);

/** Whether `text` is one INDEX, OFFSET or INDIRECT call and nothing else. */
const isReferenceCall = (text: string): boolean => REFERENCE_CALL.test(text.trim()) && argumentStarts(text.trim()) !== null;

/** Keeps the evaluation `attempted` of the catcher `call`'s first argument, where that argument is one reference call, its
 *  fallback plain, and the evaluation answered one value or threw: a table is taken element by element, not by the handler. */
export function keepCaughtArgument(
  cell: CellCoordinates | undefined,
  call: { name: string; args: readonly string[]; text: string },
  attempted: Attempted,
): void {
  const [first = ""] = call.args;
  if (!CATCHERS.has(call.name.toUpperCase()) || !isReferenceCall(first) || !hasPlainFallback(call.args)) return;
  if ("value" in attempted && isCellArray(attempted.value)) return;
  keepAttemptReadAhead(cell, keyOf(call.name, call.args), attempted, call.text);
}

/** The evaluation of a catcher's first argument its decision kept for this calculation of it, taken now; else undefined. */
export const takeCaughtArgument = (cell: CellCoordinates | undefined, name: string, args: readonly string[]): Attempted | undefined =>
  CATCHERS.has(name.toUpperCase()) ? takeAttemptReadAhead(cell, keyOf(name, args)) : undefined;

/** For the catcher `call` taken element by element, the evaluation its decision kept at the operand that is its whole first
 *  argument, left kept for the catcher's handler should the call fall back to it; undefined for every other operand. */
export function caughtOperands(cell: CellCoordinates | undefined, call: string, operands: readonly ArrayOperand[]): (Attempted | undefined)[] | undefined {
  const parts = callParts(call);
  const [first] = argumentStarts(call.trim()) ?? [];
  if (parts === null || first === undefined || !CATCHERS.has(parts.name.toUpperCase())) return undefined;
  const attempted = peekAttemptReadAhead(cell, keyOf(parts.name, parts.args));
  if (attempted === undefined) return undefined;
  const lead = call.length - call.trimStart().length;
  return operands.map(({ kind, start, text }) => (kind === "call" && start - lead === first && text.trim() === parts.args[0]?.trim() ? attempted : undefined));
}
