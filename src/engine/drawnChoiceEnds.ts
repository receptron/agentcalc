/**
 * A catcher or a choosing call lifted only over drawn choices that end ranges
 * (`IFERROR(IF(RAND()<2,INDEX(A1:C2,1,1)):A3,99)`) is not probed for its shape: it reads that argument itself, as it
 * does the same choice passing a written reference, so the decision is drawn once, as a LET binding it is. What is
 * permitted is listed and anything else is probed as before. Pure: argument counts and what areas hold are injected.
 */

import { wholeCall } from "./heldDecisions";
import { callsTakeTheirCounts } from "./plainDecision";
import { blankedLiterals } from "./percentOperator";
import { isBareName, writtenNames } from "./calledText";
import { argumentHolding } from "./arrayExpression";
import { stripOuterParens } from "./outerParens";
import { isCellOnSheet, pickedCell, picksOneCell, takenSource } from "./oneCellArm";
import { rangeOrCellArea } from "./formulaRefs";
import type { CellArea } from "./cellArea";
import type { CellCoordinates } from "./cellCoordinates";

const READERS: ReadonlySet<string> = new Set(["IFERROR", "IFNA", "IF", "IFS", "CHOOSE", "SWITCH"]);
const CHOICES: ReadonlySet<string> = new Set(["IF", "IFS", "CHOOSE", "SWITCH"]);
const DRAWS: ReadonlySet<string> = new Set(["RAND", "RANDBETWEEN"]);
// A decider holding an array constant, a range, a sheet, a percent or a spill may answer a table or read another sheet.
const UNPLAIN_DECIDER = /[{:!%#]/;
// A name parted from its bracket by spaces is no call (`IF (`), which the evaluator answers with an error of its own.
const SPACED_CALL = /[\p{L}_][\p{L}\p{N}_.]*\s+\(/u;
const PAIR = 2;
// A cell written in a decider, condition or reader argument: no name, digit, `$` or `.` before it, no bracket after.
const CELL_TOKEN = /(?<![\p{L}\p{N}_.$])\$?[A-Z]{1,3}\$?\d+(?![\p{L}\p{N}_(])/giu;
const SCALAR_LITERAL = /^(?:-?\d+(?:\.\d+)?|TRUE|FALSE|"[^"]*")$/i;
const CHOICE_BEFORE_CELL = /^(?<end>.+):(?<cell>\$?[A-Z]{1,3}\$?\d+)$/i;
const CHOICE_AFTER_CELL = /^(?<cell>\$?[A-Z]{1,3}\$?\d+):(?<end>.+)$/i;

/** An operand a call is lifted over, as arrayExpression.ts finds it. */
export interface LiftedOperand {
  readonly kind: string;
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** What telling a drawn choice apart asks of the workbook. */
export interface ChoiceEndReading {
  /** Whether a function takes a count of arguments, by its handler's rules too (IFS in pairs). */
  readonly takesArguments: (name: string, count: number) => boolean;
  /** Whether an area is small, away from the formula's own cell, and holds only values as written: nothing there could
   *  read the formula back. */
  readonly holdsOnlyValues: (area: CellArea) => boolean;
}

/** Whether `call` reads its arguments itself in place of a lift over `operands`: it is a catcher or a choosing call
 *  given a count it takes, naming no sheet, every operand is a drawn choice (`isDrawnChoice`) whose argument is that
 *  choice and one cell joined by `:` (`endsRangeBesideCell`), its other arguments are one value each, and every area
 *  it reads directly holds only values (`readAreas`). */
export function readsDrawnChoiceEnds(call: string, operands: readonly LiftedOperand[], reading: ChoiceEndReading): boolean {
  const parts = wholeCall(call);
  if (parts === null || !READERS.has(parts.name) || operands.length === 0 || blankedLiterals(call).includes("!")) return false;
  if (!reading.takesArguments(parts.name, parts.args.length)) return false;
  const held = operands.map(({ start }) => argumentHolding(call, start));
  const ends = operands.every(({ kind, text }, at) => kind === "call" && endsRangeBesideCell(held[at] ?? "", text) && isDrawnChoice(text, reading));
  const others = parts.args.filter((arg) => !held.some((argument) => argument.trim() === arg.trim()));
  const areas = ends && others.every(isOneValue) ? readAreas(others, held, operands) : null;
  return areas !== null && areas.every(reading.holdsOnlyValues);
}

/** The areas a call reads directly: each cell written in its `others` arguments, and each area the ranges `held`
 *  ending at `operands` read (`rangeAreas`); null where one of those is not told from the text. */
function readAreas(others: readonly string[], held: readonly string[], operands: readonly LiftedOperand[]): CellArea[] | null {
  const ranges = operands.map(({ text }, at) => rangeAreas(held[at] ?? "", text));
  return ranges.every((areas) => areas !== null) ? [...others.flatMap(writtenCells), ...ranges.flat()] : null;
}

/** The areas the range `argument` ending at `choice` reads: from each cell the choice may answer to the range's other
 *  end, each TAKE or DROP source, and each cell written in its decider, later conditions and case values. */
function rangeAreas(argument: string, choice: string): CellArea[] | null {
  const end = otherEnd(argument);
  const parts = wholeCall(choice);
  if (end === null || parts === null) return null;
  const [decider = "", ...rest] = parts.args;
  const answered = rest.filter((_, place) => answersArgument(parts.name, place, rest.length));
  const unanswered = [decider, ...rest.filter((_, place) => !answersArgument(parts.name, place, rest.length))];
  const picks = answered.map(pickedCell);
  const boxes = picks.flatMap((pick) => (pick === null ? [] : [spanning(pick, end)]));
  return boxes.length === picks.length ? [...boxes, ...answered.flatMap(takenSource), ...unanswered.flatMap(writtenCells)] : null;
}

/** The smallest area holding both `pick` and `end`. */
const spanning = (pick: CellCoordinates, end: CellArea): CellArea => ({
  firstRow: Math.min(pick.row, end.firstRow),
  lastRow: Math.max(pick.row, end.lastRow),
  firstCol: Math.min(pick.col, end.firstCol),
  lastCol: Math.max(pick.col, end.lastCol),
});

/** The cells written in `text`, string literals aside. */
const writtenCells = (text: string): CellArea[] => (blankedLiterals(text).match(CELL_TOKEN) ?? []).flatMap((cell) => rangeOrCellArea(cell) ?? []);

/** Whether `call` is the cell's whole formula `rootFormula` as written, a logical's spelling aside (the evaluator writes
 *  `FALSE` as `false`); a piece of a larger formula, read with no root formula or another one, is not. */
export function standsAsWholeFormula(call: string, rootFormula: string | undefined): boolean {
  const spelled = (text: string): string => text.replace(/^=/, "").trim().toUpperCase();
  return rootFormula !== undefined && spelled(rootFormula) === spelled(call);
}

/** Whether `text` is an IF, IFS, CHOOSE or SWITCH, every call in it touching its bracket and given a count it takes,
 *  whose first argument draws by RAND or RANDBETWEEN alone, whose arguments it may answer each pick one cell
 *  (`picksOneCell`), and whose other arguments (later conditions, case values) are each one value (`isOneValue`). */
export function isDrawnChoice(text: string, reading: ChoiceEndReading): boolean {
  const parts = wholeCall(text);
  if (parts === null || !CHOICES.has(parts.name) || SPACED_CALL.test(blankedLiterals(text))) return false;
  if (!callsTakeTheirCounts(text, reading.takesArguments)) return false;
  const [decider = "", ...rest] = parts.args;
  const answered = (place: number): boolean => answersArgument(parts.name, place, rest.length);
  return drawsPlainly(decider) && rest.every((arg, place) => (answered(place) ? picksOneCell(arg) : isOneValue(arg)));
}

/** Whether the argument at `place` after the first of a choice `name` with `count` such arguments is one it may answer:
 *  every one for IF and CHOOSE, IFS's values (its later conditions are not), SWITCH's results and default. */
function answersArgument(name: string, place: number, count: number): boolean {
  if (name === "IFS") return place % PAIR === 0;
  if (name === "SWITCH") return place % PAIR === 1 || place === count - 1;
  return true;
}

/** Whether `text` is a number, a logical or a string written as such, or one cell written plainly on the sheet. */
function isOneValue(text: string): boolean {
  const written = text.trim();
  return SCALAR_LITERAL.test(written) || isCellOnSheet(written);
}

/** Whether `decider` calls RAND or RANDBETWEEN and nothing else, naming only cells, numbers and logicals beside. */
function drawsPlainly(decider: string): boolean {
  if (UNPLAIN_DECIDER.test(blankedLiterals(decider))) return false;
  const names = writtenNames(decider);
  const permitted = names.every((written) => (written.callOpen === -1 ? !isBareName(written) : DRAWS.has(written.name.toUpperCase())));
  return permitted && names.some((written) => written.callOpen !== -1);
}

/** Whether `argument`, brackets around it aside, is `choice` and one cell joined by `:`, in either order, the choice
 *  bracketed or not, nothing else written there and no space beside `:` (`IF(RAND()<2,INDEX(A1:C2,1,1)):A3`). */
export function endsRangeBesideCell(argument: string, choice: string): boolean {
  const { end, cell } = rangeEnds(argument);
  return end !== undefined && cell !== undefined && picksOneCell(cell) && end === end.trim() && stripOuterParens(end) === choice;
}

/** The written end and the cell end of the range `argument`, brackets around it aside, either missing where it is none. */
function rangeEnds(argument: string): { end?: string | undefined; cell?: string | undefined } {
  const range = stripOuterParens(argument.trim()).trim();
  return (CHOICE_BEFORE_CELL.exec(range) ?? CHOICE_AFTER_CELL.exec(range))?.groups ?? {};
}

/** The area of the cell at the other end of the range `argument` from its choice, or null where none. */
function otherEnd(argument: string): CellArea | null {
  const { cell } = rangeEnds(argument);
  return cell === undefined ? null : rangeOrCellArea(cell);
}
