// TREE's work limit: each threshold tried charges its class count, across features and nodes, and the fit stops once spent;
// and the entropy's kept logs stay within their room.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { fitTree, MAX_SPLIT_WORK, type TreeOptions } from "../../src/engine/functions/tree-math.ts";
import { keptLn } from "../../src/engine/functions/tree-criterion-math.ts";

const distinct = (rows: number): { x: number[][]; y: number[]; width: number } => ({
  x: Array.from({ length: rows }, (_, row) => [row]),
  y: Array.from({ length: rows }, (_, row) => row),
  width: rows,
});
const stump: TreeOptions = { criterion: "gini", maxDepth: 1, minLeaf: 1, seed: 0 };

describe("TREE's work limit", () => {
  it("charges every class for each threshold tried, refusing one count past the limit", () => {
    const rows = 5;
    const reads = (rows - 1) * rows;
    assert.equal(fitTree(distinct(rows), stump, reads)?.length, 3);
    assert.equal(fitTree(distinct(rows), stump, reads - 1), null);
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
    assert.equal(fitTree({ ...data, y }, stump, rows), null);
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
    assert.equal(fitTree({ ...distinct(rows), x }, stump, 0), null);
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
      assert.notEqual(fitTree(data, options, limit), null, `${JSON.stringify(options)} at ${limit}`);
      assert.equal(fitTree(data, options, limit - 1), null, `${JSON.stringify(options)} at ${limit - 1}`);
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
