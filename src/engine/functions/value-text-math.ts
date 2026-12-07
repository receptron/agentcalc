/**
 * The text VALUETOTEXT, ARRAYTOTEXT and ENCODEURL write. Pure.
 */

import { generalNumberText } from "../generalNumberText";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { isBlankElement } from "../blankElement";

/** VALUETOTEXT's and ARRAYTOTEXT's format: concise writes text as it is, strict quotes it. */
export type ValueTextFormat = "concise" | "strict";

const FORMAT_CODES: Readonly<Record<number, ValueTextFormat>> = { 0: "concise", 1: "strict" };

/** The format a number names, or null for any other number, a fraction included, as Microsoft documents. */
export const valueTextFormat = (code: number): ValueTextFormat | null => FORMAT_CODES[code] ?? null;

const QUOTE = '"';

/** Text in quotes, a quote inside it written twice, as a formula literal is. */
const quotedText = (text: string): string => `${QUOTE}${text.replaceAll(QUOTE, QUOTE + QUOTE)}${QUOTE}`;

/** One value as text: a number as General writes it, a logical as TRUE or FALSE, an error as its code,
 *  and text as it is, or quoted in the strict format. */
export function valueText(value: CellValue, format: ValueTextFormat): string {
  if (isSpreadsheetErrorValue(value)) return value.code;
  if (typeof value === "number") return generalNumberText(value);
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (isBlankElement(value)) return generalNumberText(0);
  return format === "strict" ? quotedText(value) : value;
}

const CONCISE_SEPARATOR = ", ";
const COLUMN_SEPARATOR = ",";
const ROW_SEPARATOR = ";";

/** Where a table's blank cells are: their places in reading order (row by row). */
export type BlankPlaces = ReadonlySet<number>;

const NO_BLANKS: BlankPlaces = new Set();

/** A table as text: concise, every element joined by `, `; strict, as an array constant `{a,b;c,d}`,
 *  where a blank cell is written as nothing (Excel: `{"alpha";;"gamma"}`) and empty text as `""`. */
export function arrayText(rows: readonly (readonly CellValue[])[], format: ValueTextFormat, blanks: BlankPlaces = NO_BLANKS): string {
  if (format === "concise") return rows.flatMap((row) => row.map((value) => valueText(value, format))).join(CONCISE_SEPARATOR);
  const width = rows[0]?.length ?? 0;
  const strictText = (value: CellValue, place: number): string => (blanks.has(place) ? "" : valueText(value, format));
  const body = rows.map((row, rowIndex) => row.map((value, column) => strictText(value, rowIndex * width + column)).join(COLUMN_SEPARATOR)).join(ROW_SEPARATOR);
  return `{${body}}`;
}

// The characters Excel's ENCODEURL keeps: RFC 3986's unreserved ones but the tilde, which Excel writes as %7E.
const UNRESERVED = /^[A-Za-z0-9\-_.]$/;
const HEX_RADIX = 16;
const BYTE_DIGITS = 2;

const percentByte = (byte: number): string => `%${byte.toString(HEX_RADIX).toUpperCase().padStart(BYTE_DIGITS, "0")}`;

/** Text with every character but the unreserved ones written as its UTF-8 bytes, `%XX` each. */
export function encodedUrl(text: string): string {
  const encoder = new TextEncoder();
  return Array.from(text, (character) => (UNRESERVED.test(character) ? character : Array.from(encoder.encode(character), percentByte).join(""))).join("");
}
