// TREE's work limit: each threshold tried charges its class count, across features and nodes, and the fit stops once spent;
// and the entropy's kept logs stay within their room.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { fitTree, MAX_SORTED_ROWS, MAX_SPLIT_WORK, type TreeOptions, type WorkLimits } from "../../src/engine/functions/tree-math.ts";
import { initCriterion, keptLn, MAX_KEPT_LOGS, nodeImpurity, type CriterionState } from "../../src/engine/functions/tree-criterion-math.ts";

const distinct = (rows: number): { x: number[][]; y: number[]; width: number } => ({
  x: Array.from({ length: rows }, (_, row) => [row]),
  y: Array.from({ length: rows }, (_, row) => row),
  width: rows,
});
const stump: TreeOptions = { criterion: "gini", maxDepth: 1, minLeaf: 1, seed: 0 };
const thresholdsOnly = (thresholds: number): WorkLimits => ({ thresholds, sorted: MAX_SORTED_ROWS });

/** y whose reads are counted per row. */
function countedLabels(labels: readonly number[], reads: number[]): number[] {
  const y = labels.map((label) => label);
  labels.forEach((label, row) =>
    Object.defineProperty(y, row, {
      get: (): number => {
        reads[row] = (reads[row] ?? 0) + 1;
        return label;
      },
    }),
  );
  return y;
}

describe("TREE's work limit", () => {
  it("charges every class for each threshold tried, refusing one count past the limit", () => {
    const rows = 5;
    const reads = (rows - 1) * rows;
    assert.equal(fitTree(distinct(rows), stump, thresholdsOnly(reads))?.length, 3);
    assert.equal(fitTree(distinct(rows), stump, thresholdsOnly(reads - 1)), null);
  });

  it("stops trying thresholds once the limit is spent", () => {
    const rows = 100;
    const data = distinct(rows);
    const reads = { count: 0 };
    const y = data.y.map((_, row) => row);
    data.y.forEach((label, row) =>
      Object.defineProperty(y, row, {
        get: (): number => {
          reads.count += 1;
          return label;
        },
      }),
    );
    assert.equal(fitTree({ ...data, y }, stump, thresholdsOnly(rows)), null);
    // The node's sums read each label twice; then the one threshold allowed moves one row, and no split is walked.
    assert.equal(reads.count, 2 * rows + 1);
  });
});

describe("TREE's work limit across features and nodes", () => {
  it("draws no further feature once the limit is spent", () => {
    const rows = 5;
    const reads = [0, 0, 0];
    const x = Array.from({ length: rows }, (_, row) => {
      const counted: number[] = [];
      reads.forEach((_, column) =>
        Object.defineProperty(counted, column, {
          get: (): number => {
            reads[column] = (reads[column] ?? 0) + 1;
            return row;
          },
        }),
      );
      return counted;
    });
    assert.equal(fitTree({ ...distinct(rows), x }, stump, thresholdsOnly(0)), null);
    assert.equal(
      reads.reduce((sum, each) => sum + each, 0),
      rows,
    );
  });

  it("carries the limit across features and nodes, charging only the thresholds min_leaf allows", () => {
    const rows = 5;
    const data = { ...distinct(rows), x: Array.from({ length: rows }, (_, row) => [row, row, row]) };
    const fits: [TreeOptions, number][] = [
      [stump, 60],
      [{ ...stump, minLeaf: 2 }, 30],
      [{ ...stump, maxDepth: 2 }, 105],
    ];
    fits.forEach(([options, limit]) => {
      assert.notEqual(fitTree(data, options, thresholdsOnly(limit)), null, `${JSON.stringify(options)} at ${limit}`);
      assert.equal(fitTree(data, options, thresholdsOnly(limit - 1)), null, `${JSON.stringify(options)} at ${limit - 1}`);
    });
    assert.equal(MAX_SPLIT_WORK, 2 ** 26);
  });

  it("keeps no more logs than its room, answering the same past it", () => {
    const logs = new Map<number, number>();
    const shares = [0.5, 0.25, 0.125];
    const kept = shares.map((share) => keptLn(logs, share, 1));
    assert.deepEqual(
      kept,
      shares.map((share) => keptLn(new Map<number, number>(), share)),
    );
    assert.deepEqual([...logs.keys()], [0.5]);
  });

  it("answers #NUM! for a stump over as many classes as rows past the limit, yet fits the same classes at one x", () => {
    const rows = Math.floor(Math.sqrt(MAX_SPLIT_WORK)) + 1;
    assert.ok((rows - 1) * rows > MAX_SPLIT_WORK);
    assert.deepEqual(spilledBeside(`=TREE(SEQUENCE(${rows}),SEQUENCE(${rows}),1)`, [[0]]), [["#NUM!"]]);
    assert.deepEqual(spilledBeside(`=TREE(SEQUENCE(${rows},1,1,0),SEQUENCE(${rows}),1,,,"nodes")`, [[0]]).length, 2);
  });
});

describe("TREE's work limit for regression and sorting", () => {
  it("charges regression one unit per threshold, stopping with a sibling still to grow", () => {
    const x = [[0], [1], [2], [3]];
    const labels = [0, 1, 10, 11];
    const options: TreeOptions = { criterion: "squared_error", maxDepth: 2, minLeaf: 1, seed: 0 };
    assert.equal(fitTree({ x, y: labels, width: 1 }, options, thresholdsOnly(5))?.length, 7);
    assert.equal(fitTree({ x, y: labels, width: 1 }, options, thresholdsOnly(4)), null);
    const reads = labels.map(() => 0);
    assert.equal(fitTree({ x, y: countedLabels(labels, reads), width: 1 }, options, thresholdsOnly(3)), null);
    // The root reads each label twice; the right child is never grown, so its last label is read no more.
    assert.equal(reads[labels.length - 1], 2);
  });

  it("charges each node's rows for every feature it sorts, refusing one row past the limit", () => {
    const data = { x: [[0], [0], [1], [1]], y: [0, 0, 1, 1], width: 2 };
    const deep: TreeOptions = { ...stump, maxDepth: Infinity };
    assert.equal(fitTree(data, deep, { thresholds: MAX_SPLIT_WORK, sorted: 4 })?.length, 3);
    assert.equal(fitTree(data, deep, { thresholds: MAX_SPLIT_WORK, sorted: 3 }), null);
    assert.equal(MAX_SORTED_ROWS, 2 ** 25);
  });

  it("refuses a deep tree over repeated values by its sorting alone", () => {
    const rows = 256;
    const group = 4;
    const x = Array.from({ length: rows }, (_, row) => [Math.floor(row / group)]);
    const data = { x, y: x.map(([value]) => (value ?? 0) % 2), width: 2 };
    const deep: TreeOptions = { ...stump, maxDepth: Infinity };
    assert.notEqual(fitTree(data, deep), null);
    assert.equal(fitTree(data, deep, { thresholds: MAX_SPLIT_WORK, sorted: rows * group }), null);
  });

  it("takes a log afresh, unchanged, when the kept logs are full", () => {
    class FullLogs extends Map<number, number> {
      override get size(): number {
        return MAX_KEPT_LOGS;
      }
      override set(): this {
        throw new Error("a full cache was written to");
      }
    }
    const criterionOver = (logs: Map<number, number>): CriterionState => {
      const y = [0, 1, 1, 1];
      const sums = { total: [], left: [], right: [], squaresTotal: 0 };
      const counts = { start: 0, end: y.length, pos: 0, countNode: 0, countLeft: 0, countRight: 0 };
      const state: CriterionState = { criterion: "entropy", y, width: 2, samples: [0, 1, 2, 3], rows: y.length, ...sums, ...counts, logs };
      initCriterion(state, 0, y.length);
      return state;
    };
    assert.equal(nodeImpurity(criterionOver(new FullLogs())), nodeImpurity(criterionOver(new Map<number, number>())));
  });
});
