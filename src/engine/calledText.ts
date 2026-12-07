/**
 * The names written in a formula's text, and what a call written after some text calls, read from the
 * text alone: a reference, a value that holds no function, or something that may answer one.
 */

import { stripOuterParens } from "./outerParens";
import { endOfStringLiteral } from "./expressionText";
import { isOnExcelGrid } from "./excelGrid";
import { ENGINE_NAMES } from "./boundNames";
import { bareSheetNameAt, UNQUOTED_SHEET_NAME } from "./sheetReference";
import { characterBefore, NAME_CHARACTERS, NAME_SOURCE } from "./nameCharacters";

/** A name written in a formula: a function's or a bound name, or a cell reference (`A1`, `$B$2`). */
export interface WrittenName {
  start: number;
  end: number;
  name: string;
  isReference: boolean;
  /** Where the `(` of its call is, or -1 when it is not called. */
  callOpen: number;
  /** The first character after it, spaces skipped. */
  followedBy: string;
}

const NAME_AT = new RegExp(NAME_SOURCE, "uy");
const CELL_AT = new RegExp(String.raw`\$?[A-Za-z]{1,3}\$?\d+(?![${NAME_CHARACTERS}])`, "uy");
const ERROR_AT = /#[A-Za-z0-9_/!?]*/y;
// A character before a name that makes it part of something longer: a number's exponent, a sheet's cell, a range's end.
const PART_OF_LONGER = new RegExp(String.raw`[${NAME_CHARACTERS}$!:#'"[\]]`, "u");
const LOGICAL = /^(?:TRUE|FALSE)$/i;

const matchAt = (pattern: RegExp, text: string, at: number): string | null => {
  pattern.lastIndex = at;
  return pattern.exec(text)?.[0] ?? null;
};

export const nextNonSpace = (text: string, from: number): number => {
  const offset = text.slice(from).search(/\S/);
  return offset === -1 ? text.length : from + offset;
};

/** The word written at `start`: a cell, a name, or a sheet's whole name where it runs on past them (`Sheet日!B1`). */
function wordAt(text: string, start: number): { word: string; isReference: boolean } | null {
  const written = matchAt(CELL_AT, text, start);
  // Past column XFD or row 1048576 a cell-like word is a name, not a reference.
  const cell = written !== null && isOnExcelGrid(written) ? written : null;
  const word = cell ?? matchAt(NAME_AT, text, start);
  const sheet = bareSheetNameAt(text, start);
  if (sheet !== null && sheet.length > (word?.length ?? 0)) return { word: sheet, isReference: false };
  return word === null ? null : { word, isReference: cell !== null };
}

/** The name written at `start`, or null when none starts there. */
function nameAt(text: string, start: number): WrittenName | null {
  if (PART_OF_LONGER.test(characterBefore(text, start))) return null;
  const written = wordAt(text, start);
  if (written === null) return null;
  const end = start + written.word.length;
  const after = nextNonSpace(text, end);
  return { start, end, name: written.word, isReference: written.isReference, callOpen: text[after] === "(" ? after : -1, followedBy: text[after] ?? "" };
}

/** Where scanning goes on after `at`: past quoted text, an error literal, or a name. */
function skipFrom(text: string, at: number, name: WrittenName | null): number {
  const char = text[at];
  if (char === '"' || char === "'") return endOfStringLiteral(text, at);
  if (char === "#") return at + (matchAt(ERROR_AT, text, at)?.length ?? 1);
  return name === null ? at + 1 : name.end;
}

/** Every name written in `text`, outside quoted text and error literals, in order. */
export function writtenNames(text: string): WrittenName[] {
  const names: WrittenName[] = [];
  const state = { at: 0 };
  while (state.at < text.length) {
    const char = text[state.at] ?? "";
    const name = char === '"' || char === "'" || char === "#" ? null : nameAt(text, state.at);
    if (name !== null) names.push(name);
    state.at = skipFrom(text, state.at, name);
  }
  return names;
}

/** Whether a written name stands alone as a value: not called, not a reference, a logical, a sheet's name or a range's start. */
export const isBareName = (written: WrittenName): boolean =>
  !written.isReference && written.callOpen === -1 && !"![:".includes(written.followedBy || " ") && !LOGICAL.test(written.name);

/** Whether a name may answer a function: a bare name, a LAMBDA, or a call of a name that is no function's. */
const mayAnswerFunction = (written: WrittenName, isFunctionName: (name: string) => boolean): boolean => {
  if (isBareName(written)) return true;
  if (written.callOpen === -1 || written.isReference) return false;
  const name = written.name.toUpperCase();
  return name === "LAMBDA" || !(isFunctionName(name) || ENGINE_NAMES.has(name));
};

const SHEET = String.raw`(?:${UNQUOTED_SHEET_NAME}!|'(?:[^']|'')+'!)?`;
const CELL = "\\$?[A-Za-z]{1,3}\\$?\\d+";
const REFERENCE_TEXT = new RegExp(`^${SHEET}(${CELL})(?::(${CELL}))?$`, "u");

/** Whether `text` is a cell or range on Excel's grid, on a sheet or not (`A1`, `Sheet1!A1:B2`); past the grid it is a name. */
const isReferenceText = (text: string): boolean => {
  const [, start, end] = REFERENCE_TEXT.exec(text) ?? [];
  return start !== undefined && isOnExcelGrid(start) && (end === undefined || isOnExcelGrid(end));
};

/** What a call written after some text calls: a reference, a value that holds no function, or something else,
 *  which may answer one. */
export type CalledKind = "reference" | "value" | "other";

/** What a call written after `text` calls. A value has no LAMBDA, no bare name and no call of a name that is not a
 *  function's (`isFunctionName`) in it: `5`, `N((1))`, a held value. */
export function calledTextKind(text: string, isFunctionName: (name: string) => boolean): CalledKind {
  const inner = stripOuterParens(text);
  if (isReferenceText(inner)) return "reference";
  return writtenNames(inner).some((written) => mayAnswerFunction(written, isFunctionName)) ? "other" : "value";
}
