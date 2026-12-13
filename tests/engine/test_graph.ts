// GRAPH.* against networkx 3.7 (tests/tools/generate_graph_reference.py), the argument rules, and generated
// graphs checked for what must hold whichever of several equally short paths, orders or trees is answered.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

const AGREEMENT = 1e-10;
const MEASURES = ["degree", "betweenness", "closeness", "pagerank"];

type Node = string | number;
type Row = Node[];

interface Searches {
  pathTotal: number | string;
  distances: [Node, number][];
  centrality: Record<string, [Node, number][]>;
}

interface GraphCase {
  name: string;
  edges: Row[];
  source: Node;
  target: Node;
  components: number[][];
  mstWeight: number;
  mstEdges: number;
  toposort: string;
  undirected: Searches | null;
  directed: Searches | null;
}

const isNode = (value: unknown): value is Node => typeof value === "string" || typeof value === "number";
const isNodeScores = (value: unknown): value is [Node, number][] =>
  Array.isArray(value) && value.every((pair) => Array.isArray(pair) && isNode(pair[0]) && typeof pair[1] === "number");
const field = (value: object, key: string): unknown => Reflect.get(value, key);

const isSearches = (value: unknown): value is Searches | null => {
  if (value === null) return true;
  if (!isObject(value)) return false;
  const centrality = field(value, "centrality");
  const total = field(value, "pathTotal");
  return (
    (typeof total === "number" || typeof total === "string") &&
    isNodeScores(field(value, "distances")) &&
    isObject(centrality) &&
    MEASURES.every((measure) => isNodeScores(field(centrality, measure)))
  );
};

const isGraphCase = (value: unknown): value is GraphCase => {
  if (!isObject(value)) return false;
  const edges = field(value, "edges");
  const components = field(value, "components");
  return (
    typeof field(value, "name") === "string" &&
    Array.isArray(edges) &&
    edges.every((row) => Array.isArray(row) && row.every(isNode)) &&
    isNode(field(value, "source")) &&
    isNode(field(value, "target")) &&
    Array.isArray(components) &&
    components.every((part) => Array.isArray(part) && part.every((at) => typeof at === "number")) &&
    ["mstWeight", "mstEdges"].every((key) => typeof field(value, key) === "number") &&
    typeof field(value, "toposort") === "string" &&
    isSearches(field(value, "undirected")) &&
    isSearches(field(value, "directed"))
  );
};

const literal = (node: Node): string => (typeof node === "number" ? String(node) : `"${node}"`);
const rangeOf = (edges: readonly Row[]): string => `A1:${edges[0]?.length === 3 ? "C" : "B"}${edges.length}`;
// A sheet reads typed "1" as the number 1, so text that looks like a number is written as a formula answering it.
const asTyped = (cell: StoredCellValue): StoredCellValue =>
  typeof cell === "string" && cell.trim() !== "" && Number.isFinite(Number(cell)) ? `="${cell}"` : cell;
const spilled = (formula: string, edges: readonly (readonly StoredCellValue[])[]): CellValue[][] =>
  spilledBeside(
    formula,
    edges.map((row) => row.map(asTyped)),
  );
// The sheet shows an error as its code; an answer that is one cell holding a code is that error.
const errorOf = (answer: CellValue[][]): string | undefined => {
  const cell = answer[0]?.[0];
  if (answer.length !== 1 || answer[0]?.length !== 1) return undefined;
  if (isSpreadsheetErrorValue(cell)) return cell.code;
  return typeof cell === "string" && cell.startsWith("#") ? cell : undefined;
};
const close = (found: unknown, expected: number): boolean =>
  typeof found === "number" && Math.abs(found - expected) <= AGREEMENT * Math.max(1, Math.abs(expected));
const sameNode = (left: unknown, right: unknown): boolean => typeof left === typeof right && left === right;

/** The lightest weight of an edge between two nodes (either way round unless directed); undefined when there is none. */
function lightestEdge(edges: readonly Row[], from: unknown, to: unknown, directed: boolean): number | undefined {
  const weights = edges
    .filter(([source, target]) => (sameNode(source, from) && sameNode(target, to)) || (!directed && sameNode(source, to) && sameNode(target, from)))
    .map((row) => (typeof row[2] === "number" ? row[2] : 1));
  return weights.length === 0 ? undefined : Math.min(...weights);
}

/** Asserts that a GRAPH.PATH answer runs from source to target over edges whose weights sum to its total. */
function assertValidPath(answer: CellValue[][], edges: readonly Row[], ends: [Node, Node], directed: boolean): number {
  const nodes = answer.slice(0, -1).map((row) => row[0]);
  const total = answer.at(-1)?.[0];
  assert.ok(sameNode(nodes[0], ends[0]) && sameNode(nodes.at(-1), ends[1]), `ends ${JSON.stringify(nodes)}`);
  const weights = nodes.slice(1).map((node, at) => lightestEdge(edges, nodes[at], node, directed));
  assert.ok(
    weights.every((weight) => weight !== undefined),
    `a step with no edge in ${JSON.stringify(nodes)}`,
  );
  const sum = weights.reduce<number>((acc, weight) => acc + (weight ?? 0), 0);
  assert.ok(close(total, sum), `total ${String(total)} against ${sum}`);
  return sum;
}

/** Asserts that a GRAPH.TOPOSORT answer lists each node once with every edge pointing forward. */
function assertTopological(answer: CellValue[][], edges: readonly Row[]): void {
  const order = answer.map((row) => row[0]);
  const at = (node: Node): number => order.findIndex((entry) => sameNode(entry, node));
  assert.equal(new Set(order.map((node) => `${typeof node}:${String(node)}`)).size, order.length);
  edges.forEach(([source = "", target = ""]) => assert.ok(at(source) >= 0 && at(source) < at(target), `${String(source)} → ${String(target)}`));
}

/** The partition of node positions a GRAPH.COMPONENTS answer gives, each part sorted, parts by their first node. */
const partitionOf = (answer: CellValue[][]): number[][] => {
  const parts = new Map<unknown, number[]>();
  answer.forEach(([, id], at) => parts.set(id, [...(parts.get(id) ?? []), at]));
  return [...parts.values()].toSorted((left, right) => (left[0] ?? 0) - (right[0] ?? 0));
};

const directedFlag = (directed: boolean): string => (directed ? "TRUE" : "FALSE");

function checkSearches(entry: GraphCase, searches: Searches, directed: boolean): void {
  const range = rangeOf(entry.edges);
  const path = spilled(`=GRAPH.PATH(${range}, ${literal(entry.source)}, ${literal(entry.target)}, ${directedFlag(directed)})`, entry.edges);
  if (typeof searches.pathTotal === "string") assert.equal(errorOf(path), searches.pathTotal);
  else assert.ok(close(assertValidPath(path, entry.edges, [entry.source, entry.target], directed), searches.pathTotal));
  const distances = spilled(`=GRAPH.DISTANCES(${range}, ${literal(entry.source)}, ${directedFlag(directed)})`, entry.edges);
  assert.equal(distances.length, searches.distances.length);
  searches.distances.forEach(([node, distance]) => assert.ok(close(distances.find((row) => sameNode(row[0], node))?.[1], distance), `distance to ${node}`));
  MEASURES.forEach((measure) => {
    const scores = spilled(`=GRAPH.CENTRALITY(${range}, "${measure}", ${directedFlag(directed)})`, entry.edges);
    (searches.centrality[measure] ?? []).forEach(([node, score], at) => {
      assert.ok(sameNode(scores[at]?.[0], node) && close(scores[at]?.[1], score), `${measure} of ${node}: ${String(scores[at]?.[1])} against ${score}`);
    });
  });
}

describe("GRAPH functions against networkx", () => {
  referenceCases("graph-reference.json", isGraphCase).forEach((entry) => {
    const range = rangeOf(entry.edges);
    it(`${entry.name}: components, spanning forest, topological order`, () => {
      assert.deepEqual(partitionOf(spilled(`=GRAPH.COMPONENTS(${range})`, entry.edges)), entry.components);
      const forest = spilled(`=GRAPH.MST(${range})`, entry.edges);
      assert.equal(forest.length, entry.mstEdges);
      assert.ok(
        close(
          forest.reduce((sum, row) => sum + (typeof row[2] === "number" ? row[2] : Number.NaN), 0),
          entry.mstWeight,
        ),
      );
      const order = spilled(`=GRAPH.TOPOSORT(${range})`, entry.edges);
      if (entry.toposort === "valid") assertTopological(order, entry.edges);
      else assert.equal(errorOf(order), entry.toposort);
    });
    [false, true].forEach((directed) => {
      const searches = directed ? entry.directed : entry.undirected;
      it(`${entry.name}: paths, distances and centralities (${directed ? "directed" : "undirected"})`, () => {
        if (searches) checkSearches(entry, searches, directed);
        else {
          assert.equal(
            errorOf(spilled(`=GRAPH.PATH(${range}, ${literal(entry.source)}, ${literal(entry.target)}, ${directedFlag(directed)})`, entry.edges)),
            "#NUM!",
          );
          assert.equal(errorOf(spilled(`=GRAPH.CENTRALITY(${range}, "betweenness", ${directedFlag(directed)})`, entry.edges)), "#NUM!");
        }
      });
    });
  });
});

const TRIANGLE: Row[] = [
  ["a", "b", 1],
  ["b", "c", 2],
  ["a", "c", 4],
];

const cases: [string, StoredCellValue[][], string][] = [
  ["a one-column table", [["a"], ["b"]], "=GRAPH.COMPONENTS(A1:A2)"],
  ["a four-column table", [["a", "b", 1, 2]], "=GRAPH.COMPONENTS(A1:D1)"],
  [
    "a row blank in some cells only",
    [
      ["a", "b"],
      ["c", ""],
    ],
    "=GRAPH.COMPONENTS(A1:B2)",
  ],
  ["a weight that is text", [["a", "b", "x"]], "=GRAPH.MST(A1:C1)"],
  ["a weight left blank in a weighted row", [["a", "b", ""]], "=GRAPH.MST(A1:C1)"],
  ["a measure not in the list", TRIANGLE, '=GRAPH.CENTRALITY(A1:C3, "eigenvector")'],
];

describe("GRAPH argument rules", () => {
  cases.forEach(([name, rows, formula]) => {
    it(`${name} is #VALUE!`, () => assert.equal(errorOf(spilled(formula, rows)), "#VALUE!"));
  });

  it("answers #N/A for a source or target not in the graph, an unreachable target, and a table with no edge", () => {
    assert.equal(errorOf(spilled('=GRAPH.PATH(A1:C3, "z", "a")', TRIANGLE)), "#N/A");
    assert.equal(errorOf(spilled('=GRAPH.PATH(A1:C3, "a", "z")', TRIANGLE)), "#N/A");
    assert.equal(errorOf(spilled('=GRAPH.DISTANCES(A1:C3, "z")', TRIANGLE)), "#N/A");
    assert.equal(errorOf(spilled('=GRAPH.PATH(A1:C3, "c", "a", TRUE)', TRIANGLE)), "#N/A");
    assert.equal(
      errorOf(
        spilled("=GRAPH.TOPOSORT(A1:B2)", [
          ["", ""],
          ["", ""],
        ]),
      ),
      "#N/A",
    );
  });

  it("answers an error cell in the table, and #NUM! for a cycle in GRAPH.TOPOSORT (a self-loop is one)", () => {
    assert.equal(
      errorOf(
        spilled("=GRAPH.COMPONENTS(A1:B2)", [
          ["a", "b"],
          ["b", "=NA()"],
        ]),
      ),
      "#N/A",
    );
    assert.equal(
      errorOf(
        spilled("=GRAPH.TOPOSORT(A1:B2)", [
          ["a", "b"],
          ["b", "b"],
        ]),
      ),
      "#NUM!",
    );
  });
});

describe("GRAPH argument rules", () => {
  it('skips a wholly blank row, and tells 1 and "1" apart', () => {
    const withBlank = spilled('=GRAPH.DISTANCES(A1:C4, "a")', [
      ["a", "b", 1],
      ["", "", ""],
      ["b", "c", 2],
      ["a", "c", 4],
    ]);
    assert.deepEqual(withBlank, spilled('=GRAPH.DISTANCES(A1:C3, "a")', TRIANGLE));
    assert.equal(
      spilled("=GRAPH.COMPONENTS(A1:B2)", [
        [1, "x"],
        ["1", "y"],
      ]).length,
      4,
    );
  });

  it("answers the source alone at distance 0 for a path to itself, and keeps a negative weight in GRAPH.MST", () => {
    assert.deepEqual(spilled('=GRAPH.PATH(A1:C3, "b", "b")', TRIANGLE), [["b"], [0]]);
    assert.deepEqual(
      spilled("=GRAPH.MST(A1:C2)", [
        ["a", "b", -2],
        ["b", "c", 1],
      ]),
      [
        ["a", "b", -2],
        ["b", "c", 1],
      ],
    );
    assert.equal(
      errorOf(
        spilled("=GRAPH.CENTRALITY(A1:C2)", [
          ["a", "b", -2],
          ["b", "c", 1],
        ]),
      ),
      "#NUM!",
    );
    assert.equal(
      spilled('=GRAPH.CENTRALITY(A1:C2, "degree")', [
        ["a", "b", -2],
        ["b", "c", 1],
      ]).length,
      3,
    );
  });
});

const baseSeed = Number(process.env["GRAPH_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 40;

/** A random edge table over up to a dozen nodes, sometimes weighted with whole or fractional weights. */
function randomEdges(random: Random): Row[] {
  const nodeCount = 2 + Math.floor(random() * 11);
  const edgeCount = 1 + Math.floor(random() * 2 * nodeCount);
  const weighting = pick(random, ["none", "whole", "fraction"]);
  const node = (): string => `n${Math.floor(random() * nodeCount)}`;
  return Array.from({ length: edgeCount }, () => {
    const ends = [node(), node()];
    if (weighting === "none") return ends;
    return [...ends, weighting === "whole" ? 1 + Math.floor(random() * 5) : Math.round(random() * 1000) / 100];
  });
}

const distinctNodes = (edges: readonly Row[]): Node[] => [...new Set(edges.flatMap(([source = "", target = ""]) => [source, target]))];

describe(`generated graphs (seed ${baseSeed}; rerun with GRAPH_SEED=${baseSeed})`, () => {
  it("a path's edges exist and sum to its total, the target's distance; an unreachable target is not among the distances", () =>
    forTrials(baseSeed, TRIALS, (random) => {
      const edges = randomEdges(random);
      const nodes = distinctNodes(edges);
      const [source, target] = [pick(random, nodes), pick(random, nodes)];
      const directed = random() < 1 / 2;
      const path = spilled(`=GRAPH.PATH(${rangeOf(edges)}, ${literal(source)}, ${literal(target)}, ${directedFlag(directed)})`, edges);
      const distances = spilled(`=GRAPH.DISTANCES(${rangeOf(edges)}, ${literal(source)}, ${directedFlag(directed)})`, edges);
      const toTarget = distances.find((row) => sameNode(row[0], target))?.[1];
      if (errorOf(path) === "#N/A") assert.equal(toTarget, undefined);
      else assert.ok(close(assertValidPath(path, edges, [source, target], directed), typeof toTarget === "number" ? toTarget : Number.NaN));
    }));

  it("a topological order of edges that only point forward puts every edge forward", () =>
    forTrials(baseSeed, TRIALS, (random) => {
      const edges = randomEdges(random).flatMap(([source = "", target = ""]) =>
        source < target ? [[source, target]] : target < source ? [[target, source]] : [],
      );
      if (edges.length > 0) assertTopological(spilled(`=GRAPH.TOPOSORT(${rangeOf(edges)})`, edges), edges);
    }));

  it("the spanning forest has nodes − components edges; degree centralities sum to twice the edges over n − 1; PageRank sums to 1", () =>
    forTrials(baseSeed, TRIALS, (random) => {
      const edges = randomEdges(random);
      const range = rangeOf(edges);
      const nodeCount = distinctNodes(edges).length;
      const components = new Set(spilled(`=GRAPH.COMPONENTS(${range})`, edges).map((row) => row[1])).size;
      assert.equal(errorOf(spilled(`=GRAPH.MST(${range})`, edges)) === "#N/A" ? 0 : spilled(`=GRAPH.MST(${range})`, edges).length, nodeCount - components);
      const pairs = new Set(edges.map(([source = "", target = ""]) => [String(source), String(target)].toSorted().join("→")));
      const degrees = spilled(`=GRAPH.CENTRALITY(${range}, "degree")`, edges).reduce((sum, row) => sum + Number(row[1]), 0);
      if (nodeCount > 1) assert.ok(close(degrees, (2 * pairs.size) / (nodeCount - 1)), `degree sum ${degrees}`);
      const ranks = spilled(`=GRAPH.CENTRALITY(${range}, "pagerank", ${directedFlag(random() < 1 / 2)})`, edges).reduce((sum, row) => sum + Number(row[1]), 0);
      assert.ok(close(ranks, 1), `PageRank sum ${ranks}`);
    }));
});
