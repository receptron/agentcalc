/**
 * Excel calculates a call's arguments in written order, as LET binds them, but the lift probe calculates a later call
 * operand that may answer anew ahead of the call. An IF argument written before it is decided first, at its place: its
 * condition is calculated and written in as the logical it answered. Permitted only: each such argument one IF written
 * whole as `IF(condition, array, array)`, the condition one comparison of RAND() and finite number literals and the two
 * arrays constants of one shape; the operand a whole argument written once in the call, after them; every other argument
 * answering alike. Anything else, another choice included, is calculated as before. This rejects some formulas that
 * would be safe, on purpose. Pure.
 */
import { argumentStarts, wholeCallIn } from "./argumentStarts";
import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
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
const ARRAY_CONSTANT = /^\{[^{}]*\}$/;

/** Whether `condition` is one comparison of RAND() and finite number literals, with a draw on at least one side. */
function isDrawnComparison(condition: string): boolean {
  const sides = COMPARISON.exec(condition)?.slice(1) ?? [];
  return sides.some((side) => DRAW.test(side)) && sides.every((side) => DRAW.test(side) || Number.isFinite(Number(side)));
}

/** The rows and columns of the array constant `text`, as `rows x columns`; null for anything else or a ragged one. */
function constantShape(text: string): string | null {
  const blanked = blankedLiterals(text.trim());
  if (!ARRAY_CONSTANT.test(blanked)) return null;
  const widths = blanked
    .slice(1, -1)
    .split(";")
    .map((row) => row.split(",").length);
  return widths.every((width) => width === widths[0]) ? `${String(widths.length)}x${String(widths[0])}` : null;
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

/** The IF conditions of `call` decided ahead of its lift over `lifted`, in written order; none unless the first lifted
 *  call operand that may answer anew is a whole argument written once, every IF decided is written before it, and every
 *  other argument answers alike. */
export function conditionsDecidedAhead(call: string, lifted: readonly ArrayOperand[], tests: DecisionTests): ConditionSpan[] {
  const firstDraw = [...lifted].sort((a, b) => a.start - b.start).find((operand) => !tests.answersAlike(operand.text));
  const args = firstDraw?.kind === "call" ? placedArguments(call) : null;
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
