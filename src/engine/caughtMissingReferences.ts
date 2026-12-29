/**
 * The references to a missing sheet a formula writes, and IFERROR's first argument with each of them read on the
 * missing sheet's shadow (missingSheetShadows.ts): a private sheet whose cell there holds the reference written, so
 * every reader sees a filled cell answering #REF!, as a cell holding `=Missing!A1` would. Pure.
 */

import { formulaTokens, isOther, nextSolidToken, type FormulaToken } from "./formulaTokens";
import { pastBrackets, referenceAt, textOf, type FormulaReference, type ReferenceEnd } from "./formulaReferenceSpans";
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
const DEPTH_CHANGE: Readonly<Record<string, number>> = { "(": 1, "{": 1, ")": -1, "}": -1 };

/** The one sheet both ends of `reference` name, null for a span, a reference naming no sheet, or a whole column or row. */
function soleSheetArea(reference: FormulaReference): MissingSheetArea | null {
  const { start, end } = reference;
  const [sheet, ...more] = start.sheets;
  if (sheet === undefined || more.length > 0 || !isCellEnd(start)) return null;
  if (end !== null && (!isCellEnd(end) || (end.sheets.length > 0 && (end.sheets.length > 1 || end.sheets[0]?.toUpperCase() !== sheet.toUpperCase()))))
    return null;
  const last = end ?? start;
  const rows = [start.atom.row?.index ?? 0, last.atom.row?.index ?? 0];
  const columns = [start.atom.column?.index ?? 0, last.atom.column?.index ?? 0];
  return { sheet, startRow: Math.min(...rows), endRow: Math.max(...rows), startColumn: Math.min(...columns), endColumn: Math.max(...columns) };
}

const isCellEnd = (end: ReferenceEnd): boolean => end.atom.row !== undefined && end.atom.column !== undefined;

/** The area a reference at `index` writes on a sheet `isSheet` refuses, and the reference; null for anything else. */
function missingAreaAt(
  tokens: readonly FormulaToken[],
  index: number,
  isSheet: (name: string) => boolean,
): { area: MissingSheetArea; reference: FormulaReference } | null {
  const reference = referenceAt(tokens, index);
  const area = reference === null ? null : soleSheetArea(reference);
  return reference === null || area === null || isSheet(area.sheet) ? null : { area, reference };
}

/** Every area a formula's references write on a sheet `isSheet` refuses, wherever they stand; another workbook's are left out. */
export function missingSheetAreas(formula: string, isSheet: (name: string) => boolean): MissingSheetArea[] {
  const tokens = formulaTokens(formula, SPREADSHEET_ERRORS);
  const areas: MissingSheetArea[] = [];
  for (let index = 0; index < tokens.length;) {
    if (isOther(tokens[index], "[")) {
      index = pastBrackets(tokens, index);
      continue;
    }
    const found = missingAreaAt(tokens, index, isSheet);
    if (found !== null) areas.push(found.area);
    index += found?.reference.length ?? 1;
  }
  return areas;
}

/** Whether the word at `index` names IFERROR called, a `(` following it. */
const callsCatcherAt = (tokens: readonly FormulaToken[], index: number): boolean =>
  tokens[index]?.kind === "word" && tokens[index]?.text.toUpperCase() === CATCHER && isOther(nextSolidToken(tokens, index), "(");

/** Whether IFERROR is named anywhere but as a call: bound or passed by a name, which a call by that name may then not reach. */
const namesCatcherApart = (tokens: readonly FormulaToken[]): boolean =>
  tokens.some((token, index) => token.kind === "word" && token.text.toUpperCase() === CATCHER && !callsCatcherAt(tokens, index));

/** The index past the first argument of the call whose `(` is at `open`: its `,` or `)` at the call's own depth. */
function firstArgumentEnd(tokens: readonly FormulaToken[], open: number): number {
  let depth = 0;
  for (let index = open + 1; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (depth === 0 && (isOther(token, ",") || isOther(token, ")"))) return index;
    depth += token?.kind === "other" ? (DEPTH_CHANGE[token.text] ?? 0) : 0;
  }
  return tokens.length;
}

/** Which token ranges are IFERROR's first argument, as a flag per token. */
function caughtTokens(tokens: readonly FormulaToken[]): boolean[] {
  const caught = tokens.map(() => false);
  tokens.forEach((_, index) => {
    if (!callsCatcherAt(tokens, index)) return;
    const open = tokens.findIndex((token, at) => at > index && isOther(token, "("));
    caught.fill(true, open + 1, firstArgumentEnd(tokens, open));
  });
  return caught;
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
 * `formula` with every reference to a missing sheet inside IFERROR's first argument read on its shadow, `shadowOf`
 * naming the shadow sheet holding the area (null where none does, the reference then left as written). A formula
 * naming IFERROR other than as a call (a LET or LAMBDA name, a function passed) is left as written.
 */
export function withCaughtMissingSheetsShadowed(
  formula: string,
  isSheet: (name: string) => boolean,
  shadowOf: (area: MissingSheetArea) => string | null,
): string {
  const tokens = formulaTokens(formula, SPREADSHEET_ERRORS);
  if (!tokens.some((_, index) => callsCatcherAt(tokens, index)) || namesCatcherApart(tokens)) return formula;
  const caught = caughtTokens(tokens);
  const out: string[] = [];
  for (let index = 0; index < tokens.length;) {
    const step = shadowedStep(tokens, index, caught[index] === true, { isSheet, shadowOf });
    out.push(step.text);
    index = step.next;
  }
  return out.join("");
}

/** The text the tokens from `index` contribute, a caught reference to a missing sheet read on its shadow, and the index past them. */
function shadowedStep(
  tokens: readonly FormulaToken[],
  index: number,
  caught: boolean,
  sheets: { isSheet: (name: string) => boolean; shadowOf: (area: MissingSheetArea) => string | null },
): { text: string; next: number } {
  if (isOther(tokens[index], "[")) {
    const next = pastBrackets(tokens, index);
    return { text: textOf(tokens, index, next), next };
  }
  const found = caught ? missingAreaAt(tokens, index, sheets.isSheet) : null;
  const shadow = found === null ? null : sheets.shadowOf(found.area);
  if (found === null || shadow === null) return { text: tokens[index]?.text ?? "", next: index + 1 };
  return { text: shadowedText(tokens, index, found.reference, shadow), next: index + found.reference.length };
}
