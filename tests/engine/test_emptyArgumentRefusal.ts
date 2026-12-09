// An Analysis ToolPak function answers #N/A for an argument written empty in a place it refuses one
// (its required places, or the leading places it names), unless an earlier argument is an error.
// Expected answers are Excel's, as formulon recorded them. The generated checks write an empty
// argument into random places of ToolPak calls; rerun one seed with EMPTY_ARGS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { refusedEmptyArgument } from "../../src/engine/emptyArgumentRefusal.ts";
import { expectAll, formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("refusedEmptyArgument", () => {
  it("names the first empty argument among a ToolPak function's required places", () => {
    assert.equal(refusedEmptyArgument("EDATE", ["1", ""], 2), 1);
    assert.equal(refusedEmptyArgument("EDATE", ["", ""], 2), 0);
    assert.equal(refusedEmptyArgument("COMPLEX", ["", " "], 2), 0);
    assert.equal(refusedEmptyArgument("CUMPRINC", ["0.1", "10", "1000", "1", "1", ""], 6), 5);
  });

  it("names one among the leading places a function lists, and every place of a list function", () => {
    assert.equal(refusedEmptyArgument("ERF", ["0.5", ""], 1), 1);
    assert.equal(refusedEmptyArgument("GCD", ["2", "4", ""], 1), 2);
    assert.equal(refusedEmptyArgument("IMSUM", ["1", "", "2"], 1), 1);
  });

  it("names none in an optional place, nor for a built-in function, nor for no arguments", () => {
    assert.equal(refusedEmptyArgument("WORKDAY", ["1", "10", ""], 2), undefined);
    assert.equal(refusedEmptyArgument("WORKDAY.INTL", ["1", "10", "", ""], 2), undefined);
    assert.equal(refusedEmptyArgument("YEARFRAC", ["1", "400", ""], 2), undefined);
    assert.equal(refusedEmptyArgument("XIRR", ["{-100,110}", "{1,400}", ""], 2), undefined);
    assert.equal(refusedEmptyArgument("POWER", ["2", ""], 2), undefined);
    assert.equal(refusedEmptyArgument("ACCRINT", ["1", "2", "3", "0.1", "", "2"], 6), undefined);
    assert.equal(refusedEmptyArgument("ACCRINT", ["1", "2", "3", "", "", "2"], 6), 3);
    assert.equal(refusedEmptyArgument("edate", ["1", ""], 2), undefined);
    assert.equal(refusedEmptyArgument("EDATE", [], 2), undefined);
    assert.equal(refusedEmptyArgument("EDATE", ["1", "2"], 2), undefined);
  });
});

describe("an empty argument to a ToolPak function", () => {
  it("answers #N/A as Excel does", () => {
    expectAll([
      ["=EDATE(1,)", "#N/A"],
      ["=EDATE(,1)", "#N/A"],
      ["=EOMONTH(,)", "#N/A"],
      ["=NETWORKDAYS(1,)", "#N/A"],
      ["=WORKDAY(DATE(2025,1,1),)", "#N/A"],
      ["=YEARFRAC(1,)", "#N/A"],
      ["=WEEKNUM(,1)", "#N/A"],
      ["=MROUND(5,)", "#N/A"],
      ["=GCD(,2)", "#N/A"],
      ["=QUOTIENT(,1)", "#N/A"],
      ["=COMPLEX(,1)", "#N/A"],
      ["=IMSUM(,1)", "#N/A"],
      ['=CONVERT(,"m","cm")', "#N/A"],
      ["=DEC2BIN(,2)", "#N/A"],
      ["=ERF(0.5,)", "#N/A"],
      ["=BESSELJ(1,)", "#N/A"],
      ["=CUMPRINC(0.1,10,1000,1,1,)", "#N/A"],
      ["=COUPNUM(,40000,2)", "#N/A"],
      ["=XNPV(,{-1,2},{1,2})", "#N/A"],
    ]);
  });

  it("answers an earlier argument's error first, and a table is not one", () => {
    expectAll([
      ["=EDATE(1/0,)", "#DIV/0!"],
      ["=GCD(NA(),,2)", "#N/A"],
      ["=COMPLEX(1/0,)", "#DIV/0!"],
      ["=LCM({1,2},)", "#N/A"],
    ]);
  });

  it("is left out in an optional place, as Excel reads it", () => {
    expectAll([
      ["=N(WORKDAY(DATE(2025,1,1),10,))", 45672],
      ["=N(WORKDAY.INTL(DATE(2025,1,1),10,,))", 45672],
      ["=N(WORKDAY.INTL(DATE(2025,1,1),10,,{45660}))", 45673],
    ]);
  });
});

const baseSeed = Number(process.env["EMPTY_ARGS_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 200;
// ToolPak calls written in full, with the number of places that refuse an empty argument.
const CALLS: [string, string[], number][] = [
  ["EDATE", ["DATE(2025,1,15)", "1"], 2],
  ["EOMONTH", ["DATE(2025,1,15)", "1"], 2],
  ["NETWORKDAYS", ["DATE(2025,1,1)", "DATE(2025,2,1)"], 2],
  ["YEARFRAC", ["DATE(2025,1,1)", "DATE(2026,1,1)"], 2],
  ["MROUND", ["7", "2"], 2],
  ["QUOTIENT", ["7", "2"], 2],
  ["GCD", ["12", "18", "24"], 3],
  ["IMSUM", ['"1+i"', '"2"', '"3i"'], 3],
  ["COMPLEX", ["1", "2"], 2],
  ["ERF", ["0.1", "0.5"], 2],
  ["DEC2HEX", ["255", "4"], 1],
  ["DISC", ["DATE(2025,1,1)", "DATE(2026,1,1)", "97", "100"], 4],
  ["CUMIPMT", ["0.01", "12", "1000", "1", "1", "0"], 6],
];
const EARLIER = ["1/0", "NA()", "5"];

const firstError = (args: string[]): unknown => args.map((arg) => formulaValue(`=${arg}`)).find((value) => typeof value === "string" && value.startsWith("#"));

describe(`an empty argument written into a ToolPak call (seed ${baseSeed})`, () => {
  it("answers the first earlier error, or #N/A", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const [name, full, refusing] = pick(random, CALLS);
      const args = full.map((arg) => (random() < 0.3 ? pick(random, EARLIER) : arg));
      const place = Math.floor(random() * refusing);
      args[place] = "";
      const formula = `=${name}(${args.join(",")})`;
      assert.equal(formulaValue(formula), firstError(args.slice(0, place)) ?? "#N/A", `seed ${baseSeed}: ${formula}`);
    });
  });
});
