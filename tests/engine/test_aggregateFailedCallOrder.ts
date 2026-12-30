// An aggregate reading a call that may answer a table, whose calculation fails, reads that failure in the call's place:
// an earlier argument's error still answers first, as the failure bound by LET gives, the call drawn once (#817), and
// COUNT passes over it as over a written error. A #REF! failure, and in a formula that may name a missing sheet a call
// naming a sheet, keep failing the whole call; a call naming only sheets the workbook has is read in place (#903).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { collectArgumentValues } from "../../src/engine/functions/statistical.ts";
import type { FunctionContext } from "../../src/engine/registry.ts";
import { answer, engineValues } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const DRAWN = [0.4, 0.7];

/** What `formula` answers and how many draws it takes, RAND answering `DRAWN` in turn. */
const drawn = (formula: string) => withScriptedDraws(DRAWN, () => answer(formula));

const AGGREGATES = ["SUM", "COUNT", "AVERAGE", "MAX", "MIN", "COUNTA", "PRODUCT", "MEDIAN", "STDEV", "AVERAGEA", "SUMSQ", "GEOMEAN"];
// A11 is blank; "x" is #VALUE! where a number is read.
const BESIDE = ["NA()", "1/0", "1", "A1:A2", "A11", '"x"'];
const FAILING_BASES = ["RAND()/0", "1/0", "NA()+RAND()", "Sheet2!A1/0"];
const failingCalls = (base: string): string[] => [
  `TRIMRANGE(${base})`,
  `INDEX(${base},1)`,
  `SORT(${base})`,
  `TRANSPOSE(${base})`,
  `FILTER(A1:A2,${base})`,
  `FILTER(Sheet2!A1:A2,${base})`,
  `ANCHORARRAY(${base})`,
];

/** `name` over `beside` and `call`, in that order or the other, and the same with `call` bound by LET first. */
const withLetForm = (name: string, beside: string, call: string, callFirst: boolean): [string, string] => {
  const args = (bound: string): string => (callFirst ? `${bound},${beside}` : `${beside},${bound}`);
  return [`=${name}(${args(call)})`, `=LET(b,${call},${name}(${args("b")}))`];
};

describe("an aggregate over a call that fails", () => {
  it("answers the issue's formulas as their LET forms, one draw each", () => {
    assert.deepEqual(drawn("=SUM(NA(),TRIMRANGE(RAND()/0))"), { answer: "#N/A", draws: 1 });
    assert.deepEqual(drawn("=SUM(NA(),TRIMRANGE(RAND()/0))"), drawn("=LET(b,TRIMRANGE(RAND()/0),SUM(NA(),b))"));
    assert.deepEqual(drawn("=SUM(NA(),SORT(1/0))"), { answer: "#N/A", draws: 0 });
    assert.deepEqual(drawn("=SUM(TRIMRANGE(RAND()/0),NA())"), { answer: "#DIV/0!", draws: 1 });
    assert.deepEqual(drawn("=COUNTA(1,SORT(1/0))"), { answer: 2, draws: 0 });
  });

  it("answers as the call bound by LET, beside every kind of argument, in either order", () => {
    AGGREGATES.forEach((name) =>
      BESIDE.forEach((beside) =>
        FAILING_BASES.flatMap(failingCalls).forEach((call) =>
          [false, true].forEach((callFirst) => {
            const [formula, letForm] = withLetForm(name, beside, call, callFirst);
            assert.deepEqual(drawn(formula), drawn(letForm), formula);
          }),
        ),
      ),
    );
  });

  it("reads on past the failure, drawing a later argument once", () => {
    assert.deepEqual(drawn("=AVERAGEA(SORT(1/0),RAND())"), { answer: "#DIV/0!", draws: 1 });
    assert.deepEqual(drawn('=SUM(NA(),SORT(LEN("a!")/0))'), { answer: "#N/A", draws: 0 });
    assert.deepEqual(drawn('=SUM(SORT(LEN("a!")/0),RAND())'), { answer: "#DIV/0!", draws: 1 });
    assert.equal(answer("=PERCENTOF(SORT(1/0),1)"), "#DIV/0!");
    assert.deepEqual(drawn("=SUM(SORT(1/0),RAND())"), { answer: "#DIV/0!", draws: 1 });
  });

  it("answers an earlier error cell first", () => {
    const values = engineValues(["SUM(E8,SORT(1/0))", "SUM(F8,INDEX(NA(),1))", "SUM(SORT(1/0),E8)"]);
    assert.deepEqual([...values.values()], [spreadsheetError("#N/A"), spreadsheetError("#DIV/0!"), spreadsheetError("#DIV/0!")]);
  });

  it("keeps a missing sheet's #REF! ahead of an earlier error, written alone or inside the call", () => {
    assert.equal(answer("=SUM(NA(),SORT(Nope!A1))"), "#REF!");
    assert.equal(answer("=COUNT(NA(),Nope!A1)"), "#REF!");
    assert.equal(answer("=COUNT(1,FILTER(A1:A2,Nope!A1))"), "#REF!");
    assert.equal(answer("=SUM(SORT(1/0),SORT(Nope!A1))"), "#REF!");
  });

  it("rethrows a reader's failure that is no formula error, unchanged", () => {
    const sentinel = new TypeError("reader broke");
    const failing = (): never => {
      throw sentinel;
    };
    const context: FunctionContext = { functionName: "SUM", getCellValue: () => 0, getRangeValues: failing, evaluateFormula: () => 0 };
    assert.throws(
      () => collectArgumentValues(["SORT(1/0)"], context, failing),
      (thrown: unknown) => thrown === sentinel,
    );
  });
});

describe("an aggregate over a failing call naming a sheet", () => {
  it("reads a call naming only sheets the workbook has in its place", () => {
    assert.equal(answer("=SUM(NA(),FILTER(Sheet2!A1:A2,1/0))"), "#N/A");
    assert.deepEqual(drawn("=SUM(NA(),FILTER(Sheet2!A1:A2,1/0),RAND())"), { answer: "#N/A", draws: 1 });
    assert.equal(answer("=SUM(NA(),SORT(S!A1/0))"), "#N/A");
    assert.equal(answer("=SUM(NA(),SORT('Sheet2'!A1/0))"), "#N/A");
  });

  it("reads a call whose only `!` ends an error, written or resolved, in its place too, as its LET form", () => {
    ["FILTER(A1:A2,1/0,#VALUE!)", "FILTER(@A1:A2,1/0)", "SORT(1/0+#NUM!)"].forEach((call) => {
      const formula = `=SUM(NA(),${call},RAND())`;
      assert.deepEqual(drawn(formula), { answer: "#N/A", draws: 1 }, formula);
      assert.deepEqual(drawn(formula), drawn(`=LET(b,${call},SUM(NA(),b,RAND()))`), formula);
    });
  });

  it("keeps a #REF! failure failing the whole call where the formula names only known sheets", () => {
    // A13 reads a missing sheet, so SORT(A13+1) fails #REF! in a cell whose own formula names none.
    const read = withScriptedDraws(DRAWN, () => engineValues(["ZZ!A1", "SUM(NA(),SORT(A13+1),RAND())"]));
    assert.deepEqual([read.answer.get("SUM(NA(),SORT(A13+1),RAND())"), read.draws], [spreadsheetError("#REF!"), 0]);
  });

  it("keeps a call naming a sheet failing the whole call in a formula that may name a missing sheet", () => {
    assert.equal(answer('=SUM(NA(),SORT(INDIRECT("ZZ!A1")))'), "#REF!");
    assert.deepEqual(drawn('=IFERROR(SUM(NA(),SORT(INDIRECT("ZZ!A1")),RAND()),RAND())'), { answer: DRAWN[0], draws: 1 });
    assert.equal(answer("=SUM(NA(),FILTER(Sheet2!A1:A2,1/0))+ISREF(Nope!A1)"), "#DIV/0!");
    assert.equal(answer("=SUM(NA(),FILTER(Sheet2!A1:A2,1/0))+ISREF(XX:Sheet2!A1)"), "#DIV/0!");
    assert.equal(answer("=SUM(NA(),FILTER(@XX!A1:A2,1/0))"), "#DIV/0!");
    assert.equal(answer("=SUM(NA(),SORT(1/0))+ISREF(Nope!A1)"), "#N/A");
  });
});

describe("COUNT over a call that fails", () => {
  it("passes over the failure in COUNT, as over an error written in its place", () => {
    assert.deepEqual(drawn("=COUNT(1,SORT(1/0))"), { answer: 1, draws: 0 });
    assert.deepEqual(drawn("=COUNT(SORT(1/0),RAND())"), { answer: 1, draws: 1 });
    assert.equal(answer("=COUNT(1,FILTER(A1:A2,1/0),INDEX(NA(),1))"), answer("=COUNT(1,1/0,NA())"));
    assert.equal(answer("=COUNT(XLOOKUP(1,SEQUENCE(-1),B1,9))"), 0);
    assert.equal(answer("=COUNT(1,FILTER(Sheet2!A1:A2,1/0))"), 1);
  });
});
