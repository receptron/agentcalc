// GRAPH structure functions: how each argument is read in a sheet (weights, orientations), beside the
// pinned answers in test_graphStructure.ts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";

const TWO_TRIANGLES: StoredCellValue[][] = [
  ["a", "b"],
  ["b", "c"],
  ["a", "c"],
  ["c", "d"],
  ["d", "e"],
  ["e", "f"],
  ["d", "f"],
];
const RANGE = "A1:B7";

describe("GRAPH.CYCLES orientations", () => {
  it("keeps a directed cycle and its reverse apart, and one undirected cycle for both", () => {
    const both: StoredCellValue[][] = [
      ["a", "b"],
      ["b", "a"],
      ["b", "c"],
      ["c", "b"],
      ["a", "c"],
      ["c", "a"],
    ];
    assert.deepEqual(spilledBeside("=GRAPH.CYCLES(A1:B6, TRUE)", both), [
      ["a", "b", ""],
      ["a", "c", ""],
      ["b", "c", ""],
      ["a", "b", "c"],
      ["a", "c", "b"],
    ]);
    assert.deepEqual(spilledBeside("=GRAPH.CYCLES(A1:B6)", both), [["a", "b", "c"]]);
  });
});

describe("GRAPH structure functions over weights", () => {
  it("reads an explicit resolution 0 as 0, not as left out", () => {
    assert.deepEqual(
      spilledBeside(`=GRAPH.COMMUNITIES(${RANGE}, 0)`, TWO_TRIANGLES).map((row) => row[1]),
      [1, 1, 1, 1, 1, 1],
    );
    assert.deepEqual(spilledBeside(`=GRAPH.COMMUNITIES(${RANGE}, 0, "modularity")`, TWO_TRIANGLES), [[1]]);
  });

  it("reads the weight column, and refuses a bad weight, in every GRAPH function", () => {
    const withWeight = (weight: StoredCellValue): StoredCellValue[][] => [
      ["a", "b", 1],
      ["b", "c", weight],
    ];
    ["GRAPH.COMMUNITIES", "GRAPH.CLUSTERING", "GRAPH.CYCLES", "GRAPH.BRIDGES"].forEach((name) => {
      assert.deepEqual(spilledBeside(`=${name}(A1:C2)`, withWeight("x")), [["#VALUE!"]], name);
      assert.deepEqual(spilledBeside(`=${name}(A1:C2)`, withWeight("")), [["#VALUE!"]], name);
      assert.deepEqual(spilledBeside(`=${name}(A1:C2)`, withWeight("=1/0")), [["#DIV/0!"]], name);
      assert.deepEqual(
        spilledBeside(`=${name}(A1:B2)`, [
          ["a", "b"],
          ["b", ""],
        ]),
        [["#VALUE!"]],
        name,
      );
      assert.deepEqual(
        spilledBeside(`=${name}(A1:D2)`, [
          ["a", "b", 1, 1],
          ["b", "c", 1, 1],
        ]),
        [["#VALUE!"]],
        name,
      );
    });
  });

  it("ignores weights, negative and zero ones included, everywhere but GRAPH.COMMUNITIES", () => {
    const weighted = (triangle: number, tail: number): StoredCellValue[][] => [
      ["a", "b", 1],
      ["b", "c", triangle],
      ["a", "c", triangle],
      ["c", "d", tail],
    ];
    assert.deepEqual(spilledBeside("=GRAPH.COMMUNITIES(A1:C4)", weighted(-1, -2)), [["#NUM!"]]);
    [weighted(-1, -2), weighted(0, 0)].forEach((table) => {
      assert.deepEqual(spilledBeside("=GRAPH.CLUSTERING(A1:C4)", table), [
        ["a", 1],
        ["b", 1],
        ["c", 1 / 3],
        ["d", 0],
      ]);
      assert.deepEqual(spilledBeside("=GRAPH.CYCLES(A1:C4)", table), [["a", "b", "c"]]);
      assert.deepEqual(spilledBeside("=GRAPH.BRIDGES(A1:C4)", table), [["c", "d"]]);
    });
  });
});

describe("GRAPH.COMMUNITIES weights after collapse", () => {
  it("judges the weights after parallel edges collapse to the lightest", () => {
    const parallel: StoredCellValue[][] = [
      ["a", "b", 1e308],
      ["b", "a", 1],
    ];
    assert.deepEqual(spilledBeside("=GRAPH.COMMUNITIES(A1:C2)", parallel), [
      ["a", 1],
      ["b", 1],
    ]);
    assert.deepEqual(spilledBeside('=GRAPH.COMMUNITIES(A1:C2, 1, "modularity")', parallel), [[0]]);
  });
});

describe("GRAPH.COMMUNITIES weight refusals under either part", () => {
  it("answers the same refusal for the community table and the modularity", () => {
    const single = (weight: number): StoredCellValue[][] => [["a", "b", weight]];
    [
      [0, "#DIV/0!"],
      [1e-310, "#NUM!"],
      [-1, "#NUM!"],
    ].forEach(([weight = 0, error = ""]) => {
      assert.deepEqual(spilledBeside("=GRAPH.COMMUNITIES(A1:C1)", single(Number(weight))), [[error]], String(weight));
      assert.deepEqual(spilledBeside('=GRAPH.COMMUNITIES(A1:C1, 1, "modularity")', single(Number(weight))), [[error]], String(weight));
    });
  });
});

describe("GRAPH structure functions over a blank row", () => {
  it("skips a wholly blank row between edges, as the other GRAPH functions do", () => {
    const gapped: StoredCellValue[][] = [
      ["a", "b"],
      ["b", "c"],
      ["", ""],
      ["a", "c"],
    ];
    const whole: StoredCellValue[][] = [
      ["a", "b"],
      ["b", "c"],
      ["a", "c"],
    ];
    ["GRAPH.COMMUNITIES", "GRAPH.CLUSTERING", "GRAPH.CYCLES", "GRAPH.BRIDGES"].forEach((name) => {
      assert.deepEqual(spilledBeside(`=${name}(A1:B4)`, gapped), spilledBeside(`=${name}(A1:B3)`, whole), name);
    });
    assert.deepEqual(spilledBeside("=GRAPH.CYCLES(A1:B4)", gapped), [["a", "b", "c"]]);
  });
});

describe("GRAPH.CYCLES directed flag", () => {
  it("reads the flag as the logical functions read one", () => {
    const directed = spilledBeside(`=GRAPH.CYCLES(${RANGE}, TRUE)`, TWO_TRIANGLES);
    const undirected = spilledBeside(`=GRAPH.CYCLES(${RANGE}, FALSE)`, TWO_TRIANGLES);
    ["-1", '"TRUE"'].forEach((flag) => assert.deepEqual(spilledBeside(`=GRAPH.CYCLES(${RANGE}, ${flag})`, TWO_TRIANGLES), directed, flag));
    ["0", '"FALSE"', "C1"].forEach((flag) => assert.deepEqual(spilledBeside(`=GRAPH.CYCLES(${RANGE}, ${flag})`, TWO_TRIANGLES), undirected, flag));
  });
});
