// GRAPH.COMMUNITIES, GRAPH.CLUSTERING, GRAPH.CYCLES and GRAPH.BRIDGES: examples, edges, refusals and properties.
// The properties run on GRAPH_STRUCTURE_SEED when it is set.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { closeToPandas } from "./pandasReference.ts";
import { adjacencyOf, collapsedEdges, type Edge, type EdgeList } from "../../src/engine/functions/edge-list.ts";
import { cutsOf } from "../../src/engine/functions/graph-bridges-math.ts";
import { averageClustering, clustering, transitivity, triangles } from "../../src/engine/functions/graph-clustering-math.ts";
import {
  communityNumbers,
  compareLabels,
  greedyCommunities,
  labelRanks,
  modularity,
  modularityRefused,
  weightRefusal,
} from "../../src/engine/functions/graph-communities-math.ts";
import { MAX_CYCLE_NODES, MAX_CYCLES, MAX_STEPS, simpleCycles } from "../../src/engine/functions/graph-cycles-math.ts";
import { componentNumbers } from "../../src/engine/functions/graph-structure-math.ts";
import { pythonSum } from "../../src/engine/functions/python-sum-math.ts";
import { MAX_TABLE_CELLS, MAX_TABLE_COLUMNS } from "../../src/engine/cellArray.ts";
import { fittedRows, nodeTable, nodeTableFits } from "../../src/engine/functions/graph-node-table.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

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

describe("GRAPH structure functions in a sheet", () => {
  it("answers each default part the same written out, in any case, as left out", () => {
    [
      ["GRAPH.COMMUNITIES", ", 1", '"communities"'],
      ["GRAPH.CLUSTERING", "", '"coefficient"'],
      ["GRAPH.BRIDGES", "", '"bridges"'],
    ].forEach(([name = "", before = "", word = ""]) => {
      const omitted = spilledBeside(`=${name}(${RANGE})`, TWO_TRIANGLES);
      assert.deepEqual(spilledBeside(`=${name}(${RANGE}${before}, ${word})`, TWO_TRIANGLES), omitted, word);
      assert.deepEqual(spilledBeside(`=${name}(${RANGE}${before}, ${word.toUpperCase()})`, TWO_TRIANGLES), omitted, word);
    });
  });

  it("splits two triangles joined by a bridge, as networkx does", () => {
    assert.deepEqual(spilledBeside(`=GRAPH.COMMUNITIES(${RANGE})`, TWO_TRIANGLES), [
      ["a", 1],
      ["b", 1],
      ["c", 1],
      ["d", 2],
      ["e", 2],
      ["f", 2],
    ]);
    const [[score] = []] = spilledBeside(`=GRAPH.COMMUNITIES(${RANGE}, 1, "modularity")`, TWO_TRIANGLES);
    assert.ok(typeof score === "number" && closeToPandas(score, 5 / 14), String(score));
    assert.deepEqual(spilledBeside(`=GRAPH.COMMUNITIES(${RANGE}, , "modularity")`, TWO_TRIANGLES), [[score]]);
  });

  it("answers clustering, triangles, average and transitivity", () => {
    const coefficients = spilledBeside(`=GRAPH.CLUSTERING(${RANGE})`, TWO_TRIANGLES).map((row) => row[1]);
    assert.deepEqual(coefficients, [1, 1, 1 / 3, 1 / 3, 1, 1]);
    assert.deepEqual(
      spilledBeside(`=GRAPH.CLUSTERING(${RANGE}, "triangles")`, TWO_TRIANGLES).map((row) => row[1]),
      [1, 1, 1, 1, 1, 1],
    );
    assert.deepEqual(spilledBeside(`=GRAPH.CLUSTERING(${RANGE}, "average")`, TWO_TRIANGLES), [[(4 + 2 / 3) / 6]]);
    assert.deepEqual(spilledBeside(`=GRAPH.CLUSTERING(${RANGE}, "transitivity")`, TWO_TRIANGLES), [[0.6]]);
  });

  it("answers the bridge, the cut nodes and the cycles", () => {
    assert.deepEqual(spilledBeside(`=GRAPH.BRIDGES(${RANGE})`, TWO_TRIANGLES), [["c", "d"]]);
    assert.deepEqual(spilledBeside(`=GRAPH.BRIDGES(${RANGE}, "articulation")`, TWO_TRIANGLES), [["c"], ["d"]]);
    assert.deepEqual(spilledBeside(`=GRAPH.CYCLES(${RANGE})`, TWO_TRIANGLES), [
      ["a", "b", "c"],
      ["d", "e", "f"],
    ]);
    assert.deepEqual(spilledBeside(`=GRAPH.CYCLES(${RANGE}, FALSE)`, TWO_TRIANGLES), spilledBeside(`=GRAPH.CYCLES(${RANGE})`, TWO_TRIANGLES));
    assert.deepEqual(spilledBeside(`=GRAPH.CYCLES(${RANGE}, TRUE)`, TWO_TRIANGLES), []);
    const directed: StoredCellValue[][] = [
      ["a", "b"],
      ["b", "a"],
      ["b", "c"],
      ["c", "a"],
      ["c", "c"],
    ];
    assert.deepEqual(spilledBeside("=GRAPH.CYCLES(A1:B5, TRUE)", directed), [
      ["c", "", ""],
      ["a", "b", ""],
      ["a", "b", "c"],
    ]);
  });
});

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
    });
  });

  it("ignores weights, negative ones included, everywhere but GRAPH.COMMUNITIES", () => {
    const negative: StoredCellValue[][] = [
      ["a", "b", -1],
      ["b", "c", -1],
      ["a", "c", -1],
      ["c", "d", -2],
    ];
    assert.deepEqual(spilledBeside("=GRAPH.COMMUNITIES(A1:C4)", negative), [["#NUM!"]]);
    assert.deepEqual(spilledBeside("=GRAPH.CLUSTERING(A1:C4)", negative), [
      ["a", 1],
      ["b", 1],
      ["c", 1 / 3],
      ["d", 0],
    ]);
    assert.deepEqual(spilledBeside("=GRAPH.CYCLES(A1:C4)", negative), [["a", "b", "c"]]);
    assert.deepEqual(spilledBeside("=GRAPH.BRIDGES(A1:C4)", negative), [["c", "d"]]);
  });
});

/** Every pair of `count` nodes, the earlier first. */
const completePairs = (count: number): [number, number][] =>
  Array.from({ length: count }, (_unused, from) => Array.from({ length: count - from - 1 }, (_also, at): [number, number] => [from, from + at + 1])).flat();

describe("GRAPH structure functions at the edges", () => {
  it("answers one blank cell for no bridge, no cut node and no cycle", () => {
    const triangle = TWO_TRIANGLES.slice(0, 3);
    const shape = (call: string): CellValue[][] => spilledBeside(`=ROWS(${call})*10+COLUMNS(${call})`, triangle);
    assert.deepEqual(shape("GRAPH.BRIDGES(A1:B3)"), [[11]]);
    assert.deepEqual(shape('GRAPH.BRIDGES(A1:B3, "articulation")'), [[11]]);
    assert.deepEqual(shape("GRAPH.CYCLES(A1:B3, TRUE)"), [[11]]);
    assert.deepEqual(spilledBeside("=GRAPH.BRIDGES(A1:B3)", triangle), []);
    assert.deepEqual(
      spilledBeside("=GRAPH.CYCLES(A1:B2)", [
        ["a", "b"],
        ["b", "c"],
      ]),
      [],
    );
  });

  it("leaves self-loops out of clustering and bridges but lists them as cycles", () => {
    const looped: StoredCellValue[][] = [
      ["a", "a"],
      ["a", "b"],
    ];
    assert.deepEqual(spilledBeside("=GRAPH.CLUSTERING(A1:B2)", looped), [
      ["a", 0],
      ["b", 0],
    ]);
    assert.deepEqual(spilledBeside("=GRAPH.BRIDGES(A1:B2)", looped), [["a", "b"]]);
    assert.deepEqual(spilledBeside("=GRAPH.CYCLES(A1:B2)", looped), [["a"]]);
  });

  it("walks a long chain and a long ring without overflowing the stack", () => {
    const length = 20_000;
    assert.equal(cutsOf(adjacencyOf(chain(length), false)).bridges.length, length - 1);
    assert.equal(simpleCycles(adjacencyOf(ring(length), true), true), undefined);
    const shorter = 1_000;
    assert.deepEqual(
      simpleCycles(adjacencyOf(ring(shorter), true), true)?.map((cycle) => cycle.length),
      [shorter],
    );
  });

  it("answers #NUM! past the cycle cap", () => {
    const complete = completePairs(9);
    const list: EdgeList = { nodes: [...new Set(complete.flat())], edges: complete.map(([from, to]) => ({ from, to, weight: 1 })), weighted: false };
    assert.equal(simpleCycles(adjacencyOf(list, false), false), undefined);
    const rows = complete.map(([from, to]): StoredCellValue[] => [from, to]);
    assert.deepEqual(spilledBeside(`=GRAPH.CYCLES(A1:B${rows.length})`, rows), [["#NUM!"]]);
  });

  it("compares labels as Python does", () => {
    assert.ok(compareLabels(2, 10) < 0);
    assert.ok(compareLabels("10", "2") < 0);
    assert.ok(compareLabels(10, "1") < 0);
    assert.equal(compareLabels("a", "a"), 0);
    assert.ok(compareLabels("", "\u{10000}") < 0, "code points, not UTF-16 code units");
    assert.ok(compareLabels("\u{10000}", "") > 0);
    assert.ok(compareLabels("ab", "abc") < 0);
    assert.ok(compareLabels("abc", "ab") > 0);
  });
});

describe("Python's sum, as networkx's degrees and modularity use it", () => {
  it("compensates as CPython 3.12 and later do", () => {
    const tenth = 0.1;
    assert.equal(pythonSum(Array.from({ length: 10 }, () => tenth)), 1);
    assert.equal(pythonSum([0.1, 0.2, 0.3]), 0.6);
    assert.equal(pythonSum([1e16, 1, -1e16]), 1);
    assert.equal(pythonSum([1e308, 1e308, -1e308]), Infinity);
    assert.equal(pythonSum([]), 0);
  });
});

/** n nodes, each with a self-loop and nothing else: exactly n cycles in a couple of steps each. */
function selfLoops(count: number): EdgeList {
  const nodes = Array.from({ length: count }, (_unused, at) => at);
  return { nodes, edges: nodes.map((node) => ({ from: node, to: node, weight: 1 })), weighted: false };
}

/** Node 0, a chain of `length` later-numbered nodes, then `levels` two-way choices back to 0: 2^levels cycles of
 *  length + 2·levels + 1 nodes, found in few steps because the chain's nodes cannot start a walk into the choices. */
function chainThenChoices(length: number, levels: number): EdgeList {
  const chainNode = (at: number): number => 1 + 3 * levels + at;
  const joint = (level: number): number => (level < 0 ? chainNode(length - 1) : 3 + 3 * level);
  const pairs: [number, number][] = [
    [0, chainNode(0)],
    ...Array.from({ length: length - 1 }, (_unused, at): [number, number] => [chainNode(at), chainNode(at + 1)]),
  ];
  Array.from({ length: levels }, (_unused, level) => [1 + 3 * level, 2 + 3 * level]).forEach(([a = 0, b = 0], level) =>
    pairs.push([joint(level - 1), a], [joint(level - 1), b], [a, joint(level)], [b, joint(level)]),
  );
  pairs.push([joint(levels - 1), 0]);
  const nodes = Array.from({ length: chainNode(length) }, (_unused, at) => at);
  return { nodes, edges: pairs.map(([from, to]) => ({ from, to, weight: 1 })), weighted: false };
}

describe("GRAPH.CYCLES bounds", () => {
  it("lists exactly MAX_CYCLES cycles and refuses one more", () => {
    assert.equal(simpleCycles(adjacencyOf(selfLoops(MAX_CYCLES), true), true)?.length, MAX_CYCLES);
    assert.equal(simpleCycles(adjacencyOf(selfLoops(MAX_CYCLES + 1), true), true), undefined);
  });

  it("walks exactly MAX_STEPS steps and refuses one more", () => {
    const chainLength = 2_000;
    const chainSteps = (chainLength * (chainLength - 1)) / 2;
    const loopsToFill = MAX_STEPS - chainSteps;
    const withLoops = (loops: number): EdgeList => {
      const line = chain(chainLength);
      const extra = selfLoops(loops);
      return {
        nodes: [...line.nodes, ...extra.nodes.map((_node, at) => chainLength + at)],
        edges: [...line.edges, ...extra.edges.map((edge) => ({ ...edge, from: chainLength + edge.from, to: chainLength + edge.to }))],
        weighted: false,
      };
    };
    assert.equal(simpleCycles(adjacencyOf(withLoops(loopsToFill), true), true)?.length, loopsToFill);
    assert.equal(simpleCycles(adjacencyOf(withLoops(loopsToFill + 1), true), true), undefined);
  });

  it("refuses long cycles whose nodes together pass MAX_CYCLE_NODES, under the cycle and step caps", () => {
    const levels = 13;
    const [short, long] = [50, 150];
    const cycleLength = (length: number): number => length + 2 * levels + 1;
    assert.ok(2 ** levels * cycleLength(short) <= MAX_CYCLE_NODES && 2 ** levels * cycleLength(long) > MAX_CYCLE_NODES);
    const fits = simpleCycles(adjacencyOf(chainThenChoices(short, levels), true), true);
    assert.equal(fits?.length, 2 ** levels);
    assert.ok(fits?.every((cycle) => cycle.length === cycleLength(short)));
    assert.equal(simpleCycles(adjacencyOf(chainThenChoices(long, levels), true), true), undefined);
  });

  it("keeps exactly MAX_CYCLE_NODES nodes across its cycles and refuses one more", () => {
    const exact = [chainThenChoices(95, 13), chainThenChoices(7, 5)];
    const found = simpleCycles(adjacencyOf(disjoint(exact), true), true);
    assert.equal(
      found?.reduce((total, cycle) => total + cycle.length, 0),
      MAX_CYCLE_NODES,
    );
    assert.equal(simpleCycles(adjacencyOf(disjoint([...exact, selfLoops(1)]), true), true), undefined);
  });
});

/** The graphs side by side, each one's nodes numbered after the previous ones'. */
function disjoint(lists: readonly EdgeList[]): EdgeList {
  return lists.reduce<EdgeList>(
    (union, list) => {
      const offset = union.nodes.length;
      return {
        nodes: [...union.nodes, ...list.nodes.map((_node, at) => offset + at)],
        edges: [...union.edges, ...list.edges.map((edge) => ({ ...edge, from: offset + edge.from, to: offset + edge.to }))],
        weighted: false,
      };
    },
    { nodes: [], edges: [], weighted: false },
  );
}

/** `triangles` disjoint triangles (coefficient 1), then `prisms` disjoint triangular prisms (coefficient 1/3). */
function trianglesThenPrisms(triangleCount: number, prismCount: number): EdgeList {
  const triangle = (first: number): [number, number][] => [
    [first, first + 1],
    [first + 1, first + 2],
    [first, first + 2],
  ];
  const prism = (first: number): [number, number][] => [
    ...triangle(first),
    ...triangle(first + 3),
    [first, first + 3],
    [first + 1, first + 4],
    [first + 2, first + 5],
  ];
  const offset = 3 * triangleCount;
  const pairs = [
    ...Array.from({ length: triangleCount }, (_unused, at) => triangle(3 * at)).flat(),
    ...Array.from({ length: prismCount }, (_unused, at) => prism(offset + 6 * at)).flat(),
  ];
  const nodes = Array.from({ length: offset + 6 * prismCount }, (_unused, at) => at);
  return { nodes, edges: pairs.map(([from, to]) => ({ from, to, weight: 1 })), weighted: false };
}

describe("GRAPH structure as Python orders and sums", () => {
  it("orders logicals as Python's 0 and 1 among numbers, before text", () => {
    assert.ok(compareLabels(true, 2) < 0);
    assert.ok(compareLabels(false, 0.5) < 0);
    assert.ok(compareLabels(2, true) > 0);
    assert.ok(compareLabels(1, true) < 0, "a tie Python cannot tell apart: the number first");
    assert.ok(compareLabels(true, "a") < 0);
    const ring: StoredCellValue[][] = [
      [true, 2],
      [2, 3],
      [3, 4],
      [4, true],
    ];
    assert.deepEqual(spilledBeside("=GRAPH.COMMUNITIES(A1:B4, 1.5)", ring), [
      [true, 1],
      [2, 1],
      [3, 2],
      [4, 2],
    ]);
  });

  it("averages clustering with Python's sum, as networkx does", () => {
    const [triangleCount, prismCount] = [1000, 500];
    const pythonMean = 0.6666666666666666;
    assert.equal(averageClustering(adjacencyOf(trianglesThenPrisms(triangleCount, prismCount), false)), pythonMean);
  });

  it("refuses cycles that fit every search bound but not the sheet", () => {
    const [loops, ringLength] = [MAX_CYCLES - 1, 105];
    const rows: StoredCellValue[][] = [
      ...Array.from({ length: loops }, (_unused, at): StoredCellValue[] => [`s${at}`, `s${at}`]),
      ...Array.from({ length: ringLength }, (_unused, at): StoredCellValue[] => [`r${at}`, `r${(at + 1) % ringLength}`]),
    ];
    assert.deepEqual(spilledBeside(`=GRAPH.CYCLES(A1:B${rows.length}, TRUE)`, rows), [["#NUM!"]]);
    assert.equal(simpleCycles(adjacencyOf(selfLoops(loops), true), true)?.length, loops);
  });
});

describe("GRAPH structure at sheet size", () => {
  it("refuses a node table past the sheet's cells, and answers one that fits", () => {
    const fitting = MAX_TABLE_CELLS / 2;
    const nodes = (count: number): number[] => Array.from({ length: count }, (_unused, at) => at);
    assert.equal(nodeTable(nodes(fitting + 1), []), NUM_ERROR);
    const table = nodeTable(nodes(fitting), [7]);
    assert.ok(Array.isArray(table));
    assert.equal(table.length, fitting);
    assert.deepEqual(
      [table[0], table[1]],
      [
        [0, 7],
        [1, 0],
      ],
    );
    assert.deepEqual(nodeTable([], []), []);
  });

  it("counts a star's triangles without comparing every pair of leaves", () => {
    const leaves = 200_000;
    const star: EdgeList = {
      nodes: Array.from({ length: leaves + 1 }, (_unused, at) => at),
      edges: Array.from({ length: leaves }, (_unused, at) => ({ from: 0, to: at + 1, weight: 1 })),
      weighted: false,
    };
    assert.ok(triangles(adjacencyOf(star, false)).every((count) => count === 0));
  });
});

describe("GRAPH structure answers sized before they are built", () => {
  it("fits rows to the sheet's cells, building none when they do not fit", () => {
    const half = MAX_TABLE_CELLS / 2;
    assert.ok(nodeTableFits(half) && !nodeTableFits(half + 1));
    assert.equal(
      fittedRows(half + 1, 2, () => assert.fail("no row is built past the bound")),
      NUM_ERROR,
    );
    assert.equal(
      fittedRows(MAX_TABLE_CELLS + 1, 1, () => assert.fail("no row is built past the bound")),
      NUM_ERROR,
    );
    assert.equal(
      fittedRows(1, MAX_TABLE_COLUMNS + 1, () => assert.fail("no row is built past the bound")),
      NUM_ERROR,
    );
    assert.deepEqual(
      fittedRows(1, MAX_TABLE_COLUMNS, () => []),
      [[]],
    );
    assert.deepEqual(
      fittedRows(2, 2, (at) => [at, at * 2]),
      [
        [0, 0],
        [1, 2],
      ],
    );
  });

  it("numbers communities by their earliest node, however large a community is", () => {
    const size = 500_000;
    const lone = 3;
    const big = Array.from({ length: size }, (_unused, at) => size - 1 - at).filter((node) => node !== lone);
    const numbers = communityNumbers(size, [[lone], big]);
    assert.equal(numbers[0], 1);
    assert.equal(numbers[size - 1], 1);
    assert.equal(numbers[lone], 2);
    assert.deepEqual(communityNumbers(4, [[3, 1], [2], [0]]), [1, 2, 3, 2]);
  });

  it("scores modularity in one pass per grouping: many communities, and one holding every edge", () => {
    const loops = selfLoops(100_000);
    const alone = loops.nodes.map((_node, at) => at + 1);
    assert.ok(Number.isFinite(modularity(loops.nodes.length, loops.edges, alone, 1)));
    forTrials(baseSeed + 2, TRIALS, (random) => {
      const list = randomGraph(random);
      const edges = collapsedEdges(list.edges, false);
      const together = list.nodes.map(() => 1);
      assert.ok(Math.abs(modularity(list.nodes.length, edges, together, 1)) < 1e-12, "one community at resolution 1 scores 0");
    });
  });
});

const LABEL_POOL: StoredCellValue[] = [0, 1, 2, -3, 0.5, 10, true, false, "a", "b", "B", "ab", "", "\u{10000}", "10", "2", "", " "];

describe("GRAPH.COMMUNITIES ties broken by label rank", () => {
  it("ranks labels in the order compareLabels gives, over generated label sets", () => {
    forTrials(baseSeed + 3, TRIALS, (random) => {
      const labels = LABEL_POOL.filter(() => random() < 0.6);
      const rank = labelRanks(labels);
      labels.forEach((left, at) =>
        labels.forEach((right, other) => assert.equal(Math.sign((rank[at] ?? 0) - (rank[other] ?? 0)), Math.sign(compareLabels(left, right)))),
      );
    });
  });

  it("breaks many ties among long text labels without comparing the text again", () => {
    const pairs = 1_000;
    const longLabel = (at: number): string => `${"x".repeat(999)}${String.fromCodePoint(0x4e00 + at)}`;
    const labels = Array.from({ length: 2 * pairs }, (_unused, at) => longLabel(at));
    const edges = Array.from({ length: pairs }, (_unused, at) => ({ from: 2 * at, to: 2 * at + 1, weight: 1 }));
    const numbers = greedyCommunities(labels, edges, 1);
    assert.deepEqual(numbers?.slice(0, 4), [1, 1, 2, 2]);
  });
});

describe("GRAPH.COMMUNITIES weights that cannot be scored", () => {
  it("keeps a zero-weight edge among positive ones and merges on a zero gain, as networkx does", () => {
    const edges: StoredCellValue[][] = [
      ["a", "b", 1],
      ["b", "c", 0],
    ];
    assert.deepEqual(spilledBeside("=GRAPH.COMMUNITIES(A1:C2)", edges), [
      ["a", 1],
      ["b", 1],
      ["c", 1],
    ]);
    assert.deepEqual(spilledBeside('=GRAPH.COMMUNITIES(A1:C2, 1, "modularity")', edges), [[0]]);
  });
  it("refuses a total whose reciprocal or itself overflows, rather than answering from NaN gains", () => {
    const tiny: StoredCellValue[][] = [["a", "b", 1e-310]];
    assert.deepEqual(spilledBeside("=GRAPH.COMMUNITIES(A1:C1)", tiny), [["#NUM!"]]);
    assert.deepEqual(spilledBeside('=GRAPH.COMMUNITIES(A1:C1, 1, "modularity")', tiny), [["#NUM!"]]);
    const edge = (weight: number): Edge[] => [{ from: 0, to: 1, weight }];
    assert.equal(weightRefusal(2, edge(1e-310)), "extreme");
    assert.equal(weightRefusal(2, edge(Number.MAX_VALUE)), "extreme");
    assert.equal(weightRefusal(2, edge(0)), "zero");
    assert.equal(weightRefusal(2, edge(1e-300)), undefined);
    assert.equal(weightRefusal(2, edge(1e300)), undefined);
    assert.equal(greedyCommunities(["a", "b"], edge(1e-310), 1), undefined);
  });

  it("refuses modularity where squaring the degree sum overflows or underflows, as networkx raises there", () => {
    const loops = (weight: number): StoredCellValue[][] => [
      ["a", "a", weight],
      ["b", "b", weight],
    ];
    assert.deepEqual(spilledBeside('=GRAPH.COMMUNITIES(A1:C2, 1, "modularity")', loops(4e153)), [["#NUM!"]]);
    assert.deepEqual(spilledBeside('=GRAPH.COMMUNITIES(A1:C2, 1, "modularity")', loops(1e153)), [[0.5]]);
    const pairs = (weight: number): StoredCellValue[][] => [
      ["a", "b", weight],
      ["c", "d", weight],
    ];
    assert.deepEqual(spilledBeside('=GRAPH.COMMUNITIES(A1:C2, 1, "modularity")', pairs(1e-200)), [["#NUM!"]]);
    assert.deepEqual(spilledBeside('=GRAPH.COMMUNITIES(A1:C2, 1, "modularity")', pairs(1e-150)), [[0.5]]);
    const pairEdges = (weight: number): Edge[] => [
      { from: 0, to: 1, weight },
      { from: 2, to: 3, weight },
    ];
    assert.ok(modularityRefused(4, pairEdges(1e-200)) && modularityRefused(4, pairEdges(4e153)));
    assert.ok(!modularityRefused(4, pairEdges(1e-150)) && !modularityRefused(4, pairEdges(1)));
    assert.deepEqual(spilledBeside('=GRAPH.COMMUNITIES(A1:C1, 1, "modularity")', [["a", "b", 1e-155]]), [["#NUM!"]]);
    assert.ok(modularityRefused(2, [{ from: 0, to: 1, weight: 1e-155 }]) && !modularityRefused(2, [{ from: 0, to: 1, weight: 1e-150 }]));
    assert.deepEqual(spilledBeside("=GRAPH.COMMUNITIES(A1:C2)", loops(4e153)), [
      ["a", 1],
      ["b", 2],
    ]);
  });
});

describe("GRAPH structure refusals", () => {
  it("refuses a part not in the list, a negative weight, and passes on an error cell", () => {
    assert.deepEqual(spilledBeside(`=GRAPH.CLUSTERING(${RANGE}, "squares")`, TWO_TRIANGLES), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside(`=GRAPH.BRIDGES(${RANGE}, "nodes")`, TWO_TRIANGLES), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside(`=GRAPH.COMMUNITIES(${RANGE}, 1, "sizes")`, TWO_TRIANGLES), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside(`=GRAPH.COMMUNITIES(${RANGE}, "x")`, TWO_TRIANGLES), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=GRAPH.COMMUNITIES(A1:C1)", [["a", "b", 0]]), [["#DIV/0!"]]);
    assert.deepEqual(
      spilledBeside("=GRAPH.COMMUNITIES(A1:C2)", [
        ["a", "b", -1],
        ["b", "c", 1],
      ]),
      [["#NUM!"]],
    );
    assert.deepEqual(
      spilledBeside("=GRAPH.CYCLES(A1:B2)", [
        ["a", "b"],
        ["b", "=NA()"],
      ]),
      [["#N/A"]],
    );
    assert.deepEqual(spilledBeside("=GRAPH.CLUSTERING(A1:B1)", [["", ""]]), [["#N/A"]]);
  });
});

describe("GRAPH structure refusal order", () => {
  const withError: StoredCellValue[][] = [
    ["a", "b"],
    ["b", "=NA()"],
  ];
  const negative: StoredCellValue[][] = [
    ["a", "b", -1],
    ["b", "c", 0],
  ];

  it("reads the edges first, then each argument in order, then the weights", () => {
    assert.deepEqual(spilledBeside('=GRAPH.COMMUNITIES(A1:B2, "x", "sizes")', withError), [["#N/A"]]);
    assert.deepEqual(spilledBeside('=GRAPH.COMMUNITIES(A1:C2, "x", "sizes")', negative), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside('=GRAPH.COMMUNITIES(A1:C2, 1, "sizes")', negative), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=GRAPH.COMMUNITIES(A1:C2, 1)", negative), [["#NUM!"]]);
    assert.deepEqual(spilledBeside('=GRAPH.CYCLES(A1:B2, "x")', withError), [["#N/A"]]);
    assert.deepEqual(spilledBeside('=GRAPH.CYCLES(A1:B1, "x")', withError.slice(0, 1)), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside('=GRAPH.BRIDGES(A1:B2, "nodes")', withError), [["#N/A"]]);
    assert.deepEqual(spilledBeside('=GRAPH.CLUSTERING(A1:B2, "squares")', withError), [["#N/A"]]);
  });
});

function chain(length: number): EdgeList {
  const nodes = Array.from({ length }, (_unused, at) => at);
  return { nodes, edges: nodes.slice(1).map((to) => ({ from: to - 1, to, weight: 1 })), weighted: false };
}

/** A chain closed back to its first node: one cycle, walked from every start in about length² / 2 steps. */
function ring(length: number): EdgeList {
  const line = chain(length);
  return { ...line, edges: [...line.edges, { from: length - 1, to: 0, weight: 1 }] };
}

const envSeed = Number(process.env["GRAPH_STRUCTURE_SEED"]);
const baseSeed = Number.isInteger(envSeed) ? envSeed : 20261214;
const TRIALS = 200;

function randomGraph(random: Random): EdgeList {
  const size = pick(random, [2, 4, 6, 9, 12]);
  const count = pick(random, [1, size, 2 * size]);
  const edges: Edge[] = Array.from({ length: count }, () => ({
    from: Math.floor(random() * size),
    to: Math.floor(random() * size),
    weight: pick(random, [1, 2, 0.5]),
  }));
  const used = [...new Set(edges.flatMap(({ from, to }) => [from, to]))].toSorted((a, b) => a - b);
  const renumber = (node: number): number => used.indexOf(node);
  return { nodes: used, edges: edges.map((edge) => ({ ...edge, from: renumber(edge.from), to: renumber(edge.to) })), weighted: true };
}

const componentCount = (list: EdgeList): number => new Set(componentNumbers(adjacencyOf(list, false))).size;

describe(`GRAPH structure over generated graphs (seed ${baseSeed})`, () => {
  it("merges only when modularity does not fall, keeps coefficients in [0, 1]", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const list = randomGraph(random);
      const edges = collapsedEdges(list.edges, false);
      const found = greedyCommunities(list.nodes, edges, 1);
      assert.ok(found, "positive weights have a total");
      const alone = list.nodes.map((_node, at) => at + 1);
      assert.ok(modularity(list.nodes.length, edges, found, 1) >= modularity(list.nodes.length, edges, alone, 1) - 1e-12);
      const adjacency = adjacencyOf(list, false);
      [...clustering(adjacency), transitivity(adjacency)].forEach((value) => assert.ok(value >= 0 && value <= 1 + 1e-12, String(value)));
    });
  });

  it("disconnects the graph at each bridge, and only there; walks a cycle round each row", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const list = randomGraph(random);
      const cuts = cutsOf(adjacencyOf(list, false));
      const before = componentCount(list);
      list.edges.forEach(({ from, to }) => {
        const without = {
          ...list,
          edges: list.edges.filter((edge) => !(Math.min(edge.from, edge.to) === Math.min(from, to) && Math.max(edge.from, edge.to) === Math.max(from, to))),
        };
        const isBridge = cuts.bridges.some(([a, b]) => a === Math.min(from, to) && b === Math.max(from, to));
        assert.equal(from !== to && componentCount(without) > before, isBridge);
      });
      const cycles = simpleCycles(adjacencyOf(list, true), true);
      assert.ok(cycles, "a dozen nodes stay inside every bound");
      cycles.forEach((cycle) =>
        cycle.forEach((node, at) => assert.ok(list.edges.some(({ from, to }) => from === node && to === (cycle[(at + 1) % cycle.length] ?? -1)))),
      );
    });
  });
});
