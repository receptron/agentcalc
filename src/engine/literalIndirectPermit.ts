/**
 * Where a cell kept from holding drawn decisions only by INDIRECT calls that cannot name another sheet may still hold
 * them in its LET bindings, decided once from the cell's own formula as written. INDIRECT vetoes holding because its
 * text may name a missing sheet, which fails ahead of a draw; `INDIRECT("A1")` names a cell on the formula's own sheet.
 * Pure: whether a formula may hold decisions is injected.
 */

import { formulaTokens, isOther, type FormulaToken } from "./formulaTokens";
import { isGridCellWord } from "./excelGrid";
import { wholeCall } from "./heldDecisions";
import { internalLiterals } from "./stringLiterals";
import { isPlainDrawnChoice, isPlainPiece } from "./plainDrawnChoice";
import { deepestBracket } from "./aggregateDrawnValues";
import { MAX_BRACKET_DEPTH } from "./drawingFallback";
import { blankedLiterals } from "./percentOperator";

const NAMING_CALL = "INDIRECT";
// One cell, no range: `INDIRECT("A1:A1")` reads otherwise than `A1:A1` in COUNTIF.
const LITERAL_CELL = /^"([^"]*)"$/;
const CALL_TOKENS = 4;

/** The cell a text token names where it is a literal of one A1 cell on Excel's grid with no sheet, or null. */
function literalReference(token: FormulaToken | undefined): string | null {
  const cell = token?.kind === "text" ? LITERAL_CELL.exec(token.text)?.[1] : undefined;
  return cell !== undefined && isGridCellWord(cell) ? cell : null;
}

// Binary arithmetic reads a reference's value alike written or named in text; beside `:`, a space, `@` or a reader of
// references, the call and the reference it names read otherwise.
const ARITHMETIC = new Set(["+", "-", "*", "/"]);
const AFTER_OPERAND = new Set([...ARITHMETIC, ",", ")"]);

const otherIn = (token: FormulaToken | undefined, texts: ReadonlySet<string>): boolean => token?.kind === "other" && texts.has(token.text);

/** Whether the token at `at` ends an operand: a word, number, text, error or closing bracket. */
const endsOperand = (token: FormulaToken | undefined): boolean => token !== undefined && (token.kind !== "other" || token.text === ")");

/** Whether the call spanning tokens `at` to `at + CALL_TOKENS - 1` is the right operand of a binary `+`, `-`, `*` or
 *  `/`, its value read by that operator, with an operator, a comma or a closing bracket after it. */
const readByArithmetic = (tokens: readonly FormulaToken[], at: number): boolean =>
  otherIn(tokens[at - 1], ARITHMETIC) && endsOperand(tokens[at - 2]) && otherIn(tokens[at + CALL_TOKENS], AFTER_OPERAND);

/** The reference the INDIRECT call starting at token `at` names, where it is `INDIRECT("ref")` with its name touching
 *  its bracket and one literal argument, read by arithmetic (`readByArithmetic`); null otherwise. */
function literalCallAt(tokens: readonly FormulaToken[], at: number): string | null {
  const shaped = isOther(tokens[at + 1], "(") && isOther(tokens[at + CALL_TOKENS - 1], ")") && readByArithmetic(tokens, at);
  return shaped ? literalReference(tokens[at + 2]) : null;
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

// A LET name written plainly: letters, digits, `_` and `.`, starting with a letter or `_`.
const PLAIN_NAME = /^[A-Za-z_][A-Za-z0-9_.]*$/;

/** Whether argument `at` of a LET call with `count` arguments stands in a name's place. */
const isNamePlace = (at: number, count: number): boolean => at % 2 === 0 && at < count - 1;

/** Whether every name the LET call with arguments `args` binds is written plainly, is no cell and shadows no built-in
 *  function, which a value read before it calls under its own name. */
const namesArePlain = (args: readonly string[], isBuiltIn: (name: string) => boolean): boolean =>
  args.every((arg, at) => !isNamePlace(at, args.length) || (PLAIN_NAME.test(arg.trim()) && !isGridCellWord(arg.trim()) && !isBuiltIn(arg.trim())));

/** The places of the values and calculation of the LET call with arguments `args` that are no plain piece, each read
 *  with only the names bound before it: a value's own name is bound only after it. */
function unplainPlaces(args: readonly string[]): number[] {
  const bound = new Set<string>();
  return args.flatMap((arg, at) => {
    if (isNamePlace(at, args.length)) return [];
    const plain = isPlainPiece(arg, bound);
    const name = args[at - 1];
    if (at % 2 === 1 && name !== undefined) bound.add(name.trim().toUpperCase());
    return plain ? [] : [at];
  });
}

/** Whether the LET `evaluatorForm` is (in the evaluator's form) has every bound value and its calculation a plain
 *  piece (`isPlainPiece`) but one bound value at most, which is a plain drawn choice; false where it
 *  is no LET call whole. The formula keeps the veto, so a draw or a reader of it anywhere else would answer otherwise
 *  than with the reference written; the drawn choice, held in its own binding, is held as there. */
function drawsInOneBinding(evaluatorForm: string, reader: PermitReader): boolean {
  const call = wholeCall(evaluatorForm);
  if (call?.name !== "LET") return false;
  const last = call.args.length - 1;
  if (!namesArePlain(call.args, reader.isBuiltIn)) return false;
  const unplain = unplainPlaces(call.args);
  const [only] = unplain;
  if (only === undefined) return true;
  return unplain.length === 1 && only !== last && isPlainDrawnChoice(call.args[only] ?? "", reader.isBuiltIn);
}

/** Whether a cell's LET bindings may hold drawn decisions: its formula writes no defined name or table and is one LET
 *  call drawing in one bound value at most (`drawsInOneBinding`) within the bracket depth the evaluator reads; every INDIRECT in it is `INDIRECT("ref")` of one cell
 *  on its own sheet read by arithmetic (`literalCallAt`); and with each written as that reference the
 *  cell may hold decisions. */
export function letHoldsBesideLiteralIndirects(forms: CellFormulaForms, reader: PermitReader): boolean {
  if (forms.resolved !== forms.source) return false;
  const excelForm = withLiteralIndirectsWritten(forms.resolved);
  const written = withLiteralIndirectsWritten(forms.written);
  if (excelForm === null || written === null) return false;
  const evaluatorForm = internalLiterals(forms.source);
  // The depth veto first: the LET's catchers are walked one nested call at a time.
  if (deepestBracket(blankedLiterals(evaluatorForm)) > MAX_BRACKET_DEPTH) return false;
  return drawsInOneBinding(evaluatorForm, reader) && reader.mayHold(excelForm, written);
}
