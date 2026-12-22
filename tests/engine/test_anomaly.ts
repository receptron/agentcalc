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

  it("pins the modified z-score's 0.6745 and 3.5 at their edges", () => {
    assert.deepEqual(spilledColumn('=OUTLIERS({1;2;3;4;100}, "mad", 1.349)'), [false, false, false, false, true]);
    assert.deepEqual(spilledColumn('=OUTLIERS({1;2;3;4;100}, "mad", 1.3489)'), [true, false, false, false, true]);
    assert.deepEqual(spilledColumn('=OUTLIERS({1;2;3;4;8.2}, "mad")'), [false, false, false, false, true]);
    assert.deepEqual(spilledColumn('=OUTLIERS({1;2;3;4;8.1}, "mad")'), [false, false, false, false, false]);
  });

  it("pins hampel's 1.4826, its default threshold and k, and scales the MAD before the threshold", () => {
    assert.deepEqual(spilledColumn('=OUTLIERS({0;5;1}, "hampel", 2.698, 1)'), [false, false, false]);
    assert.deepEqual(spilledColumn('=OUTLIERS({0;5;1}, "hampel", 2.6979, 1)'), [false, true, false]);
    assert.deepEqual(spilledColumn('=OUTLIERS({1;2;3;12.9;4;5;6}, "hampel")'), [false, false, false, true, false, false, false]);
    assert.deepEqual(spilledColumn('=OUTLIERS({1;2;3;12.89;4;5;6}, "hampel")'), [false, false, false, false, false, false, false]);
    assert.deepEqual(spilledColumn('=OUTLIERS({-5;22.239;0}, "hampel", 3, 1)'), [false, true, false]);
    assert.deepEqual(spilledColumn('=OUTLIERS({0;1;0}, "hampel", 1.3E308, 1)'), [false, true, false]);
  });

  it("refuses hampel past its work limit, and answers all FALSE when no full window fits", () => {
    expectAll([['=OUTLIERS(SEQUENCE(10000), "hampel", 3, 1000)', "#NUM!"]]);
    assert.equal(spilledColumn('=OUTLIERS(SEQUENCE(10000), "hampel", 3, 4999)').length, 10000);
    assert.deepEqual(spilledColumn('=OUTLIERS({0;0;9}, "hampel", 3, 5000000)'), [false, false, false]);
  });

  it("answers #DIV/0! in every cell for a MAD of 0", () => {
    assert.deepEqual(spilledColumn('=OUTLIERS({5;5;5;9}, "mad")'), ["#DIV/0!", "#DIV/0!", "#DIV/0!", "#DIV/0!"]);
  });

  it("reads the data, then the method, then the threshold, then k", () => {
    expectAll([
      ['=OUTLIERS(IF({1;0;1},{1;2;3},NA()), "bad")', "#N/A"],
      ['=OUTLIERS({1;2;3}, "bad", NA())', "#VALUE!"],
      ['=OUTLIERS({1;2;3}, "iqr", NA(), 1)', "#N/A"],
      ['=OUTLIERS({1;2;3}, "mad", 3, 1)', "#VALUE!"],
      ['=OUTLIERS({1;2;3}, "zscore", 3, 1)', "#VALUE!"],
    ]);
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

  it("answers each row's score in its own row, blank for a row with a blank, text or logical", () => {
    const rows: StoredCellValue[][] = [
      [1, 2],
      [2, 1],
      ["", 4],
      [3, 5],
      ["x", 1],
      [4, 3],
      [true, 2],
      [9, 9],
    ];
    const complete = [
      [1, 2],
      [2, 1],
      [3, 5],
      [4, 3],
      [9, 9],
    ]
      .map((row) => row.join(","))
      .join(";");
    const blanks = [2, 4, 6];
    const placed = (scores: readonly CellValue[]): CellValue[] => {
      const queue = [...scores];
      return rows.map((_, at) => (blanks.includes(at) ? "" : (queue.shift() ?? "missing")));
    };
    assert.deepEqual(spilledColumn('=ANOMALY.SCORE(A1:B8, "mahalanobis")', rows), placed(spilledColumn(`=MAHALANOBIS({${complete}}, {${complete}})`)));
    assert.deepEqual(spilledColumn('=ANOMALY.SCORE(A1:B8, "lof", 2)', rows), placed(spilledColumn(`=ANOMALY.SCORE({${complete}}, "lof", 2)`)));
  });

  it("takes k 20 when left out, scores duplicates, and breaks a distance tie to the earlier row", () => {
    assert.deepEqual(spilledColumn('=ANOMALY.SCORE(SEQUENCE(25)^1.5, "lof")'), spilledColumn('=ANOMALY.SCORE(SEQUENCE(25)^1.5, "lof", 20)'));
    assert.notDeepEqual(spilledColumn('=ANOMALY.SCORE(SEQUENCE(25)^1.5, "lof")'), spilledColumn('=ANOMALY.SCORE(SEQUENCE(25)^1.5, "lof", 19)'));
    assert.deepEqual(spilledColumn('=ANOMALY.SCORE({0;0;1}, "lof", 1)'), [1, 1, 10000000001]);
    assert.deepEqual(spilledColumn('=ANOMALY.SCORE({0;2;4;5}, "lof", 1)'), [1, 1, 1, 1]);
    assert.deepEqual(spilledColumn('=ANOMALY.SCORE({0;1;1E155}, "lof", 1)'), [1, 1, "#NUM!"]);
    assert.deepEqual(spilledColumn('=OUTLIERS({-1E308;1E308;-1E308}, "hampel", 3, 1)'), [false, "#NUM!", false]);
  });
});

describe("ANOMALY.SCORE's arguments", () => {
  it("reads the data, then the method, then k", () => {
    expectAll([
      ['=ANOMALY.SCORE(IF({1;0;1},{1;2;3},NA()), "bad")', "#N/A"],
      ["=ANOMALY.SCORE({1;2;3}, NA(), 1/0)", "#N/A"],
      ['=ANOMALY.SCORE({1;2;3}, "mahalanobis", NA())', "#VALUE!"],
      ['=ANOMALY.SCORE({1,2}, "mahalanobis")', "#DIV/0!"],
    ]);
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
