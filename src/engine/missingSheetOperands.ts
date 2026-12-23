/**
 * A reference to a sheet the workbook lacks, written as an operand of the expression: outside every call's brackets,
 * so an operator always reads it. Its #REF! is the expression's error whichever side it stands, as an argument a call
 * always reads is (missingSheetPrecedence.ts); a reference inside a call is that call's to answer.
 */

import { findCellRefs, type CellRefSpan } from "./expressionText";
import { followsNameCharacter } from "./nameCharacters";
import { unquotedIndices } from "./outerParens";
import { namesMissingSheet } from "./rangeArguments";

interface CallSpan {
  open: number;
  close: number;
}

interface BracketScan {
  opens: { at: number; call: boolean }[];
  calls: CallSpan[];
}

/** The scan after the character at `index` of `expr`: a `(` after a name opens a call, any other a group. */
function scanned(expr: string, scan: BracketScan, index: number): BracketScan {
  const char = expr[index];
  if (char === "(") return { ...scan, opens: [...scan.opens, { at: index, call: followsNameCharacter(expr, index) }] };
  if (char !== ")") return scan;
  const open = scan.opens.at(-1);
  const opens = scan.opens.slice(0, -1);
  return open?.call ? { opens, calls: [...scan.calls, { open: open.at, close: index }] } : { ...scan, opens };
}

/** The bracketed spans of `expr` that are a call's arguments; a call left open runs to the end. */
function callSpans(expr: string): CallSpan[] {
  const start: BracketScan = { opens: [], calls: [] };
  const end = [...unquotedIndices(expr)].reduce((scan, index) => scanned(expr, scan, index), start);
  const unclosed = end.opens.filter((open) => open.call).map((open) => ({ open: open.at, close: expr.length }));
  return [...end.calls, ...unclosed];
}

const isInside = (ref: CellRefSpan, calls: readonly CallSpan[]): boolean => calls.some((call) => call.open < ref.start && ref.start < call.close);

/** The first reference written as an operand of `expr` that names a sheet not among `sheetNames`, if any. Pure. */
export function missingSheetOperand(expr: string, sheetNames: readonly string[] | undefined): string | undefined {
  if (sheetNames === undefined) return undefined;
  const calls = callSpans(expr);
  return findCellRefs(expr).find((ref) => !isInside(ref, calls) && namesMissingSheet(ref.ref, sheetNames))?.ref;
}
