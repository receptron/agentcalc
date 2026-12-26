/**
 * The empty cell a call answers, as the reference handed on where a formula reads the reference rather than its value.
 */
import { blankChosen } from "./blankChoice";
import { readOutcome } from "./operandOutcomes";
import { functionRegistry, answersTable } from "./registry";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { ReferenceOf } from "./referenceOf";
import type { FormulaValue } from "./types";

/** What the reading needs from a context: which cells are empty, and a formula's value. */
export interface BlankCellReader {
  isCellEmpty?: ((ref: string) => boolean) | undefined;
  evaluateFormula: (formula: string) => FormulaValue;
}

/** The empty cell the choosing call, LET or INDEX, OFFSET or INDIRECT call `text` answers, as its reference, or null
 *  (blankChoice.ts); a call whose own checks (its argument count) fail answers its error instead, so it is null too. */
export function blankCellAnsweredBy(text: string, reader: BlankCellReader, referenceOf: ReferenceOf): string | null {
  const isCellEmpty = reader.isCellEmpty;
  if (!isCellEmpty) return null;
  const outcome = (part: string): FormulaValue => readOutcome(part, reader.evaluateFormula);
  const cell = blankChosen(text, {
    evaluate: outcome,
    isCellEmpty,
    isBuiltIn: (name) => functionRegistry.isBuiltIn(name),
    mayAnswerTable: answersTable,
    referenceOf,
  });
  // Evaluating the call reads nothing new, as its deciding arguments answer alike and the cell it chooses is a reference.
  return cell !== null && !isSpreadsheetErrorValue(outcome(text)) ? cell : null;
}
