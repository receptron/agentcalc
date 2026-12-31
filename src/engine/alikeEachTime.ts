// Whether a formula's text answers alike each time it is evaluated, as the registry's built-ins tell it, and so whether it
// may pass a whole line to a range operator.

import { evaluatesAlike } from "./answersAlike";
import { callsBack, writesDrawingName, writesOnlyPlainNames } from "./chosenRangeChainReaders";
import { REGISTERED_BUILT_INS } from "./registeredBuiltIns";
import { functionRegistry } from "./registry";
import { takesLetArguments } from "./answeredReferences";
import { NO_PASSED_LINES, type PassedLines } from "./wholeReferences";

// A database function evaluates its criteria cells' formulas once per record, out of sight of the cell's formula.
const CHAIN_NAMES = { isBuiltIn: REGISTERED_BUILT_INS.isBuiltIn, isFunction: (name: string): boolean => functionRegistry.get(name) !== undefined };

/** Whether `text` answers alike each time it is evaluated: it calls only built-ins, writes no drawing, sampling or
 *  clock name anywhere (`REDUCE(1,{100},RANDBETWEEN)`), and writes no name it does not call other than a reference, a
 *  logical or one a LET binds (`REDUCE(1,{1},TICK)`, a workbook function handed by name). */
export const answersAlikeEachTime = (text: string): boolean =>
  evaluatesAlike(text, CHAIN_NAMES.isBuiltIn) && !writesDrawingName(text) && writesOnlyPlainNames(text, CHAIN_NAMES);

// INDIRECT writes a whole reference from text, bounded only once it is read, beside one written out here.
const NAMES_INDIRECT = /(?<![\w.])INDIRECT\s*\(/i;
// A literal reads by Excel's rules here and the evaluator's later, a space may be an intersection of the passed line, and
// a name past ASCII may upper-case to a built-in's name the evaluator does not call (`ſUM`).
const LITERAL_SPACE_OR_WIDE = /["\s]|[^\x20-\x7E]/;
// A whole line left as written once every whole reference is bounded is one the bounding did not read (`3:3%`).
const WHOLE_LINE_SPELLING = /(?<![\w.$])\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}(?![\w(])|(?<![\w.$])\$?\d+:\$?\d+(?!\d)/;

// Excel holds no formula longer than this, and the name scan below is not linear in the formula's length.
const EXCEL_FORMULA_LENGTH = 8192;

/** Whether the formula `bounded`, every whole reference bounded to the data, may pass a whole line out to the grid. */
const permitsPassedLines = (bounded: string): boolean =>
  bounded.length <= EXCEL_FORMULA_LENGTH &&
  !LITERAL_SPACE_OR_WIDE.test(bounded) &&
  !WHOLE_LINE_SPELLING.test(bounded) &&
  answersAlikeEachTime(bounded) &&
  !callsBack(bounded) &&
  !NAMES_INDIRECT.test(bounded);

/** How a cell's formula reads a whole reference a call passes to a range operator (passedWholeLine.ts): out to the
 *  whole grid only where the formula as written names no defined name or table (`writtenSource` is null where it does)
 *  and, bounded, is no longer than Excel holds, holds no literal, space or character past ASCII, leaves no whole line as written, answers alike each time, calls nothing back
 *  and calls no INDIRECT, so one passed line is read once, one way, and every other line is one the bounding sees. */
export const passedLinesFor = (writtenSource: string | null): PassedLines =>
  writtenSource === null ? NO_PASSED_LINES : { takesLetArguments, permits: permitsPassedLines };
