import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/functions/index.js";
import { calculateSheet, normalizeData } from "../../src/engine/index.js";
import { spillAreasOf } from "../../src/engine/spillAreas.js";

describe("spillAreasOf", () => {
  it("groups spilled cells by anchor into the rectangle they cover, the anchor included", () => {
    const anchor = { row: 2, col: 1 };
    const cells = [
      { row: 2, col: 2, anchor },
      { row: 3, col: 1, anchor },
      { row: 3, col: 2, anchor },
      { row: 0, col: 5, anchor: { row: 0, col: 4 } },
    ];
    assert.deepEqual(spillAreasOf(cells), [
      { anchor, area: { top: 2, left: 1, bottom: 3, right: 2 } },
      { anchor: { row: 0, col: 4 }, area: { top: 0, left: 4, bottom: 0, right: 5 } },
    ]);
  });

  it("answers nothing for nothing spilled", () => {
    assert.deepEqual(spillAreasOf([]), []);
  });
});

describe("calculateSheet's spills", () => {
  const sheetOf = (data: unknown[][]) => ({ name: "S", data: normalizeData(data) });
  it("lists each table that spilled, and nothing for a table that could not", () => {
    const sheet = sheetOf([[{ v: "=SEQUENCE(2,3)" }, null, null, { v: '=SPLIT("a,b",",")' }], [], [{ v: "=SEQUENCE(2)" }], [{ v: 1 }]]);
    assert.deepEqual(calculateSheet(sheet, [sheet]).spills, [
      { anchor: { row: 0, col: 0 }, area: { top: 0, left: 0, bottom: 1, right: 2 } },
      { anchor: { row: 0, col: 3 }, area: { top: 0, left: 3, bottom: 0, right: 4 } },
    ]);
  });

  it("is left out when no formula spills", () => {
    const sheet = sheetOf([[{ v: "=1+1" }]]);
    assert.equal(calculateSheet(sheet, [sheet]).spills, undefined);
  });
});
