// calledRangeCells: a call's table as each range read takes it. Rerun the generated part with
// CALLED_RANGE_CELLS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calledRangeCells } from "../../src/engine/calledRangeCells.ts";
import { BLANK_ELEMENT, isBlankElement } from "../../src/engine/blankElement.ts";
import { NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const MIXED: CellValue[] = [1, BLANK_ELEMENT, "", "a", true, NA_ERROR, 0, Number.NaN, -2.5, BLANK_ELEMENT];

describe("calledRangeCells", () => {
  it("keeps the numbers only for the numeric read, a blank element and NaN left out", () => {
    assert.deepEqual(calledRangeCells(MIXED, { numericOnly: true }), [1, 0, -2.5]);
  });

  it("leaves out the blank elements for a read skipping blanks, empty text kept", () => {
    assert.deepEqual(calledRangeCells(MIXED, { numericOnly: false, skipBlanks: true }), [1, "", "a", true, NA_ERROR, 0, Number.NaN, -2.5]);
  });

  it("reads a blank element as 0 for every other read", () => {
    assert.deepEqual(calledRangeCells(MIXED, { numericOnly: false }), [1, 0, "", "a", true, NA_ERROR, 0, Number.NaN, -2.5, 0]);
    assert.deepEqual(calledRangeCells(MIXED, { numericOnly: false, skipBlanks: false }), [1, 0, "", "a", true, NA_ERROR, 0, Number.NaN, -2.5, 0]);
  });

  it("answers nothing for no cells, whatever the read", () => {
    [{ numericOnly: true }, { numericOnly: false }, { numericOnly: false, skipBlanks: true }].forEach((reading) =>
      assert.deepEqual(calledRangeCells([], reading), []),
    );
  });

  it("lets the numeric read win over skipBlanks", () => {
    assert.deepEqual(calledRangeCells(MIXED, { numericOnly: true, skipBlanks: true }), [1, 0, -2.5]);
  });
});

const SEED = Number(process.env["CALLED_RANGE_CELLS_SEED"] ?? Date.now() % 1_000_000);
const RUNS = 300;
const MAX_CELLS = 12;

describe(`calledRangeCells over generated tables (seed ${SEED})`, () => {
  it("never answers a blank element, keeps every other cell's order, and reads only the blank elements differently", () => {
    const random = seededRandom(SEED);
    Array.from({ length: RUNS }, () => Array.from({ length: Math.floor(random() * MAX_CELLS) }, () => pick(random, MIXED))).forEach((cells) => {
      const others = cells.filter((value) => !isBlankElement(value));
      assert.deepEqual(calledRangeCells(cells, { numericOnly: false, skipBlanks: true }), others);
      assert.deepEqual(
        calledRangeCells(cells, { numericOnly: false }),
        cells.map((value) => (isBlankElement(value) ? 0 : value)),
      );
      assert.deepEqual(calledRangeCells(cells, { numericOnly: true }), calledRangeCells(others, { numericOnly: true }));
      assert.ok(calledRangeCells(cells, { numericOnly: true }).every((value) => typeof value === "number" && !Number.isNaN(value)));
    });
  });
});
