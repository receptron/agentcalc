// GINI, LORENZ, HHI, THEIL.INDEX, ABC.CLASS and RLE: worked examples and refusals. Reference values are in
// test_concentrationReference.ts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue, SheetData } from "../../src/engine/types.ts";
import { expectAll, formulaValue, spilledBeside, valuesOn } from "./formulaAnswers.ts";
import { gini, sparseSeriesFailure, theil } from "../../src/engine/functions/concentration-math.ts";
import { NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { functionRegistry, type FunctionContext } from "../../src/engine/registry.ts";

describe("concentration measures", () => {
  it("answer the textbook extremes", () => {
    expectAll([
      ["=GINI({5,5,5,5})", 0],
      ["=GINI({0,0,0,8})", 0.75],
      ["=GINI(7)", 0],
      ["=HHI(100)", 10000],
      ["=HHI({0.5,0.5})", 0.5],
      ["=THEIL.INDEX({4,4,4})", 0],
      ["=THEIL.INDEX({4,4,4}, 1)", 0],
    ]);
  });

  it("count a value twice as a weight of 2", () => {
    assert.equal(formulaValue("=GINI({1,2,6}, {1,2,1})"), formulaValue("=GINI({1,2,2,6})"));
  });

  it("refuse negative values and weights, a zero total and a mismatched weight count", () => {
    expectAll([
      ["=GINI({1,-1,3})", "#NUM!"],
      ["=GINI({1,2}, {1,-1})", "#NUM!"],
      ["=GINI({0,0})", "#DIV/0!"],
      ["=GINI({1,2}, {0,0})", "#DIV/0!"],
      ["=GINI({1,2}, {1,2,3})", "#VALUE!"],
      ['=GINI({1,"a"})', "#VALUE!"],
      ["=GINI({1,#N/A})", "#N/A"],
      ["=HHI({10,-5})", "#NUM!"],
      ["=THEIL.INDEX({0,2}, 1)", "#NUM!"],
      ["=THEIL.INDEX({1,2}, 2)", "#NUM!"],
      ["=LORENZ({0,0})", "#DIV/0!"],
      ["=ABC.CLASS({1,2}, {0.9,0.8})", "#NUM!"],
      ["=ABC.CLASS({1,2}, {0,0.8})", "#NUM!"],
      ["=ABC.CLASS({1,2}, 1.5)", "#NUM!"],
      ["=RLE({1,#DIV/0!})", "#DIV/0!"],
    ]);
  });

  it("class a value by the share up to and including it, and keep the series' direction", () => {
    assert.deepEqual(spilledBeside("=ABC.CLASS(A1:C1)", [[5, 80, 15]])[0]?.slice(0, 3), ["C", "A", "B"]);
    assert.deepEqual(
      spilledBeside("=ABC.CLASS({10;10;80}, 0.5)", [[0]]).map((row) => row[0]),
      ["B", "B", "B"],
    );
  });

  it("finds runs across a column, text without regard to case", () => {
    assert.deepEqual(spilledBeside('=RLE({"x";"X";2;2;"x"})', [[0]]), [
      ["x", 2],
      [2, 2],
      ["x", 1],
    ]);
  });
});

describe("concentration measures at either end of the doubles", () => {
  it("answer as at ordinary scale, every measure but HHI being unchanged by scaling", () => {
    ["GINI({1,2,6})", "GINI({1,2,6}, {1,3,2})", "THEIL.INDEX({1,2,6})", "THEIL.INDEX({1,2,6}, 1)"].forEach((call) => {
      const plain = Number(formulaValue(`=${call}`));
      [1e300, 1e-300].forEach((scale) => {
        const scaled = Number(formulaValue(`=${call.replace("{1,2,6}", `{1,2,6}*${scale}`)}`));
        assert.ok(Math.abs(scaled - plain) <= 1e-15, `${call} at ${scale}: ${scaled}`);
      });
    });
    assert.deepEqual(spilledBeside("=ABC.CLASS({5,6,7}*2.5E307)", [[0]])[0]?.slice(0, 3), ["C", "A", "A"]);
    assert.equal(formulaValue("=HHI({1E200,1})"), "#NUM!");
  });

  it("keep a weighted mass whose products are far from the values and weights alone", () => {
    assert.ok(Math.abs(Number(formulaValue("=GINI({1E-200,2E-200,1E200}, {1,1,0})")) - 1 / 6) < 1e-15);
    assert.ok(Math.abs(Number(formulaValue("=GINI({1E-200,1E200}, {1E200,1E-200})")) - 0.5) < 1e-15);
    assert.equal(formulaValue("=GINI({1E308,1E308})"), 0);
    assert.ok(Math.abs(Number(formulaValue("=GINI({1,2}, {1E308,1E308})")) - 1 / 6) < 1e-15);
    assert.deepEqual(spilledBeside("=LORENZ({1E308,1E308})", [[0]])[1]?.slice(0, 2), [0.5, 0.5]);
  });

  it("take Theil's L of values whose ratios leave the doubles, and refuse a zero there", () => {
    const near = (formula: string, expected: number): void => assert.ok(Math.abs(Number(formulaValue(formula)) / expected - 1) < 1e-14, formula);
    near("=THEIL.INDEX({1E-200,1E200}, 1)", 200 * Math.LN10 - Math.LN2);
    near("=THEIL.INDEX({1E-155,1E155}, 1)", 155 * Math.LN10 - Math.LN2);
    assert.equal(formulaValue("=THEIL.INDEX({0,1E200}, 1)"), "#NUM!");
  });

  it("keep exact cut ties at any scale, and HHI a total in the smallest doubles", () => {
    const classes = (formula: string): CellValue[] => spilledBeside(formula, [[0]])[0]?.slice(0, 20) ?? [];
    const expected = [...Array.from({ length: 16 }, () => "A"), "B", "B", "B", "C"];
    assert.deepEqual(classes("=ABC.CLASS(SEQUENCE(1, 20, 0.7, 0))"), expected);
    assert.deepEqual(classes("=ABC.CLASS(SEQUENCE(1, 20, 7, 0))"), expected);
    assert.deepEqual(classes("=ABC.CLASS({8.0001,1.9999})").slice(0, 2), ["B", "C"]);
    assert.deepEqual(classes("=ABC.CLASS({1E292,1E292,1E292,1E292,1.7976931348623153E308})").slice(0, 5), ["C", "C", "C", "C", "C"]);
    assert.deepEqual(classes("=ABC.CLASS({1.7976931348623153E308,1E292,1E292,1E292,1E292})").slice(0, 5), ["C", "C", "C", "C", "C"]);
    assert.equal(formulaValue("=HHI({1E-162,1E-162,1E-162,1E-162,1E-162})"), Number.MIN_VALUE);
  });
});

describe("concentration measures' arguments", () => {
  it("answer a reference past the sheet without laying it out", () => {
    const sheets = [
      { name: "S", data: [[{ v: 1 }]] },
      { name: "E", data: [[{ v: 1 }, { v: "=NA()" }]] },
    ];
    const formulas = [
      "=GINI(S!A1:XFD262144)",
      "=GINI({1,2}, S!A1:XFD262144)",
      "=ABC.CLASS({1,2}, S!A1:XFD262144)",
      "=ABC.CLASS({1,2}, E!A1:XFD262144)",
      "=ROWS(RLE(S!A1:XFD262144))",
      "=INDEX(RLE(S!A1:XFD262144), 2, 2)",
      "=RLE(E!A1:XFD262144)",
      "=THEIL.INDEX({1,2}, S!A1:XFD262144)",
      "=ROWS(RLE(S!A1:XFD8192))",
      "=INDEX(RLE(S!A1:XFD8192), 2, 2)",
      "=GINI(S!A1:XFD8192)",
      "=ABC.CLASS({1,2}, S!A1:XFD8192)",
      "=INDEX(RLE(S!A1:A4), 2, 2)",
    ];
    const answers = ["#VALUE!", "#VALUE!", "#NUM!", "#N/A", 2, 2 ** 32 - 1, "#N/A", "#VALUE!", 2, 2 ** 27 - 1, "#VALUE!", "#NUM!", 3];
    assert.deepEqual(valuesOn(sheets, formulas), answers);
  });

  it("read their arguments in order before refusing a value", () => {
    expectAll([
      ["=GINI(NA(), 1/0)", "#N/A"],
      ["=GINI({1,2}, 1/0)", "#DIV/0!"],
      ["=THEIL.INDEX(NA(), 1/0)", "#N/A"],
      ["=THEIL.INDEX(1/0, NA())", "#DIV/0!"],
      ["=GINI({1,-1}, NA())", "#N/A"],
      ["=THEIL.INDEX({-1,2}, NA())", "#N/A"],
      ['=ABC.CLASS({0,0}, "x")', "#VALUE!"],
      ["=ABC.CLASS(NA(), 1/0)", "#N/A"],
      ["=ABC.CLASS(1/0, NA())", "#DIV/0!"],
      ["=THEIL.INDEX({1,2,6}, 2)", "#NUM!"],
    ]);
    assert.equal(formulaValue("=THEIL.INDEX({1,2,6}, 0)"), formulaValue("=THEIL.INDEX({1,2,6})"));
    const cuts = (count: number): string => `=ABC.CLASS({1,2}, SEQUENCE(1, ${count}, 1, 1) / ${count})`;
    assert.equal(spilledBeside(cuts(25), [[0]])[0]?.[0], "Y");
    assert.equal(formulaValue(cuts(26)), "#NUM!");
  });
});

describe("concentration measures near equality and the ends of the doubles", () => {
  it("keep signs, small results and finite totals in either order", () => {
    assert.equal(formulaValue("=GINI({0.1,0.1,0.1,0.1})"), 0);
    const w = 1e-20;
    assert.ok(Math.abs(Number(formulaValue("=GINI({1,2}, {1,1E-20})")) / (w / ((1 + w) * (1 + 2 * w))) - 1) < 1e-12);
    assert.equal(formulaValue("=THEIL.INDEX({0.1,0.1,0.1})"), 0);
    assert.ok(Number(formulaValue("=THEIL.INDEX({1,1.0000000001}, 1)")) > 0);
    assert.ok(Number(formulaValue("=THEIL.INDEX({1,1.0000000001})")) > 0);
    const [big, small] = [2 ** 512 * (1 - 2 ** -53), 0.9 * 2 ** 485];
    const hhi = (column: number[]): CellValue =>
      spilledBeside(
        "=HHI(A1:A5)",
        column.map((value) => [value]),
      )[0]?.[0] ?? "";
    assert.equal(hhi([big, small, small, small, small]), hhi([small, small, small, small, big]));
    const shares = (above: number): CellValue[] => spilledBeside(`=ABC.CLASS({${0.8 + above},${0.2 - above}})`, [[0]])[0]?.slice(0, 1) ?? [];
    assert.deepEqual(shares(5e-11), ["A"]);
    assert.deepEqual(shares(2e-10), ["B"]);
  });
});

describe("concentration measures over wide ranges", () => {
  it("take Theil's indices of values far apart and of values one unit apart", () => {
    const wide = (x: number): number => Math.log((1 + x) / 2) - Math.log(x) / 2;
    [1e20, 1e15].forEach((x) => assert.ok(Math.abs(Number(formulaValue(`=THEIL.INDEX({1,${x}}, 1)`)) / wide(x) - 1) < 1e-14, String(x)));
    const close = (parameter: number): number => Number(spilledBeside(`=THEIL.INDEX(A1:A2, ${parameter})`, [[1], [1 + Number.EPSILON]])[0]?.[0]);
    [0, 1].forEach((parameter) => assert.ok(Math.abs(close(parameter) / (Number.EPSILON ** 2 / 8) - 1) < 1e-6, String(parameter)));
  });

  it("keep a Gini contribution when the weights overflow and when each gap underflows", () => {
    assert.equal(formulaValue("=GINI({0,0,1}, {1E308,1E308,1E-200})"), 1);
    assert.equal(formulaValue("=GINI({1,0,0}, {1E-200,1E308,1E308})"), 1);
    const tiny = (rows: number[][]): CellValue => spilledBeside("=GINI(A1:A9, B1:B9)", rows)[0]?.[0] ?? "";
    assert.equal(
      spilledBeside("=GINI(A1:A2, B1:B2)", [
        [1, 1],
        [2, Number.MIN_VALUE],
      ])[0]?.[0],
      Number.MIN_VALUE,
    );
    assert.equal(
      tiny([
        [1, 1],
        [1.25, 0],
        [1.5, 0],
        [1.75, 0],
        [2, Number.MIN_VALUE],
        [2, 0],
        [2, 0],
        [2, 0],
        [2, 0],
      ]),
      Number.MIN_VALUE,
    );
  });

  it("answer a sparse series with a blank without laying it out", () => {
    const sheets = [
      { name: "S", data: [[{ v: 1 }]] },
      { name: "E", data: [[{ v: 1 }], [{ v: "" }], [{ v: "=NA()" }]] },
    ];
    assert.deepEqual(valuesOn(sheets, ["=GINI(S!A1:A1048576)", "=HHI(E!A1:A1048576)"]), ["#VALUE!", "#N/A"]);
  });
});

describe("concentration measures' running sums and sparse series", () => {
  it("keep the smallest weight beside two that overflow, in either order and either direction", () => {
    [Number.MIN_VALUE, 3 * Number.MIN_VALUE].forEach((small) => {
      assert.equal(gini([0, 0, 1], [1e308, 1e308, small]), 1);
      assert.equal(gini([1, 0, 0], [small, 1e308, 1e308]), 1);
    });
    const unit = 2 ** 971;
    const [third, big] = [0.55 * unit, Number.MAX_VALUE - 2 * unit];
    const zeroShare = unit / 8 / (unit / 8 + 3 * third + big);
    [
      [unit / 8, third, third, third, big],
      [unit / 8, big, third, third, third],
    ].forEach((weights) => assert.ok(Math.abs(gini([0, 1, 1, 1, 1], weights) / zeroShare - 1) < 1e-12));
  });

  it("take Theil's indices of one value among many far below it, in either order", () => {
    const many = 100000;
    const tail = Array.from({ length: many - 1 }, () => 0);
    [
      [1, ...tail],
      [...tail, 1],
    ].forEach((values) => assert.ok(Math.abs(Number(theil(values, 0)) / Math.log(many) - 1) < 1e-12));
    const small = Array.from({ length: many - 1 }, () => 1e-5);
    const meanOfLogs = (Math.log(1) + (many - 1) * Math.log(1e-5)) / many;
    const mld = Math.log((1 + (many - 1) * 1e-5) / many) - meanOfLogs;
    [
      [1, ...small],
      [...small, 1],
    ].forEach((values) => assert.ok(Math.abs(Number(theil(values, 1)) / mld - 1) < 1e-12));
    assert.equal(formulaValue("=THEIL.INDEX({0,0}, 1)"), "#DIV/0!");
  });

  it("answer a sparse series with a blank from its stored cells alone", () => {
    const sparse = { size: 1048576, columns: 1, places: [0, 5], values: [1, NA_ERROR] };
    assert.equal(sparseSeriesFailure(sparse), NA_ERROR);
    assert.equal(sparseSeriesFailure({ ...sparse, values: [1, 2] }), VALUE_ERROR);
    assert.equal(sparseSeriesFailure({ size: 2, columns: 1, places: [0, 1], values: [1, 2] }), undefined);
  });
});

describe("concentration measures' round-five cases", () => {
  it("keep a corrected weight sum that would overflow, in either order", () => {
    const [most, unit] = [Number.MAX_VALUE, 2 ** 969];
    assert.ok(Math.abs(gini([0, 1, 1], [most, unit, unit]) - 1 / (1 + (2 * unit) / most)) < 1e-15);
    [
      [most, unit, unit, 1],
      [unit, unit, most, 1],
    ].forEach((weights) => assert.ok(Math.abs(gini([0, 0, 0, 1], weights) - 1) < 1e-15));
  });

  it("keep Gini within 1", () => {
    const answer = Number(formulaValue("=GINI({0,2,39}, {1E30,1,2})"));
    assert.ok(answer <= 1 && answer > 1 - 1e-12);
  });

  it("skip blank cells but not empty text among oversized sparse cuts", () => {
    const cuts = (b1: { v: string }[]): SheetData => ({ name: "S", data: [[{ v: 0.5 }, ...b1], [{ v: "=NA()" }]] });
    const answer = (b1: { v: string }[]): CellValue | undefined => valuesOn([cuts(b1)], ["=ABC.CLASS({1,2}, S!A1:B13)"])[0];
    assert.equal(answer([]), "#N/A");
    assert.equal(answer([{ v: "" }]), "#N/A");
    assert.equal(valuesOn([{ name: "S", data: [[{ v: '=""' }]] }], ["=ABC.CLASS({1,2}, S!A1:B13)"])[0], "#VALUE!");
    assert.equal(valuesOn([{ name: "S", data: [[{ v: "" }]] }], ["=ABC.CLASS({1,2}, S!A1:B13)"])[0], "#NUM!");
  });

  it("never lay out a sparse column with gaps", () => {
    const dense = (): never => {
      throw new Error("laid out a sparse reference");
    };
    const context: FunctionContext = {
      functionName: "GINI",
      getCellValue: () => 0,
      getRangeValues: dense,
      getRangeGrid: dense,
      evaluateFormula: dense,
      getSparseRangeValues: () => ({ size: 1048576, columns: 1, places: [0, 5], values: [1, 2] }),
    };
    ["GINI", "HHI", "THEIL.INDEX", "LORENZ", "ABC.CLASS"].forEach((name) =>
      assert.equal(functionRegistry.get(name)?.handler(["S!A1:A1048576"], { ...context, functionName: name }), VALUE_ERROR, name),
    );
  });
});

describe("concentration measures of zeros", () => {
  it("refuse all-zero values except HHI, whose shares of zeros are 0", () => {
    expectAll([
      ["=ABC.CLASS({0,0})", "#DIV/0!"],
      ["=THEIL.INDEX({0,0})", "#DIV/0!"],
      ["=HHI({0,0})", 0],
    ]);
  });
});

describe("concentration measures' round-six cases", () => {
  it("refuse an infinite value, weight or share", () => {
    ["=GINI(A1:A2)", "=LORENZ(A1:A2)", "=HHI(A1:A2)", "=THEIL.INDEX(A1:A2)", "=ABC.CLASS(A1:A2)"].forEach((formula) =>
      assert.equal(spilledBeside(formula, [[Infinity], [1]])[0]?.[0], "#NUM!", formula),
    );
    assert.equal(spilledBeside("=THEIL.INDEX(A1:A2)", [[Infinity], [Infinity]])[0]?.[0], "#NUM!");
    assert.equal(spilledBeside("=GINI({1;2}, A1:A2)", [[Infinity], [1]])[0]?.[0], "#NUM!");
    assert.equal(formulaValue("=GINI({0,1}, {1,0})"), "#DIV/0!");
  });

  it("find empty text by its place among oversized sparse cuts", () => {
    const sheet: SheetData = { name: "S", data: [[{ v: 0.5 }], [{ v: '=""' }], [{ v: "=NA()" }]] };
    assert.equal(valuesOn([sheet], ["=ABC.CLASS({1,2}, S!A1:B13)"])[0], "#VALUE!");
  });

  it("keep a reverse sum that the overflow correction contributes to", () => {
    const [most, unit] = [Number.MAX_VALUE, 2 ** 969];
    assert.ok(Math.abs(gini([0, 1, 1, 1], [unit, most, unit, unit]) / (unit / most) - 1) < 1e-12);
  });
});

describe("concentration measures' round-seven cases", () => {
  it("keep a suffix whose carry alone overflows", () => {
    const [most, unit] = [Number.MAX_VALUE, 2 ** 969];
    assert.ok(Math.abs(gini([0, 1, 1, 1, 1], [unit, most, unit, unit, unit]) / (unit / most) - 1) < 1e-12);
    assert.ok(Math.abs(gini([0, 1, 1, 1], [unit, unit, unit, most]) / (unit / most) - 1) < 1e-12);
  });

  it("answer the second argument's error before an infinite value", () => {
    ["=GINI(A1:A2, NA())", "=THEIL.INDEX(A1:A2, NA())", "=ABC.CLASS(A1:A2, NA())"].forEach((formula) =>
      assert.equal(spilledBeside(formula, [[Infinity], [1]])[0]?.[0], "#N/A", formula),
    );
  });

  it("runs a table row by row, a blank cell a value of its own", () => {
    assert.deepEqual(
      spilledBeside("=RLE(A1:B2)", [
        [1, ""],
        [2, 2],
      ]),
      [
        [1, 1],
        ["", 1],
        [2, 2],
      ],
    );
  });
});

describe("RLE over a sparse reference with an interior gap", () => {
  it("counts the blank places between stored cells as their own run", () => {
    const sheet: SheetData = { name: "S", data: [[{ v: 1 }], [{ v: 2 }]] };
    const at = (row: number, column: number): string => `=INDEX(RLE(S!A1:B3), ${row}, ${column})`;
    assert.deepEqual(valuesOn([sheet], ["=ROWS(RLE(S!A1:B3))", at(2, 2), at(3, 1), at(4, 2)]), [4, 1, 2, 3]);
  });
});

describe("concentration measures over a TAKE or DROP slice", () => {
  const rows = [[""], [0], [1], [1]];

  it("read the slice as the range it names, its blank blank", () => {
    ["=GINI(TAKE(A1:A4, 3))", "=GINI(DROP(A1:A4, -1))", "=HHI(TAKE(A1:A4, 3))", "=THEIL.INDEX(TAKE(A1:A4, 3))", "=GINI({1;2;3}, TAKE(A1:A4, 3))"].forEach(
      (formula) => assert.equal(spilledBeside(formula, rows)[0]?.[0], "#VALUE!", formula),
    );
    assert.deepEqual(spilledBeside("=RLE(TAKE(A1:A4, 3))", rows), spilledBeside("=RLE(A1:A3)", rows));
  });

  it("count numeric text and refuse cuts that do not rise", () => {
    assert.ok(Math.abs(Number(formulaValue('=GINI({"1","2"})')) - 1 / 6) < 1e-15);
    assert.equal(formulaValue("=ABC.CLASS({1,2}, {0.5,0.5})"), "#NUM!");
  });
});

describe("concentration measures over a choice that is not a stable reference", () => {
  it("evaluate a computed array as written", () => {
    assert.equal(formulaValue("=HHI(LET(x,,x+{1;2}))"), 5);
    assert.deepEqual(spilledBeside("=RLE(LET(x,,x+{1;1}))", [[0]]), [[1, 2]]);
  });

  it("draw a volatile choice once", () => {
    const choice = "IFERROR(IF(RAND()<0.5,1/0,2),3)";
    ["HHI", "RLE", "GINI"].forEach((name) => {
      const draws: string[] = [];
      const context: FunctionContext = {
        functionName: name,
        getCellValue: () => 0,
        getRangeValues: () => [],
        evaluateFormula: (formula) => {
          if (formula.includes("RAND")) draws.push(formula);
          return 2;
        },
      };
      functionRegistry.get(name)?.handler([choice], context);
      assert.equal(draws.length, 1, name);
    });
  });

  it("read a slice of a huge range for the cuts and the Theil parameter as the cell it names", () => {
    const sheet: SheetData = { name: "S", data: [[{ v: 1 }]] };
    const [abc, theilT, dropped] = valuesOn(
      [sheet],
      [
        "=INDEX(ABC.CLASS({1;2},TAKE(S!A1:XFD262144,1,1)),1)",
        "=THEIL.INDEX({1,2},TAKE(S!A1:XFD262144,1,1))",
        "=THEIL.INDEX({1,2},DROP(S!A1:XFD262144,-262143,-16383))",
      ],
    );
    assert.equal(abc, "A");
    assert.ok(Math.abs(Number(theilT) - 0.05889151782819174) < 1e-15);
    assert.equal(dropped, theilT);
    const [notAvailable, empty] = valuesOn([sheet], ["=HHI(TAKE(S!A1:XFD262144,NA()))", "=HHI(DROP(S!A1:XFD262144,262144))"]);
    assert.deepEqual([notAvailable, empty], ["#ERROR!", "#ERROR!"]);
  });

  it("read LORENZ and ABC.CLASS over a slice as over the range it names", () => {
    const rows = [[""], [0], [1], [1]];
    assert.equal(spilledBeside("=LORENZ(TAKE(A1:A4, 3))", rows)[0]?.[0], "#VALUE!");
    assert.equal(spilledBeside("=ABC.CLASS(DROP(A1:A4, -1))", rows)[0]?.[0], "#VALUE!");
  });
});

describe("RLE keeps a number apart from its text spelling", () => {
  it('does not merge 1 with "1"', () => {
    assert.deepEqual(spilledBeside('=RLE({1;"1";"1"})', [[0]]), [
      [1, 1],
      ["1", 2],
    ]);
  });
});

describe("a slice whose count is drawn anew", () => {
  it("is read by what ISREF says of it: a reference with its blanks, else the values it answers, a blank as 0", () => {
    const rows = [[""], [0], [1], [1]];
    assert.equal(spilledBeside("=HHI(TAKE(A1:A4,RANDBETWEEN(3,3)))", rows)[0]?.[0], 1);

    const table = [
      ["", 2],
      [0, 1],
      [1, ""],
      [1, ""],
    ];
    ["TAKE(A1:A4,INDEX(B1:B2,1))", "DROP(A1:A4,-LET(n,2,n))"].forEach((slice) => {
      assert.deepEqual(spilledBeside(`=ISREF(${slice})`, table)[0], [false], slice);
      assert.equal(spilledBeside(`=HHI(${slice})`, table)[0]?.[0], 0, slice);
    });
    assert.deepEqual(spilledBeside("=ISREF(TAKE(A1:A4,2))", table)[0], [true]);
    ["TAKE(A1:A4,1+1)", "DROP(A1:A4,-ABS(2))", "TAKE(A1:A4,B1)"].forEach((slice) => {
      assert.deepEqual(spilledBeside(`=ISREF(${slice})`, table)[0], [true], slice);
      assert.equal(spilledBeside(`=HHI(${slice})`, table)[0]?.[0], "#VALUE!", slice);
    });
  });
});
