// TABLE.COMPARE's tolerance: numpy's isclose(old, new, rtol, atol), |old - new| <= atol + rtol * |new|, both ways, the
// arguments end to end, and properties over generated versions. Rerun one with TABLE_COMPARE_TOLERANCE_SEED=<seed>.
//
// The boundary values are numpy 2.5.2's:
//   uv run --with numpy==2.5.2 python -c "import numpy as np; print(np.isclose(100, 100.004, rtol=0, atol=0.01),
//     np.isclose(100, 100.01, rtol=0, atol=0.01), np.isclose(0.1+0.2, 0.3, rtol=0, atol=0),
//     np.isclose(1, 2, rtol=0.6, atol=0), np.isclose(2, 1, rtol=0.6, atol=0))"
//   True False False True False
//   and with i = np.inf: np.isclose(1, i, rtol=1, atol=0), np.isclose(i, 1, rtol=0, atol=i), np.isclose(1, 2, rtol=0, atol=i)
//   False True True

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { comparedTable } from "../../src/engine/functions/table-compare-math.ts";
import { unchanged } from "../../src/engine/functions/table-compare-tolerance.ts";
import type { MergeSide } from "../../src/engine/functions/table-merge-math.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { forTrials } from "./seededRandom.ts";

const near = (absolute: number, relative = 0) => ({ absolute, relative });

describe("unchanged", () => {
  it("agrees with numpy's isclose at the edges, |new| scaling rtol", () => {
    assert.equal(unchanged(100, 100.004, near(0.01)), true);
    assert.equal(unchanged(100, 100.01, near(0.01)), false);
    assert.equal(unchanged(0.1 + 0.2, 0.3, near(0)), false);
    assert.equal(unchanged(1, 2, near(0, 0.6)), true);
    assert.equal(unchanged(2, 1, near(0, 0.6)), false);
    assert.equal(unchanged(0, -0, near(0)), true);
    assert.equal(unchanged(1, Number.POSITIVE_INFINITY, near(0, 1)), false);
    assert.equal(unchanged(Number.POSITIVE_INFINITY, 1, near(Number.POSITIVE_INFINITY)), true);
    assert.equal(unchanged(1, 2, near(Number.POSITIVE_INFINITY)), true);
  });

  it("compares exactly without a tolerance, and never calls text, a logical or a blank close to a number", () => {
    assert.equal(unchanged(100, 100.004, null), false);
    assert.equal(unchanged("a", "a", null), true);
    assert.equal(unchanged("", "", near(1)), true);
    assert.equal(unchanged(1, "1", near(1)), false);
    assert.equal(unchanged(1, true, near(1)), false);
    assert.equal(unchanged("", 0, near(1)), false);
    assert.equal(unchanged("1.0", "1", near(1)), false);
  });
});

const SHEET: StoredCellValue[][] = [
  ["id", "amt", "", "id", "amt"],
  [1, 100, "", 1, 100.004],
  [2, 50, "", 2, 51],
  [3, "x", "", 3, "x"],
];

const compare = (args: string): CellValue[][] => spilledBeside(`=TABLE.COMPARE(A1:B4,D1:E4,1${args})`, SHEET);

describe("TABLE.COMPARE with a tolerance", () => {
  it("drops a change within atol, keeps one past it, and reads rtol against the new value", () => {
    assert.deepEqual(compare(""), [
      ["id", "status", "column", "old", "new"],
      [1, "changed", "amt", 100, 100.004],
      [2, "changed", "amt", 50, 51],
    ]);
    assert.deepEqual(compare(",TRUE,0.01"), [
      ["id", "status", "column", "old", "new"],
      [2, "changed", "amt", 50, 51],
    ]);
    assert.deepEqual(compare(",TRUE,0,0.02"), [["id", "status", "column", "old", "new"]]);
    assert.deepEqual(compare(",TRUE,,0.02"), [["id", "status", "column", "old", "new"]]);
    assert.deepEqual(compare(",TRUE,0.01,0"), compare(",TRUE,0.01"));
  });

  it("answers #NUM! for a negative tolerance and #VALUE! for text", () => {
    assert.deepEqual(compare(",TRUE,-0.01"), [["#NUM!"]]);
    assert.deepEqual(compare(",TRUE,0,-1"), [["#NUM!"]]);
    assert.deepEqual(compare(',TRUE,"a"'), [["#VALUE!"]]);
    assert.deepEqual(compare(",TRUE,NA()"), [["#N/A"]]);
  });
});

const SEED = Number(process.env["TABLE_COMPARE_TOLERANCE_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const MAX_ROWS = 6;
const NOISE = [0, 0.001, -0.004, 0.01, 0.5, 3];

/** Two versions keyed on column 1, the new one's numbers nudged by noise. */
function versions(random: () => number): [MergeSide, MergeSide] {
  const rows = Array.from({ length: 1 + Math.floor(random() * MAX_ROWS) }, (_row, at) => [at + 1, Math.round(random() * 1000) / 10]);
  const nudged = rows.map(([id, value]) => [id ?? 0, (value ?? 0) + (NOISE[Math.floor(random() * NOISE.length)] ?? 0)]);
  return [
    { header: ["id", "v"], body: rows, keys: [0] },
    { header: ["id", "v"], body: nudged, keys: [0] },
  ];
}

const rowCount = (answer: unknown): number => (Array.isArray(answer) ? answer.length : 0);

describe(`tolerances over generated versions (seed ${SEED})`, () => {
  it("a wider tolerance never reports more, an infinite one reports no number, and zero equals none", () => {
    forTrials(SEED, TRIALS, (random) => {
      const [old, next] = versions(random);
      const [small, large] = [random() * 0.01, 0.01 + random()];
      const counts = [near(small), near(large), near(Number.POSITIVE_INFINITY)].map((tolerance) => rowCount(comparedTable(old, next, true, tolerance)));
      assert.ok(counts[0] !== undefined && counts[1] !== undefined && counts[1] <= counts[0], `seed ${SEED}`);
      assert.equal(counts[2], 1, `seed ${SEED}`);
      assert.deepEqual(comparedTable(old, next, true, near(0)), comparedTable(old, next, true), `seed ${SEED}`);
    });
  });
});
