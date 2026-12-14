// GRAPH.COMMUNITIES, GRAPH.CLUSTERING, GRAPH.CYCLES and GRAPH.BRIDGES against networkx 3.7, through the sheet.
// Fixture: tests/tools/generate_graph_structure_reference.py.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import type { CellValue } from "../../src/engine/types.ts";

const AGREEMENT = 1e-12;

type Node = string | number;

interface StructureCase {
  edges: (string | number)[][];
  resolution: number;
  communities: number[];
  modularity: number;
  clustering: number[];
  triangles: number[];
  average: number;
  transitivity: number;
  cycles: Node[][] | null;
  directed_cycles: Node[][] | null;
  bridges: Node[][];
  articulation: Node[];
}

const field = (value: object, key: string): unknown => Reflect.get(value, key);
const isNode = (value: unknown): value is Node => typeof value === "string" || typeof value === "number";
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((item) => typeof item === "number");
const isNodeRows = (value: unknown): value is Node[][] => Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every(isNode));

const isStructureCase = (value: unknown): value is StructureCase =>
  isObject(value) &&
  isNodeRows(field(value, "edges")) &&
  ["resolution", "modularity", "average", "transitivity"].every((key) => typeof field(value, key) === "number") &&
  ["communities", "clustering", "triangles"].every((key) => isNumbers(field(value, key))) &&
  ["cycles", "directed_cycles"].every((key) => field(value, key) === null || isNodeRows(field(value, key))) &&
  isNodeRows(field(value, "bridges")) &&
  Array.isArray(field(value, "articulation"));

const close = (actual: CellValue | undefined, expected: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= AGREEMENT * Math.max(1, Math.abs(expected));

const rangeOf = (edges: readonly (readonly unknown[])[]): string => `A1:${edges[0]?.length === 3 ? "C" : "B"}${edges.length}`;
const answer = (formula: string, entry: StructureCase): CellValue[][] => spilledBeside(formula, entry.edges);
const column = (rows: readonly (readonly CellValue[])[], at: number): CellValue[] => rows.map((row) => row[at] ?? "");

/** The distinct endpoints of the edges in order of first appearance, as the node tables list them. */
const nodesOf = (edges: readonly (readonly Node[])[]): Node[] => [...new Set(edges.flatMap((edge) => edge.slice(0, 2)))];

/** Rows of nodes as the engine spills them, padded with blanks to the widest; an empty answer, one blank cell, reads back as no row. */
const padded = (rows: readonly (readonly Node[])[]): CellValue[][] => {
  if (rows.length === 0) return [];
  const width = Math.max(...rows.map((row) => row.length));
  return rows.map((row) => Array.from({ length: width }, (_cell, at) => row[at] ?? ""));
};

function checkScores(rows: CellValue[][], expected: readonly number[], nodes: readonly Node[], what: string): void {
  assert.equal(rows.length, expected.length, what);
  assert.ok(
    rows.every((row) => row.length === 2),
    `${what}: two columns`,
  );
  assert.deepEqual(column(rows, 0), nodes, `${what}: nodes`);
  expected.forEach((value, at) => assert.ok(close(rows[at]?.[1], value), `${what} ${at}: ${String(rows[at]?.[1])} against ${value}`));
}

describe("GRAPH structure functions against networkx", () => {
  referenceCases("graph-structure-reference.json", isStructureCase).forEach((entry, index) => {
    const range = rangeOf(entry.edges);
    it(`case ${index}: communities and modularity`, () => {
      const communities = answer(`=GRAPH.COMMUNITIES(${range}, ${entry.resolution})`, entry);
      assert.deepEqual(column(communities, 0), nodesOf(entry.edges));
      assert.deepEqual(column(communities, 1), entry.communities);
      assert.ok(communities.every((row) => row.length === 2));
      const [[modularity] = []] = answer(`=GRAPH.COMMUNITIES(${range}, ${entry.resolution}, "modularity")`, entry);
      assert.ok(close(modularity, entry.modularity), `${String(modularity)} against ${entry.modularity}`);
    });
    it(`case ${index}: clustering, triangles, average and transitivity`, () => {
      checkScores(answer(`=GRAPH.CLUSTERING(${range})`, entry), entry.clustering, nodesOf(entry.edges), "clustering");
      checkScores(answer(`=GRAPH.CLUSTERING(${range}, "triangles")`, entry), entry.triangles, nodesOf(entry.edges), "triangles");
      assert.ok(close(answer(`=GRAPH.CLUSTERING(${range}, "average")`, entry)[0]?.[0], entry.average));
      assert.ok(close(answer(`=GRAPH.CLUSTERING(${range}, "transitivity")`, entry)[0]?.[0], entry.transitivity));
    });
    it(`case ${index}: cycles, bridges and articulation points`, () => {
      if (entry.cycles) assert.deepEqual(answer(`=GRAPH.CYCLES(${range})`, entry), padded(entry.cycles));
      if (entry.directed_cycles) assert.deepEqual(answer(`=GRAPH.CYCLES(${range}, TRUE)`, entry), padded(entry.directed_cycles));
      assert.deepEqual(answer(`=GRAPH.BRIDGES(${range})`, entry), padded(entry.bridges));
      assert.deepEqual(answer(`=GRAPH.BRIDGES(${range}, "articulation")`, entry), padded(entry.articulation.filter(isNode).map((node) => [node])));
    });
  });
});
