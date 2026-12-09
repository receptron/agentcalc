// The generated check for functions answering an array argument element by element: each element of
// `F(range)` is `F(that cell)`.

import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { valueBelow } from "./formulaAnswers.ts";

/** Column B of the rows after `formula`, written in B1 beside `rows` in column A, spills: one value a row. */
function spilledColumn(formula: string, rows: StoredCellValue[][]): CellValue[] {
  const data = rows.map((row, index) => [{ v: row[0] ?? "" }, { v: index === 0 ? formula : "" }]);
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return rows.map((_, index) => sheet?.data[index]?.[1] ?? "");
}

/** `call`, with `#` for its array argument, answers over the cells of `rows` what it answers on each cell. */
export function assertElementwiseOver(call: string, rows: StoredCellValue[][], seed: number): void {
  const lifted = spilledColumn(`=${call.replaceAll("#", `A1:A${rows.length}`)}`, rows);
  const single = rows.map((_, index) => valueBelow(rows, `=${call.replaceAll("#", `A${index + 1}`)}`));
  assert.deepEqual(lifted, single, `seed ${seed}: ${call} over ${JSON.stringify(rows)}`);
}
