/**
 * The criteria range a COUNTIF-family function reads, and the rows of it a criteria matches. A range
 * of stored values only is read once per calculation and answers an equality criteria from its
 * index; any other range is read as before and every row is tested.
 */
import { blankAwareRangeReader, type CriteriaMatch, type FunctionContext } from "../registry";
import type { CriteriaIndex } from "../criteriaIndex";
import type { CellValue } from "../types";
import { denseCells, type SparseCells } from "../sparseCells";

/** A criteria range's cells with blanks kept, and their index when the range holds stored values only. */
export interface CriteriaRange {
  values: readonly CellValue[];
  index?: () => CriteriaIndex;
}

/** The cells of `range` as the blank-keeping reader gives them. */
export function readCriteriaRange(context: FunctionContext, range: string): CriteriaRange {
  const stored = context.valueOnlyRange?.(range);
  return stored ? { values: stored.values, index: stored.criteria } : { values: blankAwareRangeReader(context)(range) };
}

/** A criteria range as `readCriteriaRange` reads it, or, when it reaches past the sheet, its cells
 *  there left out (`sparse`): a range over most of the sheet has billions of blank cells. */
export type CriteriaRead = { dense: CriteriaRange } | { sparse: SparseCells };

/** The cells of `range`, sparse when it reaches past the sheet. A range of stored values only lies
 *  inside the sheet, so its index is looked for first, as `readCriteriaRange` does. */
export function readCriteriaCells(context: FunctionContext, range: string): CriteriaRead {
  const stored = context.valueOnlyRange?.(range);
  if (stored) return { dense: { values: stored.values, index: stored.criteria } };
  const sparse = context.getSparseRangeValues?.(range);
  return sparse ? { sparse } : { dense: { values: blankAwareRangeReader(context)(range) } };
}

/** A read as sparse cells, a range read whole keeping every cell. */
export const sparseOf = (read: CriteriaRead): SparseCells => ("sparse" in read ? read.sparse : denseCells(read.dense.values));

/** The rows the index names for the criteria, ascending; undefined when every row must be tested. */
export const candidateRows = (range: CriteriaRange, { equality }: CriteriaMatch): readonly number[] | undefined =>
  equality && range.index ? range.index().candidates(equality) : undefined;

const everyRow = (size: number): number[] => Array.from({ length: size }, (_, row) => row);

/** The rows of `range` whose cell the criteria matches, ascending. */
export function rowsMatching(range: CriteriaRange, criteria: CriteriaMatch): number[] {
  const rows = candidateRows(range, criteria) ?? everyRow(range.values.length);
  return rows.filter((row) => criteria.matches(range.values[row] ?? ""));
}
