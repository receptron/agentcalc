/**
 * Excel's range operator `:` takes a reference on each side; a value there (`A1:5`, `A1:"x"`, a call
 * that answers a number) makes the range #VALUE!. Joined as text instead, `1:5` read as a time.
 */

import { findCellRefs, type CellRefSpan } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { isSoleReference } from "./spillCandidate";

type OperandKind = "reference" | "value" | "other";

const NOT_NAME_BEFORE = String.raw`(?:^|[^\p{L}\p{N}_.$!\\])`;
const LOGICAL_WORD = String.raw`(?:true|false)(?![\p{L}\p{N}_.(])`;
const VALUE_AFTER = new RegExp(String.raw`^(?:[\d."+-]|${LOGICAL_WORD})`, "iu");
const VALUE_BEFORE = new RegExp(String.raw`(?:${NOT_NAME_BEFORE}(?:\d+\.?\d*|\.\d+|true|false)|")$`, "iu");
// A bracketed value: numbers, text and logical values joined by operators, no name or reference.
const BRACKETED_VALUE = /^(?:[\s\d.+\-*/^%&=<>()"_]|true|false|e(?=[+-]?\d))*$/i;
// `1:3` is a whole-row range, not two numbers.
const ROW_BEFORE = new RegExp(String.raw`${NOT_NAME_BEFORE}\$?\d+$`, "u");
const ROW_AFTER = /^\$?\d+(?![\d.])/;
const OPERAND_TOKEN_END = /[\p{L}\p{N}_.$!]+$/u;

/** Whether the text beside `start` (before it) or `end` (after it), past spaces, is the range operator. */
export const besideRangeOperator = (text: string, start: number, end: number): boolean =>
  text.slice(0, start).trimEnd().endsWith(":") || text.slice(end).trimStart().startsWith(":");

/** Index of the bracket pairing with the one at `from` of literal-blanked text, scanning by `step`, or -1. */
function pairedBracket(masked: string, from: number, step: 1 | -1): number {
  const [opening, closing] = step === 1 ? ["(", ")"] : [")", "("];
  const depth = { value: 0 };
  const steps = step === 1 ? masked.length - from : from + 1;
  const found = Array.from({ length: steps }, (_, offset) => from + offset * step).find((index) => {
    if (masked[index] === opening) depth.value++;
    if (masked[index] === closing) depth.value--;
    return depth.value === 0;
  });
  return found ?? -1;
}

/** What the bracketed operand from `open` to `close` of `expr` is. */
function bracketKind(expr: string, masked: string, open: number, close: number): OperandKind {
  if (open === -1 || close === -1) return "other";
  const inside = expr.slice(open + 1, close);
  if (isSoleReference(inside)) return "reference";
  return BRACKETED_VALUE.test(masked.slice(open + 1, close)) ? "value" : "other";
}

/** The reference among `spans` that ends where `before` does. */
const spanEndingAt = (before: string, spans: CellRefSpan[]): CellRefSpan | undefined => spans.find(({ ref, start }) => start + ref.length === before.length);

/** What stands before the `:` at `colon`, past spaces. */
function kindBefore(expr: string, masked: string, colon: number, spans: CellRefSpan[]): OperandKind {
  const before = masked.slice(0, colon).trimEnd();
  if (spanEndingAt(before, spans) !== undefined) return "reference";
  if (before.endsWith(")")) return bracketKind(expr, masked, pairedBracket(masked, before.length - 1, -1), before.length - 1);
  return VALUE_BEFORE.test(before) ? "value" : "other";
}

/** What stands after the `:` at `colon`, past spaces. */
function kindAfter(expr: string, masked: string, colon: number, spans: CellRefSpan[]): OperandKind {
  const after = masked.slice(colon + 1);
  const at = colon + 1 + after.length - after.trimStart().length;
  if (spans.some(({ start }) => start === at)) return "reference";
  if (masked[at] === "(") return bracketKind(expr, masked, at, pairedBracket(masked, at, 1));
  return VALUE_AFTER.test(after.trimStart()) ? "value" : "other";
}

const insideSpan = (at: number, spans: CellRefSpan[]): boolean => spans.some(({ ref, start }) => at >= start && at < start + ref.length);

const isRowRange = (masked: string, colon: number): boolean => ROW_BEFORE.test(masked.slice(0, colon)) && ROW_AFTER.test(masked.slice(colon + 1));

/** Whether the `:` at `colon` joins a value to a reference or to another value. */
function joinsValue(expr: string, masked: string, colon: number, spans: CellRefSpan[]): boolean {
  const sides = new Set([kindBefore(expr, masked, colon, spans), kindAfter(expr, masked, colon, spans)]);
  return sides.has("value") && !sides.has("other") && !isRowRange(masked, colon);
}

/** Where the operand before the `:` at `colon` of `expr` starts: the range's own start, from which
 *  Excel has read every operand to its left. */
export function rangeStart(expr: string, colon: number, spans: CellRefSpan[]): number {
  const masked = blankedLiterals(expr);
  const before = masked.slice(0, colon).trimEnd();
  const span = spanEndingAt(before, spans);
  if (span !== undefined) return span.start;
  if (before.endsWith(")")) return pairedBracket(masked, before.length - 1, -1);
  if (before.endsWith('"')) return masked.lastIndexOf('"', before.length - 2);
  return before.length - (OPERAND_TOKEN_END.exec(before)?.[0].length ?? 0);
}

/** The `:` standing right before `start` of `expr`, past spaces, or -1. */
function colonBefore(expr: string, start: number): number {
  const before = expr.slice(0, start).trimEnd();
  return before.endsWith(":") ? before.length - 1 : -1;
}

/** Where a value standing before the range operator right in front of `start` of `expr` starts, or -1.
 *  Excel reads that operand, and fails the range, before it evaluates what follows. */
export function valueBeforeRangeOperator(expr: string, start: number): number {
  const colon = colonBefore(expr, start);
  if (colon === -1) return -1;
  const spans = findCellRefs(expr);
  return kindBefore(expr, blankedLiterals(expr), colon, spans) === "value" ? rangeStart(expr, colon, spans) : -1;
}

/** The index of the first range operator in `expr` with a value on one side and a reference or value on
 *  the other, or -1. `spans` are the references `findCellRefs` found in `expr`; a name on either side is
 *  left for the reading that answers #NAME? for it. */
export function valueBesideRangeOperator(expr: string, spans: CellRefSpan[]): number {
  const masked = blankedLiterals(expr);
  const colon = Array.from(masked.matchAll(/:/g), ({ index }) => index).find((at) => !insideSpan(at, spans) && joinsValue(expr, masked, at, spans));
  return colon ?? -1;
}
