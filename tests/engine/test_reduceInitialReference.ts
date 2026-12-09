// REDUCE's and SCAN's initial value written as a reference reaches the accumulator as that reference on the
// first step, as a LAMBDA's parameter does (`REDUCE(A1, A2:A2, LAMBDA(a, v, ISREF(a)))` is TRUE in Excel, #1028).
// Rerun with REDUCE_INITIAL_REFERENCE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { initialReference } from "../../src/engine/functions/accumulatorStart.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("initialReference", () => {
  it("is the reference an initial value is written as", () => {
    assert.equal(initialReference("A1"), "A1");
    assert.equal(initialReference(" $B$2 "), "$B$2");
    assert.equal(initialReference("A1:B3"), "A1:B3");
    assert.equal(initialReference("Data!A1"), "Data!A1");
  });

  it("is null for an initial value written as anything else, or left out", () => {
    [undefined, "", "1", '"A1"', "A1+0", "SUM(A1)", "TRUE", "1/0", "1+Data!A1"].forEach((written) =>
      assert.equal(initialReference(written), null, String(written)),
    );
  });
});

const CELLS: (string | number)[][] = [[10, "word"], [20, '=""'], [30]];
const answer = (formula: string) => valueBelow(CELLS, formula);

describe("REDUCE's initial reference, as recorded on Mac en-US, Mac ja-JP and Win ja-JP", () => {
  it("is a reference to the LAMBDA", () => {
    assert.equal(answer("=REDUCE(A1, A2:A2, LAMBDA(a, v, ISREF(a)))"), true);
  });

  it("still adds as its value, a blank cell as 0", () => {
    assert.equal(answer("=REDUCE(Z9,{1,2,3},LAMBDA(a, v, a+v))"), 6);
    assert.equal(answer("=REDUCE(A1,{1,2,3},LAMBDA(a, v, a+v))"), 16);
  });
});

describe("the initial reference, unrecorded", () => {
  it("reads as a reference to ROW, CELL and ISBLANK, in SCAN too", () => {
    assert.equal(answer("=REDUCE(A2, {1}, LAMBDA(a, v, ROW(a)))"), 2);
    assert.equal(answer('=REDUCE(B1, {1}, LAMBDA(a, v, CELL("address", a)))'), "$B$1");
    assert.equal(answer("=INDEX(SCAN(A1, {1,2}, LAMBDA(a, v, ISREF(a))),1,1)"), true);
    assert.equal(answer("=REDUCE(Z9, {1}, LAMBDA(a, v, ISBLANK(a)))"), true);
  });

  it("joins a blank cell as empty text, as LAMBDA(r, r&v)(Z9) does", () => {
    assert.equal(answer('=REDUCE(Z9, {"x"}, LAMBDA(a, v, a&v))'), "x");
  });

  it("is the reference on the first step only; then the accumulator is the LAMBDA's answer", () => {
    assert.equal(answer("=REDUCE(A1, {1,2}, LAMBDA(a, v, ISREF(a)))"), false);
    assert.equal(answer("=INDEX(SCAN(A1, {1,2}, LAMBDA(a, v, ISREF(a))),1,2)"), false);
  });

  it("leaves an initial value written as anything else a value", () => {
    assert.equal(answer("=REDUCE(A1+0, {1}, LAMBDA(a, v, ISREF(a)))"), false);
    assert.equal(answer("=REDUCE(1, {1}, LAMBDA(a, v, ISREF(a)))"), false);
  });
});

const baseSeed = Number(process.env["REDUCE_INITIAL_REFERENCE_SEED"] ?? Date.now() % 1_000_000);
const REFERENCES = ["A1", "$A$1", "A2", "A3", "Z9", "B1", "B2", "A1:A2", "B1:B2", "(A1)"];
const BODIES = ["ISREF(a)", "ROW(a)", "a&v", "a+v", "ROWS(a)", 'IF(ISBLANK(a),"b",a)', 'CELL("address",a)', "N(a)", "ISTEXT(a)", "TYPE(a)", "COLUMNS(a)"];
const SOURCES: readonly (readonly [string, readonly string[]])[] = [
  ["{1,2}", ["1", "2"]],
  ["A2:A3", ["A2", "A3"]],
  ["{7}", ["7"]],
];

describe(`REDUCE with a generated initial reference (seed ${baseSeed})`, () => {
  it("answers what the LAMBDA applied by hand, step by step, answers", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 120 }).forEach(() => {
      const [reference, body, [source, elements]] = [pick(random, REFERENCES), pick(random, BODIES), pick(random, SOURCES)];
      const lambda = `LAMBDA(a,v,${body})`;
      const byHand = elements.reduce((accumulator, element) => `${lambda}(${accumulator},${element})`, reference);
      assert.deepEqual(answer(`=REDUCE(${reference},${source},${lambda})`), answer(`=${byHand}`), `seed ${baseSeed}: REDUCE(${reference},${source},${lambda})`);
    });
  });
});
