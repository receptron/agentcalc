// An error written where a function reads a range is the call's answer (#521): `=COUNTIF(#VALUE!,1)`
// was 0 and `=VLOOKUP(1,#VALUE!,1,0)` `#ERROR!`. So is one a calculation gives there (#523):
// `=COUNTIF(NA(),1)` was 0. Rerun the generated checks with RANGE_ERROR_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computedRangeError, errorAtRangeArgument, rangeArgumentPlaces, type RangeReading } from "../../src/engine/rangeArguments.ts";
import { spreadsheetError, type SpreadsheetErrorCode } from "../../src/engine/spreadsheet-errors.ts";
import { holdsOffsetOfCalculation } from "../../src/engine/referenceCalls.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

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

const errorOf = (arg: string) => (arg === "NA()" ? "#N/A" : undefined);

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
    assert.equal(answer("=COUNTIF(Data!A1:Other!A2,1)"), "#VALUE!");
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
const baseSeed = Number(process.env["RANGE_ERROR_SEED"] ?? Date.now() % 1_000_000);

type Call = (typeof CALLS)[number];

/** Runs `check` on generated calls, each with a range place and an error value to write there. */
function forEachGeneratedPlacement(check: (random: Random, call: Call, place: number, code: string) => void): void {
  const random = seededRandom(baseSeed);
  Array.from({ length: GENERATED_CALLS }).forEach(() => {
    const call = pick(random, CALLS);
    const place = pick(random, rangeArgumentPlaces(call.name, call.args.length));
    check(random, call, place, pick(random, WRITTEN));
  });
}

describe(`an error at a range place is the answer, after a lookup value's error (seed ${baseSeed})`, () => {
  it("for generated calls", () => {
    forEachGeneratedPlacement((random, call, place, code) => {
      const lookup = pick(random, LOOKUP_VALUES);
      const written = random() < BRACKETED_SHARE ? code : `(${code.toLowerCase()})`;
      const args = call.args.map((arg, at) => (at === place ? written : at === call.valueAt ? lookup.text : arg));
      const formula = `=${call.name}(${args.join(",")})`;
      assert.equal(answer(formula), lookup.error !== undefined && call.valueAt !== undefined ? lookup.error : code, `seed ${baseSeed}: ${formula}`);
    });
  });
});

/** A reading where `named` maps the arguments that name a reference, `drawn` cannot be decided ahead
 *  and `values` gives what the rest evaluate to (0 when not listed). */
const readingOf = (named: Record<string, string>, values: Record<string, SpreadsheetErrorCode>, drawn: readonly string[] = []): RangeReading => ({
  referenceOf: (arg) => named[arg] ?? null,
  decidedAhead: (arg) => !drawn.includes(arg),
  evaluate: (arg) => {
    const code = values[arg];
    return code === undefined ? 0 : spreadsheetError(code);
  },
});

describe("holdsOffsetOfCalculation", () => {
  it("finds an OFFSET whose reference is a calculation, anywhere in the text", () => {
    ["OFFSET(IF(TRUE,A1),0,0)", "IF(TRUE,OFFSET(LET(x,A1,x),1,0))", "OFFSET(INDEX(A1:A3,2),0,0)"].forEach((text) =>
      assert.equal(holdsOffsetOfCalculation(text), true, text),
    );
  });

  it("finds none for a written reference, union or error, other calls, and text in a string", () => {
    ["OFFSET(A1,0,0)", "OFFSET((A1,B1),0,0)", "OFFSET((#N/A),0,0)", "NA()", '"OFFSET(IF(1,A1),0,0)"', "SUM(OFFSET(A1:A3,0,0))"].forEach((text) =>
      assert.equal(holdsOffsetOfCalculation(text), false, text),
    );
  });
});

describe("computedRangeError", () => {
  it("counts an error named ahead only when the argument's value is that error", () => {
    const reading = readingOf({ "OFFSET(IF(TRUE,A1),0,0)": "#VALUE!", "OFFSET(IF(TRUE,A2),0,0)": "#VALUE!" }, { "OFFSET(IF(TRUE,A2),0,0)": "#N/A" });
    assert.equal(computedRangeError("OFFSET(IF(TRUE,A1),0,0)", reading), undefined);
    assert.equal(computedRangeError("OFFSET(IF(TRUE,A2),0,0)", reading), undefined);
  });

  it("answers the error written, the error a reference call names, and the error a calculation gives", () => {
    const reading = readingOf({ "INDEX(A1:A3,9)": "#REF!" }, { "INDEX(A1:A3,9)": "#REF!", "NA()": "#N/A", "IF(TRUE,#DIV/0!)": "#DIV/0!" });
    assert.equal(computedRangeError(" (#n/a) ", reading), "#N/A");
    assert.equal(computedRangeError("INDEX(A1:A3,9)", reading), "#REF!");
    assert.equal(computedRangeError("NA()", reading), "#N/A");
    assert.equal(computedRangeError("(IF(TRUE,#DIV/0!))", reading), "#DIV/0!");
  });

  it("answers nothing for a reference, a union, a call naming a reference, a value and an empty argument", () => {
    const reading = readingOf({ "INDEX(A1:A3,2)": "A2", "IF(TRUE,A2)": "A2" }, { A2: "#N/A", "INDEX(A1:A3,2)": "#N/A", "IF(TRUE,A2)": "#N/A" });
    assert.equal(computedRangeError("A2", reading), undefined);
    assert.equal(computedRangeError("(A1,A2)", reading), undefined);
    assert.equal(computedRangeError("INDEX(A1:A3,2)", reading), undefined);
    assert.equal(computedRangeError("IF(TRUE,A2)", reading), undefined);
    assert.equal(computedRangeError("5", reading), undefined);
    assert.equal(computedRangeError("  ", reading), undefined);
  });

  it("does not evaluate an argument that cannot be decided ahead", () => {
    const reading = readingOf({}, { "IF(RAND()<2,NA())": "#N/A" }, ["IF(RAND()<2,NA())"]);
    assert.equal(computedRangeError("IF(RAND()<2,NA())", reading), undefined);
  });

  it("is read lazily by errorAtRangeArgument, the first range place first", () => {
    const read: string[] = [];
    const rangeErrorOf = (arg: string) => {
      read.push(arg);
      return arg === "NA()" ? "#N/A" : undefined;
    };
    assert.equal(errorAtRangeArgument("XLOOKUP", ["1", "NA()", "SEQUENCE(3)"], noError, rangeErrorOf), "#N/A");
    assert.deepEqual(read, ["NA()"]);
  });
});

describe("an error a calculation gives where a range is read (#523)", () => {
  it("answers as the error written, for each way of giving it", () => {
    assert.equal(answer("=COUNTIF(NA(),1)"), "#N/A");
    assert.equal(answer("=SUMIF(IF(TRUE,#N/A),1)"), "#N/A");
    assert.equal(answer("=COUNTBLANK(CHOOSE(1,#N/A))"), "#N/A");
    assert.equal(answer("=VLOOKUP(1,1/0,1,0)"), "#DIV/0!");
    assert.equal(answer("=INDEX(SQRT(-1),1)"), "#NUM!");
    assert.equal(answer("=ROWS(LET(x,#N/A,x))"), "#N/A");
    assert.equal(answer("=OFFSET(NA(),0,0)"), "#N/A");
    assert.equal(answer("=OFFSET(IF(TRUE,#N/A),0,0)"), "#N/A");
    assert.equal(answer("=SUMIFS(A1:A2,IFERROR(1/0,#N/A),1)"), "#N/A");
    assert.equal(answer("=COUNTIF(INDEX(A1:A3,9),1)"), "#REF!");
  });

  it("leaves a reference to an error cell to the function, however it is handed", () => {
    ["C1", "IF(TRUE,C1)", "CHOOSE(1,C1)", "INDEX(C1:C3,1)", "LET(x,C1,x)"].forEach((reference) => {
      assert.equal(answer(`=COUNTIF(${reference},1)`), 0, reference);
      assert.equal(answer(`=ROWS(${reference})`), 1, reference);
    });
  });

  it("leaves a reference OFFSET makes of a choosing call's reference", () => {
    ["IF(TRUE,A1)", "CHOOSE(1,A1)", "LET(x,A1,x)"].forEach((reference) => {
      assert.equal(answer(`=COUNTIF(OFFSET(${reference},0,0),1)`), 1, reference);
    });
    assert.equal(answer("=COUNTIF(OFFSET(IF(TRUE,C1),0,0),1)"), 0);
    assert.equal(answer("=COUNTIF(OFFSET(LET(x,C1,x),0,0),1)"), 0);
  });

  it("leaves a table a calculation gives, an error inside it included", () => {
    assert.equal(answer("=COUNTIF(C1:C3*1,1)"), 1);
    assert.equal(answer("=ROWS(A1:A3*1)"), 3);
    assert.equal(answer("=MATCH(2,A1:A3*1,0)"), 2);
  });
});

// Each way a calculation gives the error `code`.
const GIVING = [
  (code: string) => `IF(TRUE,${code})`,
  (code: string) => `CHOOSE(1,${code})`,
  (code: string) => `SWITCH(1,1,${code})`,
  (code: string) => `IFS(TRUE,${code})`,
  (code: string) => `LET(x,${code},x)`,
  (code: string) => `IFERROR(1/0,${code})`,
  (code: string) => `LAMBDA(x,x)(${code})`,
];
// Each way a reference to C1 is handed; INDEX's reference is not followed into OFFSET's first argument.
const HANDING: readonly { text: string; skips?: string }[] = [
  { text: "IF(TRUE,C1)" },
  { text: "CHOOSE(1,C1)" },
  { text: "(C1)" },
  { text: "INDEX(C1:C3,1)", skips: "OFFSET" },
];

describe(`a range place answers alike however its value is given (seed ${baseSeed})`, () => {
  it("an error a calculation gives answers as the error written", () => {
    forEachGeneratedPlacement((random, call, place, code) => {
      const at = (text: string) => `=${call.name}(${call.args.map((arg, index) => (index === place ? text : arg)).join(",")})`;
      const given = at(pick(random, GIVING)(code));
      assert.equal(answer(given), answer(at(code)), `seed ${baseSeed}: ${given}`);
    });
  });

  it("a reference handed by a call answers as the reference written", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CALLS }).forEach(() => {
      const call = pick(random, CALLS);
      const handing = pick(random, HANDING);
      if (handing.skips === call.name) return;
      const place = pick(random, rangeArgumentPlaces(call.name, call.args.length));
      const at = (text: string) => `=${call.name}(${call.args.map((arg, index) => (index === place ? text : arg)).join(",")})`;
      assert.deepEqual(answer(at(handing.text)), answer(at("C1")), `seed ${baseSeed}: ${at(handing.text)}`);
    });
  });
});
