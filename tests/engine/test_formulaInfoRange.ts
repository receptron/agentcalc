// ISFORMULA and FORMULATEXT over a range answer each cell's own answer, in the range's shape (#992), as Excel
// records (`INDEX(ISFORMULA(A1:A2),2)` is TRUE with A2 `=1+1`). The generated check: over random sheets and
// areas, the element at each place equals the function of that cell alone. Rerun with FORMULA_INFO_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { areaCellGrid } from "../../src/engine/areaCellGrid.ts";
import { indexToColumn } from "../../src/engine/parser.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { expectAll, valuesOn } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import "../../src/engine/functions/index.ts";

const SHEETS = 40;
const AREAS_PER_SHEET = 4;
const GRID = 4;
const CELL_CONTENTS: readonly (string | number)[] = ["=1+1", "=NA()", '="a"&"b"', 7, "text", "", "=sum(1,2)", "=A1"];

describe("ISFORMULA and FORMULATEXT: answers Excel recorded", () => {
  recordedCases("formula-info-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("areaCellGrid", () => {
  it("lists an area's cells in rows, whichever corner is written first", () => {
    assert.deepEqual(areaCellGrid("A1:B2"), [
      ["A1", "B1"],
      ["A2", "B2"],
    ]);
    assert.deepEqual(areaCellGrid("$B$3:a2"), [
      ["A2", "B2"],
      ["A3", "B3"],
    ]);
    assert.deepEqual(areaCellGrid(" C5:C5 "), [["C5"]]);
  });
  it("keeps the sheet prefix", () => {
    assert.deepEqual(areaCellGrid("Data!A1:A2"), [["Data!A1"], ["Data!A2"]]);
    assert.deepEqual(areaCellGrid("'My Sheet'!B1:C1"), [["'My Sheet'!B1", "'My Sheet'!C1"]]);
  });
  it("is null for anything but one area written corner to corner", () => {
    ["A1", "A:A", "1:2", "A1:B2:C3", "", "A1:", "foo", "A$$1:B2"].forEach((reference) => assert.equal(areaCellGrid(reference), null, reference));
  });
  it("is null for an area larger than a sheet can hold", () => {
    assert.equal(areaCellGrid("A1:B1048576"), null);
    assert.notEqual(areaCellGrid("A1:A1048576"), null);
  });
});

describe("over a range in a formula", () => {
  it("spills each cell's answer and keeps a single cell, a union and a value as before", () => {
    const data = [
      [{ v: "=1+1" }, { v: 5 }],
      [{ v: "" }, { v: "=NA()" }],
    ];
    const formulas = [
      "=INDEX(ISFORMULA(D!A1:B2),2,2)",
      "=INDEX(FORMULATEXT(D!A1:B2),1,2)",
      "=SUM(--ISFORMULA(D!A1:B2))",
      "=ISFORMULA(D!A1)",
      "=ISFORMULA((D!A1,D!B1))",
      "=ISFORMULA(1)",
    ];
    assert.deepEqual(valuesOn([{ name: "D", data }], formulas), [true, "#N/A", 2, true, "#VALUE!", "#VALUE!"]);
  });
  it("reads the range's own cells", () => {
    expectAll([["=ROWS(ISFORMULA(B1:B3))", 3]]);
  });
});

const randomSheet = (random: Random): SheetData => ({
  name: "D",
  data: Array.from({ length: GRID }, () => Array.from({ length: GRID }, () => ({ v: pick(random, CELL_CONTENTS) }))),
});

const someArea = (random: Random): { top: number; left: number; rows: number; cols: number } => {
  const top = Math.floor(random() * GRID);
  const left = Math.floor(random() * GRID);
  return { top, left, rows: 1 + Math.floor(random() * (GRID - top)), cols: 1 + Math.floor(random() * (GRID - left)) };
};

const address = (row: number, col: number): string => `D!${indexToColumn(col)}${row + 1}`;

/** For each place of a random area: the lifted call's element, and the call over that cell alone. */
function liftedAndAlone(random: Random, name: string): string[] {
  const { top, left, rows, cols } = someArea(random);
  const range = `${address(top, left)}:${address(top + rows - 1, left + cols - 1)}`.replace(/:D!/, ":");
  return Array.from({ length: rows * cols }, (_, place) => {
    const [r, c] = [Math.floor(place / cols), place % cols];
    return [`=INDEX(${name}(${range}),${r + 1},${c + 1})`, `=${name}(${address(top + r, left + c)})`];
  }).flat();
}

describe("generated sheets and areas", () => {
  const seed = Number(process.env.FORMULA_INFO_SEED ?? Date.now());
  const random = seededRandom(seed);
  it(`each element is the cell's own answer (seed ${seed})`, () => {
    Array.from({ length: SHEETS }, () => randomSheet(random)).forEach((sheet) => {
      const formulas = Array.from({ length: AREAS_PER_SHEET }, () => liftedAndAlone(random, pick(random, ["ISFORMULA", "FORMULATEXT"]))).flat();
      const answers = valuesOn([sheet], formulas);
      formulas.forEach((formula, i) => {
        if (i % 2 === 0) assert.deepEqual(answers[i], answers[i + 1], `${formula} seed ${seed}`);
      });
    });
  });
});
