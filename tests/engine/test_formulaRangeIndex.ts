// A lookup or COUNTIF-family criteria over a range holding formulas keeps the range's read for later
// calls while reading it again would calculate nothing and no early table calculation was undone
// since. The generated check: a workbook whose ranges are written the same way everywhere, so reads
// are kept and shared, calculates exactly as one whose every read spells its range differently, so no
// read is ever kept for another. Rerun with FORMULA_RANGE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateWorkbook } from "../../src/engine/index.ts";
import type { SheetData } from "../../src/engine/types.ts";
import { formulaRangeWorkbook, ownSpelling, sameSpelling } from "./formulaRangeGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

const CASES = 400;

const realRandom = Math.random;

/** The workbook calculated with RAND drawing from `seed`, so two calculations draw alike; an error is
 *  compared by its cell and kind, its formula's text being spelled differently. */
function calculatedWith(seed: number, sheets: SheetData[]): unknown[] {
  Math.random = seededRandom(seed);
  try {
    return calculateWorkbook(sheets).map(({ data, errors, circularLoops }) => ({
      data,
      circularLoops,
      errors: errors.map(({ cell, type }) => ({ cell, type })),
    }));
  } finally {
    Math.random = realRandom;
  }
}

const valueBelow = (sheets: SheetData[], at: [number, number]): unknown => calculateWorkbook(sheets)[0]?.data[at[0]]?.[at[1]];

describe("ranges holding formulas, read once", () => {
  it("answer lookups and criteria over formula keys", () => {
    const keys = Array.from({ length: 4 }, (_, row) => [{ v: `="k"&MOD(${row + 1},2)` }, { v: `=${row + 1}*10` }]);
    const sheet = (lookup: string): SheetData[] => [{ name: "S", data: [...keys, [{ v: lookup }]] }];
    assert.equal(valueBelow(sheet('=COUNTIF(A$1:A$4,"k1")+COUNTIF(A$1:A$4,"K1")'), [4, 0]), 4);
    assert.equal(valueBelow(sheet('=SUMIFS(B$1:B$4,A$1:A$4,"k0")+XLOOKUP("k1",A$1:A$4,B$1:B$4,,0,-1)'), [4, 0]), 90);
    assert.equal(valueBelow(sheet('=VLOOKUP("k0",A$1:B$4,2,FALSE)+MATCH("k1",A$1:A$4,0)'), [4, 0]), 21);
  });

  it("calculate as reads never kept do, over generated workbooks", () => {
    const first = Number(process.env["FORMULA_RANGE_SEED"] ?? 1);
    const seeds = process.env["FORMULA_RANGE_SEED"] ? [first] : Array.from({ length: CASES }, (_, index) => first + index);
    seeds.forEach((seed) => {
      const kept = calculatedWith(seed, formulaRangeWorkbook(seededRandom(seed), sameSpelling));
      const neverKept = calculatedWith(seed, formulaRangeWorkbook(seededRandom(seed), ownSpelling));
      assert.deepEqual(kept, neverKept, `FORMULA_RANGE_SEED=${seed}`);
    });
  });
});
