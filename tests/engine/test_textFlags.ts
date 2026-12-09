// Text given where a function reads a flag or a count (#309): #VALUE!, as Excel answers, where it was
// read as a value. A flag reads as IF reads a condition (logicalOf). The generated check: a flag of a
// number, a logical value or TRUE/FALSE text answers as the logical value it stands for; any other
// text, a number's text included, is #VALUE!. Rerun with TEXTFLAGS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { flagOf } from "../../src/engine/logicalValues.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import { NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";

describe("flagOf", () => {
  it("reads nothing, numbers, logical values and TRUE/FALSE text", () => {
    assert.equal(flagOf(null), false);
    assert.equal(flagOf(0), false);
    assert.equal(flagOf(-2.5), true);
    assert.equal(flagOf(true), true);
    assert.equal(flagOf("TRUE"), true);
    assert.equal(flagOf("false"), false);
  });

  // The rule IF and NOT read with (logicalOf): empty text is FALSE, as a blank cell reads, and a number
  // written as text is no logical value, as Excel answers IF("0",1,2).
  it("reads empty text as IF does, and refuses number text as IF does", () => {
    assert.equal(flagOf(""), false);
    assert.equal(flagOf("1"), VALUE_ERROR);
    assert.equal(flagOf(" 0 "), VALUE_ERROR);
  });

  it("is #VALUE! for other text, and an error for an error", () => {
    assert.equal(flagOf("zz"), VALUE_ERROR);
    assert.equal(flagOf("yes"), VALUE_ERROR);
    assert.equal(flagOf(NA_ERROR), NA_ERROR);
  });
});

describe("functions reading a flag", () => {
  it("answer #VALUE! for text that is no logical value", () => {
    [
      '=NORM.DIST(1,2,1,"zz")',
      '=TEXTJOIN(",","zz","a","")',
      '=UNIQUE({1,1},"zz")',
      '=TOCOL({1,2},0,"zz")',
      '=SORT({3,1},1,1,"zz")',
      '=DAYS360(1,100,"zz")',
      '=FIXED(1234,0,"zz")',
      '=LINEST({1,2,3},{1,2,3},"zz")',
      '=TREND({1,2,3},{1,2,3},4,"zz")',
    ].forEach((formula) => assert.equal(formulaValue(formula), "#VALUE!", formula));
  });

  it("read TRUE/FALSE text, a number and a blank cell as before", () => {
    assert.equal(formulaValue('=NORM.DIST(1,2,1,"TRUE")'), formulaValue("=NORM.DIST(1,2,1,TRUE)"));
    assert.equal(formulaValue("=NORM.DIST(1,2,1,1)"), formulaValue("=NORM.DIST(1,2,1,TRUE)"));
    assert.equal(valueBelow([[""]], "=NORM.DIST(1,2,1,A1)"), formulaValue("=NORM.DIST(1,2,1,FALSE)"));
    assert.equal(formulaValue('=TEXTJOIN(",",TRUE,"a","","b")'), "a,b");
  });
});

describe("REPLACE", () => {
  it("is #VALUE! for a start or a count that is no number", () => {
    assert.equal(formulaValue('=REPLACE("abc","zz",1,"x")'), "#VALUE!");
    assert.equal(formulaValue('=REPLACE("abc",2,"zz","x")'), "#VALUE!");
    assert.equal(formulaValue('=REPLACE("abc","2",1,"x")'), "axc");
    assert.equal(formulaValue('=REPLACE("abc",2,1,"x")'), "axc");
  });
});

const baseSeed = Number(process.env["TEXTFLAGS_SEED"] ?? Date.now() % 1_000_000);
const STANDS_FOR: [string, boolean | "error"][] = [
  ["TRUE", true],
  ["FALSE", false],
  ["1", true],
  ["0", false],
  ["-3", true],
  ['"TRUE"', true],
  ['"false"', false],
  ['"zz"', "error"],
  ['"0"', "error"],
  ['"yes"', "error"],
];
const CALLS = ["NORM.DIST(1,2,1,#)", "POISSON.DIST(2,3,#)", 'TEXTJOIN(",",#,"a","","b")', "FIXED(1234.5,1,#)"];

describe(`flags (seed ${baseSeed})`, () => {
  it("answer as the logical value they stand for, or #VALUE!", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 200 }).forEach(() => {
      const [written, standsFor] = STANDS_FOR[Math.floor(random() * STANDS_FOR.length)] ?? ["TRUE", true];
      const call = CALLS[Math.floor(random() * CALLS.length)] ?? CALLS[0] ?? "";
      const expected = standsFor === "error" ? "#VALUE!" : formulaValue(`=${call.replace("#", String(standsFor).toUpperCase())}`);
      assert.equal(formulaValue(`=${call.replace("#", written)}`), expected, `seed ${baseSeed}: ${call} with ${written}`);
    });
  });
});
