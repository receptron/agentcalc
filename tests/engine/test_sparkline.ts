// SPARKLINE, from Google Sheets: the options it reads, the series it draws, and the "" other
// formulas read in its cell.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { DEFAULT_SPARKLINE_OPTIONS, sparklineOptions, sparklineValues } from "../../src/engine/functions/sparkline-math.ts";
import type { SparklineOptions } from "../../src/engine/functions/sparklineChart.ts";
import { sparklineColor } from "../../src/engine/functions/sparklineColor.ts";
import { NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CalculatedSheet, CellValue } from "../../src/engine/types.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";

const options = (rows: CellValue[][]): SparklineOptions => {
  const read = sparklineOptions(rows);
  assert.ok(!(read instanceof Error) && "chartType" in read, `options ${JSON.stringify(rows)}`);
  return read;
};

const calculated = (rows: (string | number)[][]): CalculatedSheet =>
  new SpreadsheetEngine().calculate({ name: "S", data: rows.map((row) => row.map((v) => ({ v }))) });

describe("sparklineColor", () => {
  it("hex codes and colour names, lower case", () => {
    assert.equal(sparklineColor("#ABC"), "#abc");
    assert.equal(sparklineColor(" #00ff7F "), "#00ff7f");
    assert.equal(sparklineColor("Red"), "red");
    assert.equal(sparklineColor("rebeccapurple"), "rebeccapurple");
  });
  it("anything else is no colour", () => {
    ["#abcd", "#ggg", "#12345", "red;fill:url(x)", '"><script>', "javascript:x", "", "transparent1", "rgb(1,2,3)"].forEach((text) =>
      assert.equal(sparklineColor(text), null, text),
    );
    assert.equal(sparklineColor(255), null);
    assert.equal(sparklineColor(true), null);
    assert.equal(sparklineColor(NA_ERROR), null);
  });
});

describe("sparklineOptions", () => {
  it("no rows is the defaults", () => assert.deepEqual(options([]), DEFAULT_SPARKLINE_OPTIONS));
  it("names in any case, values read for their kind", () => {
    const read = options([
      ["CHARTTYPE", "Column"],
      ["Color", "Blue"],
      ["negcolor", "#f00"],
      ["ymin", -5],
      ["ymax", "10"],
      ["linewidth", 2],
      ["rtl", true],
      ["axis", "TRUE"],
      ["empty", "zero"],
      ["nan", "Convert"],
    ]);
    assert.equal(read.chartType, "column");
    assert.deepEqual(read.colors, { color: "blue", negcolor: "#f00" });
    assert.deepEqual(read.numbers, { ymin: -5, ymax: 10, linewidth: 2 });
    assert.equal(read.rtl, true);
    assert.equal(read.axis, true);
    assert.equal(read.empty, "zero");
    assert.equal(read.nan, "convert");
  });
  it("every chart type Google draws", () =>
    ["line", "bar", "column", "winloss"].forEach((type) => assert.equal(options([["charttype", type]]).chartType, type)));
  it("a later row wins", () =>
    assert.equal(
      options([
        ["charttype", "bar"],
        ["charttype", "winloss"],
      ]).chartType,
      "winloss",
    ));
  it("unknown names and blank names are ignored", () =>
    assert.deepEqual(
      options([
        ["shape", "pie"],
        ["", "x"],
        [3, "y"],
        [true, "z"],
      ]),
      DEFAULT_SPARKLINE_OPTIONS,
    ));
});

describe("sparklineOptions", () => {
  it("a value an option cannot use keeps its default", () =>
    assert.deepEqual(
      options([
        ["color", "url(#x)"],
        ["ymin", "low"],
        ["ymax", ""],
        ["max", true],
        ["rtl", "yes"],
        ["axis", 1],
        ["empty", "drop"],
        ["nan", 0],
      ]),
      DEFAULT_SPARKLINE_OPTIONS,
    ));
  it("an unknown chart type is #VALUE!", () => {
    assert.equal(sparklineOptions([["charttype", "pie"]]), VALUE_ERROR);
    assert.equal(sparklineOptions([["charttype", 1]]), VALUE_ERROR);
    assert.equal(sparklineOptions([["charttype", ""]]), VALUE_ERROR);
  });
  it("a table not two columns wide is #VALUE!", () => {
    assert.equal(sparklineOptions([["charttype"]]), VALUE_ERROR);
    assert.equal(sparklineOptions([["charttype", "bar", "x"]]), VALUE_ERROR);
    assert.equal(sparklineOptions([["charttype", "bar"], ["color"]]), VALUE_ERROR);
  });
  it("an error in a name or a value is the answer", () => {
    assert.equal(sparklineOptions([[NA_ERROR, "bar"]]), NA_ERROR);
    assert.equal(sparklineOptions([["color", NA_ERROR]]), NA_ERROR);
    assert.equal(
      sparklineOptions([
        ["charttype", "pie"],
        ["color", NA_ERROR],
      ]),
      VALUE_ERROR,
    );
  });
});

const blankAt = (row: number, col: number): boolean => row === 0 && col === 1;

describe("sparklineValues", () => {
  const data: CellValue[][] = [
    [1, "", "x"],
    [true, NA_ERROR, -2.5],
  ];
  it("numbers row by row; blanks and other cells left out by default", () =>
    assert.deepEqual(sparklineValues(data, DEFAULT_SPARKLINE_OPTIONS, blankAt), [1, -2.5]));
  it("empty zero draws a blank as 0", () => assert.deepEqual(sparklineValues(data, { ...DEFAULT_SPARKLINE_OPTIONS, empty: "zero" }, blankAt), [1, 0, -2.5]));
  it("nan convert draws text, a flag and an error as 0", () =>
    assert.deepEqual(sparklineValues(data, { ...DEFAULT_SPARKLINE_OPTIONS, nan: "convert" }, blankAt), [1, 0, 0, 0, -2.5]));
  it("both", () => assert.deepEqual(sparklineValues(data, { ...DEFAULT_SPARKLINE_OPTIONS, empty: "zero", nan: "convert" }, blankAt), [1, 0, 0, 0, 0, -2.5]));
  it("an empty text that is not a blank cell is text", () => {
    assert.deepEqual(
      sparklineValues(data, { ...DEFAULT_SPARKLINE_OPTIONS, empty: "zero" }, () => false),
      [1, -2.5],
    );
    assert.deepEqual(
      sparklineValues(data, { ...DEFAULT_SPARKLINE_OPTIONS, nan: "convert" }, () => false),
      [1, 0, 0, 0, 0, -2.5],
    );
  });
  it("only an empty text is ever asked about", () => {
    const asked: [number, number][] = [];
    sparklineValues(data, DEFAULT_SPARKLINE_OPTIONS, (row, col) => {
      asked.push([row, col]);
      return true;
    });
    assert.deepEqual(asked, [[0, 1]]);
  });
  it("no data is no series", () =>
    assert.deepEqual(
      sparklineValues([], DEFAULT_SPARKLINE_OPTIONS, () => true),
      [],
    ));
});

const valuesOf = (rows: (string | number)[][]): number[][] | undefined => calculated(rows).sparklines?.map(({ chart }) => chart.values);

describe("blank cells and empty text in the data", () => {
  it("a blank cell of a reference follows empty", () =>
    assert.deepEqual(valuesOf([[1, "", 3, '=SPARKLINE(A1:C1,{"empty","zero"})', "=SPARKLINE(A1:C1)"]]), [
      [1, 0, 3],
      [1, 3],
    ]));
  it("a formula answering empty text follows nan, as Sheets reads it", () =>
    assert.deepEqual(valuesOf([[1, '=""', 3, '=SPARKLINE(A1:C1,{"empty","zero"})', '=SPARKLINE(A1:C1,{"nan","convert"})']]), [
      [1, 3],
      [1, 0, 3],
    ]));
  it("empty text in an array follows nan", () =>
    assert.deepEqual(valuesOf([['=SPARKLINE({1,"",3},{"empty","zero"})', '=SPARKLINE({1,"",3},{"nan","convert"})']]), [
      [1, 3],
      [1, 0, 3],
    ]));
  it("a range written on another sheet, absolute, or end first", () => {
    const engine = new SpreadsheetEngine();
    const other = { name: "Other", data: [[{ v: 1 }, { v: "" }, { v: 3 }]] };
    const main = {
      name: "Main",
      data: [
        [{ v: '=SPARKLINE(Other!A1:C1,{"empty","zero"})' }, { v: '=SPARKLINE($E$2:$G$2,{"empty","zero"})' }, { v: '=SPARKLINE(G2:E2,{"empty","zero"})' }],
        [{ v: "" }, { v: "" }, { v: "" }, { v: "" }, { v: 1 }, { v: "" }, { v: 3 }],
      ],
    };
    assert.deepEqual(
      engine.calculate(main, [main, other]).sparklines?.map(({ chart }) => chart.values),
      [
        [1, 0, 3],
        [1, 0, 3],
        [1, 0, 3],
      ],
    );
  });
});

describe("the value other formulas read", () => {
  it("empty text", () => {
    assert.equal(formulaValue("=SPARKLINE({1,2,3})"), "");
    assert.equal(valueBelow([[1, 2, 3]], "=SPARKLINE(A1:C1)"), "");
  });
  it("read by other formulas as empty text, not a blank", () => {
    const sheet = calculated([[1, 2, "=SPARKLINE(A1:B1)", "=LEN(C1)", "=ISBLANK(C1)", '=C1&"!"']]);
    assert.deepEqual(sheet.data[0]?.slice(2), ["", 0, false, "!"]);
  });
  it("one or two arguments", () => {
    assert.equal(formulaValue("=SPARKLINE()"), "#ERROR!");
    assert.equal(formulaValue("=SPARKLINE({1},{1,2},3)"), "#ERROR!");
  });
});

describe("errors", () => {
  it("an error as the data is the answer", () => {
    assert.equal(formulaValue("=SPARKLINE(1/0)"), "#DIV/0!");
    assert.equal(valueBelow([["=NA()"]], "=SPARKLINE(A1)"), "#N/A");
  });
  it("an error among the data is a cell that is not a number", () => assert.equal(valueBelow([[1, "=NA()", 3]], "=SPARKLINE(A1:C1)"), ""));
  it("options Google cannot read", () => {
    assert.equal(formulaValue('=SPARKLINE({1,2},{"charttype","pie"})'), "#VALUE!");
    assert.equal(formulaValue('=SPARKLINE({1,2},{"charttype","bar","x"})'), "#VALUE!");
    assert.equal(valueBelow([["color", "=NA()"]], "=SPARKLINE({1,2},A1:B1)"), "#N/A");
  });
});

describe("the charts the calculation reports", () => {
  it("each sparkline cell with its options and series", () => {
    const sheet = calculated([
      [1, "", "x", -2],
      ["=SPARKLINE(A1:D1)", '=SPARKLINE(A1:D1,{"charttype","column";"empty","zero";"color","red"})'],
    ]);
    assert.deepEqual(
      sheet.sparklines?.map(({ row, col, chart }) => [row, col, chart.options.chartType, chart.values, chart.options.colors]),
      [
        [1, 0, "line", [1, -2], {}],
        [1, 1, "column", [1, 0, -2], { color: "red" }],
      ],
    );
  });
  it("options from a range of two columns", () => {
    const sheet = calculated([["charttype", "winloss"], ["rtl", "true"], [1, -1], ["=SPARKLINE(A3:B3,A1:B2)"]]);
    assert.deepEqual(
      sheet.sparklines?.map(({ chart }) => [chart.options.chartType, chart.options.rtl]),
      [["winloss", true]],
    );
  });
  it("drawn when the cell answers what SPARKLINE answered", () => {
    const sheet = calculated([[1, 2, '=IF(A1>0,SPARKLINE(A1:B1),"none")']]);
    assert.deepEqual(
      sheet.sparklines?.map(({ row, col }) => [row, col]),
      [[0, 2]],
    );
  });
  it("not drawn when the cell answers something else", () => {
    const sheet = calculated([[1, 2, "=LEN(SPARKLINE(A1:B1))", '=IF(A1>5,SPARKLINE(A1:B1),"none")', '=SPARKLINE(A1:B1,{"charttype","pie"})']]);
    assert.equal(sheet.sparklines, undefined);
  });
  it("a cell reading a sparkline cell draws nothing", () => {
    const sheet = calculated([[1, 2, "=SPARKLINE(A1:B1)", "=C1"]]);
    assert.deepEqual(
      sheet.sparklines?.map(({ col }) => col),
      [2],
    );
  });
  it("a sheet with none reports none", () => assert.equal(calculated([[1, "=A1+1"]]).sparklines, undefined));
  it("a sheet read from another draws in its own cells", () => {
    const engine = new SpreadsheetEngine();
    const other = { name: "Other", data: [[{ v: 3 }, { v: 4 }, { v: "=SPARKLINE(A1:B1)" }]] };
    const main = { name: "Main", data: [[{ v: "=Other!C1" }, { v: "=SPARKLINE(Other!A1:B1)" }]] };
    const shown = engine.calculate(main, [main, other]);
    assert.deepEqual(
      shown.sparklines?.map(({ row, col, chart }) => [row, col, chart.values]),
      [[0, 1, [3, 4]]],
    );
    assert.deepEqual(
      engine.calculate(other, [main, other]).sparklines?.map(({ col }) => col),
      [2],
    );
  });
});
