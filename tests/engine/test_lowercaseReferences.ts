// A cell reference written in lower case (`=a1`, `=sum(a1:b2)`, `=Data!b3`) is read as Excel reads it, as A1.
// It used to be read as an unknown name. The generated check: a formula with its references written in lower
// case answers what the same formula with them in upper case answers. Rerun with LOWERCASE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withUppercaseReferences } from "../../src/engine/referenceCase.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import type { CellValue } from "../../src/engine/types.ts";

describe("withUppercaseReferences", () => {
  it("upper-cases cells, ranges, columns and absolute references", () => {
    assert.equal(withUppercaseReferences("a1+b2"), "A1+B2");
    assert.equal(withUppercaseReferences("sum(a1:b2)"), "sum(A1:B2)");
    assert.equal(withUppercaseReferences("$c$3+d$4+$e5"), "$C$3+D$4+$E5");
    assert.equal(withUppercaseReferences("sum(a:a)+count(b:$c)"), "sum(A:A)+count(B:$C)");
    assert.equal(withUppercaseReferences("Data!b3+'My Data'!c2"), "Data!B3+'My Data'!C2");
    assert.equal(withUppercaseReferences("e3+x1"), "E3+X1");
  });

  it("leaves literals, sheet names, function names, numbers and other names as written", () => {
    ['"a1"&"b:c"', "'a1 data'!A1", "sheet1!A1", "log10(4)", "atan2(1,1)", "t.dist.2t(1,3)", "1e3", "1:3", "LET(x,1,x)", "true", "abcd1", "foo", "a"].forEach(
      (text) => assert.equal(withUppercaseReferences(text), text, text),
    );
    assert.equal(withUppercaseReferences('"say ""a1"""&a1'), '"say ""a1"""&A1');
    assert.equal(withUppercaseReferences(""), "");
    assert.equal(withUppercaseReferences("log10 (a1)"), "log10 (A1)");
  });
});

const ROWS = [
  [3, 7],
  [4, 8],
];

describe("a lower-case reference in a formula", () => {
  it("reads the cell, the range and the column it names", () => {
    assert.equal(valueBelow(ROWS, "=a1"), 3);
    assert.equal(valueBelow(ROWS, "=sum(a1:b2)"), 22);
    assert.equal(valueBelow(ROWS, "=$b$2*2"), 16);
    assert.equal(valueBelow(ROWS, "=COUNT(b:b)"), 2);
    assert.equal(valueBelow(ROWS, "=log10(b2+a2-2)"), 1);
    assert.equal(valueBelow(ROWS, '="a1"&b1'), "a17");
  });

  it("reads another sheet's cell", () => {
    const [first] = new SpreadsheetEngine().calculateWorkbook([
      { name: "S", data: [[{ v: "=Data!b1+'My Data'!a1" }]] },
      { name: "Data", data: [[{ v: 1 }, { v: 2 }]] },
      { name: "My Data", data: [[{ v: 10 }]] },
    ]);
    assert.equal(first?.data[0]?.[0], 12);
  });
});

const baseSeed = Number(process.env["LOWERCASE_SEED"] ?? Date.now() % 1_000_000);
const REFERENCES = ["A1", "B2", "$A$1", "A1:B2", "A:A", "B$1", "Data!A1", "'My Data'!A1"];
const KEEP = ['"a1"', "2", "TRUE", "LOG10(100)", "1e3"];
const SHAPES = ["#", "#+#", "SUM(#,#)", "#&#", "IF(#>1,#,0)", "LET(v,#,v*2)", "COUNT(#)", "INDEX(#,1)", "CONCAT(#,#)"];
const lowerReference = (reference: string): string => reference.replace(/![A-Z$0-9:]+$|^[A-Z$0-9:]+$/, (part) => part.toLowerCase());

const answerOf = (formula: string): CellValue => {
  const [first] = new SpreadsheetEngine().calculateWorkbook([
    {
      name: "S",
      data: [
        [{ v: 3 }, { v: 7 }, { v: formula }],
        [{ v: 4 }, { v: 8 }],
      ],
    },
    { name: "Data", data: [[{ v: 5 }]] },
    { name: "My Data", data: [[{ v: 6 }]] },
  ]);
  return first?.data[0]?.[2] ?? "";
};

interface Operand {
  upper: string;
  lower: string;
}

describe(`a formula answers the same with its references in either case (seed ${baseSeed})`, () => {
  it("over generated formulas", () => {
    const random = seededRandom(baseSeed);
    const pick = (list: string[]): string => list[Math.floor(random() * list.length)] ?? "";
    const operand = (): Operand => {
      if (random() < 0.3) {
        const kept = pick(KEEP);
        return { upper: kept, lower: kept };
      }
      const reference = pick(REFERENCES);
      return { upper: reference, lower: lowerReference(reference) };
    };
    Array.from({ length: 200 }).forEach(() => {
      const shape = pick(SHAPES);
      const operands = [operand(), operand()];
      const fill = (side: keyof Operand): string => {
        const next = { index: 0 };
        return `=${shape.replace(/#/g, () => operands[next.index++]?.[side] ?? "1")}`;
      };
      const [upper, lower] = [fill("upper"), fill("lower")];
      assert.equal(answerOf(lower), answerOf(upper), `seed ${baseSeed}: ${lower} vs ${upper}`);
    });
  });
});
