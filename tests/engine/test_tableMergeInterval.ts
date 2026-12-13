// MERGE.INTERVAL's rules on small tables, in both directions: each closed form at the bounds, overlapping
// and touching intervals, blank bounds and values, the refusals, and reading its arguments. pandas'
// answers over generated tables are in test_tableMergeIntervalReference.ts. The generated property checks
// every pair against brute force; rerun one with TABLE_MERGE_INTERVAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  holds,
  INTERVAL_CLOSED,
  INTERVAL_HOWS,
  isIntervalClosed,
  isIntervalHow,
  mergedInterval,
  type IntervalClosed,
} from "../../src/engine/functions/table-merge-interval-math.ts";
import type { MergeSide } from "../../src/engine/functions/table-merge-math.ts";
import { NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const ORDERS: MergeSide = {
  header: ["id", "qty"],
  body: [
    ["a", 0],
    ["b", 10],
    ["c", 25],
    ["d", ""],
  ],
  keys: [1],
};
const TIERS: MergeSide = {
  header: ["min", "max", "rate"],
  body: [
    [0, 10, 0.1],
    [10, 20, 0.2],
    [5, "", 0.3],
  ],
  keys: [0, 1],
};

/** Whether [1, 2] and (unbounded, 1] (each closed as `closed` says) hold `value`. */
const heldBy = (value: number, closed: IntervalClosed): boolean[] => [holds(value, { lo: 1, hi: 2 }, closed), holds(value, { lo: null, hi: 1 }, closed)];

describe("MERGE.INTERVAL", () => {
  it("joins each left row to every interval holding it, in left then right order, closed on the left by default", () => {
    assert.deepEqual(mergedInterval(ORDERS, TIERS, "inner", "left"), [
      ["id", "qty", "min", "max", "rate"],
      ["a", 0, 0, 10, 0.1],
      ["b", 10, 10, 20, 0.2],
      ["b", 10, 5, "", 0.3],
      ["c", 25, 5, "", 0.3],
    ]);
  });
  it("keeps every left row for a left join, blank beside those no interval holds", () => {
    assert.deepEqual(mergedInterval(ORDERS, TIERS, "left", "right"), [
      ["id", "qty", "min", "max", "rate"],
      ["a", 0, "", "", ""],
      ["b", 10, 0, 10, 0.1],
      ["b", 10, 5, "", 0.3],
      ["c", 25, 5, "", 0.3],
      ["d", "", "", "", ""],
    ]);
  });
  it("holds a bound only on the ends closed says, and an unbounded side holds everything", () => {
    assert.deepEqual(
      INTERVAL_CLOSED.map((closed) => [heldBy(1, closed), heldBy(2, closed)]),
      [
        [
          [true, false],
          [false, false],
        ],
        [
          [false, true],
          [true, false],
        ],
        [
          [true, true],
          [true, false],
        ],
        [
          [false, false],
          [false, false],
        ],
      ],
    );
    assert.equal(holds(-1e300, { lo: null, hi: null }, "neither"), true);
    assert.equal(holds(3, { lo: 3, hi: 3 }, "both"), true);
    assert.equal(holds(3, { lo: 3, hi: 3 }, "left"), false);
  });
});

describe("MERGE.INTERVAL", () => {
  it("suffixes names both tables have with _x and _y, and refuses names pandas refuses", () => {
    const left: MergeSide = { header: ["tier", "qty"], body: [["t", 1]], keys: [1] };
    const right: MergeSide = { header: ["tier", "lo", "hi"], body: [["u", 0, 2]], keys: [1, 2] };
    assert.deepEqual(mergedInterval(left, right, "inner", "left"), [
      ["tier_x", "qty", "tier_y", "lo", "hi"],
      ["t", 1, "u", 0, 2],
    ]);
    assert.equal(mergedInterval({ ...left, header: ["tier_x", "tier"] }, right, "inner", "left"), VALUE_ERROR);
  });
  it("answers the header alone when nothing joins, and an empty left join keeps the header", () => {
    assert.deepEqual(mergedInterval({ ...ORDERS, body: [] }, TIERS, "left", "left"), [["id", "qty", "min", "max", "rate"]]);
    assert.deepEqual(mergedInterval(ORDERS, { ...TIERS, body: [] }, "inner", "left"), [["id", "qty", "min", "max", "rate"]]);
  });
  it("is #VALUE! for a lo above its hi, or text, a logical or an error among the values and bounds", () => {
    assert.equal(mergedInterval(ORDERS, { ...TIERS, body: [[3, 2, 0]] }, "inner", "left"), VALUE_ERROR);
    [["x"], [true], [VALUE_ERROR]].forEach(([cell]) => {
      assert.equal(mergedInterval({ ...ORDERS, body: [["a", cell ?? ""]] }, TIERS, "inner", "left"), VALUE_ERROR, String(cell));
      assert.equal(mergedInterval(ORDERS, { ...TIERS, body: [[cell ?? "", 1, 0]] }, "inner", "left"), VALUE_ERROR, String(cell));
      assert.equal(mergedInterval(ORDERS, { ...TIERS, body: [[0, cell ?? "", 0]] }, "inner", "left"), VALUE_ERROR, String(cell));
    });
  });
  it("is #NUM! for a join past the sheet, before building it", () => {
    const many: MergeSide = { header: ["x"], body: Array.from({ length: 1100 }, () => [1]), keys: [0] };
    const wide: MergeSide = { header: ["lo", "hi"], body: Array.from({ length: 1000 }, () => ["", ""]), keys: [0, 1] };
    assert.equal(mergedInterval(many, wide, "inner", "left"), NUM_ERROR);
  });
  it("knows its hows and closed forms and no others", () => {
    assert.ok(INTERVAL_CLOSED.every(isIntervalClosed) && INTERVAL_HOWS.every(isIntervalHow));
    ["", "Left", "outer", "right", "cross"].forEach((name) => assert.equal(isIntervalHow(name), false, name));
    ["", "Both", "open", "inner"].forEach((name) => assert.equal(isIntervalClosed(name), false, name));
  });
});

describe("MERGE.INTERVAL", () => {
  it("reads columns as headers or numbers, how and closed in any case", () => {
    const sheet: StoredCellValue[][] = [
      ["id", "qty", "", "min", "max"],
      ["a", 5, "", 0, 5],
      ["b", 7, "", 5, 10],
    ];
    assert.deepEqual(spilledBeside('=MERGE.INTERVAL(A1:B3,D1:E3,"qty","min","max","INNER","Right")', sheet), [
      ["id", "qty", "min", "max"],
      ["a", 5, 0, 5],
      ["b", 7, 5, 10],
    ]);
    assert.deepEqual(spilledBeside('=MERGE.INTERVAL(A1:B3,D1:E3,2,1,2,"left")', sheet), [
      ["id", "qty", "min", "max"],
      ["a", 5, 5, 10],
      ["b", 7, 5, 10],
    ]);
    [
      '"nope","min","max","inner"',
      '{"qty","id"},"min","max","inner"',
      '"qty","min","max","outer"',
      '"qty","min","max","inner","open"',
      '"qty","min","max",,"left"',
    ].forEach((rest) => assert.deepEqual(spilledBeside(`=MERGE.INTERVAL(A1:B3,D1:E3,${rest})`, sheet), [["#VALUE!"]], rest));
  });
});

const baseSeed = Number(process.env["TABLE_MERGE_INTERVAL_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
const TALLEST = 7;
const SPREAD = 12;
const WIDEST = 4;

const blankOr = (random: Random, value: number): number | "" => (random() < 0.15 ? "" : value);

function generatedLeft(random: Random): MergeSide {
  const body = Array.from({ length: Math.floor(random() * TALLEST) }, (_row, row) => [row, blankOr(random, Math.floor(random() * SPREAD) / 2)]);
  return { header: ["row", "x"], body, keys: [1] };
}

function generatedRight(random: Random): MergeSide {
  const body = Array.from({ length: Math.floor(random() * TALLEST) }, (_row, row) => {
    const lo = Math.floor(random() * SPREAD) / 2;
    return [blankOr(random, lo), blankOr(random, lo + Math.floor(random() * WIDEST) / 2), row];
  });
  return { header: ["lo", "hi", "at"], body, keys: [0, 1] };
}

/** Whether right row `at` holds the left row's value, by brute force. */
function bruteHolds(left: MergeSide, right: MergeSide, row: number, at: number, closed: IntervalClosed): boolean {
  const value = left.body[row]?.[1];
  const [lo, hi] = right.body[at] ?? [];
  if (typeof value !== "number") return false;
  const above = lo === "" || (closed === "left" || closed === "both" ? Number(lo) <= value : Number(lo) < value);
  const below = hi === "" || (closed === "right" || closed === "both" ? value <= Number(hi) : value < Number(hi));
  return above && below;
}

const expectedPairs = (left: MergeSide, right: MergeSide, closed: IntervalClosed, keepAlone: boolean): CellValue[][] =>
  left.body.flatMap((_row, row) => {
    const found = right.body.map((_r, at) => at).filter((at) => bruteHolds(left, right, row, at, closed));
    return (found.length === 0 && keepAlone ? [""] : found).map((at) => [row, at]);
  });

describe(`MERGE.INTERVAL for generated tables (seed ${baseSeed})`, () => {
  it("answers exactly the left and right rows whose interval holds the value, in order", () => {
    console.log(`TABLE_MERGE_INTERVAL_SEED=${baseSeed}`);
    forTrials(baseSeed, TRIALS, (random) => {
      const [left, right, closed] = [generatedLeft(random), generatedRight(random), pick(random, INTERVAL_CLOSED)];
      INTERVAL_HOWS.forEach((how) => {
        const answer = mergedInterval(left, right, how, closed);
        assert.ok(Array.isArray(answer), `seed ${baseSeed}: ${closed} ${how}`);
        const pairs = answer.slice(1).map((row) => [row[0] ?? "", row[4] ?? ""]);
        assert.deepEqual(
          pairs,
          expectedPairs(left, right, closed, how === "left"),
          `seed ${baseSeed}: ${closed} ${how} ${JSON.stringify([left.body, right.body])}`,
        );
      });
    });
  });
});
