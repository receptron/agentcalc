// A series or a pair of lists given as a reference reaching far past the sheet answers at once: a series is checked
// for being one row or one column before its places are laid out, and two lists are paired by their stored cells.
// Before, the reference was laid out whole and the calculation failed (#ERROR!).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isLineShape } from "../../src/engine/functions/lineReference.ts";
import { metricPairs, storedMetricPairs } from "../../src/engine/functions/metric-pairs-math.ts";
import { CALC_ERROR, DIV_ZERO_ERROR, NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import type { SparseCells } from "../../src/engine/sparseCells.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { AT_ONCE, sheet, type Rows } from "./rawCellSheets.ts";

const HUGE = "S!A1:XFD262144";
const COLUMN = "S!A1:A1048576";

const answersOn = (rows: Rows, formulas: string[]): CellValue[] => valuesOn([sheet("S", rows)], formulas);
const blankSheet: Rows = [[""]];

describe("isLineShape", () => {
  it("is one row or one column", () => {
    assert.equal(isLineShape(1, 1), true);
    assert.equal(isLineShape(5, 1), true);
    assert.equal(isLineShape(5, 5), true);
  });
  it("is not a block of more than one row and column", () => {
    assert.equal(isLineShape(4, 2), false);
    assert.equal(isLineShape(2 ** 34, 2 ** 14), false);
  });
});

describe("a series reference past the sheet that is not one row or one column", () => {
  const formulas = [
    `=DIFF(${HUGE})`,
    `=CHANGEPOINTS(${HUGE},"pelt","l2")`,
    `=CWT(${HUGE},{1},"morl")`,
    `=WHITTAKER(${HUGE},1)`,
    `=ARIMA(${HUGE},{1,0,0})`,
    `=ETS(${HUGE},"ann")`,
    `=MANNKENDALL.TEST(${HUGE})`,
    `=CUMSUM(${HUGE})`,
    `=FFT(${HUGE})`,
    `=FILLNA(${HUGE},0)`,
    `=INTERPOLATE(${HUGE})`,
    `=GARCH(${HUGE})`,
    `=QCUT(${HUGE},4)`,
  ];
  it("answers #VALUE! at once, as a small block does", AT_ONCE, () => {
    assert.deepEqual(
      answersOn(blankSheet, formulas),
      formulas.map(() => "#VALUE!"),
    );
    assert.deepEqual(answersOn(blankSheet, [`=DIFF(S!A1:B2)`, `=ARIMA(S!A1:B5,{1,0,0})`]), ["#VALUE!", "#VALUE!"]);
  });
  it("answers #VALUE! for a list of edges, fractions or labels as a small block does", AT_ONCE, () => {
    const formulas = (list: string): string[] => [`=QCUT(S!A1:A2,${list})`, `=CUT(S!A1:A2,${list})`, `=CUT(S!A1:A2,{0,9},${list})`];
    assert.deepEqual(
      answersOn([[1], [2]], [...formulas(HUGE), ...formulas("S!A1:B2")]),
      [...formulas(HUGE), ...formulas("S!A1:B2")].map(() => "#VALUE!"),
    );
  });
  it("still answers #REF! for a sheet that does not exist", AT_ONCE, () =>
    assert.deepEqual(answersOn(blankSheet, [`=DIFF(Nope!A1:XFD262144)`, `=REGRESSION.SCORE(Nope!A1:XFD262144,${HUGE})`]), ["#REF!", "#REF!"]),
  );
  it("reads a whole column past the sheet as the series it is", AT_ONCE, () => {
    assert.deepEqual(answersOn([[1], [3], [6]], [`=INDEX(FILLNA(S!A1:A5,0),3)`, `=INDEX(FILLNA(S!A1:E1,0),5)`, `=DIFF(${COLUMN})`]), [6, 0, "#VALUE!"]);
  });
});

describe("two lists past the sheet paired by their stored cells", () => {
  it("answers #CALC! at once when no pair holds a value", AT_ONCE, () =>
    assert.deepEqual(
      answersOn(blankSheet, [`=REGRESSION.SCORE(${HUGE},${HUGE})`, `=CLUSTER.AGREEMENT(${HUGE},${HUGE})`, `=JONCKHEERE.TEST(${HUGE},${HUGE})`]),
      ["#CALC!", "#CALC!", "#CALC!"],
    ),
  );
  it("answers #N/A for lists of different lengths", AT_ONCE, () => assert.deepEqual(answersOn(blankSheet, [`=REGRESSION.SCORE(S!A1:A5,${HUGE})`]), ["#N/A"]));
  it("pairs the stored cells as the same lists inside the sheet do", AT_ONCE, () => {
    const rows: Rows = [
      [1, 2],
      [3, 5],
      [4, 4],
    ];
    const [past, inside] = answersOn(rows, [`=REGRESSION.SCORE(S!A1:A1048576,S!B1:B1048576)`, `=REGRESSION.SCORE(S!A1:A3,S!B1:B3)`]);
    assert.equal(typeof inside, "number");
    assert.equal(past, inside);
  });
  it("answers the first stored error", AT_ONCE, () => assert.deepEqual(answersOn([[1, "=1/0"]], [`=REGRESSION.SCORE(${HUGE},${HUGE})`]), ["#DIV/0!"]));
});

const POOL: readonly CellValue[] = ["", "", "", 0, 1, 2.5, "a", true, NA_ERROR, DIV_ZERO_ERROR];

/** A list's cells kept as its stored cells: the blank ones left out. */
function stored(cells: readonly CellValue[]): SparseCells {
  const places = cells.flatMap((cell, place) => (cell === "" ? [] : [place]));
  return { size: cells.length, places, values: places.map((place) => cells[place] ?? "") };
}

function* listPairs(seed: number, count: number): Generator<[CellValue[], CellValue[]]> {
  let state = seed;
  const next = (bound: number): number => {
    state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
    return state % bound;
  };
  const list = (length: number): CellValue[] => Array.from({ length }, () => POOL[next(POOL.length)] ?? "");
  const MAX_LENGTH = 7;
  for (let index = 0; index < count; index++) {
    const length = next(MAX_LENGTH);
    yield [list(length), list(next(2) === 0 ? length : next(MAX_LENGTH))];
  }
}

describe("storedMetricPairs", () => {
  const SEED = 450;
  const CASES = 5000;
  it("pairs the stored cells as metricPairs pairs the lists laid out", () => {
    [...listPairs(SEED, CASES)].forEach(([actual, predicted]) =>
      assert.deepEqual(storedMetricPairs(stored(actual), stored(predicted)), metricPairs(actual, predicted), JSON.stringify([actual, predicted])),
    );
  });
  it("answers #CALC!, #N/A and the first error as metricPairs does", () => {
    const huge = { size: 2 ** 34, places: [], values: [] };
    assert.deepEqual(storedMetricPairs(huge, huge), CALC_ERROR);
    assert.deepEqual(storedMetricPairs(huge, stored([1])), NA_ERROR);
    assert.deepEqual(storedMetricPairs(stored([1, NA_ERROR]), stored([DIV_ZERO_ERROR, 1])), NA_ERROR);
  });
});
