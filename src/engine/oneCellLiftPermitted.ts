import { evaluatesAlike } from "./answersAlike";
import { HELD_VALUE } from "./boundNames";
import { cellFormulaDepth } from "./drawingOffsetBase";
import {
  beginOperandRelay,
  beginOperandRead,
  currentEvaluationDepth,
  endOperandRelay,
  liftHeldByReader,
  type InheritingArguments,
  type OperandRead,
  type OperandReadOpen,
} from "./oneCellLiftNotes";
import { callsBack } from "./chosenRangeChainReaders";
import { blankedLiterals } from "./percentOperator";
import { functionRegistry } from "./registry";
import { writesAnArgumentTwice } from "./repeatedArguments";

// A name that draws, samples or reads the clock, written anywhere (called, handed on as a callback, seeded or not), or a
// database function, which evaluates its criteria cells' formulas again per record.
const DRAWING_NAME =
  /(?<![\p{L}\p{N}_.\\])(?:RAND|RANDBETWEEN|RANDARRAY|SAMPLE|LHS|RANDOM\.DRAW|NOW|TODAY|DAVERAGE|DCOUNTA?|DGET|DMAX|DMIN|DPRODUCT|DSTDEVP?|DSUM|DVARP?)(?![\p{L}\p{N}_.])/iu;

interface CellFormulas {
  written: readonly (string | null)[];
  permits?: boolean;
  /** The evaluation depth of the cell's own formula (oneCellLiftNotes.ts). */
  rootDepth?: number;
}

// Per cell formula under evaluation, at its depth (drawingOffsetBase.ts), the texts it was written and evaluated as. An
// entry is written as its cell begins and read only at the depth now open, so a finished cell's entry needs no removal.
const cellsByDepth: CellFormulas[] = [];

/** Begins a cell formula `enterCellFormula` began, written as and standing as `written` (null where a defined name or a
 *  table was written into it, which a call it names may hide a draw behind). */
export function enterOneCellLiftFormula(written: readonly (string | null)[]): void {
  cellsByDepth[cellFormulaDepth() - 1] = { written, rootDepth: currentEvaluationDepth() + 1 };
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

// Any name written, called or not: a workbook function handed on bare as a callback is called only later.
const WRITTEN_NAME = /[\p{L}_\\][\p{L}\p{N}_.]*/gu;

const namesWorkbookFunction = (text: string): boolean =>
  (blankedLiterals(text).match(WRITTEN_NAME) ?? []).some((name) => functionRegistry.hasFunction(name) && !functionRegistry.isBuiltIn(name));

/** Whether a call lifted over a one-cell array may answer its first cell: its formula is the cell's own, or an operand
 *  read that takes the lift as an array is open for it. Any other reader (a slice, a choice's unused arm, a handler
 *  reading its own argument) gets the whole answer, as it always did. */
export function firstCellHeld(): boolean {
  if (liftHeldByReader()) return true;
  return cellsByDepth[cellFormulaDepth() - 1]?.rootDepth === currentEvaluationDepth();
}

/** How a reader takes a one-cell lift in what it reads: as its first cell, as the reader's own reader does, or whole. */
export type LiftReading = "holds" | "inherits" | "refuses";

/** Begins reading a formula one depth deeper as `reading` takes a lift in it; one inheriting holds only where its own
 *  formula is held, so a wrapper read by a slice or a chosen arm passes the whole answer on. */
export const beginHeldRead = (reading: LiftReading, inheriting?: InheritingArguments): OperandReadOpen =>
  beginOperandRead(reading === "holds" || (reading === "inherits" && firstCellHeld()), inheriting);

/** What `beginSameCall` moved one depth deeper with the call answered now: its operand read and its cell's own formula. */
export interface SameCallRelay {
  readonly operand: OperandRead | undefined;
  readonly cell: CellFormulas | undefined;
}

/** Begins evaluating a rewrite of the call answered now, or the call out of its brackets, as that same call, one depth
 *  deeper; end it with `endSameCall` in a finally. */
export function beginSameCall(): SameCallRelay {
  const own = cellsByDepth[cellFormulaDepth() - 1];
  const cell = own?.rootDepth === currentEvaluationDepth() ? own : undefined;
  if (cell?.rootDepth !== undefined) cell.rootDepth += 1;
  return { operand: beginOperandRelay(), cell };
}

/** Ends the relay `beginSameCall` began. */
export function endSameCall(relay: SameCallRelay): void {
  endOperandRelay(relay.operand);
  if (relay.cell?.rootDepth !== undefined) relay.cell.rootDepth -= 1;
}

// Choices whose later decision may resize an earlier arm, and functions calling back a LAMBDA or a named function: a lift
// read again through them was found to disagree with its first read, so a formula naming one reads as it always did.
const NARROWED_NAME =
  /(?<![\p{L}\p{N}_.\\])(?:IFS|SWITCH|LAMBDA|ISOMITTED|MAP|REDUCE|SCAN|BYROW|BYCOL|MAKEARRAY|GROUPBY|PIVOTBY|CURVEFIT|INTEGRATE2?|ROOT|DERIVATIVE|NSUM|NPRODUCT|INVLAPLACE|ODE\.SOLVE|ODE\.BVP|PERMUTATION\.TEST|DERIV\.TEXT|INTEG\.TEXT|TAYLOR|DIFF|PCTCHANGE|ROLLING|EXPANDING|SOLVE\.SYSTEM|MSOLVE|MINIMIZE(?:\.SCALAR)?|MAXIMIZE(?:\.SCALAR)?)(?![\p{L}\p{N}_.])/iu;

const answersAlikeThroughout = (text: string): boolean => {
  const code = blankedLiterals(text);
  return (
    !DRAWING_NAME.test(code) &&
    !NARROWED_NAME.test(code) &&
    !callsBack(text) &&
    !writesAnArgumentTwice(text) &&
    !namesWorkbookFunction(text) &&
    evaluatesAlike(text, (name) => functionRegistry.isBuiltIn(name))
  );
};

const occurrencesIn = (text: string, part: string): number => (part === "" ? 0 : text.split(part).length - 1);

/** Whether `operand` is written exactly once in each form of the cell formula open now, in any case and outside literals, or reads a LET's held value,
 *  calculated once whatever reads it; one written twice may be read in two roles that disagree, so a lift over it reads
 *  as it always did. */
export function occursOnceInCellFormula(operand: string): boolean {
  if (operand.toUpperCase().includes(`${HELD_VALUE}(`)) return true;
  const written = cellsByDepth[cellFormulaDepth() - 1]?.written ?? [];
  const part = blankedLiterals(operand.trim()).toUpperCase();
  return written.length > 0 && written.every((text) => text !== null && occurrencesIn(blankedLiterals(text).toUpperCase(), part) === 1);
}

const REFUSED: CellFormulas = { written: [null], permits: false };

/** The cell formula open where another cell's formula is evaluated in its place, restored by `endReplayedFormula`. */
export interface ReplayedFormula {
  readonly depth: number;
  readonly caller: CellFormulas;
}

/** Begins evaluating another cell's formula in place of the cell formula now open (a database criterion replayed per
 *  record), refused the one-cell lift: whether its text reaches a draw only after names are written in is not known here.
 *  End it with `endReplayedFormula` in a finally; begun and ended around the read, so a chain of cells holds no more stack. */
export function beginReplayedFormula(): ReplayedFormula | null {
  const depth = cellFormulaDepth() - 1;
  if (depth < 0) return null;
  const caller = cellsByDepth[depth] ?? REFUSED;
  cellsByDepth[depth] = REFUSED;
  return { depth, caller };
}

/** Ends what `beginReplayedFormula` began, the calling cell formula's decision restored. */
export function endReplayedFormula(replayed: ReplayedFormula | null): void {
  if (replayed !== null) cellsByDepth[replayed.depth] = replayed.caller;
}
