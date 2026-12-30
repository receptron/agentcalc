/**
 * Which LET range ends may be read with their names written in place and their choices decided (passedReference.ts).
 * Permitted only where that reading cannot differ from the LET's own: the LET calls nothing but choosing and logical
 * functions over cells, logicals, numbers and the names it binds (CHOOSE indexed by a written number), so calculating it again draws, reads the clock and
 * calls back nothing; it holds no text or arithmetic, which may coerce a date against the clock's year; and it writes no
 * range and names no sheet, so no whole column bounded to the used area, bound name read as a column or missing sheet
 * reaches it. Where the range end stands in the formula is checked by `endsBesideOneCell` (plainDecision.ts), and what
 * the formula around it may call by `mayWriteLetBeside`.
 * Pure: whether a name is a function's is injected.
 */

import { callParts } from "./unionCalls";
import { closingBracket } from "./referenceCalls";
import { isCellReferenceName, isLogicalName } from "./boundNames";
import { READERS } from "./plainDecision";

const PERMITTED_CALLS = new Set(["LET", "IF", "IFS", "CHOOSE", "SWITCH", "IFERROR", "IFNA", "AND", "OR", "NOT"]);
// A range, a sheet, text, arithmetic or joining that may coerce text to a date, and any name outside ASCII.
const REFUSED_CHARACTERS = /[:!"+\-*/^%&]|[^\x20-\x7e]/;
// A name with its `$` anchors, so `A$2` is read whole as a cell.
export const WRITTEN_NAME = /(?<![\w.$])\$?[A-Za-z_\\][\w.$]*/g;
const ANCHOR = /\$/g;
// Around the LET a range is permitted, and an array, whose commas would pass for a reader's argument boundaries, is not.
const REFUSED_AROUND = /[!"{+\-*/^%&]|[^\x20-\x7e]/;
export const PERMITTED_AROUND: ReadonlySet<string> = new Set([...PERMITTED_CALLS, ...READERS]);
const CELL_RANGE = /(?<![\w.$])\$?[A-Za-z]{1,3}\$?\d+:\$?[A-Za-z]{1,3}\$?\d+(?![\w.$(])/g;
// CHOOSE's index coerces a cell's text to a number, a date against the clock's year: only a written number is permitted.
const CHOOSE_BY_NUMBER = /(?<![\w.$])CHOOSE\s*\(\s*\d+\s*,/gi;
const CHOOSE_CALL = /(?<![\w.$])CHOOSE\s*\(/gi;
const LET_CALL = /(?<![\w.$])LET\s*\(/gi;
const OPENS_CALL = /^\s*\(/;
const ARGUMENTS_PER_BINDING = 2;

/** Every name a LET call in `text` binds, upper-cased, nested ones included. */
export function namesBoundIn(text: string): Set<string> {
  const names = [...text.matchAll(LET_CALL)].flatMap((match) => {
    const call = callParts(text.slice(match.index, closingBracket(text, match.index + match[0].length - 1) + 1));
    return (call?.args.slice(0, -1) ?? []).filter((_, at) => at % ARGUMENTS_PER_BINDING === 0).map((name) => name.trim().toUpperCase());
  });
  return new Set(names);
}

/** Whether every CHOOSE in `text` is indexed by a written number. */
const choosesByNumbers = (text: string): boolean => [...text.matchAll(CHOOSE_CALL)].length === [...text.matchAll(CHOOSE_BY_NUMBER)].length;

/** Whether the name at `start` (`length` long) of `text` is permitted: a permitted call, or a bare cell, logical or
 *  bound name that is no function's (a function handed by name may be called back). */
function isPermittedName(text: string, start: number, length: number, permits: (name: string) => boolean, calls = PERMITTED_CALLS): boolean {
  const name = text
    .slice(start, start + length)
    .replace(ANCHOR, "")
    .toUpperCase();
  if (OPENS_CALL.test(text.slice(start + length))) return calls.has(name);
  return isCellReferenceName(name) || isLogicalName(name) || permits(name);
}

/** Whether the LET `text` may be read with its names written in place, as the header says. */
export function mayWriteLetInPlace(text: string, isFunctionName: (name: string) => boolean): boolean {
  if (REFUSED_CHARACTERS.test(text) || !choosesByNumbers(text)) return false;
  const bound = namesBoundIn(text);
  const isBoundValue = (name: string): boolean => bound.has(name) && !isFunctionName(name);
  return [...text.matchAll(WRITTEN_NAME)].every((match) => isPermittedName(text, match.index, match[0].length, isBoundValue));
}

/** Whether every range in `text` is written between two cells, so no other range end is calculated. */
const writesOnlyCellRanges = (text: string): boolean => text.split(":").length - 1 === [...text.matchAll(CELL_RANGE)].length;

/** Whether the cell formula around a LET range end permits it (`around`: the formula with the LET written as one cell):
 *  read again after the splice, it must draw, read the clock, chart and call back nothing, so it calls only plain
 *  readers and the LET's own calls, hands no function by name, holds no text, sheet, array or arithmetic, and ends every
 *  other range at a written cell. */
export function mayWriteLetBeside(cellFormula: string, around: string, isFunctionName: (name: string) => boolean): boolean {
  if (REFUSED_AROUND.test(cellFormula) || !choosesByNumbers(cellFormula) || !writesOnlyCellRanges(around)) return false;
  const isNoFunction = (name: string): boolean => !isFunctionName(name);
  return [...cellFormula.matchAll(WRITTEN_NAME)].every((match) => isPermittedName(cellFormula, match.index, match[0].length, isNoFunction, PERMITTED_AROUND));
}
