/**
 * IFERROR catches the #REF! of a reference to a sheet the workbook lacks written in its first argument, where that
 * argument answers no table (blankChoice.ts reads such a cell as filled there): such a sheet fails nothing outside it.
 * Pure: whether a text answers a table is injected.
 */
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";

const IFERROR_CALL = /(?<![\w.$!'])IFERROR\s*\(/gi;
const OPENING = new Set(["(", "{"]);
const CLOSING = new Set([")", "}"]);

interface Span {
  start: number;
  end: number;
}

/** `text` with the first argument of each IFERROR call that answers no table written as spaces, its length kept. */
export function withCaughtFirstArgumentsBlanked(text: string, answersTable: (text: string) => boolean): string {
  const blanked = blankedLiterals(text);
  const spans = [...blanked.matchAll(IFERROR_CALL)].flatMap((match) => caughtSpan(text, blanked, match.index + match[0].length - 1, answersTable));
  return spans.reduce((written, { start, end }) => written.slice(0, start) + " ".repeat(end - start) + written.slice(end), text);
}

/** The first argument of the IFERROR call whose bracket opens at `open`, when it answers no table; none otherwise. */
function caughtSpan(text: string, blanked: string, open: number, answersTable: (text: string) => boolean): Span[] {
  const close = closingBracket(blanked, open);
  if (close === -1) return [];
  const span = { start: open + 1, end: firstArgumentEnd(blanked, open + 1, close) };
  const first = text.slice(span.start, span.end);
  return first.trim() === "" || answersTable(first.trim()) ? [] : [span];
}

/** Where the first argument starting at `start` ends: the first comma outside brackets and braces, else `close`. */
function firstArgumentEnd(blanked: string, start: number, close: number): number {
  const depth = { value: 0 };
  const at = [...blanked.slice(start, close)].findIndex((char) => {
    if (OPENING.has(char)) depth.value += 1;
    if (CLOSING.has(char)) depth.value -= 1;
    return depth.value === 0 && char === ",";
  });
  return at === -1 ? close : start + at;
}
