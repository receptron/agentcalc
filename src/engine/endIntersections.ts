/**
 * The intersections a range end makes once choiceRanges.ts has replaced its choosing, catcher or LET call by the cell
 * it passes (`A1:B2 IF(TRUE,A2):A5` read as `A1:B2 A2:A5`): the load pass wrote only intersections of written
 * references, so these are written here, as Excel reads them. Permitted only for a cell formula, as written in the
 * sheet (before whole columns and rows are bounded to the data), written only of letters, digits, `$`, brackets,
 * commas, `:`, spaces and comparisons; calling only choosing, logical and plain reader functions, each name touching
 * its bracket and a CHOOSE indexed by a written number; naming only A1-style cells, logicals and LET names where their
 * LET makes them visible; with no whole row or column and no grouping bracket beside `:`. So the write adds no draw,
 * callback or second read; a cell's text coerced to a date reads the year as it does written in place. The write is
 * kept only where it leaves no intersection unwritten, so a chain holding an operand that is no written reference
 * reads as before.
 * Pure: whether a name is a function's is injected.
 */

import { isGridCellWord } from "./excelGrid";
import { isLogicalName, isValidName } from "./boundNames";
import { closingBracket } from "./referenceCalls";
import { groupsBesideRange } from "./groupedRangeEnds";
import { withIntersectionsWritten } from "./referenceIntersections";
import { choosesByNumbers, PERMITTED_AROUND } from "./writtenLetEnd";

const PERMITTED_CHARACTERS = /^[A-Za-z0-9$(),: =<>]*$/;
const FORMULA_MARK = /^=/;
// A whole row (`1:3`) or column (`A:B`, `RC:RC`), whatever its letters may name.
const WHOLE_LINES = /(?<![\w$])(?:\$?\d+\s*:\s*\$?\d+|\$?[A-Za-z]+\s*:\s*\$?[A-Za-z]+)(?![\w$])/;
const WORD = /[A-Za-z0-9$]+/g;
const NUMBER = /^\d+$/;
const OPENS_CALL = /^\(/;
const OPENS_SPACED = /^\s+\(/;
const LET_OPENING = /(?<![\w.$])LET\(/gi;
// A space left between two operands once the write is done: an intersection the writer could not write.
const UNWRITTEN_INTERSECTION = /[\w$)!?]\s+[\w$(#]/;
const ARGUMENTS_PER_BINDING = 2;

type IsFunctionName = (name: string) => boolean;

/** A name one LET binds: the name, where it is written, and from where it may be read (after its value). */
interface Binding {
  name: string;
  at: number;
  visibleFrom: number;
}

/** Where each top-level argument of the call whose bracket opens at `open` and closes at `close` starts. */
function argumentStarts(body: string, open: number, close: number): number[] {
  const starts = [open + 1];
  const depth = { value: 0 };
  [...body.slice(open + 1, close)].forEach((char, offset) => {
    depth.value += char === "(" ? 1 : char === ")" ? -1 : 0;
    if (char === "," && depth.value === 0) starts.push(open + offset + 2);
  });
  return starts;
}

/** The names the LET whose bracket opens at `open` binds, and where it closes. */
function letBindings(body: string, open: number): { bindings: Binding[]; close: number } {
  const close = closingBracket(body, open);
  const starts = argumentStarts(body, open, close);
  const count = Math.floor((starts.length - 1) / ARGUMENTS_PER_BINDING);
  const bindings = Array.from({ length: count }, (_, pair): Binding => {
    const [nameStart = 0, valueStart = 0, visibleFrom = close] = starts.slice(pair * ARGUMENTS_PER_BINDING, pair * ARGUMENTS_PER_BINDING + 3);
    const written = body.slice(nameStart, valueStart - 1);
    return { name: written.trim().toUpperCase(), at: nameStart + written.length - written.trimStart().length, visibleFrom };
  });
  return { bindings, close };
}

type ReadsBound = (name: string, at: number) => boolean;

/** Whether the name at `at` of `body` is one a LET binds there: where it is bound, or read after its value inside the LET;
 *  null where a LET binds a name LET itself refuses (a cell, a logical, a number). */
function boundNameReader(body: string): ReadsBound | null {
  const scopes = [...body.matchAll(LET_OPENING)].map((match) => letBindings(body, match.index + match[0].length - 1));
  if (!scopes.every(({ bindings }) => bindings.every(({ name }) => isValidName(name)))) return null;
  return (name, at) =>
    scopes.some(({ bindings, close }) =>
      bindings.some((binding) => binding.name === name && (binding.at === at || (binding.visibleFrom <= at && at <= close))),
    );
}

/** Whether the word (a run of letters, digits and `$`) written at `at` of `body` is permitted: a permitted call touching
 *  its bracket, a written number, an A1-style cell, a logical, or a name a LET binds there that is no function's; before
 *  a spaced bracket only a cell no function is named as; anything else (`1foo`, `$IF(`, `TRUE ()`, `LOG10 (`) refuses. */
function isPermittedWord(body: string, word: string, at: number, readsBound: ReadsBound, isFunctionName: IsFunctionName): boolean {
  const name = word.toUpperCase();
  const after = body.slice(at + word.length);
  if (OPENS_CALL.test(after)) return PERMITTED_AROUND.has(name);
  const isCell = isGridCellWord(word) && !isFunctionName(name);
  if (OPENS_SPACED.test(after)) return isCell;
  if (NUMBER.test(word) || isCell || isLogicalName(name)) return true;
  return !isFunctionName(name) && readsBound(name, at);
}

/** Whether the cell formula `written`, as written in the sheet, permits writing the intersections its range ends make,
 *  as the header says. */
export function mayWriteEndIntersections(written: string, isFunctionName: IsFunctionName): boolean {
  const body = written.replace(FORMULA_MARK, "");
  if (!PERMITTED_CHARACTERS.test(body) || WHOLE_LINES.test(body) || groupsBesideRange(body).length > 0 || !choosesByNumbers(body)) return false;
  const readsBound = boundNameReader(body);
  if (readsBound === null) return false;
  return [...body.matchAll(WORD)].every((match) => isPermittedWord(body, match[0], match.index, readsBound, isFunctionName));
}

/** `resolved` with the intersections of written references in it written as their overlaps on `formulaSheet`, where
 *  the cell's written formula permits it (`mayWriteEndIntersections`) and the write leaves no intersection unwritten;
 *  else as it is. */
export function withEndIntersectionsWritten(
  resolved: string,
  written: string | undefined,
  formulaSheet: string | undefined,
  isFunctionName: IsFunctionName,
): string {
  if (written === undefined || formulaSheet === undefined || !mayWriteEndIntersections(written, isFunctionName)) return resolved;
  const intersected = withIntersectionsWritten(resolved, formulaSheet, undefined, isFunctionName);
  return UNWRITTEN_INTERSECTION.test(intersected) ? resolved : intersected;
}
