/**
 * How many rows a MERGE join makes, counted from the keys before any row is built, so a join that
 * multiplies rows past the sheet is refused without building it.
 */

import { keysIdentity, rowsByKey, type JoinHow, type MergeSide } from "./table-merge-math";

/** The rows `driver` makes: each row's matches in `other`, or one row alone when `keepAlone`. */
function drivenCount(driver: MergeSide, other: MergeSide, keepAlone: boolean): number {
  const matches = rowsByKey(other);
  return driver.body.reduce((total, _row, index) => {
    const found = matches.get(keysIdentity(driver, index))?.length ?? 0;
    return total + (found === 0 && keepAlone ? 1 : found);
  }, 0);
}

/** The rows of `side` whose keys `other` does not have. */
function unmatchedCount(side: MergeSide, other: MergeSide): number {
  const keys = rowsByKey(other);
  return side.body.filter((_row, index) => !keys.has(keysIdentity(side, index))).length;
}

/** How many rows pandas' `how` joins: as many as joinedPairs makes. */
export function pairCount(left: MergeSide, right: MergeSide, how: JoinHow): number {
  if (how === "right") return drivenCount(right, left, true);
  const leftRows = drivenCount(left, right, how !== "inner");
  return how === "outer" ? leftRows + unmatchedCount(right, left) : leftRows;
}
