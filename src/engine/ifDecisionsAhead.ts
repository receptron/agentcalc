/**
 * Excel calculates a call's arguments in written order, as LET binds them, but the lift probe calculates a later call
 * operand that may answer anew ahead of the call. An IF argument written before it is decided first, at its place: its
 * condition is calculated and written in as the logical it answered. Permitted only: one IF written whole with two or
 * three arguments that answers no reference, its condition one comparison of RAND() and finite number literals, its
 * other arguments answering alike, and array constants where the call reads that place as a range; every other argument
 * before that operand answering alike, the rest of the operand's own argument answering alike, and no lifted operand
 * before it that may answer anew. Anything else, another choice included, is calculated as before. Pure.
 */
import { argumentStarts, wholeCallIn } from "./argumentStarts";
import { parseFunctionArgs } from "./expressionText";
import type { ArrayOperand } from "./arrayExpression";

/** What deciding asks of the call: whether a text answers alike when calculated again, whether it can answer no
 *  reference, and the places the call reads as a range. */
export interface DecisionTests {
  answersAlike: (text: string) => boolean;
  answersNoReference: (text: string) => boolean;
  rangePlaces: readonly number[];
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
const OTHERS_ALLOWED = { fewest: 1, most: 2 };

/** Whether `condition` is one comparison of RAND() and finite number literals, with a draw on at least one side. */
function isDrawnComparison(condition: string): boolean {
  const sides = COMPARISON.exec(condition)?.slice(1) ?? [];
  return sides.some((side) => DRAW.test(side)) && sides.every((side) => DRAW.test(side) || Number.isFinite(Number(side)));
}

/** Whether the IF's arguments after its condition, `others`, are permitted: one or two, each answering alike, and at a
 *  range place both written and array constants, so the call reads the IF it decides as it would read the table. */
function othersPermitted(others: readonly string[], tests: DecisionTests, atRangePlace: boolean): boolean {
  if (others.length < OTHERS_ALLOWED.fewest || others.length > OTHERS_ALLOWED.most || !others.every(tests.answersAlike)) return false;
  return !atRangePlace || (others.length === OTHERS_ALLOWED.most && others.every((other) => ARRAY_CONSTANT.test(other.trim())));
}

/** Where the condition of `arg` is written in it, when `arg` is an IF decided ahead; null otherwise. */
function conditionIn(arg: string, tests: DecisionTests, atRangePlace: boolean): ConditionSpan | null {
  const whole = wholeCallIn(arg.trim());
  const open = whole?.call.indexOf("(") ?? -1;
  if (whole === null || !IF_NAME.test(whole.call.slice(0, open))) return null;
  const [condition, ...others] = parseFunctionArgs(whole.call.slice(open + 1, -1));
  const conditionStart = argumentStarts(whole.call)?.[0];
  if (condition === undefined || conditionStart === undefined || !isDrawnComparison(condition)) return null;
  if (!othersPermitted(others, tests, atRangePlace) || !tests.answersNoReference(arg)) return null;
  const start = arg.length - arg.trimStart().length + whole.offset + conditionStart;
  return { start, end: start + condition.length };
}

interface PlacedArgument {
  text: string;
  start: number;
  place: number;
}

/** The arguments of `call`, each with where it starts and its place; null when `call` is not one call. */
function placedArguments(call: string): PlacedArgument[] | null {
  const starts = argumentStarts(call);
  if (starts === null) return null;
  return parseFunctionArgs(call.slice(call.indexOf("(") + 1, -1)).map((text, place) => ({ text, start: starts[place] ?? call.length, place }));
}

/** Whether the argument holding `operand` answers alike once `operand` is taken out of it: nothing else in it draws. */
function restAnswersAlike(args: readonly PlacedArgument[], operand: ArrayOperand, tests: DecisionTests): boolean {
  const holder = args.find(({ text, start }) => start <= operand.start && operand.end <= start + text.length);
  if (holder === undefined) return false;
  const [from, to] = [operand.start - holder.start, operand.end - holder.start];
  return tests.answersAlike(`${holder.text.slice(0, from)}0${holder.text.slice(to)}`);
}

/** The IF conditions of `call` decided ahead of its lift over `lifted`, in written order; none unless every argument
 *  written before the first lifted call operand that may answer anew is such an IF or answers alike, and nothing else in
 *  that operand's argument may answer anew. */
export function conditionsDecidedAhead(call: string, lifted: readonly ArrayOperand[], tests: DecisionTests): ConditionSpan[] {
  const firstDraw = [...lifted].sort((a, b) => a.start - b.start).find((operand) => !tests.answersAlike(operand.text));
  const args = firstDraw?.kind === "call" ? placedArguments(call) : null;
  if (!args || !firstDraw || !restAnswersAlike(args, firstDraw, tests)) return [];
  const before = args.filter(({ text, start }) => start + text.length <= firstDraw.start);
  const conditions = before.map(({ text, start, place }) => {
    const span = conditionIn(text, tests, tests.rangePlaces.includes(place));
    return span && { start: start + span.start, end: start + span.end };
  });
  const permitted = before.every(({ text }, at) => conditions[at] !== null || tests.answersAlike(text));
  return permitted ? conditions.filter((span): span is ConditionSpan => span !== null) : [];
}

/** `call` with each condition in `spans` written as the logical `decided` holds for it. */
export const withConditionsDecided = (call: string, spans: readonly ConditionSpan[], decided: readonly boolean[]): string =>
  spans.reduceRight((text, { start, end }, at) => `${text.slice(0, start)}${decided[at] === true ? "TRUE" : "FALSE"}${text.slice(end)}`, call);
