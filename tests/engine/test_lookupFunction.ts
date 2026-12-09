// LOOKUP (#305): the vector and array forms, and the LOOKUP(2,1/(condition),results) idiom.
// The generated check: over a sorted column, LOOKUP answers from the last row whose value is not
// past the target. Rerun with LOOKUP_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { arrayFormVectors, lookupAnswer } from "../../src/engine/functions/lookup-vector-math.ts";
import { spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { argumentArrayOperands } from "../../src/engine/arrayExpression.ts";
import { CALL_NAMES } from "../../src/engine/registry.ts";
import { seededRandom } from "./seededRandom.ts";

const ROWS = [
  [1, "x", 10],
  [2, "y", 20],
  [3, "x", 30],
  [4, "z", 40],
];

describe("lookupAnswer", () => {
  it("answers at the largest value not past the target, passing over errors and other kinds", () => {
    const vectors = { searched: [1, "#N/A", 3, "t", 5], answers: ["a", "b", "c", "d", "e"] };
    assert.equal(lookupAnswer(4, vectors), "c");
    assert.equal(lookupAnswer(5, vectors), "e");
    assert.equal(lookupAnswer(0, vectors), lookupAnswer(-1, vectors));
    assert.equal(String(lookupAnswer(0, vectors)), "#N/A");
  });

  it("is #N/A when the answers end before the position", () => {
    assert.equal(String(lookupAnswer(3, { searched: [1, 2, 3], answers: ["a"] })), "#N/A");
  });
});

describe("argumentArrayOperands by position", () => {
  it("keeps only the operands in the arguments named, past commas in literals and brackets", () => {
    const call = 'LOOKUP(A1:A2,{1,2},IF(B1:B2,"a,b",C1:C2))';
    const texts = (positions?: number[]): string[] => argumentArrayOperands(call, CALL_NAMES, positions).map(({ start, end }) => call.slice(start, end));
    assert.deepEqual(texts([0]), ["A1:A2"]);
    assert.deepEqual(texts([1]), ["{1,2}"]);
    assert.deepEqual(texts([2]), ['IF(B1:B2,"a,b",C1:C2)']);
    assert.deepEqual(texts(), ["A1:A2", "{1,2}", 'IF(B1:B2,"a,b",C1:C2)']);
  });
});

describe("arrayFormVectors", () => {
  it("searches a wide table's first row and a tall or square one's first column", () => {
    assert.deepEqual(
      arrayFormVectors([
        [1, 2, 3],
        [10, 20, 30],
      ]),
      { searched: [1, 2, 3], answers: [10, 20, 30] },
    );
    assert.deepEqual(
      arrayFormVectors([
        [1, 10],
        [2, 20],
      ]),
      { searched: [1, 2], answers: [10, 20] },
    );
  });
});

describe("LOOKUP", () => {
  it("answers Microsoft's vector and array forms", () => {
    assert.equal(valueBelow(ROWS, "=LOOKUP(2.5,A1:A4,C1:C4)"), 20);
    assert.equal(valueBelow(ROWS, "=LOOKUP(9,A1:A4,C1:C4)"), 40);
    assert.equal(valueBelow(ROWS, "=LOOKUP(0,A1:A4,C1:C4)"), "#N/A");
    assert.equal(valueBelow(ROWS, "=LOOKUP(2,A1:C4)"), 20);
    assert.equal(valueBelow(ROWS, '=LOOKUP(2,{1,2,3},{"a","b","c"})'), "b");
  });

  it("finds the last row meeting a condition", () => {
    assert.equal(valueBelow(ROWS, '=LOOKUP(2,1/(B1:B4="x"),C1:C4)'), 30);
    assert.equal(valueBelow(ROWS, '=LOOKUP(2,1/(B1:B4="q"),C1:C4)'), "#N/A");
  });

  it("answers element by element over a lookup value that is an array, reading the others as ranges", () => {
    assert.deepEqual(spilledBeside('=LOOKUP(A1:A2,{1,2,3},{"a","b","c"})', ROWS), [["a"], ["b"]]);
    assert.deepEqual(spilledBeside('=LOOKUP({1,3},{1,2,3},{"a","b","c"})', ROWS), [["a", "c"]]);
    assert.equal(valueBelow(ROWS, "=SUM(LOOKUP({1,3},A1:A4,C1:C4))"), 40);
  });

  it("passes over a blank cell in the searched vector, and answers a blank answer cell as 0", () => {
    assert.equal(
      valueBelow(
        [
          ["", 10],
          [2, 20],
          [3, 30],
        ],
        "=LOOKUP(1,A1:A3,B1:B3)",
      ),
      "#N/A",
    );
    assert.equal(
      valueBelow(
        [
          ["", 10],
          [1, 20],
          [3, 30],
        ],
        "=LOOKUP(2,A1:A3,B1:B3)",
      ),
      20,
    );
    assert.equal(
      valueBelow(
        [
          [1, ""],
          [2, 20],
        ],
        "=LOOKUP(1,A1:A2,B1:B2)",
      ),
      0,
    );
  });

  it("answers the target's error", () => {
    assert.equal(valueBelow(ROWS, "=LOOKUP(1/0,A1:A4,C1:C4)"), "#DIV/0!");
  });
});

const baseSeed = Number(process.env["LOOKUP_SEED"] ?? Date.now() % 1_000_000);

describe(`sorted columns (seed ${baseSeed})`, () => {
  it("answer from the last row not past the target", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 200 }).forEach(() => {
      const keys = Array.from({ length: 1 + Math.floor(random() * 6) }, () => Math.floor(random() * 20)).toSorted((a, b) => a - b);
      const rows = keys.map((key, index) => [key, index]);
      const target = Math.floor(random() * 22) - 1;
      const expectedRow = keys.findLastIndex((key) => key <= target);
      const answer = valueBelow(rows, `=LOOKUP(${target},A1:A${rows.length},B1:B${rows.length})`);
      assert.equal(answer, expectedRow === -1 ? "#N/A" : expectedRow, `seed ${baseSeed}: ${target} in ${JSON.stringify(keys)}`);
    });
  });
});
