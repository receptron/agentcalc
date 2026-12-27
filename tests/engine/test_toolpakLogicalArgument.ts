// An Analysis ToolPak function given a logical where it takes a number answers #VALUE!: `=EDATE(45000,TRUE)`.
// Expected answers are Excel's, as formulon recorded them (tests/engine/fixtures/toolpak-logical-argument-excel.json).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { refusesLogicalArgument, takesArrayAt, type ArgumentReading } from "../../src/engine/toolpakLogicalRefusal.ts";
import type { CellValue } from "../../src/engine/index.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { calculatedAround, hasRecordedFields } from "./recordedExcelCases.ts";
import { referenceCases } from "./referenceFixture.ts";

const refuses = (name: string, values: readonly ArgumentReading[]): boolean => refusesLogicalArgument(name, values.length, (place) => values[place]);
const DIV_ZERO = spreadsheetError("#DIV/0!");
const TABLE: ArgumentReading = [[true]];

describe("refusesLogicalArgument", () => {
  it("refuses a logical in a place that takes a number, ahead of any error after it", () => {
    assert.equal(refuses("EDATE", [45000, true]), true);
    assert.equal(refuses("EDATE", [false, 1]), true);
    assert.equal(refuses("CUMIPMT", [true, 10, 1000, 1, 1, 0]), true);
    assert.equal(refuses("EDATE", [true, DIV_ZERO]), true);
    assert.equal(refuses("ACCRINT", [true, 1, 2, 0.05, 1000, 2, 0, true]), true);
    assert.equal(refuses("WORKDAY.INTL", [45000, true, 1]), true);
    assert.equal(refuses("GCD", [4, 2, false]), true);
    assert.equal(refuses("FACTDOUBLE", [true]), true);
    assert.equal(refuses("SQRTPI", [false]), true);
  });

  it("answers an earlier error, accepts a logical place, a table, text, and leaves other functions alone", () => {
    assert.equal(refuses("EDATE", [DIV_ZERO, true]), false);
    assert.equal(refuses("ACCRINT", [1, 2, 3, 0.05, 1000, 2, 0, false]), false);
    assert.equal(refuses("WORKDAY.INTL", [45000, 10, true]), false);
    assert.equal(refuses("NETWORKDAYS.INTL", [45000, 46000, false]), false);
    assert.equal(refuses("XNPV", [0.1, TABLE, TABLE]), false);
    assert.equal(refuses("EDATE", ["1", 2]), false);
    assert.equal(refuses("EDATE", [undefined, true]), false);
    assert.equal(refuses("GCD", [TABLE, true]), true);
    assert.equal(refuses("EDATE", []), false);
    assert.equal(refuses("SUM", [true, 1]), false);
    assert.equal(refuses("edate", [45000, true]), false);
  });

  it("reads no argument after the one that decides", () => {
    const read: number[] = [];
    const readAt = (place: number): ArgumentReading => {
      read.push(place);
      return [1, DIV_ZERO, true][place];
    };
    assert.equal(refusesLogicalArgument("EDATE", 3, readAt), false);
    assert.deepEqual(read, [0, 1]);
  });
});

describe("takesArrayAt", () => {
  it("names the places taking an array or a range, and every place of a list function", () => {
    assert.equal(takesArrayAt("XNPV", 1), true);
    assert.equal(takesArrayAt("XIRR", 0), true);
    assert.equal(takesArrayAt("WORKDAY", 2), true);
    assert.equal(takesArrayAt("NETWORKDAYS.INTL", 3), true);
    assert.equal(takesArrayAt("SERIESSUM", 3), true);
    assert.equal(takesArrayAt("GCD", 5), true);
  });

  it("leaves a place taking one value, and other functions", () => {
    assert.equal(takesArrayAt("XNPV", 0), false);
    assert.equal(takesArrayAt("XIRR", 2), false);
    assert.equal(takesArrayAt("WORKDAY", 1), false);
    assert.equal(takesArrayAt("NETWORKDAYS.INTL", 2), false);
    assert.equal(takesArrayAt("EDATE", 1), false);
    assert.equal(takesArrayAt("SUM", 0), false);
  });
});

describe("a ToolPak function in a formula", () => {
  it("answers #VALUE! for a logical, written or computed", () => {
    assert.equal(formulaValue("=EDATE(45000,TRUE)"), "#VALUE!");
    assert.equal(formulaValue("=QUOTIENT(5,1=1)"), "#VALUE!");
    assert.equal(formulaValue("=EDATE(TRUE,1/0)"), "#VALUE!");
    assert.equal(formulaValue("=WORKDAY(1,5,TRUE)"), "#VALUE!");
  });

  it("does not compute an array place's expression ahead, and an error it may hold still comes first", () => {
    assert.equal(formulaValue("=N(WORKDAY(1,5,IF(TRUE,{2})))"), formulaValue("=N(WORKDAY(1,5,{2}))"));
    assert.equal(formulaValue("=GCD(NA()+1,FALSE)"), "#N/A");
    assert.equal(formulaValue("=XIRR(1/0,A1/FALSE,FALSE)"), "#DIV/0!");
  });

  it("reads past an array constant holding no error to a logical after it", () => {
    assert.equal(formulaValue("=XIRR({-100,110},{1,400},TRUE)"), "#VALUE!");
    assert.equal(formulaValue("=GCD({4,8},FALSE)"), "#VALUE!");
    assert.equal(formulaValue("=XIRR({-100,#N/A},{1,400},TRUE)"), "#N/A");
    assert.equal(formulaValue("=GCD({4,8},2)"), 2);
  });

  it("refuses XIRR's logical guess however the cash flows are written, the flows' error first", () => {
    const flows = [
      [-100, 1, true],
      [110, 400, "-1"],
    ];
    ["=XIRR(A1:A2,B1:B2,TRUE)", "=XIRR(A1:A2*1,{1;400},C1)", "=XIRR({-100;110}+RAND()*0,B1:B2,NOT(FALSE))"].forEach((formula) =>
      assert.equal(valueBelow(flows, formula), "#VALUE!"),
    );
    assert.equal(valueBelow(flows, "=XIRR({-100;#N/A}+0,B1:B2,TRUE)"), "#N/A");
    assert.equal(valueBelow(flows, "=XIRR(A1:A2,B1:B2,C2)"), "#NUM!");
    assert.equal(typeof valueBelow(flows, "=XIRR(A1:A2,B1:B2)"), "number");
    assert.equal(valueBelow(flows, "=XIRR(A1:A2,B1:B2,)"), valueBelow(flows, "=XIRR(A1:A2,B1:B2)"));
  });

  it("reads XIRR's drawing guess once, a number it lands on as the guess", () => {
    const flows = [
      [-100, 1],
      [110, 400],
    ];
    const drawn = withScriptedDraws([0.3, 0.7], () => valueBelow(flows, '=XIRR(A1:A2,B1:B2,IF(RAND()<0.5,TRUE,0.1))&"|"&RAND()'));
    assert.deepEqual(drawn, { answer: "#VALUE!", draws: 1 });
    const numeric = withScriptedDraws([0.7], () => valueBelow(flows, "=XIRR(A1:A2,B1:B2,IF(RAND()<0.5,TRUE,-1))"));
    assert.deepEqual(numeric, { answer: "#NUM!", draws: 1 });
  });

  it("keeps an earlier error, the logical places and a built-in function's reading of TRUE as 1", () => {
    assert.equal(formulaValue("=EDATE(1/0,TRUE)"), "#DIV/0!");
    assert.equal(formulaValue("=N(WORKDAY.INTL(DATE(2025,1,1),10,TRUE))"), 45672);
    assert.equal(formulaValue("=SUM(TRUE,1)"), 2);
    assert.equal(formulaValue("=QUOTIENT(5,2)"), 2);
  });
});

interface RecordedCase {
  id: string;
  file: string;
  formula: string;
  cell: string;
  setup: Record<string, string | number | boolean>;
  expect: string;
}

const isRecordedCase = (value: unknown): value is RecordedCase => hasRecordedFields(value, ["id", "formula", "cell", "setup", "expect"]);

const RECORDED_CASES = referenceCases("toolpak-logical-argument-excel.json", isRecordedCase);

/** The recorded formula at its cell beside its setup cells. */
function answer(recorded: RecordedCase): CellValue {
  const { calculated, at } = calculatedAround(recorded, 1, 1);
  return calculated[at.row]?.[at.col] ?? null;
}

describe("a ToolPak function given a logical against Excel's recorded answers", () => {
  it("has the recorded cases", () => assert.ok(RECORDED_CASES.length > 0));

  RECORDED_CASES.forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assert.equal(answer(recorded), recorded.expect));
  });
});
