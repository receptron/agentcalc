/**
 * The call operands a choosing call's decision calculated (`RANDARRAY(1,A2)` in `IF(RANDARRAY(1,A2)<0.2,1,2)`). A decision
 * a table settles leaves the call to be taken element by element, which calculates those operands again. The decision
 * keeps each in the reader's scope (readAheadValues.ts) under the choice's text and the operand's place in it, and the
 * call taken element by element takes the one at its own operand's place, so an operand that draws is drawn once.
 */
import type { CellCoordinates } from "./cellCoordinates";
import type { FormulaValue } from "./types";
import type { ArrayOperand } from "./arrayExpression";
import { isCellArray } from "./cellArray";
import { hasLiteralArgumentsOnly, isLiftedOverNothing, type ScalarCalls } from "./literalArgumentsCall";
import { CALL_NAMES, isPublicBuiltIn } from "./registry";
import { keepsOperand } from "./computedRangeReads";
import { keepReadAhead, readAheadKey, readsAheadFor, takeReadAhead } from "./readAheadValues";
import { readsNothingBefore } from "./readsNothingBefore";

/** An operand a decision calculated: where it is written in the choice, its text, and its value. */
export interface NotedOperand {
  place: number;
  text: string;
  value: FormulaValue;
}

interface Deciding {
  cell: CellCoordinates | undefined;
  text: string;
  start: number;
  noted: NotedOperand[];
  reached: boolean;
}

const deciding: Deciding[] = [];

const SCALAR_CALLS: ScalarCalls = { permits: isPublicBuiltIn, answersTable: CALL_NAMES.answersTable };

/** Whether `value`, a call's, may be handed to that call taken element by element: a table of more than one cell, read
 *  alike whether a one-cell table's shape is kept or not, or a one-cell table of a call lifted over nothing: written with
 *  literals only, or with built-in calls answering no table that name no chart or workbook-reading function (`keepsOperand`). */
const isHandedTable = (value: FormulaValue, call: string): boolean =>
  isCellArray(value) && (value.length > 1 || (value[0]?.length ?? 0) > 1 || isOneCellHanded(call));

const isOneCellHanded = (call: string): boolean => hasLiteralArgumentsOnly(call) || (isLiftedOverNothing(call, SCALAR_CALLS) && keepsOperand(call));

/** A choice being decided: the cell it is decided for, where each of its arguments starts in it, where what its deciding
 *  arguments calculate is noted, and the whole call an argument is, if any. */
export interface DecidingChoice {
  cell: CellCoordinates | undefined;
  starts: readonly number[] | null;
  noted: NotedOperand[];
  wholeCall: (written: string) => { offset: number; call: string } | null;
}

/** An argument's evaluation: its value, or what it threw. */
export type Attempted = { value: FormulaValue } | { thrown: unknown };

/** Attempts the deciding arguments of a choice with `evaluate`, given each argument's text and place. The call operands an
 *  argument's own evaluation calculates are noted, and so is the argument itself when it is one call answering a table. */
export function notingAttempt(
  { cell, starts, noted, wholeCall }: DecidingChoice,
  evaluate: (text: string) => FormulaValue,
): (text: string, at: number) => Attempted {
  return (text, at) => {
    deciding.push({ cell, text: text.trim(), start: starts?.[at] ?? -1, noted, reached: starts?.[at] === undefined });
    try {
      const value = evaluate(text);
      if (isCellArray(value) && starts?.[at] !== undefined) noteWhole(noted, starts[at], wholeCall(text.trim()), value);
      return { value };
    } catch (thrown) {
      return { thrown };
    } finally {
      deciding.pop();
    }
  };
}

/** Notes `whole`, a deciding argument's whole call answering `value`, at its place, the argument starting at `start`. */
function noteWhole(noted: NotedOperand[], start: number, whole: { offset: number; call: string } | null, value: FormulaValue): void {
  if (whole !== null && isHandedTable(value, whole.call)) noted.push({ place: start + whole.offset, text: whole.call, value });
}

/** Notes the call operands an evaluation of `formula` calculated, where that evaluation is the deciding argument under way
 *  itself, in the cell it is decided for; an operand calculated by anything it reads, another cell included, is not. */
export function noteDirectOperands(
  formula: string,
  operands: readonly ArrayOperand[],
  values: readonly (FormulaValue | undefined)[],
  cell: CellCoordinates | undefined,
): void {
  const frame = deciding.at(-1);
  if (frame === undefined || frame.reached || frame.cell !== cell || formula.trim() !== frame.text) return;
  frame.reached = true;
  const lead = formula.length - formula.trimStart().length;
  operands.forEach(({ kind, start, text }, index) => {
    const value = values[index];
    if (kind === "call" && value !== undefined && isHandedTable(value, text)) frame.noted.push({ place: frame.start + start - lead, text, value });
  });
}

const keyOf = (choice: string, place: number, text: string): string => readAheadKey("CHOICE", [choice, String(place), text], 0);

/** Keeps the operands a decision of `choice` noted, for its own calculation element by element to take. A one-cell table
 *  of a call written with more than literals is kept only where the choice reads nothing before it (readsNothingBefore.ts):
 *  the decision may skip or reorder what stands before it, which the calculation would then read on the other side of it. */
export const keepDecidingOperands = (cell: CellCoordinates | undefined, noted: readonly NotedOperand[], choice: string): void =>
  noted
    .filter(({ place, text, value }) => !isOneCellOfCalls(value, text) || readsNothingBefore(choice.trim(), place))
    .forEach(({ place, text, value }) => keepReadAhead(cell, keyOf(choice.trim(), place, text), value, choice));

const isOneCellOfCalls = (value: FormulaValue, text: string): boolean =>
  isCellArray(value) && value.length === 1 && value[0]?.length === 1 && !hasLiteralArgumentsOnly(text);

/** For the call `call` taken element by element, each call operand's value its decision kept at that operand's place,
 *  taken now; undefined where none is, and for every operand unless the reader's argument is `call` itself. */
export function takeHandedOperands(
  cell: CellCoordinates | undefined,
  call: string,
  operands: readonly ArrayOperand[],
): (FormulaValue | undefined)[] | undefined {
  if (!readsAheadFor(cell, call)) return undefined;
  const lead = call.length - call.trimStart().length;
  return operands.map(({ kind, start, text }) => (kind === "call" ? takeReadAhead(cell, keyOf(call.trim(), start - lead, text))?.value : undefined));
}
