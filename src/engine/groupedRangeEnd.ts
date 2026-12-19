/**
 * Whether the other end of the range a call stands at is written in brackets (`(A1):IFERROR(B2,1)`,
 * `IFNA(B2,1):(A1)`). Such a chain keeps its brackets where it names a sheet, and a reference written in for the call
 * would leave them round that end, so an IFERROR, IFNA or LET is not rewritten there. Brackets round the call
 * itself (`A1:(IFERROR(B2,1))`) and a call at the other end (`OFFSET(A1,0,0):IFERROR(B2,1)`) do not count.
 * Pure: reads text whose literals are blanked.
 */

const NAME_CHARACTER = /[\w.$]/;
const RANGE_OPERATOR = ":";

/** The index of the `(` the `)` ending `text` closes, or -1. */
function openingBracket(text: string): number {
  const depth = { value: 0 };
  return text.split("").findLastIndex((char) => {
    if (char === ")") depth.value += 1;
    if (char === "(") depth.value -= 1;
    return depth.value === 0;
  });
}

/** Whether `before`, the text ahead of a call, ends with a bracketed range end and `:`. */
function groupedBefore(before: string): boolean {
  const besideCall = before.replace(/[\s(]*$/, "");
  if (!besideCall.endsWith(RANGE_OPERATOR)) return false;
  const end = besideCall.slice(0, -RANGE_OPERATOR.length).trimEnd();
  const open = end.endsWith(")") ? openingBracket(end) : -1;
  return open >= 0 && !NAME_CHARACTER.test(end[open - 1] ?? "");
}

/** Whether `after`, the text following a call, starts with `:` and a bracketed range end. */
function groupedAfter(after: string): boolean {
  const besideCall = after.replace(/^[\s)]*/, "");
  return besideCall.startsWith(RANGE_OPERATOR) && besideCall.slice(RANGE_OPERATOR.length).trimStart().startsWith("(");
}

/** Whether the call from `start` to before `end` of the literal-blanked `blanked` stands at a range whose other end
 *  is bracketed. */
export const besideGroupedRangeEnd = (blanked: string, start: number, end: number): boolean =>
  groupedBefore(blanked.slice(0, start)) || groupedAfter(blanked.slice(end));
