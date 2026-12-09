// AND / OR / XOR given a LET that answers one value of its own (#233): text written directly is
// #VALUE!, as in Excel, where the LET's answer used to be read as a one-cell table and its text skipped.
// The generated check: a LET over a reference or a table still skips text, and one over a value never
// does. Rerun with LETVALUE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { letAnswersOneValue } from "../../src/engine/letCalculation.ts";
import { answersTable } from "../../src/engine/registry.ts";
import "../../src/engine/index.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const ROWS = [["t"], [1]];

describe("letAnswersOneValue", () => {
  it("is true for a calculation that is a value, its names written out", () => {
    assert.equal(letAnswersOneValue('LET(x,"a",x)', answersTable), true);
    assert.equal(letAnswersOneValue('LET(x,"a",y,x,y)', answersTable), true);
    assert.equal(letAnswersOneValue('let(x, "a", x&"")', answersTable), true);
    assert.equal(letAnswersOneValue("LET(x,1,x+1)", answersTable), true);
    assert.equal(letAnswersOneValue("LET(x,A1,LEN(x)+1)", answersTable), true);
    assert.equal(letAnswersOneValue('LET(x,"a",LET(x,"hello",x))', answersTable), true);
    assert.equal(letAnswersOneValue('LET(x,"hello",LET(y,x,y))', answersTable), true);
  });

  it("is false for a reference, a table, or no LET at all", () => {
    assert.equal(letAnswersOneValue("LET(x,A1,x)", answersTable), false);
    assert.equal(letAnswersOneValue("LET(x,A1:A2,x*2)", answersTable), false);
    assert.equal(letAnswersOneValue('LET(x,{"a"},x)', answersTable), false);
    assert.equal(letAnswersOneValue("LET(x,1,SEQUENCE(x))", answersTable), false);
    assert.equal(letAnswersOneValue("LET(x,1)", answersTable), false);
    assert.equal(letAnswersOneValue("LET(x,1,LET(y,A1,y))", answersTable), false);
    assert.equal(letAnswersOneValue("LET(x,A1,((x)))", answersTable), false);
    assert.equal(letAnswersOneValue("LET(x,A1,CHOOSE(1,x))", answersTable), false);
    assert.equal(letAnswersOneValue("LET(x,A1,IF(TRUE,x))", answersTable), false);
    assert.equal(letAnswersOneValue("LET(x,1,x)+LET(y,2,y)", answersTable), false);
    assert.equal(letAnswersOneValue("INDEX(A1:A2,1)", answersTable), false);
  });
});

describe("AND / OR / XOR", () => {
  it("are #VALUE! for text a LET answers directly", () => {
    assert.equal(valueBelow(ROWS, '=AND(LET(x,"hello",x),TRUE)'), "#VALUE!");
    assert.equal(valueBelow(ROWS, '=OR(LET(x,"hello",x),FALSE)'), "#VALUE!");
    assert.equal(valueBelow(ROWS, '=XOR(LET(x,"hello",x),TRUE)'), "#VALUE!");
    assert.equal(valueBelow(ROWS, '=AND(LET(x,"a",LET(x,"hello",x)),TRUE)'), "#VALUE!");
    assert.equal(valueBelow(ROWS, '=AND((LET(x,"hello",x)),TRUE)'), "#VALUE!");
  });

  it("skip the text of a reference or a table, from a LET or not", () => {
    assert.equal(valueBelow(ROWS, "=AND(LET(x,A1,x),TRUE)"), true);
    assert.equal(valueBelow(ROWS, "=AND(LET(x,A1,CHOOSE(1,x)),TRUE)"), true);
    assert.equal(valueBelow(ROWS, '=AND(LET(x,{"a"},x),TRUE)'), true);
    assert.equal(valueBelow(ROWS, "=AND(INDEX(A1:A2,1),TRUE)"), true);
    assert.equal(valueBelow(ROWS, '=AND({"hello"},TRUE)'), true);
  });

  it("read a number or a logical value a LET answers", () => {
    assert.equal(valueBelow(ROWS, "=AND(LET(x,0,x),TRUE)"), false);
    assert.equal(valueBelow(ROWS, "=OR(LET(x,1,x),FALSE)"), true);
  });
});

const baseSeed = Number(process.env["LETVALUE_SEED"] ?? Date.now() % 1_000_000);
const VALUES = ['"txt"', "1", "0", "TRUE", "FALSE"];
const TABLES = ["A1", "A1:A2", '{"txt"}', "{1,0}", "A2"];

describe(`generated LETs (seed ${baseSeed})`, () => {
  it("answer AND as the bound thing written in place would", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 300 }).forEach(() => {
      const pool = random() < 0.5 ? VALUES : TABLES;
      const bound = pool[Math.floor(random() * pool.length)] ?? "1";
      const viaLet = valueBelow(ROWS, `=AND(LET(x,${bound},x),TRUE)`);
      const direct = valueBelow(ROWS, `=AND(${bound},TRUE)`);
      assert.equal(viaLet, direct, `seed ${baseSeed}: ${bound}`);
    });
  });
});
