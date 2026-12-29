/**
 * The references to a missing sheet IFERROR's first argument writes, and the formula with each of them read on the
 * missing sheet's shadow (missingSheetShadows.ts): a private sheet whose cell there holds the reference written, so
 * every reader sees a filled cell answering #REF!, as a cell holding `=Missing!A1` would. Pure.
 */

import { formulaTokens, isOther, isWhitespace, matchAt, otherText, QUOTED, type FormulaToken } from "./formulaTokens";
import { closingBracket, isCellLike, pastBrackets, referenceAt, textOf, type FormulaReference, type ReferenceEnd } from "./formulaReferenceSpans";
import { closingBracket as closingTextBracket } from "./structuredReferenceSyntax";
import { sameSheetName, writtenSheetPrefix } from "./sheetNames";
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
// What may stand just before and just after a reference rewritten, besides a `:` opening a call (`A1:INDEX(…)`). Beside
// anything else (`:`, `.`, `!`, `#`, a word) it may be one end of a longer reference, a span or a trimmed range, which is
// left as written.
const BEFORE_REFERENCE: ReadonlySet<string> = new Set(["(", ",", ";", "{", "+", "-", "*", "/", "^", "&", "=", "<", ">", "@"]);
const AFTER_REFERENCE: ReadonlySet<string> = new Set([")", ",", ";", "}", "+", "-", "*", "/", "^", "&", "=", "<", ">", "%"]);
const BLANK = "_";

/** The one sheet both ends of `reference` name, null for a span, another workbook's sheet, or a whole column or row. */
function soleSheetArea(reference: FormulaReference): MissingSheetArea | null {
  const { start, end } = reference;
  const [sheet, ...more] = start.sheets;
  if (sheet === undefined || more.length > 0 || BOOK_QUALIFIED.test(sheet) || !isCellEnd(start)) return null;
  if (end !== null && (!isCellEnd(end) || !endNamesSheet(end, sheet))) return null;
  const last = end ?? start;
  const rows = [start.atom.row?.index ?? 0, last.atom.row?.index ?? 0];
  const columns = [start.atom.column?.index ?? 0, last.atom.column?.index ?? 0];
  return { sheet, startRow: Math.min(...rows), endRow: Math.max(...rows), startColumn: Math.min(...columns), endColumn: Math.max(...columns) };
}

const isCellEnd = (end: ReferenceEnd): boolean => end.atom.row !== undefined && end.atom.column !== undefined;

/** Whether a range's second end names no sheet or `sheet` alone, as the workbook matches names. */
const endNamesSheet = (end: ReferenceEnd, sheet: string): boolean => {
  const [named, ...more] = end.sheets;
  return named === undefined || (more.length === 0 && sameSheetName(named, sheet));
};

/** The nearest token before `index` that is not whitespace, found without copying the tokens. */
function solidIndexBefore(tokens: readonly FormulaToken[], index: number): number {
  for (let at = index - 1; at >= 0; at -= 1) {
    const token = tokens[at];
    if (token !== undefined && !isWhitespace(token)) return at;
  }
  return -1;
}

/** The index of the nearest token after `index` that is not whitespace, or the tokens' length; found without copying them. */
function solidIndexAfter(tokens: readonly FormulaToken[], index: number): number {
  const at = { index: index + 1 };
  const blankAt = (position: number): boolean => {
    const token = tokens[position];
    return token !== undefined && isWhitespace(token);
  };
  while (blankAt(at.index)) at.index += 1;
  return at.index;
}

const solidAfter = (tokens: readonly FormulaToken[], index: number): FormulaToken | undefined => tokens[solidIndexAfter(tokens, index)];

/** Whether the token at `index` names a call no calculation reads away, a range's computed end and never part of a written reference. */
function opensCall(tokens: readonly FormulaToken[], index: number): boolean {
  const token = tokens[index];
  return token?.kind === "word" && !READ_AWAY_CALL.test(token.text) && isOther(solidAfter(tokens, index), "(");
}

/** Whether the brackets closing at token `at` and after are followed by a `:`; read away, they would leave the reference one
 *  end of a range. */
function closedBeforeColon(tokens: readonly FormulaToken[], at: number): boolean {
  const next = { index: at };
  while (isOther(tokens[next.index], ")")) next.index = solidIndexAfter(tokens, next.index);
  return next.index !== at && isOther(tokens[next.index], ":");
}

/** Whether the operand ending before token `to` ends there: nothing, an operator or bracket not closing before a `:`, or a
 *  `:` opening a call follows. */
function endsOperand(tokens: readonly FormulaToken[], to: number): boolean {
  const at = solidIndexAfter(tokens, to - 1);
  const after = tokens[at];
  if (after === undefined) return true;
  if (AFTER_REFERENCE.has(otherText(after) ?? "")) return !closedBeforeColon(tokens, at);
  return isOther(after, ":") && opensCall(tokens, solidIndexAfter(tokens, at));
}

/** Whether tokens `from` up to `to` stand as a whole operand: an operator or bracket on each side. */
// The call a calculation reads away as `@` (implicitIntersection.ts), leaving its argument where the call stood.
const READ_AWAY_CALL = /^(?:_xlfn\.)?SINGLE$/i;

/** Whether the token at `index` is a wrapper a calculation may read away: a `(`, an `@`, or SINGLE's name. */
const wrapsNext = (tokens: readonly FormulaToken[], index: number): boolean => {
  const token = tokens[index];
  return isOther(token, "(") || isOther(token, "@") || (token?.kind === "word" && READ_AWAY_CALL.test(token.text) && isOther(solidAfter(tokens, index), "("));
};

/** Whether the wrappers opening just before token `from` follow a `:`; read away, they would leave the reference one
 *  end of a span or a range. */
function wrappedAfterColon(tokens: readonly FormulaToken[], from: number): boolean {
  const at = { index: solidIndexBefore(tokens, from) };
  while (wrapsNext(tokens, at.index)) at.index = solidIndexBefore(tokens, at.index);
  return isOther(tokens[at.index], ":");
}

const standsAlone = (tokens: readonly FormulaToken[], from: number, to: number): boolean =>
  BEFORE_REFERENCE.has(otherText(tokens[solidIndexBefore(tokens, from)]) ?? "") && !wrappedAfterColon(tokens, from) && endsOperand(tokens, to);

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
  tokens.some((token, index) => isCatcherWord(token) && !isOther(solidAfter(tokens, index), "("));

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
  const area = reference === null || !standsAlone(tokens, index, index + length) ? null : soleSheetArea(reference);
  return { from: index, to: index + length, reference, area: area === null || isSheet(area.sheet) ? null : area };
}

/** The end of the piece of `formula` at `start` kept as written: a text or a quoted sheet name whole, else one character. */
function keptPieceEnd(formula: string, start: number): number {
  const quote = QUOTED[formula[start] ?? ""];
  return start + (quote === undefined ? 1 : (matchAt(quote, formula, start)?.length ?? 1));
}

/** `formula` with the text inside each `[…]` run blanked, its length kept: a table's column (`T[Q'#1]`) may write a
 *  quote the tokens would otherwise read as a sheet name running past the bracket. */
export function withBracketRunsBlanked(formula: string): string {
  if (!formula.includes("[")) return formula;
  const pieces: string[] = [];
  const cursor = { at: 0 };
  while (cursor.at < formula.length) {
    const opens = formula[cursor.at] === "[";
    const close = opens ? closingTextBracket(formula, cursor.at) : -1;
    // An unclosed `[` closes nothing after it either, so the rest is kept whole rather than searched again.
    const end = opens && close < 0 ? formula.length : close < 0 ? keptPieceEnd(formula, cursor.at) : close + 1;
    pieces.push(close < 0 ? formula.slice(cursor.at, end) : `[${BLANK.repeat(close - cursor.at - 1)}]`);
    cursor.at = end;
  }
  return pieces.join("");
}

/** `formula`'s tokens, read with its bracket runs blanked and each token's text then taken from `formula` again. */
function scannedTokens(formula: string): FormulaToken[] {
  const cursor = { at: 0 };
  return formulaTokens(withBracketRunsBlanked(formula), SPREADSHEET_ERRORS).map((token) => {
    const text = formula.slice(cursor.at, cursor.at + token.text.length);
    cursor.at += token.text.length;
    return { ...token, text };
  });
}

/** A formula's steps, or null for one calling no IFERROR or naming it other than as a call (a LET or LAMBDA name, a function passed). */
function catchingSteps(formula: string, isSheet: (name: string) => boolean): { tokens: FormulaToken[]; steps: ScanStep[] } | null {
  if (!MAY_CATCH.test(formula)) return null;
  const tokens = scannedTokens(formula);
  const caught = caughtTokens(tokens);
  if (!caught.includes(true) || namesCatcherApart(tokens)) return null;
  const steps: ScanStep[] = [];
  for (let index = 0; index < tokens.length; index = steps[steps.length - 1]?.to ?? tokens.length)
    steps.push(stepAt(tokens, index, caught[index] === true, isSheet));
  return { tokens, steps };
}

/** Every area IFERROR's first argument writes on a sheet `isSheet` refuses, as a whole operand naming one sheet's cells (standsAlone, soleSheetArea). */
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
