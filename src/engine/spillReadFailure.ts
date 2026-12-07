/**
 * What a spilled range reference (`C1#`) is when its anchor answered into no area: #SPILL! when the
 * anchor shows #SPILL! (its table could not spill, so the range it would name is blocked, as Excel
 * answers `INDEX(C1#,1)`), #REF! otherwise (a cell holding no formula). Pure.
 */

import { isSpreadsheetErrorValue, REF_ERROR, SPILL_ERROR, type SpreadsheetError } from "./spreadsheet-errors";
import type { CellValue } from "./types";

export const spillReadFailure = (anchorValue: CellValue): SpreadsheetError =>
  isSpreadsheetErrorValue(anchorValue) && anchorValue.code === SPILL_ERROR.code ? SPILL_ERROR : REF_ERROR;
