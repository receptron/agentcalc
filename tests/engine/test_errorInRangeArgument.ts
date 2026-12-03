// An error written where a function reads a range is the call's answer (#521): `=COUNTIF(#VALUE!,1)`
// was 0 and `=VLOOKUP(1,#VALUE!,1,0)` `#ERROR!`. Rerun the generated check with RANGE_ERROR_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { errorAtRangeArgument, rangeArgumentPlaces } from "../../src/engine/rangeArguments.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const ROWS: (string | number)[][] = [
  [1, 10, "=1/0"],
  [2, 11, 1],
  [3, 12, ""],
];
const answer = (formula: string) => valueBelow(ROWS, formula);
const noError = (): undefined => undefined;

describe("rangeArgumentPlaces", () => {
  it("names the ranges of the criteria, lookup and reference functions", () => {
    assert.deepEqual(rangeArgumentPlaces("COUNTIF", 2), [0]);
    assert.deepEqual(rangeArgumentPlaces("sumif", 3), [0, 2]);
    assert.deepEqual(rangeArgumentPlaces("SUMIF", 2), [0]);
    assert.deepEqual(rangeArgumentPlaces("COUNTIFS", 4), [0, 2]);
    assert.deepEqual(rangeArgumentPlaces("SUMIFS", 5), [0, 1, 3]);
    assert.deepEqual(rangeArgumentPlaces("VLOOKUP", 4), [1]);
    assert.deepEqual(rangeArgumentPlaces("XLOOKUP", 3), [1, 2]);
    assert.deepEqual(rangeArgumentPlaces("ROWS", 1), [0]);
  });

  it("names none for a criteria call whose last pair is incomplete", () => {
    assert.deepEqual(rangeArgumentPlaces("COUNTIFS", 3), []);
    assert.deepEqual(rangeArgumentPlaces("SUMIFS", 4), []);
    assert.deepEqual(rangeArgumentPlaces("MAXIFS", 2), []);
  });

  it("names none for a function that reads no range, or a call with no arguments", () => {
    assert.deepEqual(rangeArgumentPlaces("SUM", 2), []);
    assert.deepEqual(rangeArgumentPlaces("COUNT", 1), []);
    assert.deepEqual(rangeArgumentPlaces("COUNTIF", 0), []);
    assert.deepEqual(rangeArgumentPlaces("", 1), []);
  });
});

describe("errorAtRangeArgument", () => {
  it("answers the error written at a range place, bracketed or in any case", () => {
    assert.equal(errorAtRangeArgument("COUNTIF", ["#VALUE!", "1"], noError), "#VALUE!");
    assert.equal(errorAtRangeArgument("COUNTIF", [" (#ref!) ", "1"], noError), "#REF!");
    assert.equal(errorAtRangeArgument("SUMIF", ["A1:A3", "1", "#N/A"], noError), "#N/A");
  });

  it("answers nothing when no range place holds an error alone", () => {
    assert.equal(errorAtRangeArgument("COUNTIF", ["A1:A3", "#N/A"], noError), undefined);
    assert.equal(errorAtRangeArgument("COUNTIF", ['"#N/A"', "1"], noError), undefined);
    assert.equal(errorAtRangeArgument("COUNTIF", ["#N/A+1", "1"], noError), undefined);
    assert.equal(errorAtRangeArgument("SUM", ["#N/A"], noError), undefined);
    assert.equal(errorAtRangeArgument("COUNTIF", [], noError), undefined);
  });

  it("answers an earlier lookup value's error first, but never a criteria's", () => {
    const errorOf = (arg: string) => (arg === "NA()" ? "#N/A" : undefined);
    assert.equal(errorAtRangeArgument("VLOOKUP", ["NA()", "#VALUE!", "1", "0"], errorOf), "#N/A");
    assert.equal(errorAtRangeArgument("VLOOKUP", ["1", "#VALUE!", "NA()", "0"], errorOf), "#VALUE!");
    assert.equal(errorAtRangeArgument("SUMIFS", ["A1:A3", "A1:A3", "NA()", "#REF!", "1"], errorOf), "#REF!");
  });
});

describe("an error written where a range is read", () => {
  it("is the answer of the criteria functions", () => {
    assert.equal(answer("=COUNTIF(#VALUE!,1)"), "#VALUE!");
    assert.equal(answer("=SUMIF(A1:A3,1,#N/A)"), "#N/A");
    assert.equal(answer("=COUNTIFS(A1:A3,1,#REF!,1)"), "#REF!");
    assert.equal(answer("=SUMIFS(#NUM!,A1:A3,1)"), "#NUM!");
    assert.equal(answer("=MAXIFS(B1:B3,(#DIV/0!),1)"), "#DIV/0!");
  });

  it("is the answer of the lookup functions, after the lookup value's own error", () => {
    assert.equal(answer("=VLOOKUP(1,#VALUE!,1,0)"), "#VALUE!");
    assert.equal(answer("=HLOOKUP(1,#REF!,1,0)"), "#REF!");
    assert.equal(answer("=MATCH(1,#NULL!,0)"), "#NULL!");
    assert.equal(answer("=XLOOKUP(1,A1:A3,#N/A)"), "#N/A");
    assert.equal(answer("=VLOOKUP(NA(),#VALUE!,1,0)"), "#N/A");
    assert.equal(answer("=VLOOKUP(1/0,#VALUE!,1,0)"), "#DIV/0!");
  });

  it("is the answer of INDEX, OFFSET, ROWS, COLUMNS, ROW, COLUMN and COUNTBLANK", () => {
    assert.equal(answer("=INDEX(#VALUE!,1)"), "#VALUE!");
    assert.equal(answer("=OFFSET(#N/A,0,0)"), "#N/A");
    assert.equal(answer("=SUM(OFFSET(#N/A,0,0))"), "#N/A");
    assert.equal(answer("=ROWS(#REF!)"), "#REF!");
    assert.equal(answer("=COLUMNS(#NUM!)"), "#NUM!");
    assert.equal(answer("=COUNTBLANK(#NAME?)"), "#NAME?");
  });

  it("is the answer where the engine writes the error for a reference it cannot read", () => {
    assert.equal(answer("=COUNTIF(Data!A1:Other!A2,1)"), "#REF!");
  });

  it("is the answer when a LAMBDA hands the error there, alone in a sheet or beside data", () => {
    const formula = "=COUNTIF(LAMBDA(x,x)(#N/A),1)";
    assert.equal(formulaValue(formula), "#N/A");
    assert.equal(answer(formula), "#N/A");
  });

  it("leaves IFERROR to catch it", () => {
    assert.equal(answer('=IFERROR(COUNTIF(#VALUE!,1),"c")'), "c");
  });
});

describe("what does not change", () => {
  it("a range holding error cells keeps each function's reading", () => {
    assert.equal(answer("=COUNTIF(C1:C3,1)"), 1);
    assert.equal(answer("=SUMIF(C1:C3,1,B1:B3)"), 11);
    assert.equal(answer("=MATCH(1,C1:C3,0)"), 2);
  });

  it("an error a function reads as one value, and too few arguments", () => {
    assert.equal(answer("=COUNT(#VALUE!)"), 0);
    assert.equal(answer("=COUNTA(#VALUE!)"), 1);
    assert.equal(answer("=ISERROR(#VALUE!)"), true);
    assert.equal(answer("=OFFSET(#N/A,0)"), "#VALUE!");
    assert.equal(answer("=COUNTIFS(A1:A3,1,#N/A)"), "#ERROR!");
    assert.equal(answer("=SUMIFS(A1:A3,A1:A3,1,#N/A)"), "#ERROR!");
  });
});

// Each call valid as written; the places of its lookup value, if it has one.
const CALLS: readonly { name: string; args: readonly string[]; valueAt?: number }[] = [
  { name: "COUNTIF", args: ["A1:A3", "1"] },
  { name: "SUMIF", args: ["A1:A3", "1", "B1:B3"] },
  { name: "AVERAGEIF", args: ["A1:A3", "1", "B1:B3"] },
  { name: "COUNTIFS", args: ["A1:A3", "1", "B1:B3", "10"] },
  { name: "SUMIFS", args: ["B1:B3", "A1:A3", "1"] },
  { name: "AVERAGEIFS", args: ["B1:B3", "A1:A3", "1"] },
  { name: "MAXIFS", args: ["B1:B3", "A1:A3", "1"] },
  { name: "MINIFS", args: ["B1:B3", "A1:A3", "1"] },
  { name: "VLOOKUP", args: ["1", "A1:B3", "1", "0"], valueAt: 0 },
  { name: "HLOOKUP", args: ["1", "A1:C2", "1", "0"], valueAt: 0 },
  { name: "MATCH", args: ["1", "A1:A3", "0"], valueAt: 0 },
  { name: "XMATCH", args: ["1", "A1:A3"], valueAt: 0 },
  { name: "XLOOKUP", args: ["1", "A1:A3", "B1:B3"], valueAt: 0 },
  { name: "LOOKUP", args: ["1", "A1:A3", "B1:B3"], valueAt: 0 },
  { name: "INDEX", args: ["A1:A3", "1"] },
  { name: "OFFSET", args: ["A1", "0", "0"] },
  { name: "ROWS", args: ["A1:A3"] },
  { name: "COLUMNS", args: ["A1:A3"] },
  { name: "ROW", args: ["A1"] },
  { name: "COLUMN", args: ["A1"] },
  { name: "COUNTBLANK", args: ["A1:A3"] },
];
const WRITTEN = ["#NULL!", "#DIV/0!", "#VALUE!", "#REF!", "#NAME?", "#NUM!", "#N/A"];
const LOOKUP_VALUES: readonly { text: string; error?: string }[] = [{ text: "1" }, { text: "NA()", error: "#N/A" }, { text: "1/0", error: "#DIV/0!" }];

const GENERATED_CALLS = 300;
const BRACKETED_SHARE = 0.5;
const baseSeed = Number(process.env.RANGE_ERROR_SEED ?? Date.now() % 1_000_000);

describe(`an error at a range place is the answer, after a lookup value's error (seed ${baseSeed})`, () => {
  it("for generated calls", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CALLS }).forEach(() => {
      const call = pick(random, CALLS);
      const place = pick(random, rangeArgumentPlaces(call.name, call.args.length));
      const code = pick(random, WRITTEN);
      const lookup = pick(random, LOOKUP_VALUES);
      const written = random() < BRACKETED_SHARE ? code : `(${code.toLowerCase()})`;
      const args = call.args.map((arg, at) => (at === place ? written : at === call.valueAt ? lookup.text : arg));
      const formula = `=${call.name}(${args.join(",")})`;
      assert.equal(answer(formula), lookup.error !== undefined && call.valueAt !== undefined ? lookup.error : code, `seed ${baseSeed}: ${formula}`);
    });
  });
});
