/**
 * CHAR, CODE, UNICHAR, UNICODE, CLEAN and REPT. CHAR and CODE number characters 1–255 as Excel for
 * Windows does, by the Windows-1252 table: it agrees with Unicode except at 128–159, where it holds
 * € ‚ ƒ „ … and the like. Past that table they number by JIS X 0208, as ja-JP Excel does, and CODE
 * numbers a half-width katakana by its cp932 single byte, as ja-JP Excel does.
 */

import { jisTable } from "../jisX0208Runtime";
import { NA_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

/** The longest text a cell holds in Excel; a longer answer is #VALUE!. */
export const MAX_TEXT_LENGTH = 32767;
const MAX_CHAR_CODE = 255;
const MAX_CODE_POINT = 0x10ffff;
// The code of "_", as Mac Excel answers (en-US and ja-JP); Windows answers that of "?". Locale splits follow Mac ja-JP.
const UNKNOWN_CHARACTER_CODE = 95;
const FIRST_PRINTABLE = 32;
// cp932 writes U+FF61–U+FF9F (｡ to ﾟ) as the single bytes 0xA1–0xDF, in order.
const FIRST_HALFWIDTH_KATAKANA = 0xff61;
const LAST_HALFWIDTH_KATAKANA = 0xff9f;
const FIRST_CP932_KATAKANA_BYTE = 0xa1;

// Windows-1252 at 128–159; a code it leaves undefined stands for the same Unicode character.
const WINDOWS_1252_HIGH: Readonly<Record<number, number>> = {
  128: 0x20ac,
  130: 0x201a,
  131: 0x0192,
  132: 0x201e,
  133: 0x2026,
  134: 0x2020,
  135: 0x2021,
  136: 0x02c6,
  137: 0x2030,
  138: 0x0160,
  139: 0x2039,
  140: 0x0152,
  142: 0x017d,
  145: 0x2018,
  146: 0x2019,
  147: 0x201c,
  148: 0x201d,
  149: 0x2022,
  150: 0x2013,
  151: 0x2014,
  152: 0x02dc,
  153: 0x2122,
  154: 0x0161,
  155: 0x203a,
  156: 0x0153,
  158: 0x017e,
  159: 0x0178,
};
const CODE_OF_CODE_POINT = new Map(Object.entries(WINDOWS_1252_HIGH).map(([code, point]) => [point, Number(code)]));

/** CHAR: the character numbered `value` (truncated) in Windows-1252 for 1–255, else in JIS X 0208;
 *  #VALUE! for a number neither table holds. */
export function characterOfCode(value: number): string | SpreadsheetError {
  const code = Math.trunc(value);
  if (code >= 1 && code <= MAX_CHAR_CODE) return String.fromCodePoint(WINDOWS_1252_HIGH[code] ?? code);
  return jisTable().characterOfCode.get(code) ?? VALUE_ERROR;
}

/** The Windows-1252 number of a code point, or undefined where the table lacks it. */
function windows1252Code(point: number): number | undefined {
  const mapped = CODE_OF_CODE_POINT.get(point);
  if (mapped !== undefined) return mapped;
  return point <= MAX_CHAR_CODE && WINDOWS_1252_HIGH[point] === undefined ? point : undefined;
}

/** The cp932 single byte of a half-width katakana, or undefined for any other code point. */
const halfwidthKatakanaCode = (point: number): number | undefined =>
  point >= FIRST_HALFWIDTH_KATAKANA && point <= LAST_HALFWIDTH_KATAKANA ? point - FIRST_HALFWIDTH_KATAKANA + FIRST_CP932_KATAKANA_BYTE : undefined;

/** CODE: the first character's Windows-1252 number, else its cp932 byte for a half-width katakana, else its
 *  JIS X 0208 code; the code of `_` for one no table holds, #VALUE! for "". CHAR keeps 161–223 as Windows-1252,
 *  so CHAR(CODE("ｱ")) is ±. */
export function codeOfFirstCharacter(text: string): number | SpreadsheetError {
  const point = text.codePointAt(0);
  if (point === undefined) return VALUE_ERROR;
  const jisCode = (): number => jisTable().codeOfCharacter.get(String.fromCodePoint(point)) ?? UNKNOWN_CHARACTER_CODE;
  return windows1252Code(point) ?? halfwidthKatakanaCode(point) ?? jisCode();
}

/** UNICHAR: the character at a code point; 0 or past U+10FFFF is #VALUE!, and a surrogate (half of
 *  a pair, no character alone) #N/A, as Microsoft's page has it. */
export function characterOfCodePoint(value: number): string | SpreadsheetError {
  const point = Math.trunc(value);
  if (!(point >= 1 && point <= MAX_CODE_POINT)) return VALUE_ERROR;
  const isSurrogate = point >= 0xd800 && point <= 0xdfff;
  return isSurrogate ? NA_ERROR : String.fromCodePoint(point);
}

/** UNICODE: the code point of the first character; #VALUE! for "". */
export const codePointOfFirstCharacter = (text: string): number | SpreadsheetError => text.codePointAt(0) ?? VALUE_ERROR;

/** TRIM: `text` without spaces (32) at its ends and with one of each run of them inside. Every other
 *  character is kept, the non-breaking space, tabs and line breaks among them, as in Excel. */
export const withoutExtraSpaces = (text: string): string =>
  text
    .split(" ")
    .filter((piece) => piece !== "")
    .join(" ");

/** CLEAN: `text` without the control characters 0–31. */
export const withoutControlCharacters = (text: string): string =>
  Array.from(text)
    .filter((char) => (char.codePointAt(0) ?? 0) >= FIRST_PRINTABLE)
    .join("");

/** REPT: `text` `times` (truncated) over; a negative count or an answer too long for a cell is #VALUE!. */
export function repeated(text: string, times: number): string | SpreadsheetError {
  const count = Math.trunc(times);
  if (!(count >= 0) || text.length * count > MAX_TEXT_LENGTH) return VALUE_ERROR;
  // Empty text repeated any number of times is empty; String.repeat throws for a huge count.
  return text === "" ? "" : text.repeat(count);
}
