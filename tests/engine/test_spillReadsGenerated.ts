// Which tables a read calculates first is decided from where they stand (sheetSpills.ts). A workbook
// calculated with its sheets in the other order reads them in another order: every cell must answer
// alike both ways.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { GeneratedSheet } from "./gridReadGenerator.ts";
import { spillReadsWorkbook } from "./spillReadsGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

const SEEDS = 300;

const answersByName = (sheets: GeneratedSheet[]) =>
  Object.fromEntries(new SpreadsheetEngine().calculateWorkbook(structuredClone(sheets)).map(({ name, data }) => [name, data]));

describe("generated tables and the reads where they spill", () => {
  it(`answer alike with the sheets in either order (seeds 0–${SEEDS - 1})`, () => {
    Array.from({ length: SEEDS }, (_, seed) => seed).forEach((seed) => {
      const sheets = spillReadsWorkbook(seededRandom(seed));
      assert.deepEqual(answersByName(sheets), answersByName(sheets.toReversed()), `seed ${seed}`);
    });
  });
});

const firstRows = (sheets: GeneratedSheet[]) => new SpreadsheetEngine().calculateWorkbook(sheets).map(({ data }) => data[0]);

describe("a read reaching a table not calculated yet", () => {
  it("calculates the table first when it stands on the read's row or above, left of it", () => {
    assert.deepEqual(
      firstRows([
        { name: "Sheet1", data: [[{ v: "=Two!B1" }, { v: "=Two!C2" }]] },
        { name: "Two", data: [[{ v: "=SEQUENCE(1,3)" }], [{ v: "=SEQUENCE(2,3)" }]] },
      ])[0],
      [2, 3],
    );
    assert.deepEqual(
      firstRows([
        { name: "Sheet1", data: [[{ v: "=SUM(Two!A:A)" }, { v: "=COUNT(Two!A:A)" }]] },
        { name: "Two", data: [[null], [{ v: "=SEQUENCE(3)" }]] },
      ])[0],
      [6, 3],
    );
  });
});
