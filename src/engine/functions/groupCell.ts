import { isCellArray } from "../cellArray";
import { VALUE_ERROR } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";

/** A GROUPBY or PIVOTBY cell from what its function answered: an array of any size, one cell included
 *  (`ABS` over one value, `SEQUENCE(1)`), is #VALUE!, as Excel records; any other value is the cell. */
export const groupCell = (answer: FormulaValue): CellValue => (isCellArray(answer) ? VALUE_ERROR : answer);
