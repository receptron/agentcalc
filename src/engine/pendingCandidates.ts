/**
 * The formula cells that may still spill, kept in reading order (row by row). A table spills right and
 * down, so a read of a cell is reached only by candidates at or above its row: those are a prefix of the
 * list, found by halving. Candidates calculated while no probe is open stay calculated for the rest of
 * the calculation (only an undone probe takes a calculation back), so a leading run of them is dropped
 * for good. Pure.
 */
import type { CellCoordinates } from "./cellCoordinates";

/** The index of the first candidate below `row`, the candidates being in reading order. */
export function endOfRowsUpTo(candidates: readonly CellCoordinates[], row: number): number {
  const bounds = { low: 0, high: candidates.length };
  while (bounds.low < bounds.high) {
    const middle = Math.floor((bounds.low + bounds.high) / 2);
    if ((candidates[middle]?.row ?? Infinity) <= row) bounds.low = middle + 1;
    else bounds.high = middle;
  }
  return bounds.low;
}

/** The index of the first candidate from `start` on that is not settled. */
export function firstUnsettled(candidates: readonly CellCoordinates[], start: number, isSettled: (candidate: CellCoordinates) => boolean): number {
  const index = candidates.slice(start).findIndex((candidate) => !isSettled(candidate));
  return index < 0 ? candidates.length : start + index;
}
