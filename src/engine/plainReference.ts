// A cell or range written plainly, told from its text alone: what a LET or catcher beside `:` may pass by its text.

import { isOnExcelGrid } from "./excelGrid";
import { isSoleReference } from "./spillCandidate";

const SHEET_MARK = "!";
const RANGE_MARK = ":";

/** Whether each end of the reference `text` lies on the grid: a function's name shaped like a cell (`ATAN2`) does not. */
const endsOnGrid = (text: string): boolean =>
  text
    .slice(text.lastIndexOf(SHEET_MARK) + 1)
    .split(RANGE_MARK)
    .every((end) => isOnExcelGrid(end.trim()));

/** Whether `text` is a cell or range written plainly, perhaps on a sheet: no call, operator or bracket. */
export const isPlainReference = (text: string): boolean => isSoleReference(text) && endsOnGrid(text.trim());
