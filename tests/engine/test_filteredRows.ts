import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { filteredSpans, leavesRowOut, type FilteringTotal } from "../../src/engine/filteredRows.js";
import type { RowHiding } from "../../src/engine/types.js";
import { isRowHiddenIn } from "../../src/engine/hiddenRows.js";
import { seededRandom } from "./seededRandom.ts";

describe("leavesRowOut", () => {
  const totals: FilteringTotal[] = [
    { kind: "SUBTOTAL", skipsHiddenRows: false },
    { kind: "SUBTOTAL", skipsHiddenRows: true },
    { kind: "AGGREGATE", skipsHiddenRows: false },
    { kind: "AGGREGATE", skipsHiddenRows: true },
  ];
  const hidings: RowHiding[] = ["shown", "hidden", "filtered"];

  it("leaves filtered rows out of every SUBTOTAL, hidden rows out of 101–111, and both out of AGGREGATE's odd options alone", () => {
    assert.deepEqual(
      totals.map((total) => hidings.map((hiding) => leavesRowOut(total, hiding))),
      [
        [false, false, true],
        [false, true, true],
        [false, false, false],
        [false, true, true],
      ],
    );
  });

  it("never leaves a shown row out, and leaves out of a total whatever it leaves out of hidden rows' when filtered", () => {
    totals.forEach((total) => {
      assert.equal(leavesRowOut(total, "shown"), false);
      assert.ok(!leavesRowOut(total, "hidden") || leavesRowOut(total, "filtered"));
    });
  });
});

describe("filteredSpans", () => {
  it("joins consecutive rows, in order, once each, leaving out what is not a row", () => {
    assert.deepEqual(filteredSpans([5, 1, 2, 3, 2, 9, -1, 1.5, 10]), [
      { first: 1, last: 3 },
      { first: 5, last: 5 },
      { first: 9, last: 10 },
    ]);
    assert.deepEqual(filteredSpans([]), []);
  });

  it("holds exactly the rows it was given, for generated sets", () => {
    const seed = 1108;
    const random = seededRandom(seed);
    Array.from({ length: 200 }, () => new Set(Array.from({ length: Math.floor(random() * 40) }, () => Math.floor(random() * 60)))).forEach((rows) => {
      const spans = filteredSpans(rows);
      Array.from({ length: 62 }, (_, row) => row).forEach((row) => assert.equal(isRowHiddenIn(spans, row), rows.has(row), `seed ${seed}, row ${row}`));
      spans.slice(1).forEach((span, index) => assert.ok(span.first > (spans[index]?.last ?? -1) + 1, `seed ${seed}: spans apart`));
    });
    assert.equal(isRowHiddenIn(undefined, 0), false);
  });
});
