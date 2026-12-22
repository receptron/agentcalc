// GRAPH.MAXFLOW, GRAPH.MINCUT, GRAPH.MATCHING and ASSIGNMENT: worked examples, the refusals, and the pure rules
// checked on generated inputs against brute force (every matching, every assignment, every cut).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside, spilledColumnBeside } from "./formulaAnswers.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { linearSumAssignment, assignmentCost } from "../../src/engine/functions/assignment-math.ts";
import { maxWeightMatching, type WeightedEdge } from "../../src/engine/functions/matching-math.ts";
import { maxFlow, type Arc } from "../../src/engine/functions/max-flow-math.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

const NETWORK_FLOWS_SEED = 20261222;
const TRIALS = 300;
const AGREEMENT = 1e-9;
const VALUES = [0, 1, 2, 3, 0.5, 1.5, 5, -1];

const PIPES: StoredCellValue[][] = [
  ["plant", "a", 3],
  ["plant", "b", 2],
  ["a", "b", 1],
  ["a", "store", 2],
  ["b", "store", 3],
];

describe("network flows: worked examples", () => {
  it("answers the flow value, the flows and the cut", () => {
    assert.deepEqual(spilledBeside('=GRAPH.MAXFLOW(A1:C5, "plant", "store")', PIPES), [[5]]);
    assert.deepEqual(spilledBeside('=GRAPH.MINCUT(A1:C5, "plant", "store")', PIPES), [
      ["a", "store", 2],
      ["b", "store", 3],
    ]);
    assert.deepEqual(spilledBeside('=GRAPH.MINCUT(A1:C5, "plant", "store", "side")', PIPES), [["plant"], ["a"], ["b"]]);
    assert.deepEqual(spilledBeside('=GRAPH.MINCUT(A1:C5, "plant", "store", "value")', PIPES), [[5]]);
    assert.deepEqual(spilledBeside('=GRAPH.MAXFLOW(A1:C5, "plant", "store", "value")', PIPES), [[5]]);
    assert.deepEqual(spilledBeside('=GRAPH.MINCUT(A1:C5, "plant", "store", "edges")', PIPES), spilledBeside('=GRAPH.MINCUT(A1:C5, "plant", "store")', PIPES));
    const flows = spilledBeside('=GRAPH.MAXFLOW(A1:C5, "plant", "store", "flows")', PIPES);
    assert.equal(
      flows.filter((row) => row[1] === "store").reduce((total, row) => total + Number(row[2]), 0),
      5,
    );
  });

  it("adds parallel capacities, reads two columns as capacity 1, and answers 0 for an unreachable sink", () => {
    const twice: StoredCellValue[][] = [
      ["s", "t", 2],
      ["s", "t", 3],
      ["t", "u", 1],
    ];
    assert.deepEqual(spilledBeside('=GRAPH.MAXFLOW(A1:C3, "s", "t")', twice), [[5]]);
    assert.deepEqual(spilledBeside('=GRAPH.MAXFLOW(A1:C3, "u", "s")', twice), [[0]]);
    assert.deepEqual(spilledBeside('=GRAPH.MAXFLOW(A1:C3, "u", "s", "flows")', twice), []);
    assert.deepEqual(spilledBeside('=GRAPH.MAXFLOW(A1:B3, "s", "t")', twice), [[2]]);
  });
});

describe("ASSIGNMENT and GRAPH.MATCHING: worked examples", () => {
  it("assigns rows to columns, rectangular either way, and forbids an inf pair", () => {
    assert.deepEqual(
      spilledColumnBeside("=ASSIGNMENT(A1:C3)", [
        [4, 1, 3],
        [2, 0, 5],
        [3, 2, 2],
      ]),
      [2, 1, 3, 5],
    );
    assert.deepEqual(
      spilledColumnBeside("=ASSIGNMENT(A1:B3, TRUE)", [
        [1, 2],
        [3, 5],
        [6, 4],
      ]),
      ["", 2, 1, 11],
    );
    assert.deepEqual(spilledColumnBeside("=ASSIGNMENT(A1:C1)", [[3, 1, 2]]), [2, 1]);
    assert.deepEqual(
      spilledColumnBeside("=ASSIGNMENT(A1:B2)", [
        [1, "inf"],
        ["inf", 2],
      ]),
      [1, 2, 3],
    );
    assert.deepEqual(
      spilledColumnBeside("=ASSIGNMENT(A1:B2)", [
        [1, "inf"],
        [2, "inf"],
      ]),
      ["#N/A"],
    );
  });

  it("matches as networkx's example does", () => {
    const edges: StoredCellValue[][] = [
      [1, 2, 6],
      [1, 3, 2],
      [2, 3, 1],
      [2, 4, 7],
      [3, 5, 9],
      [4, 5, 3],
    ];
    assert.deepEqual(spilledBeside("=GRAPH.MATCHING(A1:C6)", edges), [
      [2, 4, 7],
      [3, 5, 9],
    ]);
    const path: StoredCellValue[][] = [
      ["a", "b", 1],
      ["b", "c", 3],
      ["c", "d", 1],
    ];
    assert.deepEqual(spilledBeside("=GRAPH.MATCHING(A1:C3)", path), [["b", "c", 3]]);
    assert.deepEqual(spilledBeside("=GRAPH.MATCHING(A1:C3, TRUE)", path), [
      ["a", "b", 1],
      ["c", "d", 1],
    ]);
    assert.deepEqual(spilledBeside("=GRAPH.MATCHING(A1:C1)", [["a", "a", 4]]), []);
  });
});

// networkx's own test_matching.py cases that relabel and expand blossoms, edges in their original order.
const BLOSSOM_BASE: [number, number, number][] = [
  [1, 2, 45],
  [1, 5, 45],
  [2, 3, 50],
  [3, 4, 45],
  [4, 5, 50],
  [1, 6, 30],
  [3, 9, 35],
];
const NASTY_BLOSSOMS: { name: string; edges: [number, number, number][]; pairs: [number, number][] }[] = [
  {
    name: "nasty_blossom1",
    edges: [...BLOSSOM_BASE, [4, 8, 35], [5, 7, 26], [9, 10, 5]],
    pairs: [
      [1, 6],
      [2, 3],
      [4, 8],
      [5, 7],
      [9, 10],
    ],
  },
  {
    name: "nasty_blossom2",
    edges: [...BLOSSOM_BASE, [4, 8, 26], [5, 7, 40], [9, 10, 5]],
    pairs: [
      [1, 6],
      [2, 3],
      [4, 8],
      [5, 7],
      [9, 10],
    ],
  },
  {
    name: "nasty_blossom_least_slack",
    edges: [...BLOSSOM_BASE, [4, 8, 28], [5, 7, 26], [9, 10, 5]],
    pairs: [
      [1, 6],
      [2, 3],
      [4, 8],
      [5, 7],
      [9, 10],
    ],
  },
  {
    name: "nasty_blossom_augmenting",
    edges: [
      [1, 2, 45],
      [1, 7, 45],
      [2, 3, 50],
      [3, 4, 45],
      [4, 5, 95],
      [4, 6, 94],
      [5, 6, 94],
      [6, 7, 50],
      [1, 8, 30],
      [3, 11, 35],
      [5, 9, 36],
      [7, 10, 26],
      [11, 12, 5],
    ],
    pairs: [
      [1, 8],
      [2, 3],
      [4, 6],
      [5, 9],
      [7, 10],
      [11, 12],
    ],
  },
];

describe("network flows: blanks, negative weights and competing errors", () => {
  it("refuses a blank cost or a row blank in its capacity", () => {
    assert.deepEqual(spilledColumnBeside("=ASSIGNMENT(A1:B1)", [[1, ""]]), ["#VALUE!"]);
    const blankCapacity: StoredCellValue[][] = [
      ["s", "t", 1],
      ["s", "u", ""],
    ];
    ["GRAPH.MAXFLOW", "GRAPH.MINCUT"].forEach((name) => assert.deepEqual(spilledBeside(`=${name}(A1:C2, "s", "t")`, blankCapacity), [["#VALUE!"]], name));
  });

  it("matches a negative edge only with max_cardinality", () => {
    assert.deepEqual(spilledBeside("=GRAPH.MATCHING(A1:C1)", [[1, 2, -3]]), []);
    assert.deepEqual(spilledBeside("=GRAPH.MATCHING(A1:C1, TRUE)", [[1, 2, -3]]), [[1, 2, -3]]);
  });

  it("answers the table's error before a later argument's", () => {
    const failed: StoredCellValue[][] = [[1, 2, "=NA()"]];
    ["GRAPH.MAXFLOW", "GRAPH.MINCUT"].forEach((name) => assert.deepEqual(spilledBeside(`=${name}(A1:C1, 1/0, 2)`, failed), [["#N/A"]], name));
    assert.deepEqual(spilledBeside("=GRAPH.MATCHING(A1:C1, 1/0)", failed), [["#N/A"]]);
    assert.deepEqual(spilledColumnBeside("=ASSIGNMENT(A1:C1, 1/0)", failed), ["#N/A"]);
  });
});

describe("network flows: later argument errors and empty answers", () => {
  const ONE_EDGE: StoredCellValue[][] = [[1, 2, 3]];

  it("passes on a part's or flag's own error", () => {
    ["GRAPH.MAXFLOW", "GRAPH.MINCUT"].forEach((name) => assert.deepEqual(spilledBeside(`=${name}(A1:C1, 1, 2, NA())`, ONE_EDGE), [["#N/A"]], name));
    assert.deepEqual(spilledBeside("=GRAPH.MATCHING(A1:C1, NA())", ONE_EDGE), [["#N/A"]]);
    assert.deepEqual(spilledColumnBeside("=ASSIGNMENT(A1:C1, NA())", ONE_EDGE), ["#N/A"]);
  });

  it("answers one blank cell for no flow, no cut edge and no matched pair", () => {
    const shape = (call: string): CellValue[][] => spilledBeside(`=ROWS(${call})&"x"&COLUMNS(${call})`, ONE_EDGE);
    assert.deepEqual(shape('GRAPH.MAXFLOW(A1:C1, 2, 1, "flows")'), [["1x1"]]);
    assert.deepEqual(shape("GRAPH.MINCUT(A1:C1, 2, 1)"), [["1x1"]]);
    assert.deepEqual(shape("GRAPH.MATCHING({1,1,4})"), [["1x1"]]);
  });
});

describe("ASSIGNMENT infinity words", () => {
  it('forbids a pair written "+inf" or "-inf", in any case and spacing, either way round', () => {
    [false, true].forEach((maximize) =>
      assert.deepEqual(spilledColumnBeside(`=ASSIGNMENT(A1:C1, ${String(maximize)})`, [["+inf", 2, " -INF "]]), [2, 2], `maximize ${String(maximize)}`),
    );
  });
});

describe("GRAPH.MATCHING on networkx's blossom cases", () => {
  NASTY_BLOSSOMS.forEach(({ name, edges, pairs }) => {
    it(`${name}: the pairs networkx's test expects`, () => {
      const rows = spilledBeside(`=GRAPH.MATCHING(A1:C${edges.length})`, edges);
      const found = rows
        .map(([from, to]) => [Math.min(Number(from), Number(to)), Math.max(Number(from), Number(to))])
        .sort((left, right) => (left[0] ?? 0) - (right[0] ?? 0));
      assert.deepEqual(found, pairs);
    });
  });
});

describe("network flows: refusals", () => {
  it("refuses a negative capacity, source = sink, a missing node and a bad part", () => {
    const negative: StoredCellValue[][] = [
      ["s", "t", -1],
      ["s", "u", 1],
    ];
    assert.deepEqual(spilledBeside('=GRAPH.MAXFLOW(A1:C2, "s", "t")', negative), [["#NUM!"]]);
    assert.deepEqual(spilledBeside('=GRAPH.MINCUT(A1:C5, "plant", "plant")', PIPES), [["#NUM!"]]);
    assert.deepEqual(spilledBeside('=GRAPH.MAXFLOW(A1:C5, "plant", "shop")', PIPES), [["#N/A"]]);
    assert.deepEqual(spilledBeside('=GRAPH.MAXFLOW(A1:C5, "plant", "store", "cut")', PIPES), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside('=GRAPH.MINCUT(A1:C5, "plant", "store", "flows")', PIPES), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside('=GRAPH.MAXFLOW(A1:C5, NA(), "store")', PIPES), [["#N/A"]]);
    ["GRAPH.MAXFLOW", "GRAPH.MINCUT"].forEach((name) => assert.deepEqual(spilledBeside(`=${name}(A1:C1, 1, 2, "bad")`, [[1, 2, "=1/0"]]), [["#DIV/0!"]], name));
    ["GRAPH.MAXFLOW", "GRAPH.MINCUT"].forEach((name) => {
      assert.deepEqual(spilledBeside(`=${name}(A1:C5, "plant", 1/0, "bad")`, PIPES), [["#DIV/0!"]], name);
      assert.deepEqual(spilledBeside(`=${name}(A1:C5, 1/0, "shop")`, PIPES), [["#DIV/0!"]], name);
    });
  });

  it("refuses a cost that is no number or infinity word, and passes an error cell on", () => {
    assert.deepEqual(spilledColumnBeside("=ASSIGNMENT(A1:B1)", [[1, "x"]]), ["#VALUE!"]);
    assert.deepEqual(spilledColumnBeside("=ASSIGNMENT(A1:B1)", [[1, true]]), ["#VALUE!"]);
    assert.deepEqual(spilledColumnBeside("=ASSIGNMENT(A1:B1)", [[1, "=1/0"]]), ["#DIV/0!"]);
    assert.deepEqual(spilledColumnBeside('=ASSIGNMENT({1,2}, "maybe")', [[0]]), ["#VALUE!"]);
  });
});

const randomWhole = (random: Random, below: number): number => Math.floor(random() * below);
const valueOf = (random: Random): number => VALUES[randomWhole(random, VALUES.length)] ?? 0;

/** The best total weight over every matching (with `maxCardinality`, over those of most pairs), by recursion. */
function bruteMatching(nodeCount: number, edges: readonly WeightedEdge[], maxCardinality: boolean): [number, number] {
  const best = (from: number, used: ReadonlySet<number>): [number, number] => {
    if (from === edges.length) return [0, 0];
    const skip = best(from + 1, used);
    const edge = edges[from] ?? { from: 0, to: 0, weight: 0 };
    if (used.has(edge.from) || used.has(edge.to)) return skip;
    const [pairs, weight] = best(from + 1, new Set([...used, edge.from, edge.to]));
    const take: [number, number] = [pairs + 1, weight + edge.weight];
    const takeWins = maxCardinality ? take[0] > skip[0] || (take[0] === skip[0] && take[1] > skip[1]) : take[1] > skip[1];
    return takeWins ? take : skip;
  };
  return nodeCount < 0 ? [0, 0] : best(0, new Set());
}

function randomEdges(random: Random, nodeCount: number, edgeCount: number): WeightedEdge[] {
  const seen = new Set<string>();
  return Array.from({ length: edgeCount }, () => [randomWhole(random, nodeCount), randomWhole(random, nodeCount)]).flatMap(([from = 0, to = 0]) => {
    const key = `${Math.min(from, to)},${Math.max(from, to)}`;
    if (from === to || seen.has(key)) return [];
    seen.add(key);
    return [{ from, to, weight: valueOf(random) }];
  });
}

describe("network flows: generated inputs against brute force", () => {
  it("matches with the best weight, and the most pairs first with max_cardinality", () => {
    forTrials(NETWORK_FLOWS_SEED, TRIALS, (random) => {
      const nodeCount = 2 + randomWhole(random, 8);
      const edges = randomEdges(random, nodeCount, randomWhole(random, 14));
      [false, true].forEach((maxCardinality) => {
        const mate = maxWeightMatching(nodeCount, edges, maxCardinality);
        mate.forEach((other, node) => assert.ok(other === -1 || mate[other] === node, "mates agree"));
        const chosen = edges.filter(({ from, to }) => mate[from] === to);
        const [pairs, weight] = bruteMatching(nodeCount, edges, maxCardinality);
        if (maxCardinality) assert.equal(chosen.length, pairs);
        assert.ok(Math.abs(chosen.reduce((total, edge) => total + edge.weight, 0) - weight) <= AGREEMENT, JSON.stringify({ edges, maxCardinality }));
      });
    });
  });

  it("assigns at the least cost over every assignment", () => {
    forTrials(NETWORK_FLOWS_SEED, TRIALS, (random) => {
      const [rows, columns] = [1 + randomWhole(random, 5), 1 + randomWhole(random, 5)];
      const costs = Array.from({ length: rows }, () => Array.from({ length: columns }, () => (random() < 0.15 ? Infinity : valueOf(random))));
      const maximize = random() < 0.5;
      const answer = linearSumAssignment(costs, maximize);
      const best = bruteAssignment(costs, maximize);
      if (best === undefined) return assert.equal(answer, undefined);
      assert.ok(answer !== undefined && Math.abs(assignmentCost(costs, answer) - best) <= AGREEMENT, JSON.stringify({ costs, maximize }));
    });
  });

  it("answers a flow equal to the least cut over every split of the nodes", () => {
    forTrials(NETWORK_FLOWS_SEED, TRIALS, (random) => {
      const nodeCount = 2 + randomWhole(random, 6);
      const arcs: Arc[] = randomEdges(random, nodeCount, randomWhole(random, 16)).map(({ from, to, weight }) => ({ from, to, capacity: Math.abs(weight) }));
      const flow = maxFlow(nodeCount, arcs, 0, 1);
      assert.ok(Math.abs(flow.value - leastCut(nodeCount, arcs)) <= AGREEMENT, JSON.stringify(arcs));
      assert.ok(flow.sourceSide[0] === true && flow.sourceSide[1] === false);
    });
  });

  it("carries flow down a long chain without running out of stack", () => {
    const length = 20000;
    const arcs: Arc[] = Array.from({ length }, (_unused, at) => ({ from: at, to: at + 1, capacity: 1 + (at % 3) }));
    assert.equal(maxFlow(length + 1, arcs, 0, length).value, 1);
  });
});

/** The least cost (greatest with `maximize`) over every way of giving the shorter side distinct partners; undefined when none is finite. */
function bruteAssignment(costs: readonly (readonly number[])[], maximize: boolean): number | undefined {
  const tall = costs.length > (costs[0]?.length ?? 0);
  const matrix = tall ? (costs[0] ?? []).map((_cell, column) => costs.map((row) => row[column] ?? Infinity)) : costs;
  const sign = maximize ? -1 : 1;
  const best = (row: number, used: ReadonlySet<number>): number => {
    if (row === matrix.length) return 0;
    return (matrix[row] ?? []).reduce(
      (least, cost, column) => (used.has(column) || cost === Infinity ? least : Math.min(least, sign * cost + best(row + 1, new Set([...used, column])))),
      Infinity,
    );
  };
  const total = best(0, new Set());
  return total === Infinity ? undefined : sign * total;
}

/** The least capacity over every split with node 0 on one side and node 1 on the other. */
function leastCut(nodeCount: number, arcs: readonly Arc[]): number {
  const splits = 2 ** (nodeCount - 2);
  return Array.from({ length: splits }, (_unused, mask) => {
    const sourceSide = (node: number): boolean => node === 0 || (node > 1 && ((mask >> (node - 2)) & 1) === 1);
    return arcs.reduce((total, arc) => total + (sourceSide(arc.from) && !sourceSide(arc.to) ? arc.capacity : 0), 0);
  }).reduce((least, cut) => Math.min(least, cut), Infinity);
}
