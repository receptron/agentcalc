/**
 * Cell display formatting
 *
 * Turns a cell's raw calculated value into its display value (currency,
 * percentage, date, ...). Pure — no engine state — so cross-sheet reference
 * resolution can deliberately SKIP it and keep raw serial numbers, while the
 * final output pass applies it for presentation.
 */

import { formatNumber } from "./formatter";
import { dateFormat, impliedFormatOf } from "./impliedFormat";
import { isGeneralName } from "./formatSections";
import { isRecord } from "./guards";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { CellValue, SpreadsheetCell, StoredCellValue } from "./types";
import { isBlankElement } from "./blankElement";
import { shownText } from "./textSectionDisplay";

// Integer serials the engine is willing to auto-format as dates without an
// explicit format code: ~Jul 1998 (36000) through ~Dec 2073 (63499). Narrow on
// purpose so ordinary sums/averages are not mistaken for dates.
const DATE_SERIAL_MIN = 36000;
const DATE_SERIAL_MAX = 63499;

const isSpreadsheetCell = (value: unknown): value is SpreadsheetCell => isRecord(value) && "v" in value;

/** An integer within the date-serial window — a calculated number the engine
 *  should display as a date when the cell carries no explicit format. */
export const isLikelyDateSerial = (value: CellValue): boolean =>
  typeof value === "number" && Number.isInteger(value) && value >= DATE_SERIAL_MIN && value <= DATE_SERIAL_MAX;

/** A cell as written: its number format ("" for none) and its formula (null for a value). */
export interface WrittenCell {
  format: string;
  formula: string | null;
}

/**
 * The format a cell's number shows in, or null to show it as it is:
 * - the preferred format FORMATNUMBER attached (`preferred`), where the cell's own format is none or General;
 * - an explicit format code wins (currency, percentage, date, ...);
 * - then the format a formula's leading call carries (see impliedFormat.ts);
 * - then a date, for a formula whose number is a date by origin (`showsDate`, see dateDisplay.ts)
 *   and lands in the date-serial window.
 */
export function displayFormatOf(cell: WrittenCell, value: number, showsDate: boolean, preferDDMMYYYY: boolean, preferred: string | null = null): string | null {
  if (preferred !== null && (cell.format === "" || isGeneralName(cell.format))) return preferred;
  if (cell.format !== "") return cell.format;
  if (cell.formula === null) return null;
  const implied = impliedFormatOf(cell.formula.replace(/^=/, ""), preferDDMMYYYY, value);
  if (implied !== null) return implied;
  return showsDate && isLikelyDateSerial(value) ? dateFormat(preferDDMMYYYY) : null;
}

/**
 * Resolve the display value of one cell from its original definition and its calculated value.
 * A formula error renders as its code, so the cell still reads `#NUM!`; a number shows in its
 * `displayFormatOf`, an empty preferred format as nothing; text through its own format code's text section;
 * everything else passes through unchanged.
 *
 * The result is always a STORED value: this is the boundary where a computed
 * error becomes the text a cell shows and a workbook serializes.
 */
export const formatCellForDisplay = (
  originalCell: unknown,
  calculatedValue: CellValue,
  preferDDMMYYYY: boolean,
  showsDate: boolean,
  preferredFormat: string | null = null,
): StoredCellValue => {
  if (isSpreadsheetErrorValue(calculatedValue)) {
    return calculatedValue.code;
  }
  if (isBlankElement(calculatedValue)) return 0;
  if (!isSpreadsheetCell(originalCell)) return calculatedValue;
  const format = typeof originalCell.f === "string" ? originalCell.f : "";
  // Text shows through the code's text section, as TEXT writes it; "" stays blank.
  if (typeof calculatedValue === "string") return calculatedValue === "" || format === "" ? calculatedValue : shownText(calculatedValue, format);
  if (typeof calculatedValue !== "number") return calculatedValue;
  const formula = typeof originalCell.v === "string" && originalCell.v.startsWith("=") ? originalCell.v : null;
  const shownFormat = displayFormatOf({ format, formula }, calculatedValue, showsDate, preferDDMMYYYY, preferredFormat);
  if (shownFormat === "") return "";
  // General keeps the number itself rather than its digits as text, so how many show is the display's choice.
  return shownFormat === null || isGeneralName(shownFormat) ? calculatedValue : formatNumber(calculatedValue, shownFormat);
};
