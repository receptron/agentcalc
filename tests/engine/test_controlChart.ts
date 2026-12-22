// CONTROL.CHART and CAPABILITY: worked examples and refusals. The reference values are in test_controlChartReference.ts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";

const SERIES = [[1], [2], [4], [3], [5], [2]];
const TABLE = [
  [1, 2, 3],
  [2, 3, 4],
  [5, 1, 2],
  [3, 3, 3],
];
const D2_OF_TWO = 2 / Math.sqrt(Math.PI);

const answer = (formula: string, rows: readonly (readonly number[])[] = SERIES): unknown => spilledBeside(formula, rows)[0]?.[0];

describe("CONTROL.CHART", () => {
  it("draws the individuals chart from the mean moving range over d2(2)", () => {
    const rows = spilledBeside('=CONTROL.CHART(A1:A6, "i-mr")', SERIES);
    const sigma = 1.8 / D2_OF_TWO;
    assert.deepEqual(rows[0], ["point", "value", "center", "lcl", "ucl", "out_of_control"]);
    assert.equal(rows.length, SERIES.length + 1);
    assert.ok(Math.abs(Number(rows[1]?.[4]) - (17 / 6 + 3 * sigma)) < 1e-12);
  });

  it("numbers the moving range chart from the second point and floors its lower limit at 0", () => {
    const rows = spilledBeside('=CONTROL.CHART(A1:A6, "i-mr", , "dispersion")', SERIES);
    assert.deepEqual(
      rows.slice(1).map((row) => [row[0], row[1], row[3]]),
      [
        [2, 1, 0],
        [3, 2, 0],
        [4, 1, 0],
        [5, 2, 0],
        [6, 3, 0],
      ],
    );
  });

  it("reads a series cut into subgroups as the same table written row by row", () => {
    const series = TABLE.flat().map((value) => [value]);
    assert.deepEqual(spilledBeside('=CONTROL.CHART(A1:A12, "xbar-r", 3)', series), spilledBeside('=CONTROL.CHART(A1:C4, "xbar-r")', TABLE));
  });

  it("flags a point outside its limits", () => {
    const rows = spilledBeside('=CONTROL.CHART(A1:A6, "c")', [[2], [3], [2], [3], [2], [20]]);
    assert.deepEqual(
      rows.slice(1).map((row) => row[5]),
      [false, false, false, false, false, true],
    );
  });

  it("refuses what does not suit the chart", () => {
    const cases: [string, readonly (readonly number[])[], string][] = [
      ['=CONTROL.CHART(A1:A6, "pareto")', SERIES, "#VALUE!"],
      ['=CONTROL.CHART(A1:A6, "i-mr", , "spread")', SERIES, "#VALUE!"],
      ['=CONTROL.CHART(A1:A6, "c", , "dispersion")', SERIES, "#VALUE!"],
      ['=CONTROL.CHART(A1:A6, "i-mr", 2)', SERIES, "#NUM!"],
      ['=CONTROL.CHART(A1:A6, "xbar-r")', SERIES, "#NUM!"],
      ['=CONTROL.CHART(A1:A6, "xbar-r", 4)', SERIES, "#VALUE!"],
      ['=CONTROL.CHART(A1:A6, "xbar-r", 1.5)', SERIES, "#NUM!"],
      ['=CONTROL.CHART(A1:C4, "xbar-r", 2)', TABLE, "#VALUE!"],
      ['=CONTROL.CHART(A1:A1, "i-mr")', SERIES, "#DIV/0!"],
      ['=CONTROL.CHART(A1:A3, "cusum")', [[1], [1], [1]], "#DIV/0!"],
      ['=CONTROL.CHART(A1:A6, "p")', SERIES, "#VALUE!"],
      ['=CONTROL.CHART(A1:A6, "p", 4)', SERIES, "#NUM!"],
      ['=CONTROL.CHART(A1:A6, "u", 0)', SERIES, "#NUM!"],
      ['=CONTROL.CHART(A1:A6, "u", {1,2})', SERIES, "#VALUE!"],
      ['=CONTROL.CHART(A1:A6, "np", {9,9,9,9,9,8})', SERIES, "#VALUE!"],
      ['=CONTROL.CHART(A1:A6, "c", 5)', SERIES, "#VALUE!"],
      ['=CONTROL.CHART(A1:C4, "c")', TABLE, "#VALUE!"],
      ['=CONTROL.CHART(A1:A2, "c")', [[-1], [2]], "#NUM!"],
    ];
    cases.forEach(([formula, rows, code]) => assert.equal(answer(formula, rows), code, formula));
  });

  it("answers an error among the values, and #VALUE! for text", () => {
    assert.equal(answer('=CONTROL.CHART({1;2;"a"}, "i-mr")'), "#VALUE!");
    assert.equal(answer('=CONTROL.CHART({1;2;#N/A}, "i-mr")'), "#N/A");
  });
});

describe("CAPABILITY", () => {
  it("answers Cp and Pp from the within and overall deviations", () => {
    const rows = spilledBeside("=CAPABILITY(A1:C4, 0, 6)", TABLE);
    const sigmaWithin = 2 / 1.6925687506432685;
    assert.ok(Math.abs(Number(rows[0]?.[1]) - 6 / (6 * sigmaWithin)) < 1e-12);
    assert.deepEqual(
      rows.map((row) => row[0]),
      ["cp", "cpl", "cpu", "cpk", "pp", "ppl", "ppu", "ppk", "mean", "sigma_within", "sigma_overall"],
    );
  });

  it("refuses limits out of order, no limit at all and a process without spread", () => {
    assert.equal(answer("=CAPABILITY(A1:A6, 5, 5)"), "#NUM!");
    assert.equal(answer("=CAPABILITY(A1:A6, , )"), "#VALUE!");
    assert.equal(spilledBeside("=CAPABILITY(A1:A3, 0, 2)", [[1], [1], [1]])[0]?.[1], "#DIV/0!");
    assert.equal(answer("=CAPABILITY(A1:A1, 0, 2)"), "#DIV/0!");
  });
});
