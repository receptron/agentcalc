// PHONETIC of a range joins its cells' readings in reading order (#994), as Excel records (`PHONETIC(A1:A2)` is
// `ab`). The generated check: over random sheets and areas, PHONETIC of the area is the concatenation of
// PHONETIC of each of its cells, row by row. Rerun with PHONETIC_RANGE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { joinedReadings } from "../../src/engine/phoneticReading.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { cellAddress, randomSheet, someArea } from "./randomAreas.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import "../../src/engine/functions/index.ts";

const SHEETS = 40;
const AREAS_PER_SHEET = 4;
const CELL_CONTENTS: readonly (string | number | boolean)[] = ["a", "かな", "", 7, true, "=NA()", '="x"&"y"', "=1+1", " "];

describe("PHONETIC: answers Excel recorded", () => {
  recordedCases("phonetic-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("joinedReadings", () => {
  it("joins text cells in order", () => {
    assert.equal(joinedReadings(["a", "b", "かな"]), "abかな");
    assert.equal(joinedReadings(["a"]), "a");
  });
  it("reads a number, a logical, an error and a blank as nothing", () => {
    assert.equal(joinedReadings([1, "a", true, spreadsheetError("#N/A"), "", null, "b"]), "ab");
    assert.equal(joinedReadings([]), "");
    assert.equal(joinedReadings([0, false, spreadsheetError("#DIV/0!")]), "");
  });
  it("answers the engine's refusal of a cell, the first one", () => {
    assert.equal(joinedReadings(["a", spreadsheetError("#ERROR!"), "b"]), spreadsheetError("#ERROR!"));
  });
});

describe("over a range in a formula", () => {
  it("reads a range larger than a sheet can spill, its blank cells as nothing", () => {
    const data = [[{ v: "a" }], [{ v: "" }], [{ v: "b" }]];
    assert.deepEqual(valuesOn([{ name: "D", data }], ["=PHONETIC(D!A1:B600000)", "=PHONETIC(D!A1:XFD1048576)", "=PHONETIC(D!A:A)"]), ["ab", "ab", "ab"]);
  });
  it("joins row by row and keeps a single cell, a union and a value as before", () => {
    const data = [
      [{ v: "a" }, { v: "b" }],
      [{ v: 5 }, { v: "c" }],
    ];
    const formulas = ["=PHONETIC(D!A1:B2)", "=PHONETIC(D!B2:A1)", "=PHONETIC(D!A1)", "=PHONETIC((D!B1,D!A1))", "=PHONETIC((D!A1:B2,D!B1))", '=PHONETIC("a")'];
    assert.deepEqual(valuesOn([{ name: "D", data }], formulas), ["abc", "abc", "a", "b", "a", "#VALUE!"]);
  });
});

/** PHONETIC of a random area, then of each of its cells in reading order. */
function areaThenCells(random: Random): string[] {
  const { top, left, rows, cols } = someArea(random);
  const cells = Array.from({ length: rows * cols }, (_, place) => `=PHONETIC(D!${cellAddress(top + Math.floor(place / cols), left + (place % cols))})`);
  return [`=PHONETIC(D!${cellAddress(top, left)}:${cellAddress(top + rows - 1, left + cols - 1)})`, ...cells];
}

describe("generated sheets and areas", () => {
  const seed = Number(process.env["PHONETIC_RANGE_SEED"] ?? Date.now());
  const random = seededRandom(seed);
  it(`the area's reading is its cells' readings joined (seed ${seed})`, () => {
    Array.from({ length: SHEETS }, () => randomSheet(random, CELL_CONTENTS)).forEach((sheet) => {
      Array.from({ length: AREAS_PER_SHEET }, () => areaThenCells(random)).forEach((formulas) => {
        const [joined, ...each] = valuesOn([sheet], formulas);
        assert.equal(joined, each.join(""), `${formulas[0]} seed ${seed}`);
      });
    });
  });
});
