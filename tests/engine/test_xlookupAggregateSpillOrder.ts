// An aggregate or reader over XLOOKUP reads the call's arguments in the order the call alone reads them, so two spills
// its if_not_found and match mode compete for lay out as they do alone.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";

/** Sheet S's rows 1 and 2, `formula` in A1: C1 spills `SEQUENCE(2)` down, B2 `SEQUENCE(1,2,10)` across, both into C2. */
function sheetOf(formula: string): CellValue[][] {
  const data = [
    [{ v: formula }, { v: null }, { v: "=SEQUENCE(2)" }, { v: 40 }],
    [{ v: null }, { v: "=SEQUENCE(1,2,10)" }, { v: null }, { v: null }],
  ];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return (sheet?.data ?? []).slice(0, 2);
}

/** The grid around `formula`, its own cell left out. */
const gridOf = (formula: string): CellValue[][] => sheetOf(formula).map((row) => row.slice(1));

const CALLS = [
  "XLOOKUP(2,D1,D1,IFNA(B2,0),IFERROR(C1,0))",
  "XLOOKUP(2,D1,D1,IF(TRUE,B2),IF(TRUE,C1))",
  "XLOOKUP(2,D1,D1,LET(x,B2,x),LET(y,C1,y))",
  "XLOOKUP(2,D1,D1,B2,C1)",
];
const READERS = ["SUM", "AVERAGE", "MIN", "MAX", "PRODUCT", "COUNTA", "COUNT", "ROWS", "ISREF"];

describe("competing spills read by XLOOKUP's if_not_found and match mode", () => {
  it("lay out under every aggregate and reader as under the call alone", () => {
    CALLS.forEach((call) => {
      const alone = gridOf(`=${call}`);
      READERS.forEach((reader) => assert.deepEqual(gridOf(`=${reader}(${call})`), alone, `${reader}(${call})`));
    });
  });

  it("answers under a one-value aggregate what the call alone answers", () => {
    CALLS.forEach((call) => {
      const [alone] = sheetOf(`=${call}`)[0] ?? [];
      ["SUM", "AVERAGE", "MIN", "MAX", "PRODUCT"].forEach((reader) => assert.equal(sheetOf(`=${reader}(${call})`)[0]?.[0], alone, `${reader}(${call})`));
    });
  });
});
