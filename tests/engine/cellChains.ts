// Sheets whose cells each read the next, for test_cellChainDepth.ts and the process it starts (cellChainChild.ts).

import { SpreadsheetEngine, type CellValue } from "../../src/engine/index.ts";

export const LAST_VALUE = 7;

export type Reading = (row: number) => string;

export const READINGS: Readonly<Record<string, Reading>> = {
  plainly: (row) => `=A${row + 2}+0`,
  "through OFFSET": (row) => `=OFFSET(B${row + 1},1,-1)`,
  "through INDIRECT": (row) => `=INDIRECT("A${row + 2}")`,
  "through SUM": (row) => `=SUM(A${row + 2})`,
  "through LET": (row) => `=LET(x,A${row + 2},x)`,
  "through nested calls": (row) => `=SUM(SUM(SUM(A${row + 2})+0)+0)+0`,
  "through nested LETs": (row) => `=LET(x,1,LET(y,2,LET(z,3,A${row + 2})))`,
  "through a union a choice answers": (row) => `=SUM(IF(A${row + 2},(A${row + 2},A${row + 2}),0))/2`,
  "through AGGREGATE": (row) => `=AGGREGATE(9,4,A${row + 2})`,
  "through AGGREGATE's array form": (row) => `=AGGREGATE(14,4,A${row + 2},1)`,
  "through AGGREGATE leaving out errors": (row) => `=AGGREGATE(9,6,A${row + 2})`,
  // Column B: the error left of the next cell is left out first, so that cell is calculated by the scan handing on the rest.
  "through AGGREGATE leaving out an error beside it": (row) => `=AGGREGATE(9,6,A${row + 2}:B${row + 2})`,
  "through AGGREGATE beside a bound value": (row) => `=AGGREGATE(9,4,A${row + 2},ABS(0))`,
  "through AGGREGATE beside a draw": (row) => `=AGGREGATE(9,4,A${row + 2},0*RAND())`,
  "through AGGREGATE beside a LET, drawing": (row) => `=AGGREGATE(9,4,LET(x,0,x),A${row + 2}+0*RAND())`,
  "through ROUND beside a one-cell array": (row) => `=ROUND(A${row + 2},{0})`,
  "through IF beside a one-cell array": (row) => `=IF({1},A${row + 2},0)`,
  "through SEQUENCE beside a one-cell array": (row) => `=SEQUENCE({1},1,A${row + 2})`,
  "through ROUND lifted over a one-cell range": (row) => `=ROUND(A${row + 2}:A${row + 2},0)`,
  "through ROUND lifted over a one-cell array LET binds": (row) => `=LET(x,{0},ROUND(A${row + 2},x))`,
  "through IF lifted over a one-cell array LET binds": (row) => `=LET(x,{1},IF(x,A${row + 2},0))`,
  "through SEQUENCE lifted over a one-cell array LET binds": (row) => `=LET(x,{1},SEQUENCE(x,1,A${row + 2}))`,
};

// What column A holds left of each chained cell, for the readings whose chain runs down column B.
const BESIDE: ReadonlyMap<Reading, string> = new Map([[READINGS["through AGGREGATE leaving out an error beside it"] ?? (() => ""), "=1/0"]]);

/** The first chained cell's value on a sheet whose first `cells` rows each read the next as `reading` does, the row past
 *  them holding `last`. */
export function chainedValue(cells: number, reading: Reading, last: string | number = LAST_VALUE): CellValue | undefined {
  const beside = BESIDE.get(reading);
  const chained = (row: number): { v: string | number } => ({ v: row === cells ? last : reading(row) });
  const data = Array.from({ length: cells + 1 }, (_, row) => (beside === undefined ? [chained(row)] : [{ v: beside }, chained(row)]));
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return sheet?.data[0]?.[beside === undefined ? 0 : 1];
}
