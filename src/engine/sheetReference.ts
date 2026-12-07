/**
 * Reading the sheet out of a sheet-qualified reference: `Data!A1`, `'My Sheet'!A1:B2`, and a
 * quoted name holding an apostrophe written twice, as Excel writes it (`'It''s'!A1` names It's).
 */

/** A sheet name Excel lets you write without quotes: letters of any script, digits, `_` and `.`,
 *  not starting with a digit (`基準!B1`, `Sheet_1!B1`). Every reader of a reference uses this one
 *  rule, with the `u` flag, so `基準!B1` and `基準!A:A` reach the same sheet. */
/** The characters after the first of an unquoted sheet name, for a character class. */
export const UNQUOTED_SHEET_NAME_CHARACTERS = String.raw`\p{L}\p{N}_.`;
export const UNQUOTED_SHEET_NAME = String.raw`[\p{L}_][${UNQUOTED_SHEET_NAME_CHARACTERS}]*`;
/** A character that continues a name, so a word touching it is part of something longer. */
export const NAME_CHARACTER = String.raw`[\p{L}\p{N}_]`;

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

const UNQUOTED_SHEET_NAME_AT = new RegExp(UNQUOTED_SHEET_NAME, "uy");
const SHEET_NAME_END_AT = new RegExp(String.raw`(?::${UNQUOTED_SHEET_NAME})?!`, "uy");
const CONTINUES_NAME = new RegExp(`[${UNQUOTED_SHEET_NAME_CHARACTERS}]`, "u");

/** The unquoted sheet name written at `start`, whole, when its `!` follows (`Z0日` of `Z0日!B1`) or it opens a
 *  3-D span (`Jan` of `Jan:Mar!B1`); null otherwise, and inside a longer name. */
export function bareSheetNameAt(text: string, start: number): string | null {
  if (CONTINUES_NAME.test(text[start - 1] ?? "")) return null;
  UNQUOTED_SHEET_NAME_AT.lastIndex = start;
  const name = UNQUOTED_SHEET_NAME_AT.exec(text)?.[0];
  if (name === undefined) return null;
  SHEET_NAME_END_AT.lastIndex = start + name.length;
  return SHEET_NAME_END_AT.test(text) ? name : null;
}
