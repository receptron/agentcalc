// OUTLIERS' "mad" and "hampel" and ANOMALY.SCORE: worked examples and refusals. Reference values are in
// test_anomalyReference.ts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expectAll, spilledBeside, spilledColumnBeside } from "./formulaAnswers.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

const spilledColumn = (formula: string, rows: StoredCellValue[][] = [[0]]): CellValue[] => spilledColumnBeside(formula, rows);

describe("OUTLIERS' robust methods", () => {
  it('flags a modified z-score beyond 3.5 with "mad"', () => {
    assert.deepEqual(spilledColumn('=OUTLIERS({1;2;3;4;100}, "mad")'), [false, false, false, false, true]);
    assert.deepEqual(spilledColumn('=OUTLIERS({1;2;3;4;100}, "MAD", 1.3)'), [true, false, false, false, true]);
  });

  it('flags a point far from its window\'s median with "hampel", never the first or last k', () => {
    assert.deepEqual(spilledColumn('=OUTLIERS({1;1;1;10;1;1;1}, "hampel")'), [false, false, false, true, false, false, false]);
    assert.deepEqual(spilledColumn('=OUTLIERS({10;1;1;1;1;1;10}, "hampel", 3, 1)'), [false, false, false, false, false, false, false]);
    assert.deepEqual(spilledColumn('=OUTLIERS({1;10;1;1;1;1;1}, "hampel", 3, 1)'), [false, true, false, false, false, false, false]);
  });

  it("refuses a spread of 0, a bad window or threshold, and a window given to another method", () => {
    expectAll([
      ['=OUTLIERS({5;5;5;9}, "mad")', "#DIV/0!"],
      ['=OUTLIERS({1;2;3}, "hampel", 3, 0)', "#NUM!"],
      ['=OUTLIERS({1;2;3}, "hampel", 3, 1.5)', "#NUM!"],
      ['=OUTLIERS({1;2;3}, "hampel", -1)', "#NUM!"],
      ['=OUTLIERS({1;2;3}, "mad", -1)', "#NUM!"],
      ['=OUTLIERS({1;2;3}, "iqr", 1.5, 2)', "#VALUE!"],
      ['=OUTLIERS({1;2;3}, "grubbs")', "#VALUE!"],
    ]);
  });
});

describe("ANOMALY.SCORE", () => {
  it("answers the local outlier factor, near 1 in a cluster and the density ratio for an outlier", () => {
    const scores = spilledColumn('=ANOMALY.SCORE({0;1;2;10}, "lof", 1)');
    [1, 1, 1, 8].forEach((expected, at) => assert.ok(Math.abs(Number(scores[at]) - expected) < 1e-8, `${at}`));
  });

  it("answers MAHALANOBIS of the rows from their own mean, and leaves a row with a blank blank", () => {
    const rows: StoredCellValue[][] = [
      [1, 2],
      [2, 1],
      [3, 5],
      ["", 4],
      [4, 3],
      [9, 9],
    ];
    assert.deepEqual(spilledBeside('=ANOMALY.SCORE(A1:B6, "mahalanobis")', rows), spilledBeside("=MAHALANOBIS(A1:B6, A1:B6)", rows));
    assert.equal(spilledColumn('=ANOMALY.SCORE(A1:B6, "lof", 2)', rows)[3], "");
  });

  it("refuses one row, a bad k, k beside mahalanobis and another method", () => {
    expectAll([
      ['=ANOMALY.SCORE({1,2}, "lof")', "#NUM!"],
      ['=ANOMALY.SCORE({1;2;3}, "lof", 0)', "#NUM!"],
      ['=ANOMALY.SCORE({1;2;3}, "lof", 1.5)', "#NUM!"],
      ['=ANOMALY.SCORE({1;2;3}, "mahalanobis", 2)', "#VALUE!"],
      ['=ANOMALY.SCORE({1;2;3}, "iforest")', "#VALUE!"],
    ]);
  });
});
