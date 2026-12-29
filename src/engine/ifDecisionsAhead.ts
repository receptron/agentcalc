/**
 * Excel calculates a call's arguments in written order, as LET binds them, but the lift probe calculates a later call
 * operand that may answer anew ahead of the call. An IF argument written before it is decided first, at its place: its
 * condition is calculated and written in as the logical it answered. Permitted only: a call of PERMITTED_CALLS, each
 * answering one value for one value read; each decided argument one IF written whole as `IF(condition, array, array)`,
 * the condition one comparison of RAND() and finite number literals and the two arrays constants of one shape; the
 * operand the call's only lifted one, a whole argument written once, after them, and written so it cannot fail
 * (`isSucceedingOperand`); every other argument answering alike; and the call not written within an argument another
 * call reads as a range (`undecidedArgumentsOf`). Anything else, another choice included, is calculated as before. This
 * rejects some formulas that would be safe, on purpose. Pure.
 */
import { argumentStarts, wholeCallIn } from "./argumentStarts";
import { parseFunctionArgs } from "./expressionText";
import { rangeArgumentPlaces } from "./rangeArguments";
import { isWrittenArrayConstant, parseArrayConstant } from "./arrayExpression";
import { isSucceedingOperand } from "./succeedingOperand";
import type { ArrayOperand } from "./arrayExpression";

/** What deciding asks of a text: whether it answers alike when calculated again. */
export interface DecisionTests {
  answersAlike: (text: string) => boolean;
}

/** Where a condition is written in the call: `call.slice(start, end)`. */
export interface ConditionSpan {
  start: number;
  end: number;
}

const IF_NAME = /^IF$/i;
const OPERAND = String.raw`\s*(RAND\(\s*\)|[-+]?(?:\d+\.?\d*|\.\d+)(?:E[-+]?\d+)?)\s*`;
// One comparison of a draw and finite number literals: it answers a logical, never an error or a table.
const COMPARISON = new RegExp(String.raw`^${OPERAND}(?:<=|>=|<>|<|>|=)${OPERAND}$`, "i");
const DRAW = /^RAND\(/i;
const PERMITTED_CALLS = new Set([
  "SMALL",
  "LARGE",
  "PERCENTILE",
  "PERCENTILE.INC",
  "PERCENTILE.EXC",
  "QUARTILE",
  "QUARTILE.INC",
  "QUARTILE.EXC",
  "MATCH",
  "XMATCH",
  "VLOOKUP",
  "HLOOKUP",
]);

/** Whether `condition` is one comparison of RAND() and finite number literals, with a draw on at least one side. */
function isDrawnComparison(condition: string): boolean {
  const sides = COMPARISON.exec(condition)?.slice(1) ?? [];
  return sides.some((side) => DRAW.test(side)) && sides.every((side) => DRAW.test(side) || Number.isFinite(Number(side)));
}

/** The rows and columns of the array constant `text`, as `rows x columns`; null for anything else. */
function constantShape(text: string): string | null {
  const rows = isWrittenArrayConstant(text.trim()) ? parseArrayConstant(text.trim()) : null;
  return rows === null || rows.length === 0 ? null : `${String(rows.length)}x${String(rows[0]?.length ?? 0)}`;
}

/** Where the condition of `arg` is written in it, when `arg` is an IF decided ahead; null otherwise. */
function conditionIn(arg: string): ConditionSpan | null {
  const whole = wholeCallIn(arg.trim());
  const open = whole?.call.indexOf("(") ?? -1;
  if (whole === null || !IF_NAME.test(whole.call.slice(0, open))) return null;
  const [condition, taken, other, ...more] = parseFunctionArgs(whole.call.slice(open + 1, -1));
  const conditionStart = argumentStarts(whole.call)?.[0];
  if (condition === undefined || conditionStart === undefined || more.length > 0 || !isDrawnComparison(condition)) return null;
  const shape = constantShape(taken ?? "");
  if (shape === null || shape !== constantShape(other ?? "")) return null;
  const start = arg.length - arg.trimStart().length + whole.offset + conditionStart;
  return { start, end: start + condition.length };
}

interface PlacedArgument {
  text: string;
  start: number;
}

/** The arguments of `call`, each with where it starts; null when `call` is not one call. */
function placedArguments(call: string): PlacedArgument[] | null {
  const starts = argumentStarts(call);
  if (starts === null) return null;
  return parseFunctionArgs(call.slice(call.indexOf("(") + 1, -1)).map((text, at) => ({ text, start: starts[at] ?? call.length }));
}

/** Whether `operand` is the whole of an argument of `args` and its text is written nowhere else in them. */
function isWholeArgumentOnce(args: readonly PlacedArgument[], operand: ArrayOperand): boolean {
  const holder = args.find(({ text, start }) => start === operand.start && text.length === operand.text.length);
  return (
    holder !== undefined &&
    args
      .map(({ text }) => text)
      .join("\u0000")
      .split(operand.text).length === 2
  );
}

/** The lifted operand `conditionsDecidedAhead` decides ahead of: the only one, a permitted call's, drawing and unfailing. */
function soleDrawingOperand(call: string, lifted: readonly ArrayOperand[], tests: DecisionTests): ArrayOperand | null {
  const [operand, ...more] = lifted;
  const name = call
    .slice(0, Math.max(call.indexOf("("), 0))
    .trim()
    .toUpperCase();
  if (operand === undefined || more.length > 0 || operand.kind !== "call" || !PERMITTED_CALLS.has(name)) return null;
  return !tests.answersAlike(operand.text) && isSucceedingOperand(operand.text) ? operand : null;
}

/** The IF conditions of `call` decided ahead of its lift over `lifted`, in written order; none unless the call and its
 *  sole lifted operand are permitted, the operand is a whole argument written once, every IF decided is written before
 *  it, and every other argument answers alike. */
export function conditionsDecidedAhead(call: string, lifted: readonly ArrayOperand[], tests: DecisionTests): ConditionSpan[] {
  const firstDraw = soleDrawingOperand(call, lifted, tests);
  const args = firstDraw === null ? null : placedArguments(call);
  if (!args || !firstDraw || !isWholeArgumentOnce(args, firstDraw)) return [];
  const conditions = args.map(({ text, start }) => {
    const span = start < firstDraw.start ? conditionIn(text) : null;
    return span && { start: start + span.start, end: start + span.end };
  });
  const others = args.filter(({ start }, at) => conditions[at] === null && start !== firstDraw.start);
  return others.every(({ text }) => tests.answersAlike(text)) ? conditions.filter((span): span is ConditionSpan => span !== null) : [];
}

/** `call` with each condition in `spans` written as the logical `decided` holds for it. */
export const withConditionsDecided = (call: string, spans: readonly ConditionSpan[], decided: readonly boolean[]): string =>
  spans.reduceRight((text, { start, end }, at) => `${text.slice(0, start)}${decided[at] === true ? "TRUE" : "FALSE"}${text.slice(end)}`, call);

/** The arguments of `formula` within which no call is decided ahead, as written: those `formula`, a call written whole,
 *  reads as a range (`rangeArgumentPlaces`), where a decided call failing fails the reader but the same arguments bound
 *  by LET are passed over; none for any other formula. */
export function undecidedArgumentsOf(formula: string): string[] {
  const whole = wholeCallIn(formula.trim());
  const open = whole?.call.indexOf("(") ?? -1;
  if (whole === null || open < 0) return [];
  const args = parseFunctionArgs(whole.call.slice(open + 1, -1));
  const places = rangeArgumentPlaces(whole.call.slice(0, open).trim().toUpperCase(), args.length);
  return args.filter((_, at) => places.includes(at)).map((arg) => arg.trim());
}
