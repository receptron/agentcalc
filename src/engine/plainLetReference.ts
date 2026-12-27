/**
 * The reference a LET passes beside a range operator, read from its text alone. Permitted: every bound value is
 * a plain reference or a name bound before it, and the calculation is a bound name or a plain reference naming
 * no bound name (`LET(x,B2,y,x,y)` is B2). Any other LET is declined: one binding a value or calling anything,
 * one nesting a LET, and one outside LET's registered argument count. Pure: the argument count check is injected.
 */

import { callParts } from "./unionCalls";
import { closingBracket } from "./referenceCalls";
import { blankedLiterals } from "./percentOperator";
import { isValidName } from "./boundNames";
import { isSoleReference } from "./spillCandidate";
import { isOnExcelGrid } from "./excelGrid";

/** Each bound name, upper-cased, and the plain reference it stands for. */
type Scope = ReadonlyMap<string, string>;

/** Bound names, upper-cased, as a range end is checked against them. */
type BoundNames = Pick<Scope, "has">;

/** Whether LET takes `count` arguments, as its registration says. */
export type TakesLetArguments = (count: number) => boolean;

const SHEET_MARK = "!";
const RANGE_MARK = ":";

/** Whether each end of the reference `text` lies on the grid: a function's name shaped like a cell (`ATAN2`) does not. */
const endsOnGrid = (text: string): boolean =>
  text
    .slice(text.lastIndexOf(SHEET_MARK) + 1)
    .split(RANGE_MARK)
    .every((end) => isOnExcelGrid(end.trim()));

/** Whether `text` is a cell or range written plainly, perhaps on a sheet: no call, operator or bracket. */
export const isPlainReference = (text: string): boolean => isSoleReference(text) && endsOnGrid(text.trim());
const RANGE_END = /^\$?([A-Z]+)\$?(\d*)$/i;
const BOUNDED_COLUMN_START = "1";
const ARGUMENTS_PER_BINDING = 2;

/** Whether an end of the range `text` reads a bound name: written as the name (`x:x`), or as a column bounded
 *  from one (`X1:X13`, which the whole-column bounding writes for `x:x` before this rule reads it). */
function endNamesBound(text: string, scope: BoundNames): boolean {
  const ends = text.slice(text.lastIndexOf(SHEET_MARK) + 1).split(RANGE_MARK);
  if (ends.length < 2) return false;
  const parts = ends.map((end) => RANGE_END.exec(end.trim()));
  const fromFirstRow = parts[0]?.[2] === BOUNDED_COLUMN_START;
  return parts.some((part) => part !== null && (part[2] === "" || fromFirstRow) && scope.has((part[1] ?? "").toUpperCase()));
}

/** The plain reference `written` stands for in `scope`: a bound name's, or itself when it is a plain reference
 *  no end of which is a bound name; null for anything else. */
function referenceIn(written: string, scope: Scope): string | null {
  const text = written.trim();
  const named = scope.get(text.toUpperCase());
  if (named !== undefined) return named;
  return isPlainReference(text) && !endNamesBound(text, scope) ? text : null;
}

/** LET's name/value pairs bound in order, each seeing those before it; null for an invalid name or a value that is
 *  no plain reference. */
function letScope(pairs: string[]): Scope | null {
  const scope = new Map<string, string>();
  const bindings = Array.from({ length: pairs.length / ARGUMENTS_PER_BINDING }, (_, at) => pairs.slice(ARGUMENTS_PER_BINDING * at));
  const bindsAll = bindings.every(([name = "", value = ""]) => {
    const reference = referenceIn(value, scope);
    if (!isValidName(name.trim()) || reference === null) return false;
    scope.set(name.trim().toUpperCase(), reference);
    return true;
  });
  return bindsAll ? scope : null;
}

/** The plain reference the LET call `text` passes through, or null for any other text and any LET declined. */
export function plainLetReference(text: string, takes: TakesLetArguments): string | null {
  const call = callParts(text);
  if (call?.name !== "LET" || call.args.length % ARGUMENTS_PER_BINDING === 0 || !takes(call.args.length)) return null;
  const scope = letScope(call.args.slice(0, -1));
  return scope === null ? null : referenceIn(call.args.at(-1) ?? "", scope);
}

const LET_CALL = /(?<![\w.$])LET\s*\(/gi;

/** Every name a LET call in `text` binds, upper-cased, nested ones included. */
function namesBoundIn(text: string): Set<string> {
  const blanked = blankedLiterals(text);
  const names = [...blanked.matchAll(LET_CALL)].flatMap((match) => {
    const start = match.index;
    const call = callParts(text.slice(start, closingBracket(blanked, start + match[0].length - 1) + 1));
    return (call?.args.slice(0, -1) ?? []).filter((_, at) => at % ARGUMENTS_PER_BINDING === 0).map((name) => name.trim().toUpperCase());
  });
  return new Set(names);
}

/** Whether an end of the range `reference` reads a name a LET in `text` binds (`LET(x,B2,x:x)` read as X1:X13). */
export const readsBoundNameAsColumn = (text: string, reference: string): boolean => endNamesBound(reference, namesBoundIn(text));
