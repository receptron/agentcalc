// TOCOL, TOROW, WRAPROWS, WRAPCOLS and EXPAND as Microsoft documents them. The generated check:
// wrapping a vector and reading it back with TOCOL / TOROW gives the vector, padding aside.
// Rerun a failure with RESHAPE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expandTable, ignoredCells, vectorOf, wrapVector } from "../../src/engine/reshapeMath.ts";
import { CALC_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import type { CellArray } from "../../src/engine/types.ts";

const keepAll = { blanks: false, errors: false };

describe("ignoredCells", () => {
  it("reads 0–3, truncated, and nothing else", () => {
    assert.deepEqual(ignoredCells(0), keepAll);
    assert.deepEqual(ignoredCells(1), { blanks: true, errors: false });
    assert.deepEqual(ignoredCells(2.9), { blanks: false, errors: true });
    assert.deepEqual(ignoredCells(3), { blanks: true, errors: true });
    assert.equal(ignoredCells(4), null);
    assert.equal(ignoredCells(-1), null);
  });
});

describe("vectorOf", () => {
  const table: CellArray = [
    [1, "", 3],
    [NA_ERROR, 5, 6],
  ];

  it("reads row by row or column by column, leaving out what is ignored", () => {
    assert.deepEqual(vectorOf(table, keepAll, false), [1, "", 3, NA_ERROR, 5, 6]);
    assert.deepEqual(vectorOf(table, keepAll, true), [1, NA_ERROR, "", 5, 3, 6]);
    assert.deepEqual(
      vectorOf(table, { blanks: true, errors: true }, false, (row, col) => row === 0 && col === 1),
      [1, 3, 5, 6],
    );
  });

  it("leaves out only the cells said to be blank, never empty text as such", () => {
    const blankAtSecond = (row: number, col: number): boolean => row === 0 && col === 1;
    assert.deepEqual(vectorOf(table, { blanks: true, errors: false }, false, blankAtSecond), [1, 3, NA_ERROR, 5, 6]);
    assert.deepEqual(vectorOf(table, { blanks: true, errors: false }, false), [1, "", 3, NA_ERROR, 5, 6]);
  });

  it("is #CALC! when nothing is left", () => {
    assert.equal(
      vectorOf([[""]], { blanks: true, errors: false }, false, () => true),
      CALC_ERROR,
    );
  });
});

describe("wrapVector and expandTable", () => {
  it("fold a vector into rows or columns, padding the last", () => {
    assert.deepEqual(wrapVector([[1, 2, 3]], 2, NA_ERROR, false), [
      [1, 2],
      [3, NA_ERROR],
    ]);
    assert.deepEqual(wrapVector([[1], [2], [3]], 2, 0, true), [
      [1, 3],
      [2, 0],
    ]);
  });

  it("give a vector back as one line, unpadded, for a count at least its length", () => {
    assert.deepEqual(wrapVector([[1, 2]], 3, NA_ERROR, false), [[1, 2]]);
    assert.deepEqual(wrapVector([[1, 2]], 2, NA_ERROR, true), [[1], [2]]);
  });

  it("answer #VALUE! for no vector and #NUM! for a count below 1", () => {
    assert.equal(
      wrapVector(
        [
          [1, 2],
          [3, 4],
        ],
        2,
        NA_ERROR,
        false,
      ),
      VALUE_ERROR,
    );
    assert.equal(wrapVector([[1, 2]], 0.5, NA_ERROR, false), NUM_ERROR);
  });

  it("grow a table, keep a size left out, and refuse to shrink", () => {
    assert.deepEqual(expandTable([[1, 2]], 2, 3, 0), [
      [1, 2, 0],
      [0, 0, 0],
    ]);
    assert.deepEqual(expandTable([[1, 2]], undefined, 3, "-"), [[1, 2, "-"]]);
    assert.equal(expandTable([[1]], 1e100, 1, 0), NUM_ERROR);
    assert.equal(expandTable([[1]], 1, 16_385, 0), NUM_ERROR);
    assert.equal(
      expandTable(
        [
          [1, 2],
          [3, 4],
        ],
        1,
        2,
        0,
      ),
      VALUE_ERROR,
    );
  });
});

describe("through the engine", () => {
  const grid = [
    [1, 2, 3],
    [4, "", 6],
  ];

  it("spill the reshaped table", () => {
    assert.deepEqual(spilledBeside("=TOCOL(A1:C2,1)", grid), [[1], [2], [3], [4], [6]]);
    assert.deepEqual(spilledBeside("=TOROW(A1:C2,0,TRUE)", grid), [[1, 4, 2, 0, 3, 6]]);
    assert.deepEqual(spilledBeside("=WRAPROWS(A1:C1,2)", grid), [
      [1, 2],
      [3, "#N/A"],
    ]);
    assert.deepEqual(spilledBeside("=EXPAND(A1:C2,3,4,0)", grid), [
      [1, 2, 3, 0],
      [4, 0, 6, 0],
      [0, 0, 0, 0],
    ]);
  });

  it("TOCOL keeps empty text when leaving blanks out: a formula's \"\" and an array's", () => {
    assert.equal(formulaValue('=ROWS(TOCOL({"",1},1))'), 2);
    assert.equal(valueBelow([[1], ['=""'], [""]], "=ROWS(TOCOL(A1:A3,1))"), 2);
    assert.equal(valueBelow([[1], ['=""'], [""]], "=ROWS(TOCOL(A1:A3))"), 3);
  });

  it("pad with an error a calculation answers, keeping the table", () => {
    assert.deepEqual(spilledBeside("=EXPAND({1,2},2,3,1/0)", grid), [
      [1, 2, "#DIV/0!"],
      ["#DIV/0!", "#DIV/0!", "#DIV/0!"],
    ]);
  });

  it("answer #NUM! for a table larger than a sheet", () => {
    assert.equal(formulaValue("=COLUMNS(TOROW(SEQUENCE(16385)))"), "#NUM!");
    assert.equal(formulaValue("=ROWS(WRAPCOLS(SEQUENCE(16385),1))"), "#NUM!");
    assert.equal(formulaValue("=COLUMNS(TOROW(SEQUENCE(16384)))"), 16384);
    assert.equal(formulaValue("=ROWS(EXPAND(1,1025,1025))"), "#NUM!");
  });

  it("answer the argument errors", () => {
    assert.deepEqual(spilledBeside("=TOCOL(A1:C2,4)", grid), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=WRAPROWS(A1:C2,2)", grid), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=EXPAND(A1:C2,1,3)", grid), [["#VALUE!"]]);
  });
});

const baseSeed = Number(process.env.RESHAPE_SEED ?? Date.now() % 1_000_000);

describe(`wrap and read back (seed ${baseSeed})`, () => {
  it("gives the vector back, padding aside", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 300 }).forEach(() => {
      const length = 1 + Math.floor(random() * 30);
      const vector = Array.from({ length }, (_, index) => index + 1);
      const size = 1 + Math.floor(random() * 8);
      const byColumn = random() < 0.5;
      const wrapped = wrapVector([vector], size, "pad", byColumn);
      assert.ok(Array.isArray(wrapped));
      const back = vectorOf(wrapped, keepAll, byColumn);
      assert.deepEqual(Array.isArray(back) ? back.filter((cell) => cell !== "pad") : back, vector, `seed ${baseSeed}: ${length} by ${size}`);
    });
  });
});
