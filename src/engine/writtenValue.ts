/**
 * Whether a text is one value written out, which can answer no reference: a number, a string in double quotes, a
 * logical or an error code. Pure.
 */

import { isLoneLiteral } from "./stringLiterals";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const NUMBER = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const LOGICAL = /^(?:TRUE|FALSE)$/i;

/** Whether `text`, spaces aside, is a number, a double-quoted string, a logical or an error code. */
export function isWrittenValue(text: string): boolean {
  const value = text.trim();
  if (NUMBER.test(value) || LOGICAL.test(value)) return true;
  return (value.startsWith('"') && isLoneLiteral(value)) || SPREADSHEET_ERRORS.some((error) => error.toUpperCase() === value.toUpperCase());
}
