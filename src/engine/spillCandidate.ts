/**
 * References told from their text alone: a bare range (`A1:B3`, `A:A`, `Data!A1:B3`) or a single
 * cell. Which formulas may spill is decided from the text too (arrayExpression.ts).
 */

import { formulaTokens } from "./formulaTokens";
import { wholeReference } from "./rangeOperands";
import { splitSheetReference, UNQUOTED_SHEET_NAME } from "./sheetReference";

const CELL = String.raw`\$?[A-Z]+\$?\d+`;
const CELL_RANGE = new RegExp(`^${CELL}:${CELL}$`, "i");
const SINGLE_CELL = new RegExp(`^${CELL}$`, "i");
const WHOLE_COLUMNS = /^\$?[A-Z]+:\$?[A-Z]+$/i;
const WHOLE_ROWS = /^\$?\d+:\$?\d+$/;
const PLAIN_SHEET_NAME = new RegExp(`^${UNQUOTED_SHEET_NAME}$`, "u");

const hasRangeShape = (body: string): boolean => CELL_RANGE.test(body) || WHOLE_COLUMNS.test(body) || WHOLE_ROWS.test(body);

/** Whether `text`, a range by its shape, is one to the range-operand classifier: an end that is a logical
 *  (`TRUE:TRUE`) or past the grid makes it none. */
const isRangeText = (text: string, body: string): boolean => hasRangeShape(body) && wholeReference(formulaTokens(text)) !== null;

/** The reference part of `text` — after a sheet name that can be written there (`Data!`,
 *  `'My Sheet'!`) — or null when what stands before the `!` is no sheet name (`1+Data!A1`). */
function referenceBody(text: string): string | null {
  if (!text.includes("!")) return text;
  const qualified = splitSheetReference(text);
  if (!qualified) return null;
  return text.startsWith("'") || PLAIN_SHEET_NAME.test(qualified.sheetName) ? qualified.ref : null;
}

/** Whether `text` is nothing but a range reference, perhaps on a named sheet: `A1:B3`, `$A$1:$B$3`,
 *  `A:A`, `1:3`, `Data!A1:B3`, `'My Sheet'!A1:B3`. */
export function isSoleRangeReference(text: string): boolean {
  const body = referenceBody(text.trim());
  return body !== null && isRangeText(text, body);
}

/** Whether `text` is nothing but a reference, to a range or to one cell, perhaps on a named sheet. */
export function isSoleReference(text: string): boolean {
  const body = referenceBody(text.trim());
  return body !== null && (SINGLE_CELL.test(body) || isRangeText(text, body));
}
