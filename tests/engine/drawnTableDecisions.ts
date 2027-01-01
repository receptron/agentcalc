// Choices decided by a drawn table (RANDARRAY scripted to answer given tables), below A1:A4 holding 1 to 4: every
// chooser over every pair of branches, read by every reader, answers from the first table in one draw.

import assert from "node:assert/strict";
import type { CellArray, CellValue } from "../../src/engine/types.ts";
import { ONE_TO_FOUR, filledCells, rowsBelowColumn } from "./columnBelow.ts";
import { withScriptedFunction } from "./scriptedDraws.ts";

export const FIRST: CellArray = [[0.1, 0.9]];
export const SECOND: CellArray = [[0.9, 0.1]];

/** Everything `formula` below A1:A4 holding 1 to 4 spills, RANDARRAY answering `tables` in turn, and how many it answered. */
export function drawnBelow(formula: string, tables: readonly CellArray[]): { answer: CellValue[][]; draws: number } {
  return withScriptedFunction("RANDARRAY", tables, () => filledCells(rowsBelowColumn(ONE_TO_FOUR, formula)));
}

export const once = (answer: CellValue[][]): { answer: CellValue[][]; draws: number } => ({ answer, draws: 1 });

const CHOOSERS: readonly ((decider: string, x: string, y: string) => string)[] = [
  (d, x, y) => `IF(${d},${x},${y})`,
  (d, x) => `IFERROR(${d},${x})`,
  (d, x) => `IFNA(${d},${x})`,
  (d, x, y) => `IFS(${d},${x},TRUE,${y})`,
  (d, x, y) => `CHOOSE((${d})+1,${x},${y})`,
  (d, x, y) => `SWITCH(${d},TRUE,${x},${y})`,
];
const BRANCHES: readonly (readonly [string, string])[] = [
  ["1", "2"],
  ["A1", "A2:A3"],
  ['"t"', "TRUE"],
  ["#N/A", "{1,2}"],
];

/** Each decider under each chooser and branch pair, in each reader (`_` the choice), answers as a RANDARRAY answering
 *  the first table every time, from one draw; each failure names its formula. */
export function assertFirstDrawEverywhere(deciders: readonly string[], readers: readonly string[]): void {
  deciders.forEach((decider) =>
    CHOOSERS.forEach((choose) =>
      BRANCHES.forEach(([x, y]) =>
        readers.forEach((reader) => {
          const formula = reader.replace("_", choose(decider, x, y));
          const scripted = drawnBelow(formula, [FIRST, SECOND]);
          assert.deepEqual(scripted, once(drawnBelow(formula, [FIRST, FIRST, FIRST]).answer), formula);
        }),
      ),
    ),
  );
}
