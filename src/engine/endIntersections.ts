/**
 * The intersections a range end makes once choiceRanges.ts has replaced its choosing, catcher or LET call by the cell
 * it passes (`A1:B2 IF(TRUE,A2):A5` read as `A1:B2 A2:A5`): the load pass wrote only intersections of written
 * references, so these are written here, as Excel reads them. Permitted only for a cell formula, as written in the
 * sheet (before whole columns and rows are bounded to the data), written only of letters, digits, `$`, brackets,
 * commas, `:`, spaces and comparisons; calling only choosing, logical and plain reader functions, a CHOOSE indexed by
 * a written number; naming only cells, logicals and the names its LETs bind; with no whole row or column and no
 * grouping bracket beside `:`; and only where the load pass wrote no error into it. So nothing draws, reads the clock
 * (no arithmetic coerces a cell's text to a date) or calls back, and every space left between references is one a
 * call's replacement made. Anything else reads as before.
 * Pure: whether a name is a function's is injected.
 */

import { isCellReferenceName, isLogicalName } from "./boundNames";
import { withIntersectionsWritten } from "./referenceIntersections";
import { choosesByNumbers, namesBoundIn, PERMITTED_AROUND, WRITTEN_NAME } from "./writtenLetEnd";

const PERMITTED_CHARACTERS = /^[A-Za-z0-9$(),: =<>]*$/;
const FORMULA_MARK = /^=/;
// A whole row (`1:3`); a whole column's letters are refused as names no cell has.
const WHOLE_ROWS = /(?<![\w$])\$?\d+\s*:\s*\$?\d+/;
const OPENS_AFTER_RANGE = /:\s*\($/;
const RANGE_AFTER = /^\s*:/;
const NAME_BEFORE = /[\w$]$/;
const ANCHOR = /\$/g;
const OPENS_CALL = /^\(/;
// The evaluator reads a function's name before a spaced bracket as a call (`SUM (A1)`); any other name there is an operand.
const OPENS_SPACED = /^\s+\(/;
const WRITTEN_ERROR = "#";

type IsFunctionName = (name: string) => boolean;

/** What `withEndIntersectionsWritten` reads of the cell: its formula as written in the sheet, and as the evaluator was
 *  handed it. */
export interface CellFormulas {
  written: string;
  evaluated: string;
}

/** Whether a bracket that only groups (no name right before its `(`) stands beside `:` in `body`: the writer does not
 *  reduce a grouped range end (`(A2:A5 A1:B3):A4`) before the intersection around it. */
function groupsBesideRange(body: string): boolean {
  const opened: number[] = [];
  return [...body].some((char, at) => {
    if (char === "(") opened.push(at);
    if (char !== ")") return false;
    const open = opened.pop() ?? 0;
    const groups = !NAME_BEFORE.test(body.slice(0, open));
    return groups && (OPENS_AFTER_RANGE.test(body.slice(0, open + 1)) || RANGE_AFTER.test(body.slice(at + 1)));
  });
}

/** Whether the name `written` standing before `after` is permitted: a permitted call, or a cell, a logical or a name a
 *  LET binds that is no function's. */
function isPermittedName(written: string, after: string, bound: ReadonlySet<string>, isFunctionName: IsFunctionName): boolean {
  const name = written.replace(ANCHOR, "").toUpperCase();
  if (OPENS_CALL.test(after) || (OPENS_SPACED.test(after) && isFunctionName(name))) return PERMITTED_AROUND.has(name);
  return isCellReferenceName(name) || isLogicalName(name) || (bound.has(name) && !isFunctionName(name));
}

/** Whether the cell formula `written`, as written in the sheet, permits writing the intersections its range ends make,
 *  as the header says. */
export function mayWriteEndIntersections(written: string, isFunctionName: IsFunctionName): boolean {
  const body = written.replace(FORMULA_MARK, "");
  if (!PERMITTED_CHARACTERS.test(body) || WHOLE_ROWS.test(body) || groupsBesideRange(body) || !choosesByNumbers(body)) return false;
  const bound = namesBoundIn(body);
  return [...body.matchAll(WRITTEN_NAME)].every((match) => isPermittedName(match[0], body.slice(match.index + match[0].length), bound, isFunctionName));
}

/** `resolved` with the intersections of written references in it written as their overlaps on `formulaSheet`, where
 *  the cell's formulas permit it (`mayWriteEndIntersections`, and no error the load pass wrote); else as it is. */
export function withEndIntersectionsWritten(
  resolved: string,
  cell: CellFormulas | undefined,
  formulaSheet: string | undefined,
  isFunctionName: IsFunctionName,
): string {
  if (cell === undefined || formulaSheet === undefined || cell.evaluated.includes(WRITTEN_ERROR)) return resolved;
  if (!mayWriteEndIntersections(cell.written, isFunctionName)) return resolved;
  return withIntersectionsWritten(resolved, formulaSheet, undefined, isFunctionName);
}
