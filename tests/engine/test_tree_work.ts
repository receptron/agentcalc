// TREE's work limits: each threshold tried charges its class count, each feature sorted its node's rows and each distinct
// entropy share its log, across features and nodes, and the fit stops once one is spent; TREE.PREDICT's walk is bounded too.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import {
  fitTree,
  LEAF,
  MAX_SORTED_ROWS,
  MAX_SPLIT_WORK,
  MAX_TREE_LOGS,
  splitterFor,
  TREE_WORK,
  type TreeNode,
  type TreeOptions,
  type WorkLimits,
} from "../../src/engine/functions/tree-math.ts";
import { MAX_WALK_STEPS, TREE_OUTPUTS, treePrediction } from "../../src/engine/functions/tree-table-math.ts";
import { initCriterion } from "../../src/engine/functions/tree-criterion-math.ts";
import { nodeSplit } from "../../src/engine/functions/tree-split-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

const distinct = (rows: number): { x: number[][]; y: number[]; width: number } => ({
  x: Array.from({ length: rows }, (_, row) => [row]),
  y: Array.from({ length: rows }, (_, row) => row),
  width: rows,
});
const stump: TreeOptions = { criterion: "gini", maxDepth: 1, minLeaf: 1, seed: 0 };
const limitsWith = (limits: Partial<WorkLimits>): WorkLimits => ({ thresholds: MAX_SPLIT_WORK, sorted: MAX_SORTED_ROWS, logs: MAX_TREE_LOGS, ...limits });
const thresholdsOnly = (thresholds: number): WorkLimits => limitsWith({ thresholds });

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
    assert.equal(fitTree(data, deep, limitsWith({ sorted: 4 }))?.length, 3);
    assert.equal(fitTree(data, deep, limitsWith({ sorted: 3 })), null);
    assert.equal(MAX_SORTED_ROWS, 2 ** 25);
  });

  it("refuses a deep tree over repeated values by its sorting alone", () => {
    const rows = 256;
    const group = 4;
    const x = Array.from({ length: rows }, (_, row) => [Math.floor(row / group)]);
    const data = { x, y: x.map(([value]) => (value ?? 0) % 2), width: 2 };
    const deep: TreeOptions = { ...stump, maxDepth: Infinity };
    assert.notEqual(fitTree(data, deep), null);
    assert.equal(fitTree(data, deep, limitsWith({ sorted: rows * group })), null);
  });

  it("charges every feature a node sorts, before sorting it", () => {
    const x = [0, 1, 2, 3].map((row) => [row, row, 0]);
    const data = { x, y: [0, 1, 10, 11], width: 1 };
    const options: TreeOptions = { criterion: "squared_error", maxDepth: 2, minLeaf: 1, seed: 0 };
    // The root sorts its four rows in each of three features, and each child its two rows in each of two.
    assert.equal(fitTree(data, options, limitsWith({ sorted: 20 }))?.length, 7);
    assert.equal(fitTree(data, options, limitsWith({ sorted: 19 })), null);
    const reads = { count: 0 };
    const counted = x.map((row) =>
      row.reduce<number[]>((cells, value, column) => {
        Object.defineProperty(cells, column, {
          get: (): number => {
            reads.count += 1;
            return value;
          },
        });
        return cells;
      }, []),
    );
    assert.equal(fitTree({ ...data, x: counted }, options, limitsWith({ sorted: 3 })), null);
    assert.equal(reads.count, 0);
  });
});

describe("TREE's entropy log limit and TREE.PREDICT's walk limit", () => {
  it("refuses an entropy fit one distinct share past the logs allowed", () => {
    const data = { x: [[0], [1], [2], [3]], y: [0, 0, 1, 1], width: 2 };
    const entropy: TreeOptions = { ...stump, criterion: "entropy" };
    // The shares met: ½ at the root, then 1, ⅓ and ⅔ at the thresholds.
    assert.equal(fitTree(data, entropy, limitsWith({ logs: 4 }))?.length, 3);
    assert.equal(fitTree(data, entropy, limitsWith({ logs: 3 })), null);
    assert.equal(fitTree(data, { ...entropy, criterion: "gini" }, limitsWith({ logs: 0 }))?.length, 3);
    const reads = data.y.map(() => 0);
    assert.equal(fitTree({ ...data, y: countedLabels(data.y, reads) }, entropy, limitsWith({ logs: 3 })), null);
    // The node's sums read each label twice, and the first threshold moves one row; then the search stops.
    assert.equal(
      reads.reduce((sum, each) => sum + each, 0),
      2 * data.y.length + 1,
    );
    assert.equal(MAX_TREE_LOGS, 2 ** 20);
  });

  it("charges every point the deepest leaf, refusing a walk past the limit before taking a step", () => {
    const leaf = (depth: number): TreeNode => ({
      depth,
      left: LEAF,
      right: LEAF,
      feature: LEAF,
      threshold: Number.NaN,
      samples: 1,
      impurity: 0,
      value: [1, 0],
    });
    const root: TreeNode = {
      ...{ depth: 0, left: 1, right: 2, threshold: 0.5, samples: 2, impurity: 0.5, value: [0.5, 0.5] },
      get feature(): number {
        throw new Error("the tree was walked");
      },
    };
    const inner: TreeNode = { depth: 1, left: 2, right: 3, feature: 0, threshold: 0.25, samples: 2, impurity: 0.5, value: [0.5, 0.5] };
    const tree = { nodes: [root, inner, leaf(2), leaf(2), leaf(1)], classes: [0, 1], features: 1 };
    const points = [[0], [1], [2], [3]];
    const steps = 2 * points.length;
    TREE_OUTPUTS.forEach((output) => assert.equal(treePrediction(tree, points, output, false, steps - 1), NUM_ERROR));
    const branch: TreeNode = { depth: 0, left: 1, right: 4, feature: 0, threshold: 0.5, samples: 2, impurity: 0.5, value: [0.5, 0.5] };
    const walked = { ...tree, nodes: [branch, inner, leaf(2), leaf(2), leaf(1)] };
    assert.deepEqual(treePrediction(walked, points, "leaf", false, steps), [[2], [4], [4], [4]]);
    const deep = Math.floor(MAX_WALK_STEPS / points.length) + 1;
    assert.equal(treePrediction({ ...tree, nodes: [root, leaf(deep), leaf(1)] }, points, "leaf", false), NUM_ERROR);
    assert.equal(MAX_WALK_STEPS, 2 ** 26);
  });
});

describe("TREE's production limits", () => {
  it("fits with the documented limits by default", () => {
    assert.deepEqual(TREE_WORK, { thresholds: 2 ** 26, sorted: 2 ** 25, logs: 2 ** 20 });
  });

  it("charges every class at the most nodes an unlimited fit allows, one class past 2^24 shares refused", () => {
    // 2896 classes over 2 × 2896 − 1 nodes stay within 2^24 shares; 2897 pass it.
    const fits = 2896;
    const tree = (classes: number): CellValue[][] => spilledBeside(`=TREE(SEQUENCE(${classes},1,1,0),SEQUENCE(${classes}),,,,"nodes")`, [[0]]);
    assert.equal(tree(fits).length, 2);
    assert.deepEqual(tree(fits + 1), [["#NUM!"]]);
  });
});

describe("TREE's criterion resets", () => {
  /** Splits the root directly, counting the copies of its class sums that a reset makes. */
  function resetsAtRoot(x: number[][], minLeaf: number): number {
    const y = x.map((_, row) => row);
    const splitter = splitterFor({ x, y, width: y.length }, { ...stump, minLeaf }, TREE_WORK);
    initCriterion(splitter.criterion, 0, y.length);
    const copies = { count: 0 };
    const total = splitter.criterion.total;
    Object.defineProperty(total, Symbol.iterator, {
      value: () => {
        copies.count += 1;
        return total.values();
      },
    });
    nodeSplit(splitter, { start: 0, end: y.length }, 1, 0);
    return copies.count;
  }

  it("resets for no feature that pays no threshold", () => {
    const chain = [0, 1, 2, 3, 0, 1, 2, 3].map((step) => [Math.fround(6e-8 * step)]);
    assert.equal(resetsAtRoot(chain, 1), 0);
    assert.equal(resetsAtRoot([[0], [1], [2], [3], [4]], 3), 0);
  });

  it("resets once for a feature that pays, and once more to walk the split", () => {
    assert.equal(resetsAtRoot([[0], [1], [2], [3]], 1), 2);
  });
});
