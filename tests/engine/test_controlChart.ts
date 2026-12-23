// CONTROL.CHART and CAPABILITY: worked examples and refusals. The reference values are in test_controlChartReference.ts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expectAll, spilledBeside, valuesOn } from "./formulaAnswers.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { c4, isOutOfControl } from "../../src/engine/functions/control-chart-math.ts";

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

const column = (rows: readonly (readonly CellValue[])[], at: number): CellValue[] => rows.slice(1).map((row) => row[at] ?? "");

describe("CONTROL.CHART's limits and flags", () => {
  it("caps the p limit at 1 and the np limit at the sample size", () => {
    assert.deepEqual(column(spilledBeside('=CONTROL.CHART({1;1;1;0}, "p", 1)', [[0]]), 4), [1, 1, 1, 1]);
    assert.deepEqual(column(spilledBeside('=CONTROL.CHART({2;2;1;2}, "np", 2)', [[0]]), 4), [2, 2, 2, 2]);
  });

  it("flags only a point strictly past a limit, as qcc's beyond.limits", () => {
    const rows = spilledBeside('=CONTROL.CHART({10;1;1;4}, "c")', [[0]]);
    assert.deepEqual(column(rows, 4), [10, 10, 10, 10]);
    assert.deepEqual(column(rows, 5), [false, false, false, false]);
  });

  it("keeps a count on a limit inside it, and one past it outside", () => {
    const flags = (formula: string): CellValue[] => column(spilledBeside(formula, [[0]]), 5);
    assert.deepEqual(flags('=CONTROL.CHART({0;9}, "p", {21,9})'), [false, true]);
    assert.deepEqual(
      flags('=CONTROL.CHART({0;7;7;7;7;7;7;7;7;7}, "np", 21)'),
      Array.from({ length: 10 }, () => false),
    );
    assert.deepEqual(
      flags('=CONTROL.CHART({10;4;4;2;2;2}, "u", 0.01)'),
      Array.from({ length: 6 }, () => false),
    );
    assert.deepEqual(flags('=CONTROL.CHART({11;4;4;2;2;2}, "u", 0.01)'), [true, false, false, false, false, false]);
    assert.deepEqual(flags('=CONTROL.CHART({15;35}, "p", 45)'), [false, false]);
    assert.deepEqual(flags('=CONTROL.CHART({14;36}, "p", 45)'), [true, true]);
    assert.deepEqual(flags('=CONTROL.CHART({10;1;1}, "u", 3)'), [false, false, false]);
    assert.deepEqual(flags('=CONTROL.CHART({11;1;0}, "u", 3)'), [true, false, false]);
    assert.deepEqual(flags('=CONTROL.CHART({1;0}, "p", 1E200)'), [false, false]);
    assert.deepEqual(flags('=CONTROL.CHART({1;0}, "u", 1E200)'), [false, false]);
  });

  it("flags a fall through the lower CUSUM", () => {
    const rows = [...Array.from({ length: 8 }, () => [0, 1]), ...Array.from({ length: 4 }, () => [-3, -2])];
    const chart = spilledBeside('=CONTROL.CHART(A1:B12, "cusum")', rows);
    assert.equal(column(chart, 1).at(-1), 0);
    assert.ok(Number(column(chart, 2).at(-1)) < -5);
    assert.equal(column(chart, 5).at(-1), true);
  });
});

describe("CONTROL.CHART's scale", () => {
  it("keeps subgroups that are all alike on the centre line however far from 0", () => {
    const rows = Array.from({ length: 500 }, () => [1e12, 1e12 + 0.01]);
    const cusum = spilledBeside('=CONTROL.CHART(A1:B500, "cusum")', rows);
    assert.deepEqual(
      [...column(cusum, 1), ...column(cusum, 2)],
      Array.from({ length: 1000 }, () => 0),
    );
    assert.deepEqual(column(spilledBeside('=CONTROL.CHART({0.1;0.1}, "ewma")', [[0]]), 5), [false, false]);
  });

  it("takes ranges up to subgroups of 50 for X̄-R", () => {
    const rows = [Array.from({ length: 50 }, (_, at) => at), Array.from({ length: 50 }, (_, at) => 2 * at)];
    assert.equal(spilledBeside('=CONTROL.CHART(A1:AX2, "xbar-r")', rows).length, 3);
    const wider = rows.map((row) => [...row, 0]);
    assert.equal(spilledBeside('=CONTROL.CHART(A1:AY2, "xbar-r")', wider)[0]?.[0], "#NUM!");
    assert.equal(spilledBeside('=CONTROL.CHART(A1:AY2, "xbar-s")', wider).length, 3);
  });

  it("keeps nearly alike subgroups far from 0 as it keeps them near 0", () => {
    const far = Array.from({ length: 500 }, (_, at) => [1e12, 1e12 + (at % 2 === 0 ? 0.012 : 0.01)]);
    const near = far.map((row) => row.map((value) => value - 1e12));
    const cusum = spilledBeside('=CONTROL.CHART(A1:B500, "cusum")', far);
    assert.deepEqual(
      [...column(cusum, 1), ...column(cusum, 2)],
      Array.from({ length: 1000 }, () => 0),
    );
    const [farSpread, nearSpread] = [far, near].map((rows) =>
      spilledBeside("=CAPABILITY(A1:B500, -1E13, 1E13)", rows)
        .slice(9, 11)
        .map((row) => Number(row[1])),
    );
    farSpread?.forEach((sigma, at) => assert.ok(Math.abs(sigma / Number(nearSpread?.[at]) - 1) < 1e-12));
    const mean = Number(spilledBeside("=CAPABILITY(A1:B500, -1E13, 1E13)", far)[8]?.[1]);
    assert.ok(mean > 1e12 + 0.005);
  });
});

describe("CONTROL.CHART's extremes", () => {
  it("keeps a finite chart over values near the largest double", () => {
    const cusum = spilledBeside('=CONTROL.CHART({-1E308;1E308;0;0}, "cusum")', [[0]]);
    assert.ok(Number(cusum[2]?.[1]) > 0);
    assert.equal(spilledBeside('=CONTROL.CHART({1E308;1.1E308}, "i-mr")', [[0]])[1]?.[2], 1.05e308);
    const ewmaLimits = column(spilledBeside('=CONTROL.CHART({0;1E308}, "ewma")', [[0]]), 4);
    assert.equal(ewmaLimits.filter((limit) => typeof limit === "number" && Number.isFinite(limit)).length, 2);
    const capability = spilledBeside("=CAPABILITY({0;0.5}, 0, 1E308)", [[0]]);
    assert.ok(Math.abs(Number(capability[2]?.[1]) / 7.52e307 - 1) < 1e-3);
    const spread = spilledBeside(`=CONTROL.CHART({-1E308${";1E308".repeat(11)}}, "i-mr")`, [[0]]);
    assert.ok(Math.abs(Number(spread[1]?.[2]) / (1e308 / 1.2) - 1) < 1e-12);
    assert.ok(spread.slice(1).every((row) => Number.isFinite(row[4])));
    assert.ok(Math.abs(Number(spilledBeside(`=CONTROL.CHART({1;2}, "u", {1E-200,1E200})`, [[0]])[1]?.[4]) - 3 * Math.sqrt(3)) < 1e-12);
  });

  it("keeps small values beside a huge one", () => {
    assert.deepEqual(column(spilledBeside('=CONTROL.CHART({1E20;1;2}, "i-mr")', [[0]]), 1), [1e20, 1, 2]);
    const withinSigma = (rows: number[][]): CellValue => spilledBeside("=CAPABILITY(A1:B2, 0, 1E21)", rows)[9]?.[1] ?? "";
    [
      [
        [1e20, 1e20],
        [1, 2],
      ],
      [
        [1, 2],
        [1e20, 1e20],
      ],
    ].forEach((rows) => assert.ok(Math.abs(Number(withinSigma(rows)) / (0.5 / D2_OF_TWO) - 1) < 1e-15));
  });

  it("takes capability indices where the mean or the gap would round away", () => {
    const indices = (formula: string, rows: number[][]): CellValue[] =>
      spilledBeside(formula, rows)
        .slice(0, 8)
        .map((row) => row[1] ?? "");
    const unit = indices("=CAPABILITY({0;1}, 0, 1)", [[0]]);
    assert.deepEqual(indices("=CAPABILITY(A1:A2, A1, A2)", [[1], [1 + 2 ** -52]]), unit);
    assert.deepEqual(indices("=CAPABILITY({0;1E-323}, 0, 1E-323)", [[0]]), unit);
  });
});

describe("CONTROL.CHART's arguments", () => {
  it("reads its arguments in order and its counts whole", () => {
    expectAll([
      ['=CONTROL.CHART({-1;1}, "p", NA())', "#NUM!"],
      ['=CONTROL.CHART({1;2}, "p", 1, NA())', "#NUM!"],
      ["=CAPABILITY({1;2}, 3, 2, NA())", "#NUM!"],
      ["=CAPABILITY({1;2}, , , 0)", "#VALUE!"],
      ['=CONTROL.CHART({1}, "i-mr", , NA())', "#DIV/0!"],
      ['=CONTROL.CHART({1;1}, "u", 1E308, NA())', "#NUM!"],
      ['=CONTROL.CHART({1;2}, "i-mr", 2, NA())', "#NUM!"],
      ['=CONTROL.CHART({#N/A;2}, "p", 0, "bad")', "#N/A"],
      ['=CONTROL.CHART({1;2}, "bad", NA())', "#VALUE!"],
      ['=CONTROL.CHART({1;2}, "p", NA(), "bad")', "#N/A"],
      ['=CONTROL.CHART({1;1}, "cusum", , "dispersion")', "#VALUE!"],
      ['=CONTROL.CHART({1.5;2}, "c")', "#NUM!"],
      ['=CONTROL.CHART({1;2}, "p", 4.5)', "#NUM!"],
      ['=CONTROL.CHART({5;1}, "np", 4, NA())', "#NUM!"],
      ['=CONTROL.CHART({1;2}, "np", 4.5, NA())', "#NUM!"],
      ['=CONTROL.CHART({1;1}, "u", 1E308)', "#NUM!"],
      ["=CAPABILITY({1;2}, NA(), 5, 0)", "#N/A"],
      ["=CAPABILITY({1;2}, 0, 5, 0)", "#NUM!"],
    ]);
    assert.equal(spilledBeside('=CONTROL.CHART({1;2}, "u", 0.5)', [[0]]).length, 3);
  });

  it("answers a reference past the sheet as a small blank block, without laying it out", () => {
    const sheets = [{ name: "S", data: [[{ v: 1 }, { v: "=NA()" }]] }];
    const formulas = [
      '=CONTROL.CHART(S!A1:XFD262144, "i-mr")',
      "=CAPABILITY(S!A1:XFD262144, 0, 1)",
      '=CONTROL.CHART(S!A2:XFD262144, "c")',
      '=CONTROL.CHART({1;2}, "p", S!A1:XFD262144)',
      '=CONTROL.CHART({1;2}, "p", S!A2:XFD262144)',
    ];
    assert.deepEqual(valuesOn(sheets, formulas), ["#N/A", "#N/A", "#VALUE!", "#N/A", "#VALUE!"]);
  });
});

describe("CAPABILITY's scale", () => {
  it("answers the same indices for a process scaled near either end of the doubles", () => {
    const [large, small] = ["=CAPABILITY({0;1E160}, 0, 1E160)", "=CAPABILITY({0;1E-170}, 0, 1E-170)"].map((formula) => spilledBeside(formula, [[0]]));
    assert.ok(Math.abs(Number(large[4]?.[1]) - Math.SQRT2 / 6) < 1e-15);
    large.slice(0, 8).forEach((row, at) => assert.ok(Math.abs(Number(row[1]) / Number(small?.[at]?.[1]) - 1) < 1e-15));
  });

  it("reads a series cut into subgroups as the table of them", () => {
    const series = TABLE.flat().map((value) => [value]);
    assert.deepEqual(spilledBeside("=CAPABILITY(A1:A12, 0, 6, 3)", series), spilledBeside("=CAPABILITY(A1:C4, 0, 6)", TABLE));
  });
});

describe("CONTROL.CHART's precision", () => {
  it("judges a point before mapping it back, and shows single values as given", () => {
    const flags = (shift: number): CellValue[] =>
      column(
        spilledBeside(
          '=CONTROL.CHART(A1:A5, "i-mr")',
          [[0], [0], [0], [0], [Number.EPSILON]].map(([value]) => [(value ?? 0) + shift]),
        ),
        5,
      );
    assert.deepEqual(flags(1), flags(0));
    assert.equal(flags(0).at(-1), true);
    assert.deepEqual(column(spilledBeside('=CONTROL.CHART({1E200;1E-200;2E-200}, "i-mr")', [[0]]), 1), [1e200, 1e-200, 2e-200]);
  });

  it("lands a statistic on a limit only within the tolerance of the half-width", () => {
    const point = (statistic: number): boolean => isOutOfControl({ statistics: [statistic], center: 1, lcl: 0, ucl: 2 });
    assert.equal(point(2 + 0.5e-10), false);
    assert.equal(point(2 + 2e-10), true);
    assert.equal(point(-0.5e-10), false);
    assert.equal(point(-2e-10), true);
  });

  it("keeps sums, a CUSUM spread among the subnormals and c4 for long subgroups", () => {
    assert.equal(spilledBeside("=CAPABILITY({1E16;1;-1E16}, 0, 1)", [[0]])[8]?.[1], 1 / 3);
    assert.deepEqual(
      column(
        spilledBeside(
          '=CONTROL.CHART(A1:A22, "c")',
          Array.from({ length: 22 }, () => [1e32]),
        ),
        5,
      ),
      Array.from({ length: 22 }, () => false),
    );
    assert.notEqual(spilledBeside('=CONTROL.CHART({0;0;5E-324}, "cusum")', [[0]])[0]?.[0], "#DIV/0!");
    assert.ok(Math.abs(c4(1e6) - 0.999999749999782) < 1e-14);
    assert.ok(Math.abs(Number(spilledBeside("=CAPABILITY({1;2}, 0, 1E-17)", [[0]])[0]?.[1]) / 1.881e-18 - 1) < 1e-3);
  });

  it("takes a constant rate from one sample only when both counts and sizes are constant", () => {
    assert.deepEqual(column(spilledBeside('=CONTROL.CHART({1;1}, "u", {1,3})', [[0]]), 2), [0.5, 0.5]);
    assert.deepEqual(column(spilledBeside('=CONTROL.CHART({1E34;1E34;1E34}, "u", 3)', [[0]]), 5), [false, false, false]);
  });

  it("refuses a chart past the sheet and maps back past the largest double", () => {
    assert.equal(spilledBeside('=ROWS(CONTROL.CHART(SEQUENCE(174762), "c"))', [[0]])[0]?.[0], "#NUM!");
    assert.equal(spilledBeside('=ROWS(CONTROL.CHART(SEQUENCE(174761), "c"))', [[0]])[0]?.[0], 174762);
    assert.equal(spilledBeside('=CONTROL.CHART({1E308;1E308}, "p", NA())', [[0]])[0]?.[0], "#NUM!");
    const edge = spilledBeside('=CONTROL.CHART({9E307;1.79E308}, "i-mr")', [[0]])[1] ?? [];
    assert.ok(Math.abs(Number(edge[3]) / -1.0212258909588631e308 - 1) < 1e-12);
    assert.deepEqual(edge.slice(4), ["#NUM!", "#NUM!"]);
  });
});

describe("CONTROL.CHART's round-five cases", () => {
  it("keeps Cp and Pp symmetric when the specification width passes the largest double", () => {
    const rows = spilledBeside("=CAPABILITY({-1.5E308;1.5E308}, -1.5E308, 1.5E308)", [[0]]);
    assert.equal(rows[0]?.[1], rows[1]?.[1]);
    assert.equal(rows[4]?.[1], rows[5]?.[1]);
  });

  it("budgets the moving-range chart by its own rows", () => {
    assert.equal(spilledBeside('=ROWS(CONTROL.CHART(SEQUENCE(174762), "i-mr", , "dispersion"))', [[0]])[0]?.[0], 174762);
    assert.equal(spilledBeside('=ROWS(CONTROL.CHART(SEQUENCE(174762), "i-mr"))', [[0]])[0]?.[0], "#NUM!");
    assert.equal(spilledBeside('=ROWS(CONTROL.CHART(SEQUENCE(174763), "i-mr", , "dispersion"))', [[0]])[0]?.[0], "#NUM!");
  });

  it("refuses a row whose centre passes the largest double, and judges np from the failures", () => {
    assert.deepEqual(spilledBeside('=CONTROL.CHART({10;10}, "u", 5E-308)', [[0]])[1]?.slice(1), ["#NUM!", "#NUM!", "#NUM!", "#NUM!", "#NUM!"]);
    const np = spilledBeside('=CONTROL.CHART(A1:A7, "np", 1E15)', [[999999999999998], ...Array.from({ length: 6 }, () => [1e15])])[1] ?? [];
    assert.ok(Math.abs(Number(np[3]) - 999999999999998.1) < 0.05);
    assert.equal(np[5], true);
    const cusum = (values: string): CellValue[][] => spilledBeside(`=CONTROL.CHART(${values}, "cusum")`, [[0]]);
    assert.deepEqual(cusum("{0;0;5E-324}"), cusum("{0;0;1}"));
  });
});

describe("CONTROL.CHART's round-six cases", () => {
  it("refuses a chart of a header and every group past the sheet before its part or spread", () => {
    assert.equal(spilledBeside('=ROWS(CONTROL.CHART(SEQUENCE(174762,1,1,0), "cusum"))', [[0]])[0]?.[0], "#NUM!");
    assert.equal(spilledBeside('=ROWS(CONTROL.CHART(SEQUENCE(174762), "ewma", , NA()))', [[0]])[0]?.[0], "#NUM!");
  });

  it("pins Cp and Pp past the largest double, and refuses a row by its centre alone", () => {
    const rows = spilledBeside("=CAPABILITY({-1.5E308;1.5E308}, -1.5E308, 1.5E308)", [[0]]);
    assert.ok(Math.abs(Number(rows[0]?.[1]) / (1.1283791670955126 / 6) - 1) < 1e-12);
    assert.ok(Math.abs(Number(rows[4]?.[1]) / (Math.SQRT2 / 6) - 1) < 1e-12);
    assert.deepEqual(spilledBeside('=CONTROL.CHART({0;20}, "u", 5E-308)', [[0]])[1]?.slice(1), ["#NUM!", "#NUM!", "#NUM!", "#NUM!", "#NUM!"]);
  });

  it("reads a row of values as the column of them", () => {
    [
      ['"xbar-r", 2', "CONTROL.CHART"],
      ['"c"', "CONTROL.CHART"],
      ["0, 10, 2", "CAPABILITY"],
    ].forEach(([rest, name]) => assert.deepEqual(spilledBeside(`=${name}({1,2,3,4}, ${rest})`, [[0]]), spilledBeside(`=${name}({1;2;3;4}, ${rest})`, [[0]])));
  });

  it("sums squared deviations with their carried rounding", () => {
    const big = [1, -1, 1, -1, 1, -1, 1, -1];
    const small = Array.from({ length: 100000 }, (_, at) => (at % 2 === 0 ? 2e-8 : -2e-8));
    const expected = Math.sqrt((8 + 4e-11) / 100007);
    [
      [...big, ...small],
      [...small, ...big],
    ].forEach((values) => {
      const overall = spilledBeside(
        `=CAPABILITY(A1:A${values.length}, -1, 1)`,
        values.map((value) => [value]),
      )[10]?.[1];
      assert.ok(Math.abs(Number(overall) / expected - 1) < 1e-13);
    });
  });
});

describe("CONTROL.CHART's subnormal means", () => {
  it("rounds a subnormal mean once, in either order", () => {
    ["{5E-324;1E-323}", "{1E-323;5E-324}"].forEach((values) => {
      const point = spilledBeside(`=CONTROL.CHART(${values}, "xbar-r", 2)`, [[0]])[1] ?? [];
      assert.deepEqual(point.slice(1, 3), [2 * Number.MIN_VALUE, 2 * Number.MIN_VALUE]);
      assert.equal(spilledBeside(`=CAPABILITY(${values}, 0, 1E-323)`, [[0]])[8]?.[1], 2 * Number.MIN_VALUE);
    });
  });
});

describe("CONTROL.CHART's round-eight cases", () => {
  it("keeps a tiny specification gap over σ", () => {
    const rows = spilledBeside("=CAPABILITY({-1E308,-1E308;1E308,1E308;-0.5,0.5}, -4.440892098500626E-16, 4.440892098500626E-16)", [[0]]);
    rows.slice(0, 4).forEach((row) => assert.ok(Math.abs(Number(row[1]) / 5.011010127267181e-16 - 1) < 1e-9, String(row[0])));
  });

  it("refuses X̄-S of single values and reads an empty chart slot as i-mr", () => {
    assert.equal(spilledBeside('=CONTROL.CHART({1;2}, "xbar-s", , NA())', [[0]])[0]?.[0], "#NUM!");
    assert.deepEqual(spilledBeside("=CONTROL.CHART({1;2;4},)", [[0]]), spilledBeside('=CONTROL.CHART({1;2;4}, "I-MR")', [[0]]));
  });
});

describe("CONTROL.CHART's running totals", () => {
  it("refuses counts or sizes whose running sum overflows in one order only", () => {
    const unit = 2 ** 971;
    const [big, third] = [Number.MAX_VALUE - 8 * unit, 2.625 * unit];
    [
      [big, third, third, third],
      [third, third, third, big],
    ].forEach((cells, order) => {
      const rows = cells.map((value) => [value]);
      const expected = order === 0 ? "#NUM!" : 5;
      assert.equal(spilledBeside('=ROWS(CONTROL.CHART(A1:A4, "c"))', rows)[0]?.[0], expected);
      assert.equal(spilledBeside('=ROWS(CONTROL.CHART({0;0;0;0}, "u", A1:A4))', rows)[0]?.[0], expected);
    });
  });
});

describe("CAPABILITY's negative indices", () => {
  it("answers a side below 0 where the mean lies beyond its limit", () => {
    const below = spilledBeside("=CAPABILITY({1;2}, 3, 4)", [[0]]).map((row) => row[1]);
    [
      [1, -0.5641895835477563],
      [3, -0.5641895835477563],
      [5, -0.7071067811865476],
      [7, -0.7071067811865476],
    ].forEach(([at = 0, expected = 0]) => assert.ok(Math.abs(Number(below[at]) / expected - 1) < 1e-12, String(at)));
    const above = spilledBeside("=CAPABILITY({1;2}, -1, 0)", [[0]]).map((row) => row[1]);
    [2, 3].forEach((at) => assert.ok(Math.abs(Number(above[at]) / -0.5641895835477563 - 1) < 1e-12, String(at)));
    [6, 7].forEach((at) => assert.ok(Math.abs(Number(above[at]) / -0.7071067811865476 - 1) < 1e-12, String(at)));
  });

  it("keeps a CUSUM sum that passed the largest double at #NUM!, the other sum and the limits unaffected", () => {
    const z = 9.973557010035818e307;
    const upperFirst = spilledBeside('=CONTROL.CHART({1,1;1,1;-1,-1;-1,-1;-4E-308,4E-308}, "cusum")', [[0]]);
    assert.deepEqual(upperFirst.slice(1, 4), [
      [1, z, 0, -5, 5, true],
      [2, "#NUM!", 0, -5, 5, "#NUM!"],
      [3, "#NUM!", -z, -5, 5, "#NUM!"],
    ]);
    const lowerFirst = spilledBeside('=CONTROL.CHART({-1,-1;-1,-1;1,1;1,1;4E-308,-4E-308}, "cusum")', [[0]]);
    assert.deepEqual(lowerFirst.slice(1, 4), [
      [1, 0, -z, -5, 5, true],
      [2, 0, "#NUM!", -5, 5, "#NUM!"],
      [3, z, "#NUM!", -5, 5, "#NUM!"],
    ]);
  });

  it("answers each capability index from its own σ and side", () => {
    const third = 1 / Math.sqrt(3);
    const rows = spilledBeside("=CAPABILITY({1,1;3,3},,4)", [[0]])
      .slice(0, 8)
      .map((row) => row[1]);
    assert.deepEqual(rows.slice(0, 6), ["#N/A", "#N/A", "#DIV/0!", "#DIV/0!", "#N/A", "#N/A"]);
    rows.slice(6).forEach((value) => assert.ok(Math.abs(Number(value) - third) < 1e-15));
  });
});

describe("CONTROL.CHART and CAPABILITY selectors", () => {
  it('read a table given its own width and the part "chart" as with both left out', () => {
    const plain = spilledBeside('=CONTROL.CHART(A1:C4, "xbar-r")', TABLE);
    assert.deepEqual(spilledBeside('=CONTROL.CHART(A1:C4, "xbar-r", 3, "chart")', TABLE), plain);
    assert.deepEqual(spilledBeside("=CAPABILITY(A1:C4, 0, 6, 3)", TABLE), spilledBeside("=CAPABILITY(A1:C4, 0, 6)", TABLE));
    assert.equal(answer('=CONTROL.CHART({1;2}, "p", 4, NA())'), "#N/A");
  });

  it("read equal per-sample np sizes as one size, and refuse too few or too many arguments", () => {
    assert.deepEqual(spilledBeside('=CONTROL.CHART({1;2}, "np", {4;4})', [[0]]), spilledBeside('=CONTROL.CHART({1;2}, "np", 4)', [[0]]));
    ["=CONTROL.CHART({1;2})", "=CAPABILITY({1;2}, 0)", '=CONTROL.CHART({1;2}, "p", 4, "chart", 1)', "=CAPABILITY({1;2}, 0, 4, 1, 1)"].forEach((formula) =>
      assert.equal(answer(formula), "#ERROR!", formula),
    );
  });
});

describe("a σ whose standard error would round to 0", () => {
  const data = "{0,0,0,0,0;1,1,1,1,1;-1,-1,-1,-1,-1;-2E-323,2E-323,0,0,0}";

  it("keeps a centred CUSUM point at 0 and X̄ limits apart", () => {
    assert.deepEqual(spilledBeside(`=CONTROL.CHART(${data}, "cusum")`, [[0]])[1], [1, 0, 0, -5, 5, false]);
    const first = spilledBeside(`=CONTROL.CHART(${data}, "xbar-s")`, [[0]])[1];
    assert.ok(Number(first?.[4]) > 0 && Number(first?.[3]) < 0);
  });
});
