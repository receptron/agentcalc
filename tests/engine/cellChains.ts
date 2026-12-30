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
  "through AGGREGATE beside a bound value": (row) => `=AGGREGATE(9,4,A${row + 2},ABS(0))`,
  "through AGGREGATE beside a draw": (row) => `=AGGREGATE(9,4,A${row + 2},0*RAND())`,
  "through AGGREGATE beside a LET, drawing": (row) => `=AGGREGATE(9,4,LET(x,0,x),A${row + 2}+0*RAND())`,
  "through a call over a value fallback": (row) => `=ABS(FILTER(2,FALSE,A${row + 2}))`,
};

/** A1's value on a sheet whose first `cells` rows each read the next as `reading` does, the row past them holding `last`. */
export function chainedValue(cells: number, reading: Reading, last: string | number = LAST_VALUE): CellValue | undefined {
  const data = Array.from({ length: cells + 1 }, (_, row) => [{ v: row === cells ? last : reading(row) }]);
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return sheet?.data[0]?.[0];
}
