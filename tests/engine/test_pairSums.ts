// SUMX2MY2, SUMX2PY2 and SUMXMY2 (#344), against Microsoft's examples.
// The generated checks: each equals SUMPRODUCT of its term over generated numeric columns, and a row
// with text or a blank on either side drops out. Rerun with PAIRSUMS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const X = "{2,3,9,1,8,7,5}";
const Y = "{6,5,11,7,5,4,4}";

describe("the pair sums", () => {
  it("answer Microsoft's examples", () => {
    assert.equal(formulaValue(`=SUMX2MY2(${X},${Y})`), -55);
    assert.equal(formulaValue(`=SUMX2PY2(${X},${Y})`), 521);
    assert.equal(formulaValue(`=SUMXMY2(${X},${Y})`), 79);
  });

  it("read ranges, tables, expressions and one value", () => {
    const rows = [
      [1, 2],
      [2, 3],
    ];
    assert.equal(valueBelow(rows, "=SUMXMY2(A1:A2,B1:B2)"), 2);
    assert.equal(valueBelow(rows, "=SUMXMY2(A1:A2*2,B1:B2)"), 1);
    assert.equal(valueBelow(rows, "=SUMXMY2(A1:B1,A2:B2)"), 2);
    assert.equal(formulaValue("=SUMX2PY2(SEQUENCE(3),SEQUENCE(3))"), 28);
    assert.equal(formulaValue("=SUMXMY2(3,1)"), 4);
  });

  it("skip a pair with text, a logical or a blank on either side", () => {
    const rows = [
      [2, 6],
      ["a", 5],
      [3, 5],
      ["", 2],
      [true, 1],
    ];
    assert.equal(valueBelow(rows, "=SUMXMY2(A1:A5,B1:B5)"), 20);
    assert.equal(valueBelow(rows, "=SUMX2MY2(B1:B5,A1:A5)"), 48);
  });

  it("are #N/A for arrays of different sizes, the first error otherwise, #NUM! past the largest double", () => {
    assert.equal(formulaValue("=SUMXMY2({1,2},{1,2,3})"), "#N/A");
    assert.equal(formulaValue("=SUMXMY2(1/0,1)"), "#DIV/0!");
    assert.equal(
      valueBelow(
        [
          [1, "=1/0"],
          [2, "=NA()"],
        ],
        "=SUMX2PY2(A1:A2,B1:B2)",
      ),
      "#DIV/0!",
    );
    assert.equal(formulaValue("=SUMXMY2(1E200,-1E200)"), "#NUM!");
  });
});

const baseSeed = Number(process.env["PAIRSUMS_SEED"] ?? Date.now() % 1_000_000);
const TERMS = [
  ["SUMX2MY2", "A1:A#^2-B1:B#^2"],
  ["SUMX2PY2", "A1:A#^2+B1:B#^2"],
  ["SUMXMY2", "(A1:A#-B1:B#)^2"],
];

describe(`each is the SUMPRODUCT of its term (seed ${baseSeed})`, () => {
  it("for generated columns", () => {
    const random = seededRandom(baseSeed);
    const value = (): number => Math.round((random() - 0.5) * 200) / 4;
    Array.from({ length: 100 }).forEach(() => {
      const rows = Array.from({ length: 1 + Math.floor(random() * 6) }, () => [value(), value()]);
      const [name, term] = TERMS[Math.floor(random() * TERMS.length)] ?? ["SUMXMY2", "(A1:A#-B1:B#)^2"];
      const last = String(rows.length);
      const answer = valueBelow(rows, `=${name}(A1:A${last},B1:B${last})`);
      assert.equal(answer, valueBelow(rows, `=SUMPRODUCT(${term.replaceAll("#", last)})`), `seed ${baseSeed}: ${name} ${JSON.stringify(rows)}`);
    });
  });
});
