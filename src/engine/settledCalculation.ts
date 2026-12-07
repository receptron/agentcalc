/**
 * A sheet calculated again until what it learned settles: how far each table reached, and which cells
 * are on a circular reference.
 */
import type { CalculatedSheet, CircularCell } from "./types";
import { cellKey, newReadTrace, tracedLoops, untracedCalculation, type ReadTrace } from "./readTrace";
import { sameReach, type TableReach } from "./tableReach";

/** A calculated sheet, and how far each formula it calculated reached. */
export interface ReachedSheet {
  calculated: CalculatedSheet;
  reach: TableReach;
}

/** How many times a sheet whose calculation read a cell a table later spilled into is calculated
 *  again, at most, knowing how far each table reached. */
export const MAX_REACH_CALCULATIONS = 4;

/** The sheet calculated again knowing how far each formula reached the last time, until that stays
 *  the same: an early calculation that read where a table spilled only later had answered without
 *  it, and one that cannot reach the cells read now waits for its turn. */
export function settledReach(
  calculateKnowing: (trace: ReadTrace, knownReach: TableReach) => ReachedSheet,
  knownReach: TableReach,
  calculationsLeft: number,
): ReachedSheet {
  const next = calculateKnowing(untracedCalculation(), knownReach);
  // A formula the calculation did not need is not calculated: what is known of it stays.
  const learned = new Map([...knownReach, ...next.reach]);
  if (sameReach(learned, knownReach) || calculationsLeft <= 1) return { ...next, reach: learned };
  return settledReach(calculateKnowing, learned, calculationsLeft - 1);
}

/** How many times a sheet with circular references is calculated again, at most, to find them all. */
export const MAX_LOOP_CALCULATIONS = 8;

/** The sheet calculated again with every loop cell `earlier` found answering #REF!, as Google Sheets
 *  shows a circular reference: the first calculation read 0 where each loop closed, so its numbers
 *  depend on where it started. A deep loop can stop a calculation before every read is made, so it is
 *  repeated, the reads added up, while that finds loop cells not yet pinned. */
export function calculatedWithLoops(
  calculateTraced: (trace: ReadTrace) => CalculatedSheet,
  earlier: ReadTrace,
  sheetNames: string[],
  calculationsLeft: number,
): CalculatedSheet {
  const keysOf = (loops: CircularCell[][]): string[] => loops.flatMap((cells) => cells.map((cell) => cellKey(earlier, cell)));
  const loopCells = new Set(keysOf(tracedLoops(earlier, sheetNames)));
  const trace = newReadTrace(loopCells, earlier);
  const calculated = calculateTraced(trace);
  const loops = tracedLoops(trace, sheetNames);
  const grew = keysOf(loops).some((key) => !loopCells.has(key));
  if (grew && calculationsLeft > 1) return calculatedWithLoops(calculateTraced, trace, sheetNames, calculationsLeft - 1);
  return { ...calculated, circularLoops: loops };
}
