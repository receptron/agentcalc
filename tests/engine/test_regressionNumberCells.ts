// LINEST, LOGEST, TREND and GROWTH read known_y, known_x and new_x as numbers only: a cell holding a
// logical, text (digit text such as ="2" included), nothing or empty text is #VALUE!. Expected answers are
// Mac ja-JP Excel's (tests/engine/fixtures/regression-number-cells-excel.json). The generated check puts one
// such cell in a random place; rerun one seed with REGRESSION_CELL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("LINEST, LOGEST, TREND and GROWTH against Excel's recorded answers", () => {
  recordedCases("regression-number-cells-excel.json").forEach((recorded) => {
    it(`${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

const KNOWN_Y = [1, 2, 4, 8];
const KNOWN_X = [1, 2, 3, 4];
const NEW_X = [5, 6];
const COLUMNS = { y: 0, x: 1, newX: 2 };
type Place = keyof typeof COLUMNS;
const FORMULAS: { formula: string; reads: Place[] }[] = [
  { formula: "=LINEST(A1:A4,B1:B4)", reads: ["y", "x"] },
  { formula: "=LOGEST(A1:A4,B1:B4)", reads: ["y", "x"] },
  { formula: "=TREND(A1:A4,B1:B4,C1:C2)", reads: ["y", "x", "newX"] },
  { formula: "=TREND(A1:A4,B1:B4,C1)", reads: ["y", "x", "newX"] },
  { formula: "=GROWTH(A1:A4,B1:B4,C1:C2)", reads: ["y", "x", "newX"] },
  { formula: "=LINEST(A1:A4)", reads: ["y"] },
];
// A cell holding one of these is not a number; each number cell written as a typed number stays one.
const NOT_NUMBERS = ['="2"', '="4"', '="x"', '=""', "", true, false];
const GENERATED_CASES = 60;

type Written = string | number | boolean;

/** The three columns, `cell` written at `place`'s `row`. */
function columnsWith(place: Place, row: number, cell: Written): Written[][] {
  return [KNOWN_Y, KNOWN_X, NEW_X].map((column, c) => column.map((value, r) => (c === COLUMNS[place] && r === row ? cell : value)));
}

/** The formula in E1 over the three columns, `cell` written at `place`'s `row`: its first answer. */
function firstAnswer(formula: string, place: Place, row: number, cell: Written): CellValue {
  const columns = columnsWith(place, row, cell);
  const data = Array.from({ length: KNOWN_Y.length }, (_, r) => columns.map((column) => ({ v: column[r] ?? "" })));
  data[0]?.push({ v: "" }, { v: formula });
  return new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[4] ?? "";
}

/** The formula with each reference replaced by the numbers it holds, written as an array constant. */
function withConstants(formula: string, columns: Written[][]): string {
  return formula.replace(/([ABC])1(?::[ABC](\d))?/g, (_, letter: string, last?: string) => {
    const values = (columns["ABC".indexOf(letter)] ?? []).slice(0, Number(last ?? 1));
    return `{${values.join(";")}}`;
  });
}

const seed = Number(process.env["REGRESSION_CELL_SEED"] ?? Date.now() % 1_000_000);

describe(`one cell that is not a number makes the fit #VALUE! (seed ${seed})`, () => {
  it("for generated places and cells, and the same place typed as a number fits as its constants do", () => {
    const random = seededRandom(seed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const { formula, reads } = pick(random, FORMULAS);
      const place = pick(random, reads);
      const row = Math.floor(random() * (place === "newX" ? NEW_X.length : KNOWN_Y.length));
      const cell = pick(random, NOT_NUMBERS);
      const label = `seed ${seed}: ${formula} with ${JSON.stringify(cell)} in ${place} row ${row + 1}`;
      const readsCell = !(formula.endsWith(",C1)") && place === "newX" && row > 0);
      if (readsCell) assert.equal(String(firstAnswer(formula, place, row, cell)), "#VALUE!", label);
      const typed = firstAnswer(formula, place, row, 3);
      assert.equal(typeof typed, "number", `${label}, typed as 3`);
      assert.equal(typed, formulaValue(withConstants(formula, columnsWith(place, row, 3))), `${label}, typed as 3 vs constants`);
    });
  });
});
