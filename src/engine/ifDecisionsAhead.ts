/**
 * Excel calculates a call's arguments in written order, as LET binds them, but the lift probe calculates a later call
 * operand that may answer anew ahead of the call. An IF argument written before it is decided first, at its place: its
 * condition is calculated and written in as the logical it answered. Permitted only: one IF written whole that answers
 * no reference, its condition one comparison of RAND() and number literals, its other arguments answering alike, every
 * other argument before that operand answering alike, and no lifted operand before it that may answer anew. Anything
 * else, another choice included, is calculated as before. Pure.
 */
import { argumentStarts, wholeCallIn } from "./argumentStarts";
import { parseFunctionArgs } from "./expressionText";
import type { ArrayOperand } from "./arrayExpression";

/** What deciding asks of a text: whether it answers alike when calculated again, and whether it can answer no reference. */
export interface DecisionTests {
  answersAlike: (text: string) => boolean;
  answersNoReference: (text: string) => boolean;
}

/** Where a condition is written in the call: `call.slice(start, end)`. */
export interface ConditionSpan {
  start: number;
  end: number;
}

const IF_NAME = /^IF$/i;
const NUMBER = String.raw`[-+]?(?:\d+\.?\d*|\.\d+)(?:E[-+]?\d+)?`;
const COMPARED = String.raw`\s*(?:RAND\(\s*\)|${NUMBER})\s*`;
// One comparison of a draw and number literals: it answers a logical, never an error or a table.
const DRAWN_COMPARISON = new RegExp(String.raw`^${COMPARED}(?:<=|>=|<>|<|>|=)${COMPARED}$`, "i");
const DRAW = /RAND\(/i;

/** Where the condition of `arg` is written in it, when `arg` is an IF decided ahead; null otherwise. */
function conditionIn(arg: string, tests: DecisionTests): ConditionSpan | null {
  const whole = wholeCallIn(arg.trim());
  const open = whole?.call.indexOf("(") ?? -1;
  if (whole === null || !IF_NAME.test(whole.call.slice(0, open))) return null;
  const [condition, ...others] = parseFunctionArgs(whole.call.slice(open + 1, -1));
  const conditionStart = argumentStarts(whole.call)?.[0];
  if (condition === undefined || conditionStart === undefined || !DRAWN_COMPARISON.test(condition) || !DRAW.test(condition)) return null;
  if (!others.every(tests.answersAlike) || !tests.answersNoReference(arg)) return null;
  const start = arg.length - arg.trimStart().length + whole.offset + conditionStart;
  return { start, end: start + condition.length };
}

/** The arguments of `call` written wholly before `place`, each with where it starts. */
function argumentsBefore(call: string, place: number): { text: string; start: number }[] | null {
  const starts = argumentStarts(call);
  if (starts === null) return null;
  const args = parseFunctionArgs(call.slice(call.indexOf("(") + 1, -1));
  return args.flatMap((text, at) => {
    const start = starts[at] ?? call.length;
    return start + text.length <= place ? [{ text, start }] : [];
  });
}

/** The IF conditions of `call` decided ahead of its lift over `lifted`, in written order; none unless every argument
 *  written before the first lifted call operand that may answer anew is such an IF or answers alike. */
export function conditionsDecidedAhead(call: string, lifted: readonly ArrayOperand[], tests: DecisionTests): ConditionSpan[] {
  const firstDraw = [...lifted].sort((a, b) => a.start - b.start).find((operand) => !tests.answersAlike(operand.text));
  const before = firstDraw?.kind === "call" ? argumentsBefore(call, firstDraw.start) : null;
  if (!before) return [];
  const conditions = before.map(({ text, start }) => {
    const span = conditionIn(text, tests);
    return span && { start: start + span.start, end: start + span.end };
  });
  const permitted = before.every(({ text }, at) => conditions[at] !== null || tests.answersAlike(text));
  return permitted ? conditions.filter((span): span is ConditionSpan => span !== null) : [];
}

/** `call` with each condition in `spans` written as the logical `decided` holds for it. */
export const withConditionsDecided = (call: string, spans: readonly ConditionSpan[], decided: readonly boolean[]): string =>
  spans.reduceRight((text, { start, end }, at) => `${text.slice(0, start)}${decided[at] === true ? "TRUE" : "FALSE"}${text.slice(end)}`, call);
