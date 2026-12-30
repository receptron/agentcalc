/**
 * IFERROR's first argument written as one cell of a missing sheet, read as the `#REF!` that cell answers, so the call
 * answers its second argument as it would over a cell holding that reference. A formula is read so only as a whole,
 * and only when it is written from these pieces alone: number literals, cells of its own sheet (`A1`, `$B$2`), the
 * operators `+ - * / ^`, calls of `SUM`, `RAND` and `IFERROR` spelled in ASCII, brackets opening a call or following an
 * operator, comma, bracket or the formula's start, commas between a call's arguments, and spaces beside an operator,
 * bracket, comma or the formula's edge; no two names or a number and a name run together. So nothing invokes,
 * intersects or unites a value. Every IFERROR must be a caught call: `IFERROR(` with its whole first argument one
 * cell, in A1 form, on a sheet the workbook lacks, its prefix written as the sheet writer writes it (bare only where it leaves the name bare) or quoted, standing as a
 * value at the top of the formula or as an argument of a SUM standing so. A `#REF!` literal is read apart from a cell
 * holding it wherever main tells a missing sheet (held draws, range ends, reference arguments), so nothing else may
 * stand beside it. Only the evaluated source changes: the cell keeps its formula as written, and what reads its text
 * (FORMULATEXT) reads it so. Pieces are checked for kind and place, not for a well-formed expression: a malformed one
 * (`()`) is read too, and answers as over a cell holding the `#REF!`. Any other formula is left as written. Pure.
 */

import { formulaTokens, isOther, isWhitespace, type FormulaToken } from "./formulaTokens";
import { referenceAt, textOf, type FormulaReference } from "./formulaReferenceSpans";
import { writtenSheetPrefix } from "./sheetNames";
import { isWrittenSheetPrefix } from "./sheetReference";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const CATCHER = "IFERROR";
const VALUE_CALL = "SUM";
const CALLS = new Set([CATCHER, VALUE_CALL, "RAND"]);
const MAY_CATCH = /iferror/i;
const CAUGHT_ERROR = "#REF!";
const OPERATORS = new Set(["+", "-", "*", "/", "^"]);
const PUNCTUATION = new Set(["(", ")", ","]);
// A quoted sheet name holding a bracket may name another workbook, which this reading does not parse.
const BRACKETED = /[[\]]/;
// Built-in names as written: a letter folding to ASCII in another script (`ſUM`) names no built-in.
const ASCII_NAME = /^[A-Za-z]+$/;

interface Call {
  readonly name: number;
  readonly open: number;
  readonly close: number;
  readonly parent: number | null;
}

interface Span {
  readonly from: number;
  readonly to: number;
}

const isBlankAt = (tokens: readonly FormulaToken[], index: number): boolean => {
  const token = tokens[index];
  return token !== undefined && isWhitespace(token);
};

const solidAfter = (tokens: readonly FormulaToken[], index: number): number => {
  const at = { index: index + 1 };
  while (isBlankAt(tokens, at.index)) at.index += 1;
  return at.index;
};

const solidBefore = (tokens: readonly FormulaToken[], index: number): number => {
  const at = { index: index - 1 };
  while (isBlankAt(tokens, at.index)) at.index -= 1;
  return at.index;
};

const wordAt = (tokens: readonly FormulaToken[], index: number): string | null => {
  const token = tokens[index];
  return token?.kind === "word" && ASCII_NAME.test(token.text) ? token.text.toUpperCase() : null;
};

/** Whether the tokens at `index` and the next run together into one name (`1SUM`, `2A1`). */
const runsTogether = (tokens: readonly FormulaToken[], index: number): boolean => {
  const [token, next] = [tokens[index], tokens[index + 1]];
  return (token?.kind === "number" || token?.kind === "word") && next?.kind === "word";
};

/** Each bracket pair of `tokens` by its `(`: its `)` and the `(` enclosing it; null where brackets do not pair. */
function callsOf(tokens: readonly FormulaToken[]): Map<number, Call> | null {
  const calls = new Map<number, Call>();
  const open: { at: number; parent: number | null }[] = [];
  const unpaired = tokens.some((token, index) => {
    if (isOther(token, "(")) open.push({ at: index, parent: open.at(-1)?.at ?? null });
    if (!isOther(token, ")")) return false;
    const last = open.pop();
    if (last !== undefined) calls.set(last.at, { name: last.at - 1, open: last.at, close: index, parent: last.parent });
    return last === undefined;
  });
  return unpaired || open.length > 0 ? null : calls;
}

/** Whether `reference` is one cell of the formula's own sheet. */
const isOwnCell = (reference: FormulaReference | null): reference is FormulaReference =>
  reference !== null && reference.end === null && reference.start.sheets.length === 0;

/** Whether `prefix` names `sheet` as a reference writes it: quoted, or bare only where the sheet writer leaves it bare
 *  (`R1C1!` and `TRUE!` read as something else), and not bracketed. */
const isWrittenPrefixOf = (prefix: string, sheet: string): boolean =>
  isWrittenSheetPrefix(prefix) && !BRACKETED.test(prefix) && (prefix.startsWith("'") || prefix === writtenSheetPrefix([sheet]));

/** Whether `reference` is one cell on one sheet, its prefix written as `isWrittenPrefixOf` asks, that `isSheet` refuses. */
function isMissingCell(reference: FormulaReference | null, isSheet: (name: string) => boolean): reference is FormulaReference {
  if (reference === null || reference.end !== null) return false;
  const [sheet, ...more] = reference.start.sheets;
  return sheet !== undefined && more.length === 0 && sheet !== "" && isWrittenPrefixOf(reference.start.prefix, sheet) && !isSheet(sheet);
}

/** Whether the token at `index` may stand beside a value: the formula's edge, an operator, a comma or `bracket`. */
const besideValue = (tokens: readonly FormulaToken[], index: number, bracket: string): boolean => {
  const token = tokens[index];
  return token === undefined || isOther(token, bracket) || isOther(token, ",") || (token.kind === "other" && OPERATORS.has(token.text));
};

/** Whether `call` stands beside values only. */
const isPlaced = (tokens: readonly FormulaToken[], call: Call): boolean =>
  besideValue(tokens, solidBefore(tokens, call.name), "(") && besideValue(tokens, solidAfter(tokens, call.close), ")");

/** Whether the call opening at `open` is a SUM standing as a value at the formula's top or in a SUM standing so,
 *  each answer kept in `known` so calls sharing ancestors walk them once. */
function sumStandsAsValue(tokens: readonly FormulaToken[], calls: ReadonlyMap<number, Call>, open: number, known: Map<number, boolean>): boolean {
  const walked: number[] = [];
  const at: { open: number | null; answer: boolean | undefined } = { open, answer: undefined };
  while (at.open !== null && at.answer === undefined) {
    const call = calls.get(at.open);
    const remembered = known.get(at.open);
    at.answer = remembered ?? (call === undefined || wordAt(tokens, call.name) !== VALUE_CALL || !isPlaced(tokens, call) ? false : undefined);
    if (remembered === undefined) walked.push(at.open);
    at.open = at.answer === undefined ? (call?.parent ?? null) : at.open;
  }
  const answer = at.answer ?? true;
  walked.forEach((each) => known.set(each, answer));
  return answer;
}

/** Whether `call` stands as a value at the formula's top or as an argument of a SUM standing so. */
const standsAsValue = (tokens: readonly FormulaToken[], calls: ReadonlyMap<number, Call>, call: Call, known: Map<number, boolean>): boolean =>
  isPlaced(tokens, call) && (call.parent === null || sumStandsAsValue(tokens, calls, call.parent, known));

/** The caught cell of the IFERROR named at `name`, when its whole first argument is one missing cell and it stands as a value. */
function caughtCellAt(
  tokens: readonly FormulaToken[],
  calls: ReadonlyMap<number, Call>,
  name: number,
  isSheet: (name: string) => boolean,
  known: Map<number, boolean>,
): Span | null {
  const call = calls.get(name + 1);
  if (call === undefined) return null;
  const from = solidAfter(tokens, call.open);
  const reference = referenceAt(tokens, from);
  if (!isMissingCell(reference, isSheet)) return null;
  const to = from + reference.length;
  return isOther(tokens[solidAfter(tokens, to - 1)], ",") && standsAsValue(tokens, calls, call, known) ? { from, to } : null;
}

/** Whether the bracket pair `call` holds a call's arguments: a permitted name written right before its `(`. */
const isCallBracket = (tokens: readonly FormulaToken[], call: Call): boolean => CALLS.has(wordAt(tokens, call.name) ?? "");

/** Whether each bracket pair opens a call or groups after an operator, comma, bracket or the start: none invokes a value. */
const opensPermitted = (tokens: readonly FormulaToken[], calls: ReadonlyMap<number, Call>): boolean =>
  [...calls.values()].every((call) => isCallBracket(tokens, call) || besideValue(tokens, solidBefore(tokens, call.open), "("));

/** Whether every comma separates a call's arguments: one in a bare bracket or at the top unites references. */
function commasInCalls(tokens: readonly FormulaToken[], calls: ReadonlyMap<number, Call>): boolean {
  const open: number[] = [];
  return tokens.every((token, index) => {
    if (isOther(token, "(")) open.push(index);
    if (isOther(token, ")")) open.pop();
    const enclosing = calls.get(open.at(-1) ?? -1);
    return !isOther(token, ",") || (enclosing !== undefined && isCallBracket(tokens, enclosing));
  });
}

/** The length of the run of spaces at `index` when it stands beside an operator, bracket, comma or the formula's
 *  edge, read once; 0 between two values, where it intersects them. */
function spaceRunLength(tokens: readonly FormulaToken[], index: number): number {
  const end = solidAfter(tokens, index - 1);
  return besideValue(tokens, index - 1, "(") || besideValue(tokens, end, ")") ? end - index : 0;
}

/** The tokens' length a permitted piece at `index` takes outside the caught cells: 0 for none. */
function pieceLength(tokens: readonly FormulaToken[], index: number): number {
  const token = tokens[index];
  if (token === undefined) return 0;
  if (isWhitespace(token)) return spaceRunLength(tokens, index);
  if (token.kind === "number") return 1;
  if (token.kind === "other") return OPERATORS.has(token.text) || PUNCTUATION.has(token.text) ? 1 : 0;
  if (CALLS.has(wordAt(tokens, index) ?? "") && isOther(tokens[index + 1], "(")) return 1;
  const reference = referenceAt(tokens, index);
  return isOwnCell(reference) ? reference.length : 0;
}

/** Whether every token outside `caught` is a permitted piece, and every IFERROR there opens a caught call. */
function piecesPermitted(tokens: readonly FormulaToken[], caught: readonly Span[], catchers: ReadonlySet<number>): boolean {
  const at = { index: 0, span: 0 };
  while (at.index < tokens.length) {
    const span = caught[at.span];
    if (span !== undefined && at.index === span.from) {
      at.index = span.to;
      at.span += 1;
      continue;
    }
    const length = pieceLength(tokens, at.index);
    if (length === 0 || runsTogether(tokens, at.index) || (wordAt(tokens, at.index) === CATCHER && !catchers.has(at.index))) return false;
    at.index += length;
  }
  return true;
}

/** The caught cells of `tokens` when the whole formula is written from the permitted pieces; null otherwise. */
function caughtCellsIn(tokens: readonly FormulaToken[], isSheet: (name: string) => boolean): Span[] | null {
  const calls = callsOf(tokens);
  if (calls === null || !opensPermitted(tokens, calls) || !commasInCalls(tokens, calls)) return null;
  const catcherNames = tokens.flatMap((_, index) => (wordAt(tokens, index) === CATCHER ? [index] : []));
  const known = new Map<number, boolean>();
  const caught = catcherNames.flatMap((index) => {
    const cell = caughtCellAt(tokens, calls, index, isSheet, known);
    return cell === null ? [] : [{ name: index, cell }];
  });
  if (caught.length === 0) return null;
  const cells = caught.map(({ cell }) => cell);
  return piecesPermitted(tokens, cells, new Set(caught.map(({ name }) => name))) ? cells : null;
}

/** `formula` with each caught missing sheet's cell read as `#REF!` when it is in the permitted shape; else as written. */
export function withCaughtMissingCellsAsErrors(formula: string, isSheet: (name: string) => boolean): string {
  if (!MAY_CATCH.test(formula)) return formula;
  const tokens = formulaTokens(formula, SPREADSHEET_ERRORS);
  const cells = caughtCellsIn(tokens, isSheet);
  if (cells === null) return formula;
  const pieces: string[] = [];
  const cursor = { at: 0 };
  cells.forEach(({ from, to }) => {
    pieces.push(textOf(tokens, cursor.at, from), CAUGHT_ERROR);
    cursor.at = to;
  });
  pieces.push(textOf(tokens, cursor.at, tokens.length));
  return pieces.join("");
}
