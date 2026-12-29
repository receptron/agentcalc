/**
 * The references to a missing sheet IFERROR's first argument writes, and the formula with each of them read on the
 * missing sheet's shadow (missingSheetShadows.ts): a private sheet whose cell there holds the reference written, so
 * every reader sees a filled cell answering #REF!, as a cell holding `=Missing!A1` would. Pure.
 */

import { formulaTokens, isOther, isWhitespace, nextSolidToken, type FormulaToken } from "./formulaTokens";
import { closingBracket, isCellLike, pastBrackets, referenceAt, textOf, type FormulaReference, type ReferenceEnd } from "./formulaReferenceSpans";
import { writtenSheetPrefix } from "./sheetNames";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

/** A rectangle of cells on one missing sheet, rows and columns 1-based. */
export interface MissingSheetArea {
  sheet: string;
  startRow: number;
  endRow: number;
  startColumn: number;
  endColumn: number;
}

const CATCHER = "IFERROR";
const MAY_CATCH = /iferror/i;
// Brackets in a sheet's name qualify it by another workbook (`'[Book.xlsx]Data'!A1`), which no sheet of this one is.
const BOOK_QUALIFIED = /[[\]]/;

/** The one sheet both ends of `reference` name, null for a span, another workbook's sheet, or a whole column or row. */
function soleSheetArea(reference: FormulaReference): MissingSheetArea | null {
  const { start, end } = reference;
  const [sheet, ...more] = start.sheets;
  if (sheet === undefined || more.length > 0 || BOOK_QUALIFIED.test(sheet) || !isCellEnd(start)) return null;
  if (end !== null && (!isCellEnd(end) || (end.sheets.length > 0 && (end.sheets.length > 1 || end.sheets[0]?.toUpperCase() !== sheet.toUpperCase()))))
    return null;
  const last = end ?? start;
  const rows = [start.atom.row?.index ?? 0, last.atom.row?.index ?? 0];
  const columns = [start.atom.column?.index ?? 0, last.atom.column?.index ?? 0];
  return { sheet, startRow: Math.min(...rows), endRow: Math.max(...rows), startColumn: Math.min(...columns), endColumn: Math.max(...columns) };
}

const isCellEnd = (end: ReferenceEnd): boolean => end.atom.row !== undefined && end.atom.column !== undefined;

/** The reference at `index` and the tokens it takes; a cell-like word just before `!` is its sheet (`Q1!A1`), as a calculation reads it. */
function referenceFrom(tokens: readonly FormulaToken[], index: number): { reference: FormulaReference | null; length: number } {
  const word = tokens[index];
  if (word === undefined || !isCellLike(word) || !isOther(tokens[index + 1], "!")) {
    const reference = referenceAt(tokens, index);
    return { reference, length: reference?.length ?? 1 };
  }
  const rest = referenceAt(tokens, index + 2);
  const length = 2 + (rest?.length ?? 0);
  if (rest === null || rest.start.prefix !== "" || isOther(tokens[index + length], "!")) return { reference: null, length };
  return { reference: { ...rest, start: { ...rest.start, prefix: `${word.text}!`, sheets: [word.text] }, length }, length };
}

const isCatcherWord = (token: FormulaToken | undefined): boolean => token?.kind === "word" && token.text.toUpperCase() === CATCHER;

/** Whether IFERROR is named anywhere but as a call: bound or passed by a name, which a call by that name may then not reach. */
const namesCatcherApart = (tokens: readonly FormulaToken[]): boolean =>
  tokens.some((token, index) => isCatcherWord(token) && !isOther(nextSolidToken(tokens, index), "("));

/** The brackets open at a token, each marked when it opens IFERROR's first argument still being read; the last solid
 *  token; and the end of the `[…]` run being passed, whose text (a table's column, another workbook) opens nothing. */
interface BracketState {
  frames: boolean[];
  catching: number;
  previous: FormulaToken | undefined;
  runEnd: number;
}

/** Whether `token` stands in IFERROR's first argument, `state` moved past it. */
function caughtAt(token: FormulaToken, state: BracketState): boolean {
  const before = state.catching > 0;
  if (token.kind !== "other") return before;
  if (token.text === "(" || token.text === "{") {
    const opensCatch = token.text === "(" && isCatcherWord(state.previous);
    state.frames.push(opensCatch);
    state.catching += opensCatch ? 1 : 0;
    return before;
  }
  if (token.text === "," && state.frames.at(-1) === true) {
    state.frames[state.frames.length - 1] = false;
    state.catching -= 1;
  }
  if ((token.text === ")" || token.text === "}") && state.frames.pop() === true) state.catching -= 1;
  return state.catching > 0;
}

/** Whether each token stands in IFERROR's first argument, told in one pass over the brackets. */
function caughtTokens(tokens: readonly FormulaToken[]): boolean[] {
  const state: BracketState = { frames: [], catching: 0, previous: undefined, runEnd: 0 };
  return tokens.map((token, index) => {
    if (index < state.runEnd) return state.catching > 0;
    if (isOther(token, "[")) {
      state.runEnd = closingBracket(tokens, index);
      state.previous = tokens[state.runEnd - 1];
      return state.catching > 0;
    }
    const caught = caughtAt(token, state);
    if (!isWhitespace(token)) state.previous = token;
    return caught;
  });
}

/** Tokens `from` up to `to` of a formula: a reference IFERROR's first argument writes, with its area on a missing sheet; or other text. */
interface ScanStep {
  from: number;
  to: number;
  reference: FormulaReference | null;
  area: MissingSheetArea | null;
}

/** The step at `index`: a bracketed run, a caught reference, or one token. */
function stepAt(tokens: readonly FormulaToken[], index: number, caught: boolean, isSheet: (name: string) => boolean): ScanStep {
  if (isOther(tokens[index], "[")) return { from: index, to: pastBrackets(tokens, index), reference: null, area: null };
  if (!caught) return { from: index, to: index + 1, reference: null, area: null };
  const { reference, length } = referenceFrom(tokens, index);
  const area = reference === null ? null : soleSheetArea(reference);
  return { from: index, to: index + length, reference, area: area === null || isSheet(area.sheet) ? null : area };
}

/** A formula's steps, or null for one calling no IFERROR or naming it other than as a call (a LET or LAMBDA name, a function passed). */
function catchingSteps(formula: string, isSheet: (name: string) => boolean): { tokens: FormulaToken[]; steps: ScanStep[] } | null {
  if (!MAY_CATCH.test(formula)) return null;
  const tokens = formulaTokens(formula, SPREADSHEET_ERRORS);
  const caught = caughtTokens(tokens);
  if (!caught.includes(true) || namesCatcherApart(tokens)) return null;
  const steps: ScanStep[] = [];
  for (let index = 0; index < tokens.length; index = steps[steps.length - 1]?.to ?? tokens.length)
    steps.push(stepAt(tokens, index, caught[index] === true, isSheet));
  return { tokens, steps };
}

/** Every area IFERROR's first argument writes on a sheet `isSheet` refuses; spans, whole columns or rows and other workbooks' are left out. */
export function caughtMissingSheetAreas(formula: string, isSheet: (name: string) => boolean): MissingSheetArea[] {
  return catchingSteps(formula, isSheet)?.steps.flatMap((step) => step.area ?? []) ?? [];
}

/** A reference's text with each end's sheet prefix written as `shadow`'s. */
function shadowedText(tokens: readonly FormulaToken[], index: number, reference: FormulaReference, shadow: string): string {
  const prefix = writtenSheetPrefix([shadow]);
  const afterPrefix = textOf(tokens, index, index + reference.length).slice(reference.start.prefix.length);
  const { end, separator } = reference;
  if (end === null || end.prefix === "") return prefix + afterPrefix;
  const endAtom = tokens[index + reference.length - 1]?.text ?? "";
  const startAtom = afterPrefix.slice(0, afterPrefix.length - separator.length - end.prefix.length - endAtom.length);
  return `${prefix}${startAtom}${separator}${prefix}${endAtom}`;
}

/**
 * `formula` with every reference `caughtMissingSheetAreas` finds read on its shadow, `shadowOf` naming the shadow sheet
 * holding the area (null where none does, the reference then left as written).
 */
export function withCaughtMissingSheetsShadowed(
  formula: string,
  isSheet: (name: string) => boolean,
  shadowOf: (area: MissingSheetArea) => string | null,
): string {
  const scanned = catchingSteps(formula, isSheet);
  if (scanned === null) return formula;
  const { tokens, steps } = scanned;
  return steps
    .map(({ from, to, reference, area }) => {
      const shadow = area === null ? null : shadowOf(area);
      return shadow === null || reference === null ? textOf(tokens, from, to) : shadowedText(tokens, from, reference, shadow);
    })
    .join("");
}
