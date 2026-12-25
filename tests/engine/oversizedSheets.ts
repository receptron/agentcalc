// The sheets the oversized-reference suites read: an empty sheet behind a reference too large to lay out, and two
// tall sheets whose full-width blocks are too large to lay out while their cells fit in a few columns.

import type { CellValue, SourceCell } from "../../src/engine/types.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";

export const HUGE = "S!A1:XFD262144";
const EMPTY_SHEET: SheetData = { name: "S", data: [] };
// The fewest rows of a sheet's full width that are too large to lay out.
export const TALL = 8193;
export const BLOCK = `T!A1:XFD${TALL}`;
export const STAGGERED_BLOCK = `U!A1:XFD${TALL}`;
// Every third row of sheet U holds a number in column C, which T leaves blank, so U's stored cells fall out of step with T's.
const STAGGER = 3;

export const answerOn = (sheets: SheetData[], formula: string): CellValue => valuesOn(sheets, [formula])[0] ?? "";
export const onEmpty = (formula: string): CellValue => answerOn([EMPTY_SHEET], formula.replaceAll("@", HUGE));

/** Sheet T over `TALL` rows: the row's number in column A and, in column B, its square on odd rows and 0 on even
 *  ones; `errors` placed at their row and column. */
export function tallSheet(errors: readonly (readonly [number, number, string])[] = []): SheetData {
  const data: SourceCell[][] = Array.from({ length: TALL }, (_, row) => [row + 1, ((row + 1) % 2) * (row + 1) ** 2]);
  errors.forEach(([row, column, formula]) => {
    const line = data[row] ?? [];
    Array.from({ length: column + 1 }, (_, at) => at).forEach((at) => {
      line[at] = at === column ? { v: formula } : (line[at] ?? null);
    });
  });
  return { name: "T", data };
}

/** Sheet U over `TALL` rows: the row modulo `STAGGER`, the row, and on every third row a number in column C. */
export const staggeredSheet = (): SheetData => ({
  name: "U",
  data: Array.from({ length: TALL }, (_, row): SourceCell[] => [row % STAGGER, row, row % STAGGER === 0 ? row * STAGGER : null]),
});
