// A reference in brackets is the reference (#502): `AVERAGE((A3))` reads A3 as `AVERAGE(A3)` does.
// The generated check: a call with its reference in brackets answers what it answers without them.
// Rerun with BRACKETED_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withoutReferenceBrackets } from "../../src/engine/bracketedReference.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

describe("withoutReferenceBrackets", () => {
  it("takes the brackets off a reference, however deep", () => {
    assert.equal(withoutReferenceBrackets("(A3)"), "A3");
    assert.equal(withoutReferenceBrackets(" ((A1:B3)) "), "A1:B3");
    assert.equal(withoutReferenceBrackets("($A$1)"), "$A$1");
    assert.equal(withoutReferenceBrackets("(Data!A1:A2)"), "Data!A1:A2");
    assert.equal(withoutReferenceBrackets("('My Sheet'!B2)"), "'My Sheet'!B2");
  });

  it("leaves anything else as written", () => {
    ["A3", "(A1,B1)", "(A1)+1", "(A1)*(B1)", "(1)", '("A1")', "(SUM(A1))", "()", "((A1)", "(A1))", "", "(A1:A3 A2:B3)"].forEach((arg) =>
      assert.equal(withoutReferenceBrackets(arg), arg, arg),
    );
  });
});

// A1 1, A2 text, A3 empty.
const SHEET: (string | number)[][] = [[1], ["x"], [""]];

describe("a function given a reference in brackets", () => {
  it("reads it as the reference written without them", () => {
    const cases: [string, unknown][] = [
      ["=AVERAGE((A3))", "#DIV/0!"],
      ["=AVERAGE(((A3)))", "#DIV/0!"],
      ["=COUNT((A3),1)", 1],
      ["=PRODUCT((A3),2)", 2],
      ["=COUNTA((A3))", 0],
      ["=COUNTBLANK((A3))", 1],
      ["=SUM((A2))", 0],
      ["=STDEV((A1:A3))", "#DIV/0!"],
      ["=ROW((A3))", 3],
      ["=ISREF((A3))", true],
    ];
    cases.forEach(([formula, expected]) => assert.equal(valueBelow(SHEET, formula), expected, formula));
  });

  it("chosen by a choosing call", () => {
    assert.equal(valueBelow(SHEET, "=SUM(IF(TRUE,(A2)))"), 0);
    assert.equal(valueBelow(SHEET, "=AVERAGE(CHOOSE(1,(A3)))"), "#DIV/0!");
    assert.equal(valueBelow(SHEET, "=COUNTA(IF(TRUE,(A3)))"), 0);
  });

  it("leaves a union in brackets a union, and a bracket holding more a value", () => {
    assert.equal(valueBelow(SHEET, "=COUNT((A1,A2))"), 1);
    assert.equal(valueBelow(SHEET, "=SUM((A1)+1)"), 2);
    assert.equal(valueBelow(SHEET, "=(A1)+1"), 2);
  });
});

const baseSeed = Number(process.env["BRACKETED_SEED"] ?? Date.now() % 1_000_000);
const VALUES: (string | number)[] = [1, -2, 0, 3.5, "x", "7", "", "=1/0", "=NA()", '=""', "TRUE"];
const CALLS = ["SUM", "AVERAGE", "COUNT", "COUNTA", "COUNTBLANK", "PRODUCT", "MAX", "MIN", "STDEV", "MEDIAN", "AVERAGEA", "ROWS", "ISBLANK", "LEN", "N"];
const REFERENCES = ["A1", "A2", "A3", "A1:A3", "A2:B3", "B1"];

describe(`a reference in brackets answers as without them (seed ${baseSeed})`, () => {
  it("over generated calls and sheets", () => {
    const random = seededRandom(baseSeed);
    const pick = <T>(items: readonly T[], fallback: T): T => items[Math.floor(random() * items.length)] ?? fallback;
    Array.from({ length: 300 }).forEach(() => {
      const rows = Array.from({ length: 3 }, () => [pick(VALUES, 0), pick(VALUES, 0)]);
      const [name, reference] = [pick(CALLS, "SUM"), pick(REFERENCES, "A1")];
      const brackets = random() < 0.5 ? ["(", ")"] : ["((", "))"];
      const bracketed = `=${name}(${brackets[0]}${reference}${brackets[1]})`;
      const plain = `=${name}(${reference})`;
      assert.deepEqual(valueBelow(rows, bracketed), valueBelow(rows, plain), `seed ${baseSeed}: ${bracketed} over ${JSON.stringify(rows)}`);
    });
  });
});
