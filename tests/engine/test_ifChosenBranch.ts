// IF, IFERROR and IFNA with one value deciding (#324): the chosen argument is answered whole and the
// other never evaluated, where an array in the other made the answer spread over its shape (and a
// self-reference there was recorded as circular). The generated check: with a deciding array, the
// answer is element by element over every argument, as before. Rerun with IFBRANCH_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const ROWS = [
  [3, 10],
  [1, 20],
];

const atA1 = (formula: string): { value: unknown; errors: string[] } => {
  const result = new SpreadsheetEngine().calculate({ name: "S", data: [[{ v: formula }], [{ v: 3 }]] });
  return { value: result.data[0]?.[0], errors: (result.errors ?? []).map((error) => error.type) };
};

describe("one value deciding", () => {
  it("answers the chosen argument and never evaluates the other", () => {
    assert.deepEqual(atA1("=IF(FALSE,SORT(A1:A2),1)"), { value: 1, errors: [] });
    assert.deepEqual(atA1("=IF(TRUE,1,SORT(A1:A2))"), { value: 1, errors: [] });
    assert.deepEqual(atA1("=IFERROR(1,SORT(A1:A2))"), { value: 1, errors: [] });
  });

  it("answers a chosen table whole", () => {
    assert.deepEqual(spilledBeside("=IF(TRUE,SORT(A1:A2),1)", ROWS), [[1], [3]]);
    assert.deepEqual(spilledBeside("=IF(A1>2,B1:B2*10,0)", ROWS), [[100], [200]]);
    assert.deepEqual(spilledBeside("=IF(FALSE,A1:A2,1)", ROWS), [[1]]);
  });
});

describe("an array deciding", () => {
  it("answers element by element over every argument, paired up", () => {
    assert.deepEqual(spilledBeside('=IF(A1:A2>2,"y","n")', ROWS), [["y"], ["n"]]);
    assert.deepEqual(spilledBeside("=IF(A1:A2>2,B1:B2,0)", ROWS), [[10], [0]]);
    assert.deepEqual(spilledBeside('=IFERROR(1/(A1:A2-1),"x")', ROWS), [[0.5], ["x"]]);
  });
});

const baseSeed = Number(process.env["IFBRANCH_SEED"] ?? Date.now() % 1_000_000);

describe(`a deciding column (seed ${baseSeed})`, () => {
  it("picks each row's value as IF over that row's cells would", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 100 }).forEach(() => {
      const rows = Array.from({ length: 1 + Math.floor(random() * 4) }, () => [Math.floor(random() * 5), Math.floor(random() * 50)]);
      const lifted = spilledBeside(`=IF(A1:A${rows.length}>2,B1:B${rows.length},-1)`, rows).map((row) => row[0]);
      assert.deepEqual(
        lifted,
        rows.map(([a = 0, b = 0]) => (a > 2 ? b : -1)),
        `seed ${baseSeed}: ${JSON.stringify(rows)}`,
      );
    });
  });
});
