import { evaluatesAlike } from "./answersAlike";
import { cellFormulaDepth } from "./drawingOffsetBase";
import { blankedLiterals } from "./percentOperator";
import { functionRegistry } from "./registry";

// A name that draws, samples or reads the clock, written anywhere: called, handed on as a callback, seeded or not.
const DRAWING_NAME = /(?<![\p{L}\p{N}_.\\])(?:RAND|RANDBETWEEN|RANDARRAY|SAMPLE|LHS|RANDOM\.DRAW|NOW|TODAY)(?![\p{L}\p{N}_.])/iu;

interface CellFormulas {
  written: readonly (string | null)[];
  permits?: boolean;
}

// Per cell formula under evaluation, at its depth (drawingOffsetBase.ts), the texts it was written and evaluated as. An
// entry is written as its cell begins and read only at the depth now open, so a finished cell's entry needs no removal.
const cellsByDepth: CellFormulas[] = [];

/** Begins a cell formula `enterCellFormula` began, written as and standing as `written` (null where a defined name or a
 *  table was written into it, which a call it names may hide a draw behind). */
export function enterOneCellLiftFormula(written: readonly (string | null)[]): void {
  cellsByDepth[cellFormulaDepth() - 1] = { written };
}

/** Whether a call may answer only its first cell over a one-cell array here: in a cell formula that, as written and as
 *  evaluated, calls only built-in functions answering alike and names no drawing or clock function anywhere. Anything
 *  else reads as it always did (#1003). */
export function permitsOneCellLift(): boolean {
  const cell = cellsByDepth[cellFormulaDepth() - 1];
  if (cell === undefined) return false;
  cell.permits ??= cell.written.every((text) => text !== null && answersAlikeThroughout(text));
  return cell.permits;
}

const answersAlikeThroughout = (text: string): boolean =>
  !DRAWING_NAME.test(blankedLiterals(text)) && evaluatesAlike(text, (name) => functionRegistry.isBuiltIn(name));

const REFUSED: CellFormulas = { written: [null], permits: false };

/** `evaluate`'s answer, another cell's formula written as and standing as `written` evaluated in place of the cell
 *  formula now open (a database criterion replayed per record), so it decides by its own texts, not its caller's. */
export function withOneCellLiftFormula<T>(written: readonly string[], evaluate: () => T): T {
  const depth = cellFormulaDepth() - 1;
  if (depth < 0) return evaluate();
  const caller = cellsByDepth[depth] ?? REFUSED;
  cellsByDepth[depth] = { written };
  try {
    return evaluate();
  } finally {
    cellsByDepth[depth] = caller;
  }
}
