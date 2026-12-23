// MANNKENDALL.TEST and JONCKHEERE.TEST: worked examples, the arguments and their refusals, and the pure rules.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { jonckheereTerpstra } from "../../src/engine/functions/jonckheere-math.ts";
import { mkScore, varianceOfS } from "../../src/engine/functions/mann-kendall-math.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";

const column = (values: readonly StoredCellValue[]): StoredCellValue[][] => values.map((value) => [value]);
const mk = (values: readonly StoredCellValue[], rest = ""): CellValue[][] => spilledBeside(`=MANNKENDALL.TEST(A1:A${values.length}${rest})`, column(values));
const valueOf = (cells: CellValue[][], name: string): CellValue | undefined => cells.find((row) => row[0] === name)?.[1];

describe("MANNKENDALL.TEST on a worked example", () => {
  it("scores a rising line: every later point above, S = n(n − 1)/2", () => {
    const cells = mk([1, 2, 3, 4, 5]);
    assert.deepEqual(
      cells.map((row) => row[0]),
      ["trend", "h", "p", "z", "Tau", "s", "var_s", "slope", "intercept"],
    );
    const varS = (5 * 4 * 15) / 18;
    assert.equal(valueOf(cells, "trend"), "increasing");
    assert.equal(valueOf(cells, "h"), true);
    assert.equal(valueOf(cells, "s"), 10);
    assert.equal(valueOf(cells, "var_s"), varS);
    assert.equal(valueOf(cells, "z"), 9 / Math.sqrt(varS));
    assert.equal(valueOf(cells, "Tau"), 1);
    assert.equal(valueOf(cells, "slope"), 1);
    assert.equal(valueOf(cells, "intercept"), 1);
  });

  it("skips a blank point, and reads a falling series as decreasing", () => {
    const cells = mk([9, "", 7, 6, 4, 3, 1]);
    assert.equal(valueOf(cells, "trend"), "decreasing");
    assert.equal(valueOf(cells, "s"), -15);
  });

  it("is #DIV/0! for one point, and answers no trend for a flat series", () => {
    assert.deepEqual(mk([3]), [["#DIV/0!"]]);
    assert.equal(valueOf(mk([2, 2, 2, 2]), "trend"), "no trend");
  });

  it("sums S over each season's own series", () => {
    const cells = mk([1, 10, 2, 11, 3, 12], ',"seasonal",0.05,2');
    assert.equal(valueOf(cells, "s"), 6);
    assert.equal(valueOf(cells, "Tau"), 1);
  });
});

describe("MANNKENDALL.TEST's arguments", () => {
  it("refuses an unknown variant, an alpha outside (0, 1) and a bad period", () => {
    assert.deepEqual(mk([1, 2, 3], ',"sen"'), [["#VALUE!"]]);
    ["0", "1", "-0.5"].forEach((alpha) => assert.deepEqual(mk([1, 2, 3], `,"original",${alpha}`), [["#NUM!"]], alpha));
    ["0", "1.5"].forEach((period) => assert.deepEqual(mk([1, 2, 3], `,"seasonal",0.05,${period}`), [["#NUM!"]], period));
    assert.deepEqual(mk([1, 2, 3], ',"original",0.05,12'), [["#VALUE!"]]);
    assert.deepEqual(mk([1, "x", 3]), [["#VALUE!"]]);
  });

  it("takes up to 2,000 points and refuses more", () => {
    assert.equal(formulaValue("=INDEX(MANNKENDALL.TEST(SEQUENCE(2000)),6,2)"), (2000 * 1999) / 2);
    assert.equal(formulaValue("=MANNKENDALL.TEST(SEQUENCE(2001))"), "#NUM!");
  });

  it("takes period 12 when left out, and is #DIV/0! for a period no season can hold two points of", () => {
    const series = Array.from({ length: 30 }, (_, t) => (t % 12) + t / 10);
    assert.deepEqual(mk(series, ',"seasonal"'), mk(series, ',"seasonal",0.05,12'));
    ["30", "1E10"].forEach((period) => assert.deepEqual(mk(series, `,"seasonal",0.05,${period}`), [["#DIV/0!"]], period));
  });

  it("finds no trend at an alpha so small that 1 − α/2 rounds to 1, as pymannkendall", () => {
    const cells = mk(
      Array.from({ length: 100 }, (_, t) => t + 1),
      ",,1E-20",
    );
    assert.equal(valueOf(cells, "trend"), "no trend");
    assert.equal(valueOf(cells, "h"), false);
  });

  it("takes alpha 0.05 when left out", () => {
    assert.equal(valueOf(mk([1, 2, 3, 4]), "h"), false);
    assert.equal(valueOf(mk([1, 2, 3, 4], ',"original",0.1'), "h"), true);
  });
});

const jt = (rows: readonly StoredCellValue[][], rest = ""): CellValue[][] =>
  spilledBeside(`=JONCKHEERE.TEST(A1:A${rows.length},B1:B${rows.length}${rest})`, rows);

describe("JONCKHEERE.TEST", () => {
  it("counts the later group's larger values, a tie a half, groups in SORT's order of their labels", () => {
    const rows: StoredCellValue[][] = [
      [3, "b"],
      [1, "a"],
      [4, "b"],
      [2, "a"],
      [2, "b"],
    ];
    const cells = jt(rows);
    assert.deepEqual(
      cells.map((row) => row[0]),
      ["statistic", "pvalue", "zstat", "mean_null", "var_null", "tau"],
    );
    assert.equal(valueOf(cells, "statistic"), 5.5);
    assert.equal(valueOf(cells, "mean_null"), 3);
    const smaller = jt(rows, ',"smaller"');
    assert.ok(Math.abs(Number(valueOf(smaller, "pvalue")) + Number(valueOf(cells, "pvalue")) - 1) < 1e-15);
  });
});

describe("JONCKHEERE.TEST's arguments", () => {
  it("refuses one group, an unknown alternative, mismatched lengths and text values", () => {
    assert.deepEqual(
      jt([
        [1, "a"],
        [2, "a"],
      ]),
      [["#NUM!"]],
    );
    assert.deepEqual(
      jt(
        [
          [1, "a"],
          [2, "b"],
        ],
        ',"up"',
      ),
      [["#VALUE!"]],
    );
    assert.deepEqual(
      spilledBeside("=JONCKHEERE.TEST(A1:A3,B1:B2)", [
        [1, "a"],
        [2, "b"],
        [3, "b"],
      ]),
      [["#N/A"]],
    );
    assert.deepEqual(
      jt([
        ["x", "a"],
        [2, "b"],
      ]),
      [["#VALUE!"]],
    );
  });
});

describe("JONCKHEERE.TEST's edges", () => {
  it("is #DIV/0! when every value ties, whatever rounding leaves of the variance", () => {
    const tied = (sizes: number[]): StoredCellValue[][] => sizes.flatMap((size, g) => Array.from({ length: size }, () => [1, g]));
    [
      [1, 2],
      [1, 3],
    ].forEach((sizes) => assert.deepEqual(jt(tied(sizes)), [["#DIV/0!"]], String(sizes)));
  });

  it("leaves out a pair with a blank on either side, answering as the pairs kept", () => {
    const kept: StoredCellValue[][] = [
      [3, 1],
      [1, 1],
      [4, 2],
      [2, 2],
      [5, 3],
    ];
    const withBlanks: StoredCellValue[][] = [["", 1], ...kept.slice(0, 2), [9, ""], ...kept.slice(2), ["", ""]];
    assert.deepEqual(jt(withBlanks), jt(kept));
  });

  it("answers two single values, one per group", () => {
    const cells = jt([
      [1, 1],
      [2, 2],
    ]);
    assert.equal(valueOf(cells, "statistic"), 1);
    assert.equal(valueOf(cells, "var_null"), 0.25);
  });

  it("takes up to 2,000 values and refuses more", () => {
    const answer = (count: number): CellValue => formulaValue(`=INDEX(JONCKHEERE.TEST(SEQUENCE(${count}),MOD(SEQUENCE(${count}),2)),1,2)`);
    assert.equal(answer(2000), (999 * 1000) / 2);
    assert.equal(answer(2001), "#NUM!");
  });
});

describe("the pure rules", () => {
  it("score S and its tie-corrected variance", () => {
    assert.equal(mkScore([1, 3, 2]), 1);
    assert.equal(varianceOfS([1, 2, 3]), (3 * 2 * 11) / 18);
    assert.equal(varianceOfS([1, 1, 2]), (3 * 2 * 11 - 2 * 1 * 9) / 18);
  });

  it("matches J to its definition on groups without ties", () => {
    const result = jonckheereTerpstra([1, 5, 2, 6, 3], [0, 1, 0, 1, 2], 3, "larger");
    assert.equal("statistic" in result ? result.statistic : result, 4 + 2 + 0);
  });
});
