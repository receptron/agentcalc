/**
 * The criteria range a COUNTIF-family function reads, and the rows of it a criteria matches. A range
 * of stored values only is read once per calculation and answers an equality or ordering criteria from
 * its indexes; any other range is read as before and every row is tested.
 */
import { blankAwareRangeReader, type FunctionContext } from "../registry";
import type { CriteriaMatch } from "../criteriaMatching";
import type { ValueOnlyRange } from "../valueOnlyRange";
import type { CriteriaIndex } from "../criteriaIndex";
import type { CriteriaOrderIndex, OrderedMatch } from "../criteriaOrderIndex";
import type { CellValue } from "../types";
import { denseCells, type CriteriaCells, type SparseCells } from "../sparseCells";
import { calledCriteriaCells } from "../lookupBlankCells";
import { cellsOf } from "../cellArray";
import { isCalculatedValue } from "../criteriaRangeValue";

/** A criteria range's cells with blanks kept, their indexes when the range holds stored values only, and
 *  the rows whose "" is a formula's empty text rather than a blank cell. */
export interface CriteriaRange {
  values: readonly CellValue[];
  index?: () => CriteriaIndex;
  order?: () => CriteriaOrderIndex;
  isEmptyText?: (row: number) => boolean;
}

/** A range of stored values and answered formulas, with its indexes: it holds no blank cell, so each "" is a formula's. */
const storedRange = ({ values, criteria, order }: ValueOnlyRange): CriteriaRange => ({
  values,
  index: criteria,
  order,
  isEmptyText: (row) => values[row] === "",
});

/** The cells of a calculated value (`isCalculatedValue`) as the table its value is, one value as one cell: the reading
 *  the evaluator kept for it, where it read it ahead, so it is calculated once. */
function calculatedCells(context: FunctionContext, range: string): CriteriaCells | undefined {
  const evaluate = context.evaluateKeepingBlanks ?? context.evaluateValue;
  return evaluate ? calledCriteriaCells(cellsOf(evaluate(range))) : undefined;
}

/** The cells of `range` read whole, a blank one as "", without the index of a range of stored values. */
function wholeCells(context: FunctionContext, range: string): CriteriaRange {
  const cells = isCalculatedValue(range) ? calculatedCells(context, range) : context.getCriteriaRangeCells?.(range);
  return cells ? { values: cells.values, isEmptyText: (row) => cells.emptyText.has(row) } : { values: blankAwareRangeReader(context)(range) };
}

/** The cells of `range` as the blank-keeping reader gives them. */
export function readCriteriaRange(context: FunctionContext, range: string): CriteriaRange {
  const stored = context.valueOnlyRange?.(range);
  return stored ? storedRange(stored) : wholeCells(context, range);
}

/** A criteria range as `readCriteriaRange` reads it, or, when it reaches past the sheet, its cells
 *  there left out (`sparse`): a range over most of the sheet has billions of blank cells. */
export type CriteriaRead = { dense: CriteriaRange } | { sparse: SparseCells };

/** The cells of `range`, sparse when it reaches past the sheet. A range of stored values only lies
 *  inside the sheet, so its index is looked for first, as `readCriteriaRange` does. */
export function readCriteriaCells(context: FunctionContext, range: string): CriteriaRead {
  const stored = context.valueOnlyRange?.(range);
  if (stored) return { dense: storedRange(stored) };
  const sparse = context.getSparseRangeValues?.(range);
  return sparse ? { sparse } : { dense: wholeCells(context, range) };
}

/** A read as sparse cells, a range read whole keeping every cell. */
export function sparseOf(read: CriteriaRead): SparseCells {
  if ("sparse" in read) return read.sparse;
  const { values, isEmptyText } = read.dense;
  const emptyText = isEmptyText ? values.flatMap((_value, row) => (isEmptyText(row) ? [row] : [])) : [];
  return { ...denseCells(values), emptyText: new Set(emptyText) };
}

/** Whether the criteria matches the cell in `row` of `range`, a formula's empty text by `matchesEmptyText`. */
const matchesRow = (range: CriteriaRange, criteria: CriteriaMatch, row: number): boolean =>
  range.isEmptyText?.(row) === true ? criteria.matchesEmptyText : criteria.matches(range.values[row] ?? "");

/** The rows an ordering criteria matches in a range of stored values, from its order index; undefined
 *  for any other criteria or range. */
const orderedMatch = (range: CriteriaRange, { ordering }: CriteriaMatch): OrderedMatch | undefined =>
  ordering && range.order ? range.order().matching(ordering) : undefined;

/** The rows the indexes name for the criteria, ascending; undefined when every row must be tested. */
export const candidateRows = (range: CriteriaRange, criteria: CriteriaMatch): readonly number[] | undefined =>
  criteria.equality && range.index ? range.index().candidates(criteria.equality) : orderedMatch(range, criteria)?.rows();

const everyRow = (size: number): number[] => Array.from({ length: size }, (_, row) => row);

/** The rows of `range` whose cell the criteria matches, ascending. */
export function rowsMatching(range: CriteriaRange, criteria: CriteriaMatch): number[] {
  const rows = candidateRows(range, criteria) ?? everyRow(range.values.length);
  return rows.filter((row) => matchesRow(range, criteria, row));
}

/** How many rows a criteria matches in a range of stored values, from its order index; undefined otherwise. */
export const orderedCount = (read: CriteriaRead, criteria: CriteriaMatch): number | undefined =>
  "dense" in read ? orderedMatch(read.dense, criteria)?.count : undefined;

/** The sum of the value range's numbers in the rows a criteria matches in a range of stored values of
 *  the same size, when the order index gives it exactly; null otherwise. */
export function orderedSum(criteriaRead: CriteriaRead, criteria: CriteriaMatch, valueRead: CriteriaRead): number | null {
  if (!("dense" in criteriaRead) || !("dense" in valueRead) || criteriaRead.dense.values.length !== valueRead.dense.values.length) return null;
  return orderedMatch(criteriaRead.dense, criteria)?.sumOf(valueRead.dense.values) ?? null;
}
