/**
 * A number written as text in a cell (`"15"`, `"1,200"`, `"25%"`, `"$1,000"`), read as a cell
 * entry reads it: the number every formula already reads there, and the format that shows it as it
 * was written. When no format of that shape writes it back exactly (`"15.0"`, `"1e3"`), it shows in
 * General, as Excel shows such an entry. A code (`"007"`, a 20-digit ID; see codeText.ts) is no
 * number. Pure.
 */

import { formatNumber } from "./formatter";
import { parseNumericString } from "./numericCoercion";
import { isCodeText } from "./codeText";

export interface WrittenNumber {
  value: number;
  /** The format that shows `value` as written, or null for General. */
  format: string | null;
}

const SHAPE = /^([-+]?)(\$?)([\d,]*)(?:\.(\d*))?\s*(%?)$/;

/** The format a written number's shape asks for: currency, grouping, decimals, percent. */
function shapeFormat(text: string): string | null {
  const [, , currency = "", whole = "", decimals, percent = ""] = SHAPE.exec(text) ?? [];
  if (whole === "" && decimals === undefined) return null;
  const integer = whole.includes(",") ? "#,##0" : "0";
  const fraction = decimals === undefined || decimals === "" ? "" : `.${"0".repeat(decimals.length)}`;
  return `${currency}${integer}${fraction}${percent}`;
}

const GENERAL_LOOKING = /^-?\d+(?:\.\d+)?$/;

/** `text` as a cell entry's number and format, or null for text that is no number. */
export function writtenNumber(text: string): WrittenNumber | null {
  if (text.trim() === "" || isCodeText(text)) return null;
  const parsed = parseNumericString(text);
  if (parsed === null) return null;
  // A cell holds no negative zero: "-0" is the 0 that A1+0 answers.
  const value = parsed + 0;
  const trimmed = text.trim();
  const format = shapeFormat(trimmed);
  if (format === null || formatNumber(value, format) !== trimmed) return { value, format: null };
  // A plain number General already writes the same way needs no format of its own.
  return GENERAL_LOOKING.test(trimmed) && String(value) === trimmed ? { value, format: null } : { value, format };
}
