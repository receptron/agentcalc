// An argument written empty in a place that cannot be left out keeps its place (`=POWER(2,)` is 1, not
// too few arguments), and a number place reads an argument written empty as 0 (`=ATAN2(1,)` is 0).
// The generated checks write empties into random calls; rerun one seed with REQUIRED_EMPTY_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isLastPlaceRequired, PAIRED_PLACES } from "../../src/engine/requiredPlace.ts";
import { EMPTY_ARGUMENT_NUMBER, isWrittenEmpty, numberWritten } from "../../src/engine/emptyArgumentNumber.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import "../../src/engine/functions/index.ts";
import { answerBeside, formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("isLastPlaceRequired", () => {
  it("is required among the required places", () => {
    assert.equal(isLastPlaceRequired(2, 2), true);
    assert.equal(isLastPlaceRequired(1, 1), true);
    assert.equal(isLastPlaceRequired(3, 3, PAIRED_PLACES), true);
  });

  it("is required where leaving it out breaks a group", () => {
    assert.equal(isLastPlaceRequired(4, 2, PAIRED_PLACES), true);
    assert.equal(isLastPlaceRequired(5, 3, PAIRED_PLACES), true);
    assert.equal(isLastPlaceRequired(7, 3, PAIRED_PLACES), true);
  });

  it("is optional beyond the required places when nothing groups them", () => {
    assert.equal(isLastPlaceRequired(3, 2), false);
    assert.equal(isLastPlaceRequired(4, 2), false);
    assert.equal(isLastPlaceRequired(1, 0), false);
  });

  it("is optional where leaving it out still leaves whole groups", () => {
    assert.equal(isLastPlaceRequired(3, 2, PAIRED_PLACES), false);
    assert.equal(isLastPlaceRequired(4, 3, PAIRED_PLACES), false);
    assert.equal(isLastPlaceRequired(6, 3, PAIRED_PLACES), false);
  });

  it("treats no places at all as nothing to drop", () => {
    assert.equal(isLastPlaceRequired(0, 0), true);
    assert.equal(isLastPlaceRequired(0, 2), true);
  });
});

const refuse = (): never => assert.fail("an empty argument is not read");

describe("numberWritten", () => {
  it("is 0 for an argument written empty, without reading it", () => {
    assert.equal(numberWritten("", refuse), EMPTY_ARGUMENT_NUMBER);
    assert.equal(numberWritten("   ", refuse), EMPTY_ARGUMENT_NUMBER);
  });

  it("reads any other argument, its error included", () => {
    assert.equal(
      numberWritten("5", () => 5),
      5,
    );
    assert.equal(
      numberWritten('""', () => DIV_ZERO_ERROR),
      DIV_ZERO_ERROR,
    );
    assert.equal(isWrittenEmpty('""'), false);
    assert.equal(isWrittenEmpty("0"), false);
  });
});

describe("an argument written empty in a required place", () => {
  it("answers as Excel does, not too few arguments", () => {
    assert.equal(formulaValue("=POWER(2,)"), 1);
    assert.equal(formulaValue("=MOD(5,)"), "#DIV/0!");
    assert.equal(formulaValue("=AVERAGE.WEIGHTED(1,)"), "#DIV/0!");
    assert.equal(formulaValue("=ATAN2(1,)"), 0);
    assert.equal(formulaValue("=COMBIN(3,)"), 1);
    assert.equal(formulaValue("=TIME(1,1,)"), formulaValue("=TIME(1,1,0)"));
    assert.equal(formulaValue('=SUBSTITUTE("abc","b",)'), "ac");
  });

  it("completes a criteria pair as the same criterion written empty first does", () => {
    const column = [1, 3, 3, 0];
    assert.equal(answerBeside(column, "=COUNTIFS(A1:A4,3,A1:A4,)"), answerBeside(column, "=COUNTIFS(A1:A4,,A1:A4,3)"));
    assert.equal(answerBeside(column, "=SUMIFS(A1:A4,A1:A4,3,A1:A4,)"), answerBeside(column, "=SUMIFS(A1:A4,A1:A4,,A1:A4,3)"));
    assert.equal(formulaValue("=AVERAGE.WEIGHTED(1,1,1,)"), 1);
  });

  it("is still left out in an optional place", () => {
    const column = [1, 3, 3, 0];
    assert.equal(answerBeside(column, "=COUNTIFS(A1:A4,3,)"), 2);
    assert.equal(formulaValue("=ROUND(2.5,)"), formulaValue("=ROUND(2.5,0)"));
  });
});

describe("a number place reading an argument written empty", () => {
  it("reads it as 0 wherever it stands", () => {
    assert.equal(formulaValue("=ATAN2(,1)"), formulaValue("=ATAN2(0,1)"));
    assert.equal(formulaValue("=NORMDIST(,1,1,TRUE)"), formulaValue("=NORMDIST(0,1,1,TRUE)"));
    assert.equal(formulaValue("=NPV(,1,1)"), 2);
  });

  it("still refuses empty text", () => {
    assert.equal(formulaValue('=ATAN2(1,"")'), "#VALUE!");
    assert.equal(formulaValue('=COMBIN("",1)'), "#VALUE!");
  });
});

describe("MAKEARRAY reading an empty count, as Excel recorded it", () => {
  it("reads it as 1, where a blank cell is #VALUE!", () => {
    assert.deepEqual(formulaValue("=INDEX(MAKEARRAY(2,,LAMBDA(r,c,r)),2,1)"), 2);
    assert.deepEqual(formulaValue("=COLUMNS(MAKEARRAY(2,,LAMBDA(r,c,r)))"), 1);
    assert.deepEqual(formulaValue("=INDEX(MAKEARRAY(,2,LAMBDA(r,c,c)),1,2)"), 2);
    assert.deepEqual(formulaValue("=ROWS(MAKEARRAY(,2,LAMBDA(r,c,c)))"), 1);
    assert.equal(answerBeside([0], "=MAKEARRAY(A2,,LAMBDA(r,c,r))"), "#VALUE!");
  });
});

const baseSeed = Number(process.env["REQUIRED_EMPTY_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 400;
const EMPTY_CHANCE = 0.4;
const FILLERS = ["1", "2", "0.5", '"a"', "TRUE", "{1,2}"];
const UNSTABLE = new Set(["NOW", "TODAY", "RAND", "RANDBETWEEN", "RANDARRAY"]);
const EXTRA_PLACES = 3;
// Functions whose places all read numbers, each written in full.
const NUMBER_CALLS: readonly (readonly [string, readonly string[]])[] = [
  ["ATAN2", ["1", "2"]],
  ["COMBIN", ["5", "2"]],
  ["PERMUT", ["5", "2"]],
  ["POWER", ["2", "3"]],
  ["MOD", ["7", "3"]],
  ["TIME", ["1", "2", "3"]],
  ["STANDARDIZE", ["1", "2", "3"]],
  ["CHIDIST", ["1", "2"]],
  ["NORMDIST", ["1", "2", "3", "1"]],
  ["ISPMT", ["0.1", "1", "3", "100"]],
];

describe(`an argument written empty, generated (seed ${baseSeed})`, () => {
  it("reads as 0 in a function whose places all read numbers", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const [name, full] = pick(random, NUMBER_CALLS);
      const args = full.map((arg) => (random() < EMPTY_CHANCE ? "" : arg));
      const formula = `=${name}(${args.join(",")})`;
      const zeros = `=${name}(${args.map((arg) => arg || "0").join(",")})`;
      assert.deepEqual(formulaValue(formula), formulaValue(zeros), `seed ${baseSeed}: ${formula}`);
    });
  });

  it("never fails a call's argument count that the call with 0 written in each empty place passes", () => {
    const random = seededRandom(baseSeed);
    const definitions = functionRegistry.getAllFunctions().filter((definition) => definition.internal !== true && !UNSTABLE.has(definition.name));
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const definition = pick(random, definitions);
      const least = Math.max(definition.minArgs ?? 0, 1);
      const count = least + Math.floor(random() * Math.min(EXTRA_PLACES, (definition.maxArgs ?? least) - least + 1));
      const full = Array.from({ length: count }, () => pick(random, FILLERS));
      const written = full.map((arg) => (random() < EMPTY_CHANCE ? "" : arg));
      // `F()` is a call with no arguments, not one with an argument written empty.
      if (written.join(",") === "") return;
      if (formulaValue(`=${definition.name}(${written.map((arg) => arg || "0").join(",")})`) === "#ERROR!") return;
      const formula = `=${definition.name}(${written.join(",")})`;
      assert.notEqual(formulaValue(formula), "#ERROR!", `seed ${baseSeed}: ${formula}`);
    });
  });
});
