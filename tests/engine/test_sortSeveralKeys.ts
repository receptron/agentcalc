// SORT's sort_index and sort_order may each be a list, one entry a key (#376): `SORT(T,{1,2},{1,-1})`
// sorts by the first column, ties by the second descending. They were #VALUE!. One order serves every
// key. The generated check: SORT with a list of keys orders rows as comparing them key by key does,
// and SORTBY with the same keys agrees. Rerun with SORT_KEYS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sortTable } from "../../src/engine/functions/array-functions-math.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const ROWS = [
  ["b", 2],
  ["a", 1],
  ["c", 3],
  ["a", 4],
];

describe("sortTable", () => {
  it("sorts by each key in turn", () => {
    assert.deepEqual(sortTable(ROWS, [1, 2], [1, -1], false), [
      ["a", 4],
      ["a", 1],
      ["b", 2],
      ["c", 3],
    ]);
  });

  it("lets one order serve every key", () => {
    assert.deepEqual(sortTable(ROWS, [1, 2], [-1], false), [
      ["c", 3],
      ["b", 2],
      ["a", 4],
      ["a", 1],
    ]);
  });

  it("is #VALUE! for an index outside, a bad order, or orders that do not pair up", () => {
    [
      sortTable(ROWS, [1, 3], [1], false),
      sortTable(ROWS, [0], [1], false),
      sortTable(ROWS, [1, 2], [1, 2], false),
      sortTable(ROWS, [1, 2], [1, -1, 1], false),
      sortTable(ROWS, [1], [1, -1], false),
      sortTable(ROWS, [], [1], false),
    ].forEach((answer, index) => assert.equal(Array.isArray(answer) ? "table" : answer.code, "#VALUE!", String(index)));
  });
});

describe("SORT in a formula", () => {
  it("takes the keys and orders as array constants or ranges", () => {
    assert.deepEqual(spilledBeside("=SORT(A1:B4,{1,2},{1,-1})", ROWS), [
      ["a", 4],
      ["a", 1],
      ["b", 2],
      ["c", 3],
    ]);
    assert.deepEqual(spilledBeside("=SORT(A1:B4,{1;2},{1;-1})", ROWS), spilledBeside("=SORT(A1:B4,{1,2},{1,-1})", ROWS));
  });

  it("reads one index and one order as before", () => {
    assert.deepEqual(spilledBeside("=SORT(A1:B4,2,-1)", ROWS), [
      ["a", 4],
      ["c", 3],
      ["b", 2],
      ["a", 1],
    ]);
    assert.equal(formulaValue('=INDEX(SORT({3;1;2},"1"),1)'), 1);
  });

  it("answers an error among the keys", () => {
    assert.equal(formulaValue('=SORT({1,2;3,4},{1,"x"})'), "#VALUE!");
  });
});

const baseSeed = Number(process.env["SORT_KEYS_SEED"] ?? Date.now() % 1_000_000);
const CELLS = ["a", "B", "b", 1, 2, 10, true];

describe(`generated tables (seed ${baseSeed})`, () => {
  it("SORT over a list of keys agrees with SORTBY over the same columns", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 100 }).forEach(() => {
      const rows = Array.from({ length: 2 + Math.floor(random() * 4) }, () => [pick(random, CELLS), pick(random, CELLS), pick(random, CELLS)]);
      const keys = [pick(random, [1, 2, 3]), pick(random, [1, 2, 3])];
      const orders = [pick(random, [1, -1]), pick(random, [1, -1])];
      const sorted = spilledBeside(`=SORT(A1:C${rows.length},{${keys.join(",")}},{${orders.join(",")}})`, rows);
      const byKeys = keys.map((key, at) => `${String.fromCharCode(64 + key)}1:${String.fromCharCode(64 + key)}${rows.length},${orders[at]}`);
      const sortedBy = spilledBeside(`=SORTBY(A1:C${rows.length},${byKeys.join(",")})`, rows);
      assert.deepEqual(sorted, sortedBy, `seed ${baseSeed}: ${JSON.stringify(rows)} by ${keys} ${orders}`);
    });
  });
});
