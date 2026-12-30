import { evaluatesAlike } from "./answersAlike";
import { cellFormulaDepth } from "./drawingOffsetBase";
import { blankedLiterals } from "./percentOperator";
import { functionRegistry } from "./registry";

// A name that draws, samples or reads the clock, written anywhere (called, handed on as a callback, seeded or not), or a
// database function, which evaluates its criteria cells' formulas again per record.
const DRAWING_NAME =
  /(?<![\p{L}\p{N}_.\\])(?:RAND|RANDBETWEEN|RANDARRAY|SAMPLE|LHS|RANDOM\.DRAW|NOW|TODAY|DAVERAGE|DCOUNTA?|DGET|DMAX|DMIN|DPRODUCT|DSTDEVP?|DSUM|DVARP?)(?![\p{L}\p{N}_.])/iu;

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

// A name standing alone, neither called, a cell, a sheet nor a logical: possibly a defined name the replay writes in later.
const BARE_NAME = /(?<![\p{L}\p{N}_.$\\])[\p{L}_\\][\p{L}\p{N}_.]*(?![\p{L}\p{N}_.(!])/gu;
const CELL_OR_LOGICAL = /^(?:[A-Z]{1,3}\d+|TRUE|FALSE)$/i;

const namesBareName = (text: string): boolean => (blankedLiterals(text).match(BARE_NAME) ?? []).some((name) => !CELL_OR_LOGICAL.test(name.replace(/\$/g, "")));

/** The cell formula open where another cell's formula is evaluated in its place, restored by `endReplayedFormula`. */
export interface ReplayedFormula {
  readonly depth: number;
  readonly caller: CellFormulas;
}

/** Begins evaluating another cell's formula, written as and standing as `written`, in place of the cell formula now open
 *  (a database criterion replayed per record): it decides by its own texts, refusing any that names a bare name. End it
 *  with `endReplayedFormula` in a finally; begun and ended around the read, so a chain of cells holds no more stack. */
export function beginReplayedFormula(written: readonly string[]): ReplayedFormula | null {
  const depth = cellFormulaDepth() - 1;
  if (depth < 0) return null;
  const caller = cellsByDepth[depth] ?? REFUSED;
  cellsByDepth[depth] = written.some(namesBareName) ? REFUSED : { written };
  return { depth, caller };
}

/** Ends what `beginReplayedFormula` began, the calling cell formula's decision restored. */
export function endReplayedFormula(replayed: ReplayedFormula | null): void {
  if (replayed !== null) cellsByDepth[replayed.depth] = replayed.caller;
}
