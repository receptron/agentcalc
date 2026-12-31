/**
 * Where a cell kept from holding drawn decisions only by INDIRECT calls that cannot name another sheet may still hold
 * them in its LET bindings, decided once from the cell's own formula as written. INDIRECT vetoes holding because its
 * text may name a missing sheet, which fails ahead of a draw; `INDIRECT("A1")` names a cell on the formula's own sheet.
 * Pure: whether a formula may hold decisions is injected.
 */

import { formulaTokens, isOther, type FormulaToken } from "./formulaTokens";
import { isOnExcelGrid } from "./excelGrid";
import { wholeCall } from "./heldDecisions";
import { internalLiterals } from "./stringLiterals";
import { evaluatorFormTokens } from "./evaluatorFormTokens";
import { evaluatesAlike } from "./answersAlike";

const NAMING_CALL = "INDIRECT";
// A cell, or a bounded range of cells, in A1 style with no sheet: `"A1"`, `"$B$2:C3"`.
const LITERAL_REFERENCE = /^"(\$?[A-Z]{1,3}\$?\d+)(?::(\$?[A-Z]{1,3}\$?\d+))?"$/i;
const CALL_TOKENS = 4;

/** The reference a text token names where it is a literal `LITERAL_REFERENCE` permits on Excel's grid, or null. */
function literalReference(token: FormulaToken | undefined): string | null {
  const match = token?.kind === "text" ? LITERAL_REFERENCE.exec(token.text) : null;
  if (match === null || match === undefined) return null;
  const cells = [match[1] ?? "", ...(match[2] === undefined ? [] : [match[2]])];
  return cells.every((cell) => isOnExcelGrid(cell)) ? cells.join(":") : null;
}

/** The reference the INDIRECT call starting at token `at` names, where it is `INDIRECT("ref")` with its name touching
 *  its bracket and one literal argument and nothing else; null otherwise. */
function literalCallAt(tokens: readonly FormulaToken[], at: number): string | null {
  return isOther(tokens[at + 1], "(") && isOther(tokens[at + CALL_TOKENS - 1], ")") ? literalReference(tokens[at + 2]) : null;
}

// The evaluator calls a function only by its ASCII spelling: `ıNDIRECT` folds to INDIRECT but is no call of it.
const ASCII_WORD = /^[A-Za-z]+$/;

/** Whether `token` is INDIRECT spelled as the evaluator calls it. */
const namesIndirect = (token: FormulaToken): boolean => token.kind === "word" && ASCII_WORD.test(token.text) && token.text.toUpperCase() === NAMING_CALL;

/** Whether `token` is any spelling that folds to INDIRECT, as `sheetMentions.ts` reads one. */
const foldsToIndirect = (token: FormulaToken): boolean => token.kind === "word" && token.text.toUpperCase() === NAMING_CALL;

/** `excelForm` (a formula in Excel's form) with each INDIRECT call written as the reference it names, where every
 *  word folding to INDIRECT in it is a call `literalCallAt` permits, spelled in ASCII, and there is at least one; null
 *  otherwise. */
export function withLiteralIndirectsWritten(excelForm: string): string | null {
  const tokens = formulaTokens(excelForm);
  const pieces: string[] = [];
  const state = { at: 0, calls: 0, refused: false };
  while (state.at < tokens.length && !state.refused) {
    const token = tokens[state.at] ?? { kind: "other", text: "" };
    const reference = namesIndirect(token) ? literalCallAt(tokens, state.at) : null;
    state.refused = foldsToIndirect(token) && reference === null;
    pieces.push(reference ?? token.text);
    state.calls += reference === null ? 0 : 1;
    state.at += reference === null ? 1 : CALL_TOKENS;
  }
  return state.refused || state.calls === 0 ? null : pieces.join("");
}

/** A cell's formula: as the cell holds it (`source`), with defined names and tables written in (`resolved`), and as its
 *  answer reads it in Excel's form (`written`). */
export interface CellFormulaForms {
  readonly source: string;
  readonly resolved: string;
  readonly written: string;
}

/** What the permit needs to know of the workbook. */
export interface PermitReader {
  /** Whether a cell may hold decisions, given its formula in Excel's form and as its answer reads it. */
  readonly mayHold: (excelForm: string, written: string) => boolean;
  readonly isBuiltIn: (name: string) => boolean;
}

/** Whether the LET `evaluatorForm` is (in the evaluator's form) draws in at most one bound value, which writes no
 *  INDIRECT, its other values and its calculation answering alike each time they are read; false where it is no LET call
 *  whole. The formula itself keeps the veto, so decisions there are no longer held ahead of the LET as with the
 *  reference written: with one drawing value, held in its own binding, the draws come in the same order. */
function drawsInOneBinding(evaluatorForm: string, isBuiltIn: (name: string) => boolean): boolean {
  const call = wholeCall(evaluatorForm);
  if (call?.name !== "LET") return false;
  const drawing = call.args.flatMap((arg, at) => (evaluatesAlike(arg, isBuiltIn) ? [] : [at]));
  const [only] = drawing;
  if (only === undefined) return true;
  return drawing.length === 1 && only !== call.args.length - 1 && !evaluatorFormTokens(call.args[only] ?? "").some(foldsToIndirect);
}

/** Whether a cell's LET bindings may hold drawn decisions: its formula writes no defined name or table and is one LET
 *  call drawing in one bound value at most (`drawsInOneBinding`); every INDIRECT in it is `INDIRECT("ref")` of a cell
 *  or bounded range on its own sheet; and with each written as that reference the cell may hold decisions. */
export function letHoldsBesideLiteralIndirects(forms: CellFormulaForms, reader: PermitReader): boolean {
  if (forms.resolved !== forms.source || !drawsInOneBinding(internalLiterals(forms.source), reader.isBuiltIn)) return false;
  const excelForm = withLiteralIndirectsWritten(forms.resolved);
  const written = withLiteralIndirectsWritten(forms.written);
  return excelForm !== null && written !== null && reader.mayHold(excelForm, written);
}
