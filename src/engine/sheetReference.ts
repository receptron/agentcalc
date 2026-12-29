/**
 * Reading the sheet out of a sheet-qualified reference: `Data!A1`, `'My Sheet'!A1:B2`, and a
 * quoted name holding an apostrophe written twice, as Excel writes it (`'It''s'!A1` names It's).
 */

import { characterBefore, NAME_CHARACTERS, NAME_SOURCE, WORD_CHARACTERS } from "./nameCharacters";

/** A sheet name Excel lets you write without quotes is spelled as any other name (`基準!B1`, `Sheet_1!B1`),
 *  so `基準!B1` and `基準!A:A` reach the same sheet. Its characters after the first, for a character class: */
export const UNQUOTED_SHEET_NAME_CHARACTERS = NAME_CHARACTERS;
export const UNQUOTED_SHEET_NAME = NAME_SOURCE;
/** A character that continues a name, so a word touching it is part of something longer. */
export const NAME_CHARACTER = `[${WORD_CHARACTERS}]`;

// The sheet name (quoted, with `''` inside, or plain), then `!` and the reference.
const SHEET_QUALIFIED_REF = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/;

/** A reference split from the sheet it names. */
export interface SheetQualifiedReference {
  sheetName: string;
  ref: string;
}

/** The sheet a reference names and the reference within it, or null when it names no sheet. */
export function splitSheetReference(fullRef: string): SheetQualifiedReference | null {
  const [, quotedName, plainName, ref] = fullRef.match(SHEET_QUALIFIED_REF) ?? [];
  const sheetName = quotedName === undefined ? plainName : quotedName.replace(/''/g, "'");
  return sheetName === undefined || ref === undefined ? null : { sheetName, ref };
}

const WRITTEN_SHEET_PREFIX = new RegExp(String.raw`^(?:'(?:[^']|'')+'|${UNQUOTED_SHEET_NAME})!$`, "u");

/** Whether `prefix` (up to and with its `!`) is a sheet as a reference can write it, or no sheet. */
export const isWrittenSheetPrefix = (prefix: string): boolean => prefix === "" || WRITTEN_SHEET_PREFIX.test(prefix);

/** The index just past the closing quote of the sheet name that opens at `start` (a `'`), a
 *  doubled `''` inside it read as part of the name; -1 when the name never closes. */
export function endOfQuotedSheetName(text: string, start: number): number {
  const close = text.indexOf("'", start + 1);
  if (close === -1) return -1;
  return text[close + 1] === "'" ? endOfQuotedSheetName(text, close + 1) : close + 1;
}

// An unquoted name that is a cell reference is one: Excel writes such a sheet name in quotes.
const CELL_LIKE = /^\$?[A-Za-z]{1,3}\$?\d+$/;

/** Whether an unquoted name written as an end of a 3-D span reads as a cell instead (`Q1` of `Q1:Q3!B2`). */
export const isCellLikeSpanEnd = (name: string): boolean => CELL_LIKE.test(name);

const UNQUOTED_SHEET_NAME_AT = new RegExp(UNQUOTED_SHEET_NAME, "uy");
const SHEET_NAME_END_AT = new RegExp(String.raw`(?::${UNQUOTED_SHEET_NAME})?!`, "uy");
const CONTINUES_NAME = new RegExp(`[${UNQUOTED_SHEET_NAME_CHARACTERS}]`, "u");

/** The unquoted sheet name written at `start`, whole, when its `!` follows (`Z0日` of `Z0日!B1`) or it opens a
 *  3-D span (`Jan` of `Jan:Mar!B1`); null otherwise, and inside a longer name. */
export function bareSheetNameAt(text: string, start: number): string | null {
  if (CONTINUES_NAME.test(characterBefore(text, start))) return null;
  UNQUOTED_SHEET_NAME_AT.lastIndex = start;
  const name = UNQUOTED_SHEET_NAME_AT.exec(text)?.[0];
  if (name === undefined) return null;
  SHEET_NAME_END_AT.lastIndex = start + name.length;
  return SHEET_NAME_END_AT.test(text) ? name : null;
}
