// A reference in brackets is the reference (#502): `AVERAGE((A3))` reads A3 as `AVERAGE(A3)` does, and a
// call in brackets is the call (GUIChatPluginSpreadsheet#1763). The generated checks: a call given its
// reference, or a call's answer, in brackets answers what it answers without them.
// Rerun with BRACKETED_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isWholeCall, withoutGroupingBrackets, withoutReferenceBrackets } from "../../src/engine/bracketedReference.ts";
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

describe("isWholeCall and withoutGroupingBrackets", () => {
  it("knows a call written whole", () => {
    ["SUM(A1)", 'IFERROR(B1:C1,"#")', "_xlfn.XLOOKUP(1,A1:A3,B1:B3)", 'IF(A1=")",1,2)', "F.DIST(1,2,3,TRUE)", "SUM( A1 )"].forEach((text) =>
      assert.equal(isWholeCall(text), true, text),
    );
    ["SUM(A1)+1", "SUM(A1)*SUM(A2)", "LAMBDA(x,x)(1)", "(SUM(A1))", "A1", "1", '"SUM(A1)"', "SUM(A1", "SUM", "", "-SUM(A1)", "1SUM(A1)"].forEach((text) =>
      assert.equal(isWholeCall(text), false, text),
    );
  });

  it("takes the brackets off a call or a reference, however deep", () => {
    assert.equal(withoutGroupingBrackets('(IFERROR(B1:C1,"#"))'), 'IFERROR(B1:C1,"#")');
    assert.equal(withoutGroupingBrackets(" ((IFNA(B1:C1,0))) "), "IFNA(B1:C1,0)");
    assert.equal(withoutGroupingBrackets("((A1:B3))"), "A1:B3");
  });

  it("leaves anything else as written", () => {
    ["SUM(A1)", "(SUM(A1))+1", "(SUM(A1)*SUM(A2))", "(A1,B1)", "(1)", '("SUM(A1)")', "(LAMBDA(x,x)(1))", "()", "((SUM(A1))", "", "(A1)+1"].forEach((arg) =>
      assert.equal(withoutGroupingBrackets(arg), arg, arg),
    );
  });
});

// B1 2, C1 3.
const ROW_OF_TWO: (string | number)[][] = [["", 2, 3]];

describe("a call's array answer in brackets", () => {
  it("answers as the call without them (GUIChatPluginSpreadsheet#1763)", () => {
    const cases: [string, unknown][] = [
      ['=SUM((IFERROR(B1:C1,"#")),1)', 6],
      ['=SUM(((IFERROR(B1:C1,"#"))),1)', 6],
      ["=SUM((IFNA(B1:C1,0)),1)", 6],
      ['=COUNT((IFERROR(B1:C1,"#")))', 2],
      ['=SUM(IF(TRUE,(IFERROR(B1:C1,"#"))),1)', 6],
      ["=SUM(CHOOSE(1,(IFNA(B1:C1,0))),1)", 6],
    ];
    cases.forEach(([formula, expected]) => assert.equal(valueBelow(ROW_OF_TWO, formula), expected, formula));
  });

  it("still reads a bracket holding more as its value", () => {
    assert.equal(valueBelow(ROW_OF_TWO, '=SUM((IFERROR(B1:C1,"#"))*2,1)'), 11);
    assert.equal(valueBelow(ROW_OF_TWO, "=SUM((SUM(B1:C1))+1)"), 6);
  });
});

const ARRAY_CALLS = ['IFERROR({ref},"#")', "IFNA({ref},0)", "IF(TRUE,{ref})", "ABS({ref})", "CHOOSE(1,{ref})", "LET(x,{ref},x)", "N({ref})", "INDEX({ref},1)"];

describe(`a call's answer in brackets answers as without them (seed ${baseSeed})`, () => {
  it("over generated calls and sheets", () => {
    const random = seededRandom(baseSeed + 1);
    const pick = <T>(items: readonly T[], fallback: T): T => items[Math.floor(random() * items.length)] ?? fallback;
    Array.from({ length: 300 }).forEach(() => {
      const rows = Array.from({ length: 3 }, () => [pick(VALUES, 0), pick(VALUES, 0)]);
      const inner = pick(ARRAY_CALLS, "ABS({ref})").replace("{ref}", pick(REFERENCES, "A1"));
      const [name, brackets] = [pick(CALLS, "SUM"), random() < 0.5 ? ["(", ")"] : ["((", "))"]];
      const bracketed = `=${name}(${brackets[0]}${inner}${brackets[1]})`;
      const plain = `=${name}(${inner})`;
      assert.deepEqual(valueBelow(rows, bracketed), valueBelow(rows, plain), `seed ${baseSeed + 1}: ${bracketed} over ${JSON.stringify(rows)}`);
    });
  });
});
