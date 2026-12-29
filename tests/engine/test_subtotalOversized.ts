// SUBTOTAL and AGGREGATE over a reference too large to lay out checked every place for a cell to leave out, so on an
// empty sheet they ran without answering. They now ask the places past the sheet once per row, so they answer as SUM
// does, and stored cells, nested totals and hidden rows answer as the same cells laid out (#936).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { SheetData } from "../../src/engine/index.ts";
import { HUGE, answerOn, onEmpty } from "./oversizedSheets.ts";
import { generatedSheet, storedAgreesWithLaidOut, type Cell } from "./oversizedEquivalence.ts";
import type { Random } from "./seededRandom.ts";

// Generous: checking every place of the reference took longer than a test may run.
const QUICK_MS = 20_000;
const BASE_SEED = 936;
const SEEDS = 5;
const VALUES: Cell[] = [1, 2, -3, 4.5, true, "x", null, { v: "=1/0" }, { v: "=SUBTOTAL(9,B1)" }, { v: "=AGGREGATE(9,6,B1)" }, { v: "=2*3" }];
// Rows the generated sheet hides, within its cells and far past them (0-based).
const HIDDEN_SPANS = [
  { first: 1, last: 1 },
  { first: 3, last: 4 },
  { first: 5000, last: 5001 },
];
const HIDDEN_ODDS = 0.5;
const SHEET_ROWS = 262_144;
// Generous: the reference is cut row by row here, and looking up each row in every span took minutes.
const FRAGMENTED_MS = 60_000;
// Every other row of the sheet, hidden by hand or by a filter: as many spans as the reference has rows to check.
const EVERY_OTHER_ROW = Array.from({ length: SHEET_ROWS / 2 }, (_, index) => ({ first: 2 * index, last: 2 * index }));

const FORMULAS = [
  "SUBTOTAL(9,@V)",
  "SUBTOTAL(109,@V)",
  "SUBTOTAL(1,@V)",
  "SUBTOTAL(104,@V)",
  "AGGREGATE(9,6,@V)",
  "AGGREGATE(9,5,@V)",
  "AGGREGATE(4,7,@V)",
  "AGGREGATE(14,6,@V,1)",
  "AGGREGATE(15,3,@V,2)",
];

const hidingSheet = (random: Random): SheetData[] => {
  const sheet = generatedSheet(random, "V", VALUES);
  return [{ ...sheet, hiddenRows: HIDDEN_SPANS.filter(() => random() < HIDDEN_ODDS) }];
};

describe("SUBTOTAL and AGGREGATE over a reference too large to lay out (#936)", () => {
  it("answer on an empty sheet as the functions over no value, at once", () => {
    const started = Date.now();
    const cases: [string, unknown][] = [
      ["=SUBTOTAL(9,@)", 0],
      ["=SUBTOTAL(109,@)", 0],
      ["=SUBTOTAL(1,@)", "#DIV/0!"],
      ["=AGGREGATE(9,6,@)", 0],
      ["=AGGREGATE(9,7,@)", 0],
      ["=AGGREGATE(14,6,@,1)", "#NUM!"],
    ];
    assert.deepEqual(
      cases.map(([formula]) => onEmpty(formula)),
      cases.map(([, answer]) => answer),
    );
    assert.ok(Date.now() - started < QUICK_MS, `took ${Date.now() - started} ms`);
  });

  it("answer at once on an empty sheet hiding every other row, by hand or by a filter", () => {
    const started = Date.now();
    const empty = (spans: Partial<SheetData>): SheetData[] => [{ name: "S", data: [], ...spans }];
    assert.deepEqual(
      [
        answerOn(empty({ hiddenRows: EVERY_OTHER_ROW }), `=SUBTOTAL(109,${HUGE})`),
        answerOn(empty({ filteredRows: EVERY_OTHER_ROW }), `=AGGREGATE(9,5,${HUGE})`),
      ],
      [0, 0],
    );
    assert.ok(Date.now() - started < FRAGMENTED_MS, `took ${Date.now() - started} ms`);
  });

  it("answer stored cells, nested totals and hidden rows as the same cells laid out", () => {
    storedAgreesWithLaidOut(BASE_SEED, SEEDS, FORMULAS, hidingSheet);
  });
});
