// Whether NAME(...) across a whole formula is one call, and the formulas that overflowed the stack
// when a `)` inside a string literal was read as closing the call. Rerun with CALLEXTENT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { closesBeforeEnd } from "../../src/engine/callExtent.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

describe("closesBeforeEnd", () => {
  it("is true when a bracket closes before the end", () => {
    assert.equal(closesBeforeEnd("A1)+SUM(B1"), true);
    assert.equal(closesBeforeEnd(")"), true);
    assert.equal(closesBeforeEnd('"a")&("b"'), true);
  });

  it("is false for balanced, nested or still-open brackets", () => {
    assert.equal(closesBeforeEnd(""), false);
    assert.equal(closesBeforeEnd("A1,(B1+1)*2"), false);
    assert.equal(closesBeforeEnd("SUM(MAX(1,2),3"), false);
  });

  it("reads no bracket inside a string literal or a quoted sheet name", () => {
    assert.equal(closesBeforeEnd('"a)"'), false);
    assert.equal(closesBeforeEnd('"#,##0.00_);(#,##0.00)"'), false);
    assert.equal(closesBeforeEnd('"\\")"'), false);
    assert.equal(closesBeforeEnd("'Q1)'!A1"), false);
    assert.equal(closesBeforeEnd('"a'), false);
  });
});

describe("a ) inside a string argument", () => {
  it("is part of the text", () => {
    assert.equal(formulaValue('=LEN("a)")'), 2);
    assert.equal(formulaValue('=LEN(")")'), 1);
    assert.equal(formulaValue('=CONCAT("a)","b")'), "a)b");
    assert.equal(formulaValue('=IF(TRUE,"a)","b")'), "a)");
    assert.equal(formulaValue('=1+LEN("a)")'), 3);
  });

  it("leaves two calls joined by an operator as an expression", () => {
    assert.equal(formulaValue('=LEN("a)")+LEN("(b")'), 4);
    assert.equal(formulaValue('=CONCAT("x",")")&CONCAT("(","y")'), "x)(y");
  });

  it("lets an accounting format through to TEXT", () => {
    assert.equal(formulaValue('=TEXT(-1234.5,"#,##0.00_);(#,##0.00)")'), "(1,234.50)");
  });
});

const baseSeed = Number(process.env["CALLEXTENT_SEED"] ?? Date.now() % 1_000_000);
const PIECES = ["(", ")", "A1", ",", "+", "1"];
const LITERAL_PIECES = ["(", ")", ",", "x", "\\\\", '\\"'];

describe(`literals never change the answer (seed ${baseSeed})`, () => {
  it("adding a literal of brackets anywhere between pieces leaves it as it was", () => {
    const random = seededRandom(baseSeed);
    const pick = (from: string[]): string => from[Math.floor(random() * from.length)] ?? "";
    Array.from({ length: 2000 }).forEach(() => {
      const pieces = Array.from({ length: Math.floor(random() * 10) }, () => pick(PIECES));
      const literal = `"${Array.from({ length: Math.floor(random() * 5) }, () => pick(LITERAL_PIECES)).join("")}"`;
      const at = Math.floor(random() * (pieces.length + 1));
      const withLiteral = [...pieces.slice(0, at), literal, ...pieces.slice(at)].join("");
      assert.equal(closesBeforeEnd(withLiteral), closesBeforeEnd(pieces.join("")), `seed ${baseSeed}: ${withLiteral}`);
    });
  });
});
