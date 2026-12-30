/**
 * The intersections a range end makes once choiceRanges.ts has replaced its choosing, catcher or LET call by the cell
 * it passes (`A1:B2 IF(TRUE,A2):A5` read as `A1:B2 A2:A5`): the load pass wrote only intersections of written
 * references, so these are written here, as Excel reads them. Permitted only where the cell's own formula calls only
 * choosing, logical and plain reader functions (so nothing draws, reads the clock or calls back), and names only cells,
 * logicals and the names its LETs bind, with no text, sheet or array; anything else reads as before.
 * Pure: whether a name is a function's is injected.
 */

import { isCellReferenceName, isLogicalName } from "./boundNames";
import { withIntersectionsWritten } from "./referenceIntersections";
import { namesBoundIn, PERMITTED_AROUND, WRITTEN_NAME } from "./writtenLetEnd";

// A sheet, text or an array, and any character outside ASCII.
const REFUSED_CHARACTERS = /[!"{]|[^\x20-\x7e]/;
const FORMULA_MARK = /^=/;
const ANCHOR = /\$/g;
const OPENS_CALL = /^\(/;
// The evaluator reads a function's name before a spaced bracket as a call (`SUM (A1)`); any other name there is an operand.
const OPENS_SPACED = /^\s+\(/;

type IsFunctionName = (name: string) => boolean;

/** Whether the name `written` standing before `after` is permitted: a permitted call, or a cell, a logical or a name a
 *  LET binds that is no function's. */
function isPermittedName(written: string, after: string, bound: ReadonlySet<string>, isFunctionName: IsFunctionName): boolean {
  const name = written.replace(ANCHOR, "").toUpperCase();
  if (OPENS_CALL.test(after) || (OPENS_SPACED.test(after) && isFunctionName(name))) return PERMITTED_AROUND.has(name);
  return isCellReferenceName(name) || isLogicalName(name) || (bound.has(name) && !isFunctionName(name));
}

/** Whether the cell formula `cellFormula` permits writing the intersections its range ends make, as the header says. */
export function mayWriteEndIntersections(cellFormula: string, isFunctionName: IsFunctionName): boolean {
  const body = cellFormula.replace(FORMULA_MARK, "");
  if (REFUSED_CHARACTERS.test(body)) return false;
  const bound = namesBoundIn(body);
  return [...body.matchAll(WRITTEN_NAME)].every((match) => isPermittedName(match[0], body.slice(match.index + match[0].length), bound, isFunctionName));
}

/** `resolved` with the intersections of written references in it written as their overlaps on `formulaSheet`, where
 *  `cellFormula` permits it (`mayWriteEndIntersections`); else `resolved` as it is. */
export function withEndIntersectionsWritten(
  resolved: string,
  cellFormula: string | undefined,
  formulaSheet: string | undefined,
  isFunctionName: IsFunctionName,
): string {
  if (cellFormula === undefined || formulaSheet === undefined || !mayWriteEndIntersections(cellFormula, isFunctionName)) return resolved;
  return withIntersectionsWritten(resolved, formulaSheet, undefined, isFunctionName);
}
