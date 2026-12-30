/**
 * A catcher (IFERROR, IFNA) whose lift read its call operands one cell each, took a draw, and fell back to the catcher's
 * own reading: each value the lift drew is written in its operand's place, held as LET holds a bound value, so the catcher
 * reads those calls as the same calls bound by LET do (`LET(h,RANDARRAY(1),IFERROR(h/0,A1))`), each drawn once.
 * PERMITTED only where the catcher has its two arguments, no operand's value was handed by a decision, and every operand
 * whose read drew is a call standing within one of the two arguments, answering a value by its grammar (valueGrammar.ts)
 * and one `keepsOperand` permits, at least one of them short of its whole argument (a whole argument alone is kept by
 * computedRangeReads.ts). Anything else is read as before. Pure: the registry is read for which names are built in.
 */

import type { ArrayOperand } from "./arrayExpression";
import { argumentStarts } from "./argumentStarts";
import { keepsOperand, keptKey } from "./computedRangeReads";
import { parseFunctionArgs } from "./expressionText";
import { isPublicBuiltIn } from "./registry";
import { answersValueByGrammar } from "./valueGrammar";
import type { FormulaValue } from "./types";

const CATCHERS: ReadonlySet<string> = new Set(["IFERROR", "IFNA"]);
const CATCHER_ARGUMENTS = 2;

/** A call operand the lift read one cell of: its text, its place among the operands, the value read (a one-cell table
 *  kept as one where the call's shape is asked for), whether reading it drew, and whether a decision handed the value. */
export interface LiftRead {
  readonly text: string;
  readonly place: number;
  readonly value: FormulaValue;
  readonly drew: boolean;
  readonly handed: boolean;
}

/** A drawing operand to hold and the value the lift drew for it. */
export interface HeldLiftDraw {
  readonly operand: ArrayOperand;
  readonly value: FormulaValue;
}

/** Where an argument of the call stands in its text, from `start` up to `end`, and its text. */
interface ArgumentSpan {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** The drawing operands of the catcher `name`'s call `call` whose lift read `reads` to hold; empty where none is permitted. */
export function heldLiftDraws(name: string, call: string, operands: readonly ArrayOperand[], reads: readonly LiftRead[]): HeldLiftDraw[] {
  const spans = catcherArguments(call);
  const drawn = reads.filter(({ drew }) => drew);
  if (!CATCHERS.has(name) || spans === null || drawn.length === 0 || reads.some(({ handed }) => handed)) return [];
  const held = drawn.map((read) => ({ read, operand: operands[read.place] }));
  const permitted = held.every(({ read, operand }) => operand !== undefined && isHeldOperand(operand, read, spans));
  const short = held.some(({ operand }) => operand !== undefined && spans.some((span) => isPartOf(operand, span)));
  return permitted && short ? held.flatMap(({ read, operand }) => (operand === undefined ? [] : [{ operand, value: read.value }])) : [];
}

/** Whether `operand` is the call `read` read, within one of `spans`, answering a value by its grammar and kept. */
const isHeldOperand = (operand: ArrayOperand, read: LiftRead, spans: readonly ArgumentSpan[]): boolean =>
  operand.kind === "call" &&
  operand.text === read.text &&
  spans.some((span) => operand.start >= span.start && operand.end <= span.end) &&
  answersValueByGrammar(operand.text, isPublicBuiltIn) &&
  keepsOperand(operand.text);

/** Whether `operand` stands within `span`, short of the whole argument. */
const isPartOf = (operand: ArrayOperand, span: ArgumentSpan): boolean =>
  operand.start >= span.start && operand.end <= span.end && keptKey(span.text) !== keptKey(operand.text);

/** Where each of the catcher call's two arguments stands in `call`; null where it is not one call of two arguments. */
function catcherArguments(call: string): ArgumentSpan[] | null {
  const trimmed = call.trim();
  const lead = call.length - call.trimStart().length;
  const starts = argumentStarts(trimmed);
  const args = parseFunctionArgs(trimmed.slice(trimmed.indexOf("(") + 1, -1));
  if (starts === null || starts.length !== CATCHER_ARGUMENTS || args.length !== CATCHER_ARGUMENTS) return null;
  return args.map((text, at) => ({ start: lead + (starts[at] ?? 0), end: lead + (starts[at] ?? 0) + text.length, text }));
}

/** `call` with each held operand's text replaced by the text `hold` writes for the value the lift drew, last first. */
export const withLiftDrawsHeld = (call: string, held: readonly HeldLiftDraw[], hold: (value: FormulaValue, written?: string) => string): string =>
  [...held]
    .sort((left, right) => right.operand.start - left.operand.start)
    .reduce((text, { operand, value }) => text.slice(0, operand.start) + hold(value, operand.text) + text.slice(operand.end), call);
