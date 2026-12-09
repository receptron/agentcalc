/**
 * The rules of the series functions' `by` argument and of CUMCOUNT, as pandas' `groupby(keys, dropna=False,
 * sort=False)` runs `cumsum`, `rank`, `shift`, `diff`, `pct_change` and `cumcount`: each group is the points
 * of one key, in their order, and a function runs over each group as over a whole series. Keys compare as
 * GROUPBY and UNIQUE compare cells (text without regard to case); a blank key is a group of its own.
 */

import { VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { cellIdentity, transpose } from "./array-functions-math";

/** A function of a series: an answer per point, or the error that answers instead. */
export type SeriesRule<T extends CellValue> = (points: T[]) => CellValue[] | SpreadsheetError;

/** Each point's key cells from a grid of keys: the grid's rows for a column of `count` points, its
 *  columns for a row of them; a grid of another size is #VALUE!. */
export function keysPerPoint(grid: readonly (readonly CellValue[])[], count: number, isRow: boolean): CellValue[][] | SpreadsheetError {
  const rows = grid.map((row) => [...row]);
  const width = rows[0]?.length ?? 0;
  if (rows.length === count && width > 0 && rows.every((row) => row.length === width) && (!isRow || count === 1)) return rows;
  if (isRow && rows.length > 0 && rows.every((row) => row.length === count)) return transpose(rows);
  return VALUE_ERROR;
}

/** The points of each key, in the order the keys first appear; an error among the keys answers. */
export function groupedPoints(keys: readonly (readonly CellValue[])[]): number[][] | SpreadsheetError {
  const failed = keys.flat().find(isSpreadsheetErrorValue);
  if (failed) return failed;
  const groups = keys.reduce((byKey, key, index) => {
    const identity = JSON.stringify(key.map(cellIdentity));
    const group = byKey.get(identity);
    if (group) group.push(index);
    else byKey.set(identity, [index]);
    return byKey;
  }, new Map<string, number[]>());
  return [...groups.values()];
}

/** The point at `index`, as a list of none or one. */
const pointAt = <T extends CellValue>(points: readonly T[], index: number): T[] => {
  const point = points[index];
  return point === undefined ? [] : [point];
};

/** `rule` run over each group's points, each answer put back at its point; the first error answers. */
export function withinGroups<T extends CellValue>(
  points: readonly T[],
  groups: readonly (readonly number[])[],
  rule: SeriesRule<T>,
): CellValue[] | SpreadsheetError {
  const answers: CellValue[] = points.map(() => "");
  const failed = groups
    .map((group) => {
      const groupAnswers = rule(group.flatMap((index) => pointAt(points, index)));
      if (isSpreadsheetErrorValue(groupAnswers)) return groupAnswers;
      group.forEach((index, position) => (answers[index] = groupAnswers[position] ?? ""));
      return null;
    })
    .find((outcome) => outcome !== null);
  return failed ?? answers;
}

/** `rule` over the whole series, or, with groups, over each group. An error the whole series answers
 *  answers first, so a grouped call fails as the same call without groups does. */
export function bySeriesGroups<T extends CellValue>(
  points: readonly T[],
  groups: readonly (readonly number[])[] | null,
  rule: SeriesRule<T>,
): CellValue[] | SpreadsheetError {
  const whole = rule([...points]);
  return groups === null || isSpreadsheetErrorValue(whole) ? whole : withinGroups(points, groups, rule);
}

/** pandas `cumcount(ascending)`: each point's position within its group from 0, counted from the
 *  group's last point when not ascending. */
export function cumulativeCount(count: number, groups: readonly (readonly number[])[], ascending: boolean): number[] {
  const positions = Array.from({ length: count }, () => 0);
  groups.forEach((group) => group.forEach((index, position) => (positions[index] = ascending ? position : group.length - 1 - position)));
  return positions;
}
