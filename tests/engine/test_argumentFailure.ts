// A function argument whose calculation fails is met as its error value, in its turn, as an error from
// NA() or a cell is (src/engine/argumentFailure.ts). The generated check: a call with a failing
// calculation in one argument answers as the same call with NA() there, #N/A read as that failure's
// error. Rerun with ARGUMENT_FAILURE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { failureAsValue } from "../../src/engine/argumentFailure.ts";
import { divZeroError, propagatedError } from "../../src/engine/formulaError.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const throwing = (thrown: unknown) => (): CellValue => {
  throw thrown;
};

describe("failureAsValue", () => {
  it("answers what the reader answers, an error value included", () => {
    assert.equal(failureAsValue((text) => text.length)("abc"), 3);
    assert.equal(failureAsValue(() => spreadsheetError("#N/A"))("x"), spreadsheetError("#N/A"));
    assert.equal(failureAsValue((): CellValue => "")(""), "");
  });

  it("answers a formula failure the reader throws as that failure's error value", () => {
    assert.equal(failureAsValue(throwing(divZeroError()))("1/0"), spreadsheetError("#DIV/0!"));
    (["#NUM!", "#VALUE!", "#REF!", "#NAME?", "#CALC!", "#SPILL!", "#N/A"] as const).forEach((code) =>
      assert.equal(failureAsValue(throwing(propagatedError(code)))("x"), spreadsheetError(code), code),
    );
  });

  it("rethrows anything that is not a formula failure", () => {
    const plain = new Error("not a formula failure");
    assert.throws(() => failureAsValue(throwing(plain))("x"), plain);
    assert.throws(
      () => failureAsValue(throwing("text"))("x"),
      (thrown) => thrown === "text",
    );
    assert.throws(
      () => failureAsValue(throwing(undefined))("x"),
      (thrown) => thrown === undefined,
    );
  });
});

describe("where a failing calculation still fails the whole call", () => {
  it("a table function reading the value whole answers the failure itself", () => {
    const rows = [[1], [2]];
    assert.equal(valueBelow(rows, "=FILTER(1/0,A1:A2>0)"), "#DIV/0!");
    assert.equal(valueBelow(rows, "=TAKE(1/0,1)"), "#DIV/0!");
  });

  it("a reference to a sheet the workbook does not have is #REF! even for a reader that skips errors", () => {
    assert.equal(formulaValue("=COUNT(Nope!A:A)"), "#REF!");
    assert.equal(formulaValue("=COUNTA('No pe'!1:2)"), "#REF!");
  });
});

describe("a failing calculation after text that is not a number", () => {
  it("answers the text's error where the function reads text as a number", () => {
    [
      "SUM",
      "AVERAGE",
      "PRODUCT",
      "MAX",
      "MIN",
      "GCD",
      "LCM",
      "MULTINOMIAL",
      "ATAN2",
      "QUOTIENT",
      "MROUND",
      "COMBIN",
      "PERMUT",
      "BITAND",
      "EDATE",
      "EOMONTH",
    ].forEach((name) => assert.equal(formulaValue(`=${name}("x",1/0)`), "#VALUE!", name));
    assert.equal(formulaValue('=IMSUM("x",1/0)'), "#NUM!");
    assert.equal(formulaValue('=COUNT("abc",1/0)'), 0);
    assert.equal(formulaValue("=DATE(2020,NA(),1/0)"), "#N/A");
  });

  it("still answers the failure when it comes first, or where the function reads errors first", () => {
    assert.equal(formulaValue('=SUM(1/0,"x")'), "#DIV/0!");
    assert.equal(formulaValue('=DAYS("x",1/0)'), "#DIV/0!");
    assert.equal(formulaValue('=DELTA("x",1/0)'), "#DIV/0!");
    assert.equal(formulaValue('=DELTA(1/0,"x")'), "#VALUE!");
    assert.equal(formulaValue('=SUMPRODUCT("abc",1/0)'), "#DIV/0!");
  });

  it("answers an error in VLOOKUP / HLOOKUP's range_lookup", () => {
    const rows = [[5, 6]];
    assert.equal(valueBelow(rows, "=HLOOKUP(5,A1:B1,1,1/0)"), "#DIV/0!");
    assert.equal(valueBelow(rows, "=VLOOKUP(5,A1:A1,1,NA())"), "#N/A");
    assert.equal(valueBelow(rows, "=HLOOKUP(6,A1:B1,1,FALSE)"), 6);
  });
});

const baseSeed = Number(process.env["ARGUMENT_FAILURE_SEED"] ?? Date.now() % 1_000_000);
const NAMES = [
  "SUM",
  "AVERAGE",
  "PRODUCT",
  "MAX",
  "MIN",
  "MEDIAN",
  "STDEV",
  "VAR",
  "COUNT",
  "COUNTA",
  "GCD",
  "LCM",
  "MULTINOMIAL",
  "QUOTIENT",
  "MROUND",
  "COMBIN",
  "PERMUT",
  "BITAND",
  "BITOR",
  "EDATE",
  "EOMONTH",
  "DAYS",
  "DELTA",
  "GESTEP",
  "IMSUM",
  "IMPRODUCT",
  "DATE",
  "ROUND",
  "POWER",
  "MOD",
  "PMT",
  "FV",
  "CONCAT",
  "AND",
  "OR",
  "IF",
];
const FILLS = ["1", "2", "-1", "0", '"x"', '"3"', '""', "TRUE", "A1", "B1", "C1", "A1:B1"];
// Each failing calculation and the error it is.
const FAILURES: [string, string][] = [
  ["1/0", "#DIV/0!"],
  ["SQRT(-1)*1", "#NUM!"],
  ['1+"y"', "#VALUE!"],
  ["(1/0)", "#DIV/0!"],
];
const ROWS: (string | number)[][] = [[5, "x", "=SQRT(-1)"]];
const MAX_EXTRA_ARGUMENTS = 2;

/** An arity `name` takes, within its bounds. */
function arityOf(name: string, random: () => number): number {
  const definition = functionRegistry.get(name);
  const least = Math.max(definition?.minArgs ?? 1, 1);
  const most = Math.min(definition?.maxArgs ?? least + MAX_EXTRA_ARGUMENTS, least + MAX_EXTRA_ARGUMENTS);
  return least + Math.floor(random() * (most - least + 1));
}

describe(`a failing calculation in an argument, generated (seed ${baseSeed})`, () => {
  it("answers as NA() there does, #N/A read as the failure's error", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 300 }).forEach(() => {
      const name = pick(random, NAMES);
      const args = Array.from({ length: arityOf(name, random) }, () => pick(random, FILLS));
      const at = Math.floor(random() * args.length);
      const [failing, code] = pick(random, FAILURES);
      const call = (written: string): string => `=${name}(${args.map((arg, index) => (index === at ? written : arg)).join(",")})`;
      const viaNa = String(valueBelow(ROWS, call("NA()"))).replaceAll("#N/A", code);
      assert.equal(String(valueBelow(ROWS, call(failing))), viaNa, `seed ${baseSeed}: ${call(failing)}`);
    });
  });
});
