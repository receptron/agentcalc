/**
 * Whether a whole-column or whole-row reference (`B:B`, `1:1`) is the reference a call written directly beside a range
 * operator passes to it, as Excel passes the whole line (`LET(x,B:B,x):B3` is `B:B:B3`). Read from the formula as the
 * engine reads it, spaces beside `:` and brackets that change nothing already dropped, as Excel reads them alike.
 * Permitted: the reference is an argument of the call around it, a LET binding no name its grid form writes as a column (`xfd` beside `1:1`) whose plain
 * reference (plainLetReference.ts) is that reference, or an IFERROR or IFNA of two arguments whose first is a plain cell
 * and whose second is that reference; the call holds no bracket of its own, which such a call never does; the call's name
 * stands right against its bracket, as Excel calls a function only then; and the call stands right against a `:` on
 * either side. Anything else is no passed line. Pure: LET's argument
 * count check is injected.
 */

import { isPlainCell, plainLetReference, type TakesLetArguments } from "./plainLetReference";
import { closingBrackets } from "./referenceCalls";
import { callParts } from "./unionCalls";
import { codeUnits } from "./codeUnits";
import { EXCEL_COLUMNS } from "./excelGrid";
import { indexToColumn } from "./parser";

const RANGE_OPERATOR = ":";
const PASSING_CALL_BEFORE = /(?<![\w.$!])(LET|IFERROR|IFNA)$/i;
// The longest passing name, and the character before it the name must not run on from.
const NAME_WINDOW = "IFERROR".length + 1;
const NAMES_PASSING_CALL = /(?:LET|IFERROR|IFNA)\(/i;
const COLUMN_SPELLING = /^[A-Z]{1,3}$/;
const SHEET_MARK = "!";
const FIRST_COLUMN = "A";
const FALLBACK_ARGUMENTS = 2;
const ARGUMENTS_PER_BINDING = 2;

/** For text holding no literal, where each `(` closes and which `(` encloses each position (-1 at the top). */
export interface Brackets {
  closes: readonly number[];
  enclosing: readonly number[];
  /** Each `(` that encloses another, whose call holds more than plain arguments. */
  nesting: ReadonlySet<number>;
  /** What each call passes, by its opening bracket, read once however many references it holds. */
  passedBy: Map<number, string | null>;
}

/** `code`'s brackets, read in one pass; null where no passing call is named in it, so nothing there can pass. */
export function passingBrackets(code: string): Brackets | null {
  if (!NAMES_PASSING_CALL.test(code)) return null;
  const enclosing = enclosingOpens(code);
  const nesting = new Set(codeUnits(code).flatMap((char, at) => (char === "(" && (enclosing[at] ?? -1) !== -1 ? [enclosing[at] ?? -1] : [])));
  return { closes: closingBrackets(code), enclosing, nesting, passedBy: new Map() };
}

/** Which `(` encloses each position of `code`, -1 at the top. */
function enclosingOpens(code: string): number[] {
  const open: number[] = [];
  return codeUnits(code).map((char, at) => {
    const around = open.at(-1) ?? -1;
    if (char === "(") open.push(at);
    if (char === ")") open.pop();
    return around;
  });
}

/** The columns the whole reference `reference` names once written out to the grid (`B:C` as `B1:C1048576`, a row as
 *  `A1:XFD1`), upper-cased. */
function gridColumns(reference: string): string[] {
  const ends = reference
    .slice(reference.lastIndexOf(SHEET_MARK) + 1)
    .replaceAll("$", "")
    .toUpperCase()
    .split(":");
  return ends.every((end) => COLUMN_SPELLING.test(end)) ? ends : [FIRST_COLUMN, indexToColumn(EXCEL_COLUMNS - 1)];
}

/** Whether the LET call's `args` bind a name the grid form of `reference` writes as a column, which would read as it. */
function bindsGridColumn(args: readonly string[], reference: string): boolean {
  const columns = gridColumns(reference);
  return args.slice(0, -1).some((arg, at) => at % ARGUMENTS_PER_BINDING === 0 && columns.includes(arg.trim().toUpperCase()));
}

/** The reference, upper-cased, that the call `call` passes as an argument: a LET's plain reference, a catcher's
 *  fallback; null where it passes none. */
function passedReference(call: string, takesLetArguments: TakesLetArguments): string | null {
  const parts = callParts(call);
  if (parts === null) return null;
  if (parts.name === "LET") {
    const plain = plainLetReference(call, takesLetArguments)?.trim().toUpperCase() ?? null;
    return plain !== null && !bindsGridColumn(parts.args, plain) ? plain : null;
  }
  const [first = "", second = ""] = parts.args;
  return parts.args.length === FALLBACK_ARGUMENTS && isPlainCell(first) ? second.trim().toUpperCase() : null;
}

/** The reference the passing call opened at `open` passes to a range operator written right against it; null where
 *  no passing call opens there, it holds a bracket, it stands beside no range operator, or it passes none. */
function passedReferenceAt(code: string, open: number, brackets: Brackets, takesLetArguments: TakesLetArguments): string | null {
  if (brackets.nesting.has(open)) return null;
  const name = PASSING_CALL_BEFORE.exec(code.slice(Math.max(0, open - NAME_WINDOW), open));
  const close = brackets.closes[open] ?? -1;
  if (name === null || close === -1) return null;
  const callStart = open - (name[1] ?? "").length;
  const besideRange = code[callStart - 1] === RANGE_OPERATOR || code[close + 1] === RANGE_OPERATOR;
  return besideRange ? passedReference(code.slice(callStart, close + 1), takesLetArguments) : null;
}

/** Whether the whole reference at `start` to `end` of `code`, text holding no literal whose `brackets` are read, is
 *  passed by the call around it to a range operator written right against that call. */
export function passedBesideRange(code: string, start: number, end: number, brackets: Brackets, takesLetArguments: TakesLetArguments): boolean {
  const open = brackets.enclosing[start] ?? -1;
  if (open === -1) return false;
  if (!brackets.passedBy.has(open)) brackets.passedBy.set(open, passedReferenceAt(code, open, brackets, takesLetArguments));
  return brackets.passedBy.get(open) === code.slice(start, end).toUpperCase();
}
