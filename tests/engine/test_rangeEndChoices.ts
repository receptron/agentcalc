// A formula that is one range ending at an IF or CHOOSE decided by a written value is a spill candidate (rangeEndChoices.ts),
// so a cell reading where that range spills reads its table, and a loop through the table is reported.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { isSureRangeEndFormula } from "../../src/engine/rangeEndChoices.ts";

const shown = (cell: CellValue): CellValue => (isSpreadsheetErrorValue(cell) ? cell.code : cell);

/** The grid calculated from `rows`, errors as their codes. */
function calculated(rows: readonly (readonly StoredCellValue[])[]): CellValue[][] {
  const data = rows.map((row) => row.map((v) => ({ v })));
  return new SpreadsheetEngine().calculate({ name: "S", data }).data.map((row) => row.map(shown));
}

/** The issue's sheet: A1:A3 = 1, 2, `third`, B1 reading C2, and `formula` in C1. */
const beside = (formula: string, third: StoredCellValue = 3): CellValue[][] =>
  calculated([
    [1, "=C2", formula],
    [2, "", ""],
    [third, "", ""],
  ]);

const REFUSED_FORMULAS = [
  // a call that may answer no cell: a calculated or cell decider, an untaken missing branch, an index out of range, a value
  "IFERROR(1/0,A1):A2",
  "IF(A1,A1,A2):A3",
  "IF(FALSE,A1):A2",
  "CHOOSE(3,A1,A2):A3",
  "IF(TRUE,A1,1):A3",
  "IF(TRUE,1):A2",
  // a catcher, which may pass its first cell's error and no reference
  "IFERROR(A3,A1):A2",
  "A2:IFNA(A3,A1)",
  "IFNA(A1,A3):IF(TRUE,A2)",
  "(IFNA(A1,A3):A2)",
  // a range over one cell, however it is spelled
  "IF(TRUE,A1):A1",
  "IF(TRUE,A1):IF(1,A1)",
  "IF(TRUE,A01):A1",
  "IF(TRUE,$a$1):A001",
  // a cell-shaped word off the grid, which is a name; whitespace, which the evaluator may keep as text; a number not held exactly
  "IF(TRUE,XFE1):A1",
  "IF(TRUE,A1):A1048577",
  "IF(TRUE,A1):\tA2",
  "IF(TRUE,A1): A2",
  "IF(TRUE,A1) : A2",
  // an intersection, which leaves text beside the colon
  "IF(TRUE,A1):(@A2)",
  `IF(${"9".repeat(310)},A1):A2`,
  "CHOOSE(99999999999999999999,A1):A2",
  // other calls, spellings and places
  "SWITCH(1,1,A1):A2",
  "IFS(TRUE,A1):A2",
  "IFERROR (A1,A2):A3",
  "SUM (IF(TRUE,A1)):A2",
  "IF(TRUE,S!A1):A2",
  "IF(TRUE,A1):A2+0",
  "IF(TRUE,IF(TRUE,A1):A2)",
  "SUM(IF(TRUE,A1):A2)",
  "MYIF(TRUE,A1):A2",
  "A1:A2:IF(TRUE,A3)",
  "A1:A2",
  "IF(TRUE,A1)",
  '"IF(TRUE,A1):A2"',
  "IF(TRUE,A1",
  "",
];

describe("isSureRangeEndFormula", () => {
  it("accepts one range over two cells whose end is an IF or CHOOSE choosing a cell by a written value", () => {
    [
      "IF(TRUE,A1,A2):A3",
      "IF(0,A1,A2):A3",
      "IF(1,A1):A2",
      "A3:CHOOSE(2,A2,A1)",
      "if(true,$A$3):B$2",
      "A3:choose(1,a1)",
      "(IF(TRUE,A1)):A2",
      "((IF(TRUE,A1):A2))",
      "IF(TRUE,A1):CHOOSE(2,A1,A2)",
      "IF(TRUE,A1):(A2)",
      "(A1):IF(TRUE,A2)",
      "IF(9007199254740991,A1):A2",
    ].forEach((formula) => assert.ok(isSureRangeEndFormula(formula), formula));
  });

  it("refuses any other formula", () => {
    REFUSED_FORMULAS.forEach((formula) => assert.ok(!isSureRangeEndFormula(formula), formula));
  });

  it("reads a deeply grouped formula without running out of stack", () => {
    const depth = 12000;
    assert.ok(isSureRangeEndFormula(`${"(".repeat(depth)}IF(TRUE,A1):A2${")".repeat(depth)}`));
    assert.ok(isSureRangeEndFormula(`${"(".repeat(depth)}IF(TRUE,A1)${")".repeat(depth)}:A2`));
  });
});

describe("a cell reading where a choosing call's range spills", () => {
  it("reads the spilled table, as with the range written out", () => {
    ["=IF(TRUE,A1):A2", "=A2:CHOOSE(1,A1)", "=(IF(1,A1)):A2", "=IF(0,A3,A1):A2", "=IF(TRUE,A1):(A2)", "=(A1):IF(TRUE,A2)"].forEach((formula) =>
      assert.deepEqual(beside(formula), beside("=A1:A2"), formula),
    );
  });

  it("leaves what is told without calculating as it was: a reader whose box the range may reach reads as before", () => {
    // B4 passes C2:C3 only where no table may spill there (writtenValuesOnly.ts); C1 is calculated before B4 reads it.
    const withReader = (formula: string): CellValue[][] =>
      calculated([
        [1, "", formula],
        [2, "", ""],
        [3, "", ""],
        ["", "=SUM(IFERROR(1/0,C2:C3):C4)", ""],
      ]);
    assert.equal(withReader("=IF(TRUE,A1):A3")[3]?.[1], 5);
    assert.equal(withReader("=CHOOSE(1,A2):A3")[3]?.[1], 3);
  });

  it("schedules an accepted range end as its range written out, competing tables and blank sketches included", () => {
    const withC2 = (c2: string, rows: StoredCellValue[][]): CellValue[][] =>
      calculated(rows.map((row, at) => (at === 1 ? [...row.slice(0, 2), c2, ...row.slice(3)] : row)));
    const competing: StoredCellValue[][] = [
      ["", "=C3", "", "", "=SEQUENCE(3)"],
      ["", "", "", "", ""],
      ["", "", 9, "=SEQUENCE(1,2)", ""],
    ];
    assert.deepEqual(withC2("=IF(TRUE,D3):D4", competing), withC2("=D3:D4", competing));
    const sketched: StoredCellValue[][] = [
      [1, "", "", "", "=SEQUENCE(2)"],
      [2, "=SUM(IF(TRUE,E2,Missing!A1))", "", "", ""],
    ];
    assert.deepEqual(withC2("=IF(TRUE,A1):A2", sketched), withC2("=A1:A2", sketched));
  });

  it("leaves a range end that may pass no cell as on main: it is calculated in its turn", () => {
    // Calculated early, C2 would commit D3's table before E1's, and a pending C2 would sketch E2 as blank for B2.
    const competing = (c2: string): CellValue[][] =>
      calculated([
        [1, "=C3", "", "", "=SEQUENCE(3)"],
        [2, "", c2, "", ""],
        ["", "", "", "=SEQUENCE(1,2)", ""],
      ]);
    ["=IF(FALSE,IF(TRUE,A1):A3,D3)", "=IF(D3,1):A2"].forEach((c2) => {
      const grid = competing(c2);
      assert.deepEqual([grid[0]?.[4], grid[1]?.[4], grid[2]?.[4], grid[2]?.[3]], [1, 2, 3, "#SPILL!"], c2);
    });
    const sketched = calculated([
      [1, "", "", "", "=SEQUENCE(2)"],
      [2, "=SUM(IF(TRUE,E2,Missing!A1))", "=CHOOSE(3,A1):A2", "", ""],
    ]);
    assert.equal(sketched[1]?.[1], "#REF!");
  });

  it("reports a loop through the spilled table, as with the range written out", () => {
    assert.deepEqual(beside("=A2:IF(TRUE,A3)", "=C2+10"), beside("=A2:A3", "=C2+10"));
    const looped = new SpreadsheetEngine().calculate({ name: "S", data: [[{ v: 1 }, { v: "" }, { v: "=A2:IF(TRUE,A3)" }], [{ v: 2 }], [{ v: "=C2+10" }]] });
    const members = (looped.circularLoops ?? []).flat().map(({ row, col }) => `${row},${col}`);
    assert.ok(members.includes("0,2") && members.includes("2,0"), JSON.stringify(looped.circularLoops));
  });
});
