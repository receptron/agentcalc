// GRAPH.MAXFLOW, GRAPH.MINCUT, GRAPH.MATCHING and ASSIGNMENT against networkx 3.7 and scipy 1.18.1, through the
// sheet. Fixture: tests/tools/generate_network_flows_reference.py. Values are compared; the edges, pairs and
// columns chosen are checked for validity, since several may be equally good.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside, spilledColumnBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import type { CellValue } from "../../src/engine/types.ts";

const AGREEMENT = 1e-9;

type Node = string | number;

interface FlowCase {
  kind: "flow";
  edges: Node[][];
  source: Node;
  sink: Node;
  value: number;
  cut_value: number;
  source_side: Node[];
}

interface MatchingAnswer {
  weight: number;
  pairs: number;
}

interface MatchingCase {
  kind: "matching";
  edges: Node[][];
  plain: MatchingAnswer;
  max_cardinality: MatchingAnswer;
}

interface AssignmentCase {
  kind: "assignment";
  costs: (number | string)[][];
  maximize: boolean;
  cost: number | null;
}

type NetworkCase = FlowCase | MatchingCase | AssignmentCase;

const field = (value: object, key: string): unknown => Reflect.get(value, key);
const isNode = (value: unknown): value is Node => typeof value === "string" || typeof value === "number";
const isNodeRows = (value: unknown): value is Node[][] => Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every(isNode));
const isAnswer = (value: unknown): value is MatchingAnswer =>
  isObject(value) && typeof field(value, "weight") === "number" && typeof field(value, "pairs") === "number";

function isNetworkCase(value: unknown): value is NetworkCase {
  if (!isObject(value)) return false;
  const kind = field(value, "kind");
  if (kind === "flow")
    return (
      isNodeRows(field(value, "edges")) &&
      typeof field(value, "value") === "number" &&
      typeof field(value, "cut_value") === "number" &&
      Array.isArray(field(value, "source_side"))
    );
  if (kind === "matching") return isNodeRows(field(value, "edges")) && isAnswer(field(value, "plain")) && isAnswer(field(value, "max_cardinality"));
  const cost = field(value, "cost");
  return (
    kind === "assignment" && isNodeRows(field(value, "costs")) && typeof field(value, "maximize") === "boolean" && (cost === null || typeof cost === "number")
  );
}

const close = (actual: CellValue | undefined, expected: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= AGREEMENT * Math.max(1, Math.abs(expected));
const quoted = (node: Node): string => (typeof node === "number" ? String(node) : `"${node}"`);
const edgeRange = (edges: readonly (readonly Node[])[]): string => `A1:${edges[0]?.length === 3 ? "C" : "B"}${edges.length}`;
const capacityOf = (edge: readonly Node[]): number => (typeof edge[2] === "number" ? edge[2] : 1);
const numberAt = (row: readonly CellValue[] | undefined, at: number): number => (typeof row?.[at] === "number" ? row[at] : Number.NaN);

const arcKey = (from: CellValue | undefined, to: CellValue | undefined): string => JSON.stringify([from, to]);

/** The directed arcs as the functions read them: parallel capacities added, self-loops out, first-seen order. */
function aggregatedArcs(edges: readonly (readonly Node[])[]): Map<string, [Node, Node, number]> {
  const arcs = new Map<string, [Node, Node, number]>();
  edges.forEach((edge) => {
    const [from = "", to = ""] = edge;
    if (from === to) return;
    arcs.set(arcKey(from, to), [from, to, (arcs.get(arcKey(from, to))?.[2] ?? 0) + capacityOf(edge)]);
  });
  return arcs;
}

/** Flow rows are distinct arcs in first-seen order, within capacity, and every node but source and sink balances. */
function checkFlows(entry: FlowCase, rows: CellValue[][]): void {
  const arcs = aggregatedArcs(entry.edges);
  const order = [...arcs.keys()];
  assert.ok(
    rows.every((row) => row.length === 3),
    "flow rows are three cells wide",
  );
  const positions = rows.map((row) => order.indexOf(arcKey(row[0], row[1])));
  assert.ok(
    positions.every((position, at) => position >= 0 && (at === 0 || position > (positions[at - 1] ?? 0))),
    "flow rows are distinct arcs in first-seen order",
  );
  const balance = new Map<CellValue, number>();
  rows.forEach((row) => {
    const flow = numberAt(row, 2);
    assert.ok(flow > 0 && flow <= (arcs.get(arcKey(row[0], row[1]))?.[2] ?? 0) * (1 + AGREEMENT), `flow ${JSON.stringify(row)}`);
    balance.set(row[0] ?? "", (balance.get(row[0] ?? "") ?? 0) - flow);
    balance.set(row[1] ?? "", (balance.get(row[1] ?? "") ?? 0) + flow);
  });
  balance.forEach((net, node) => {
    if (node !== entry.source && node !== entry.sink) assert.ok(Math.abs(net) <= AGREEMENT * Math.max(1, entry.value), `conservation at ${String(node)}`);
  });
  assert.ok(close(balance.get(entry.sink) ?? 0, entry.value), "inflow at the sink");
}

/** The arcs crossing from networkx's source side, zero capacities included, as GRAPH.MINCUT spills them. */
function expectedCut(entry: FlowCase): [Node, Node, number][] {
  const side = new Set<Node>(entry.source_side);
  return [...aggregatedArcs(entry.edges).values()].filter(([from, to]) => side.has(from) && !side.has(to));
}

function checkFlowCase(entry: FlowCase): void {
  const call = (part: string): CellValue[][] => spilledBeside(`=${part}`, entry.edges);
  const ends = `${edgeRange(entry.edges)}, ${quoted(entry.source)}, ${quoted(entry.sink)}`;
  const [[value] = []] = call(`GRAPH.MAXFLOW(${ends})`);
  assert.ok(close(value, entry.value), `${String(value)} against ${entry.value}`);
  checkFlows(entry, call(`GRAPH.MAXFLOW(${ends}, "flows")`));
  const [[cutValue] = []] = call(`GRAPH.MINCUT(${ends}, "value")`);
  assert.ok(close(cutValue, entry.cut_value));
  assert.deepEqual(
    call(`GRAPH.MINCUT(${ends}, "side")`).map((row) => row[0]),
    entry.source_side,
  );
  assert.deepEqual(call(`GRAPH.MINCUT(${ends})`), expectedCut(entry));
}

const pairKey = (from: CellValue | undefined, to: CellValue | undefined): string => JSON.stringify([from, to].map((node) => JSON.stringify(node)).sort());

/** Each row is an input edge at its heaviest weight, no node twice, the total networkx's; the count too with max_cardinality. */
function checkMatching(entry: MatchingCase, rows: CellValue[][], maxCardinality: boolean): void {
  const heaviest = new Map<string, number>();
  entry.edges.forEach((edge) => heaviest.set(pairKey(edge[0], edge[1]), Math.max(heaviest.get(pairKey(edge[0], edge[1])) ?? -Infinity, capacityOf(edge))));
  rows.forEach((row) => assert.ok(row[0] !== row[1] && heaviest.get(pairKey(row[0], row[1])) === row[2], `pair ${JSON.stringify(row)}`));
  const nodes = rows.flatMap((row) => row.slice(0, 2));
  assert.equal(new Set(nodes).size, nodes.length, "no node matched twice");
  const expected = maxCardinality ? entry.max_cardinality : entry.plain;
  if (maxCardinality) assert.equal(rows.length, expected.pairs);
  assert.ok(
    close(
      rows.reduce((total, row) => total + numberAt(row, 2), 0),
      expected.weight,
    ),
  );
}

function checkAssignment(entry: AssignmentCase, spilled: CellValue[]): void {
  if (entry.cost === null) return assert.deepEqual(spilled, ["#N/A"]);
  assert.equal(spilled.length, entry.costs.length + 1);
  const columns = spilled.slice(0, -1);
  assert.ok(
    columns.every((column) => column === "" || typeof column === "number"),
    "a row left out is blank",
  );
  const chosen = columns.filter((column): column is number => typeof column === "number");
  assert.equal(new Set(chosen).size, chosen.length, "distinct columns");
  assert.equal(chosen.length, Math.min(entry.costs.length, entry.costs[0]?.length ?? 0));
  const total = columns.reduce<number>((sum, column, row) => sum + (typeof column === "number" ? Number(entry.costs[row]?.[column - 1]) : 0), 0);
  assert.ok(close(total, entry.cost) && close(spilled.at(-1), entry.cost), `${total} against ${entry.cost}`);
}

const assignmentRange = (costs: readonly (readonly unknown[])[]): string => `A1:${String.fromCharCode(64 + (costs[0]?.length ?? 1))}${costs.length}`;

describe("network flows against networkx and scipy", () => {
  referenceCases("network-flows-reference.json", isNetworkCase).forEach((entry, index) => {
    it(`case ${index}: ${entry.kind}`, () => {
      if (entry.kind === "flow") return checkFlowCase(entry);
      if (entry.kind === "matching") {
        checkMatching(entry, spilledBeside(`=GRAPH.MATCHING(${edgeRange(entry.edges)})`, entry.edges), false);
        return checkMatching(entry, spilledBeside(`=GRAPH.MATCHING(${edgeRange(entry.edges)}, TRUE)`, entry.edges), true);
      }
      checkAssignment(entry, spilledColumnBeside(`=ASSIGNMENT(${assignmentRange(entry.costs)}, ${String(entry.maximize).toUpperCase()})`, entry.costs));
    });
  });
});
