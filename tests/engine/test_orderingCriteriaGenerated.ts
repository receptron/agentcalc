// A range of stored texts and numbers answers an ordering criteria from its order index (criteriaOrderIndex.ts);
// the same range wrapped in INDEX(…,0,1) is no plain reference, so it is read cell by cell and every
// row is tested. Over generated workbooks, each criteria formula must answer alike both ways.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { GeneratedSheet } from "./gridReadGenerator.ts";
import { FORMULA_COLUMN, orderingCriteriaWorkbook } from "./orderingCriteriaGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

const SEEDS = 200;
const COLUMN_RANGE = /\b[A-C]1:[A-C]\d+\b/g;

const formulaAnswers = (sheets: GeneratedSheet[]) =>
  (new SpreadsheetEngine().calculateWorkbook(structuredClone(sheets))[0]?.data ?? []).map((row) => row[FORMULA_COLUMN]);

/** The sheets with every range of the criteria formulas read through INDEX, which the index never sees. */
const unindexed = (sheets: GeneratedSheet[]): GeneratedSheet[] =>
  sheets.map(({ name, data }) => ({
    name,
    data: data.map((cells) =>
      cells.map((cell, col) =>
        col === FORMULA_COLUMN && typeof cell === "object" && cell !== null ? { v: cell.v.replace(COLUMN_RANGE, "INDEX($&,0,1)") } : cell,
      ),
    ),
  }));

describe("generated ordering criteria over ranges of stored values", () => {
  it(`answer as the same ranges read cell by cell (seeds 0–${SEEDS - 1})`, () => {
    Array.from({ length: SEEDS }, (_, seed) => seed).forEach((seed) => {
      const sheets = orderingCriteriaWorkbook(seededRandom(seed));
      assert.deepEqual(formulaAnswers(sheets), formulaAnswers(unindexed(sheets)), `seed ${seed}`);
    });
  });
});
