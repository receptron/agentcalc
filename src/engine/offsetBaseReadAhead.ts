/**
 * Which computed OFFSET references (`OFFSET(IF(TRUE,A3),0,0)`) may be calculated ahead, beside a choosing call, to read
 * the OFFSET as the reference it answers (referenceCalls.ts). Permitted only where calculating the reference once more
 * cannot differ from OFFSET's own reading: it calls nothing but choosing, logical and reference functions over cells,
 * logicals, numbers and other non-function names (CHOOSE indexed by a written number), so it draws, reads the clock,
 * charts and calls back nothing; it holds no text, array or arithmetic, which may coerce a date against the clock's year;
 * and it names no sheet, so a missing sheet keeps its #REF!. Pure: whether a name is a function's is injected.
 */

const PERMITTED_CALLS = new Set(["IF", "IFS", "CHOOSE", "SWITCH", "IFERROR", "IFNA", "AND", "OR", "NOT", "LET", "INDEX", "OFFSET"]);
// A sheet, text, an array, arithmetic or joining, and any character outside printable ASCII.
const REFUSED_CHARACTERS = /[!"{+\-*/^%&]|[^\x20-\x7e]/;
// A name with its `$` anchors, so `A$2` is read whole as a cell.
const WRITTEN_NAME = /(?<![\w.$])\$?[A-Za-z_\\][\w.$]*/g;
const ANCHOR = /\$/g;
const OPENS_CALL = /^\s*\(/;
// CHOOSE's index coerces a cell's text to a number, a date against the clock's year: only a written number is permitted.
const CHOOSE_BY_NUMBER = /(?<![\w.$])CHOOSE\s*\(\s*\d+\s*,/gi;
const CHOOSE_CALL = /(?<![\w.$])CHOOSE\s*\(/gi;
const CELL_OR_LOGICAL = /^(?:[A-Z]{1,3}\d+|TRUE|FALSE)$/;

/** Whether every CHOOSE in `text` is indexed by a written number. */
const choosesByNumbers = (text: string): boolean => [...text.matchAll(CHOOSE_CALL)].length === [...text.matchAll(CHOOSE_BY_NUMBER)].length;

/** Whether the name written at `start` of `text` is permitted: a permitted call, a cell, a logical or no function's. */
function isPermittedName(text: string, start: number, length: number, isFunctionName: (name: string) => boolean): boolean {
  const name = text
    .slice(start, start + length)
    .replace(ANCHOR, "")
    .toUpperCase();
  if (OPENS_CALL.test(text.slice(start + length))) return PERMITTED_CALLS.has(name);
  return CELL_OR_LOGICAL.test(name) || !isFunctionName(name);
}

/** Whether the computed OFFSET reference `base` may be calculated ahead, as the header says. */
export function mayCalculateOffsetBaseAhead(base: string, isFunctionName: (name: string) => boolean): boolean {
  if (REFUSED_CHARACTERS.test(base) || !choosesByNumbers(base)) return false;
  return [...base.matchAll(WRITTEN_NAME)].every((match) => isPermittedName(base, match.index, match[0].length, isFunctionName));
}
