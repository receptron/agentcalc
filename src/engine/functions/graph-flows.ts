/**
 * GRAPH.MAXFLOW, GRAPH.MINCUT, GRAPH.MATCHING and ASSIGNMENT: not Excel functions; networkx 3.7's
 * maximum_flow, minimum_cut and max_weight_matching over an edge table read as the other GRAPH functions read
 * it (edge-list.ts), and scipy's linear_sum_assignment over a cost matrix. The rules live in
 * max-flow-math.ts, matching-math.ts and assignment-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { assignmentCost, linearSumAssignment } from "./assignment-math";
import { edgeListOf, hasNegativeWeight, nodeNumber, type Edge, type EdgeList } from "./edge-list";
import { fittedRows } from "./graph-node-table";
import { infiniteWord } from "./infinite-words";
import { maxWeightMatching, type WeightedEdge } from "./matching-math";
import { maxFlow, type Arc, type MaxFlow } from "./max-flow-math";
import { allRead, booleanArg, cellGrid, valueOrError, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const FLOW_PARTS = ["value", "flows"] as const;
const CUT_PARTS = ["edges", "value", "side"] as const;
const EDGE_COLUMNS = 3;
const SIDE_COLUMNS = 1;

const edgesArg = (args: string[], context: FunctionContext): Read<EdgeList> => edgeListOf(cellGrid(args, context, 0));

/** The node named by the argument at `index`: its error, or #N/A when it is not in the graph. */
function nodeArg(args: string[], context: FunctionContext, index: number, list: EdgeList): Read<number> {
  const cell = valueOrError(requiredArg(context, args, index), context);
  if (isSpreadsheetErrorValue(cell)) return cell;
  return nodeNumber(list, cell) ?? NA_ERROR;
}

/** The directed arcs: parallel edges' capacities added, self-loops left out, in order of first appearance. */
function capacityArcs(edges: readonly Edge[]): Arc[] {
  const arcs = new Map<string, Arc>();
  edges.forEach(({ from, to, weight }) => {
    if (from === to) return;
    const key = `${from},${to}`;
    const held = arcs.get(key);
    arcs.set(key, { from, to, capacity: (held?.capacity ?? 0) + weight });
  });
  return [...arcs.values()];
}

interface Network {
  list: EdgeList;
  arcs: Arc[];
  flow: MaxFlow;
}

/** The maximum flow of GRAPH.MAXFLOW's and GRAPH.MINCUT's arguments: #NUM! for a negative capacity or source = sink. */
function networkArgs(args: string[], context: FunctionContext): Read<Network> {
  const list = edgesArg(args, context);
  if (isSpreadsheetErrorValue(list)) return list;
  const source = nodeArg(args, context, 1, list);
  if (isSpreadsheetErrorValue(source)) return source;
  const sink = nodeArg(args, context, 2, list);
  if (isSpreadsheetErrorValue(sink)) return sink;
  if (hasNegativeWeight(list) || source === sink) return NUM_ERROR;
  const arcs = capacityArcs(list.edges);
  return { list, arcs, flow: maxFlow(list.nodes.length, arcs, source, sink) };
}

/** Source, target and a value for each arc `keep` picks; one blank cell for none. */
function arcTable(network: Network, keep: (arc: Arc, at: number) => boolean, value: (arc: Arc, at: number) => number): CellValue[][] | typeof NUM_ERROR {
  const kept = network.arcs.flatMap((arc, at) =>
    keep(arc, at) ? [[network.list.nodes[arc.from] ?? "", network.list.nodes[arc.to] ?? "", value(arc, at)]] : [],
  );
  return kept.length === 0 ? [[""]] : fittedRows(kept.length, EDGE_COLUMNS, (row) => kept[row] ?? []);
}

// GRAPH.MAXFLOW(edges, source, sink, [part])
const maxFlowHandler: FunctionHandler = (args, context) => {
  const network = networkArgs(args, context);
  if (isSpreadsheetErrorValue(network)) return network;
  const part = wordArg(args, context, 3, FLOW_PARTS, "value");
  if (isSpreadsheetErrorValue(part)) return part;
  if (part === "value") return network.flow.value;
  return arcTable(
    network,
    (_arc, at) => (network.flow.flows[at] ?? 0) > 0,
    (_arc, at) => network.flow.flows[at] ?? 0,
  );
};

// GRAPH.MINCUT(edges, source, sink, [part])
const minCutHandler: FunctionHandler = (args, context) => {
  const network = networkArgs(args, context);
  if (isSpreadsheetErrorValue(network)) return network;
  const part = wordArg(args, context, 3, CUT_PARTS, "edges");
  if (isSpreadsheetErrorValue(part)) return part;
  const side = network.flow.sourceSide;
  if (part === "value") return network.flow.value;
  if (part === "edges")
    return arcTable(
      network,
      (arc) => side[arc.from] === true && side[arc.to] === false,
      (arc) => arc.capacity,
    );
  const nodes = network.list.nodes.filter((_node, at) => side[at]);
  return fittedRows(nodes.length, SIDE_COLUMNS, (row) => [nodes[row] ?? ""]);
};

/** The undirected edges: parallel edges kept once with the heaviest weight, self-loops left out. */
function matchingEdges(edges: readonly Edge[]): WeightedEdge[] {
  const kept = new Map<string, WeightedEdge>();
  edges.forEach(({ from, to, weight }) => {
    if (from === to) return;
    const key = `${Math.min(from, to)},${Math.max(from, to)}`;
    const held = kept.get(key);
    kept.set(key, held === undefined ? { from, to, weight } : { ...held, weight: Math.max(held.weight, weight) });
  });
  return [...kept.values()];
}

// GRAPH.MATCHING(edges, [max_cardinality])
const matchingHandler: FunctionHandler = (args, context) => {
  const list = edgesArg(args, context);
  if (isSpreadsheetErrorValue(list)) return list;
  const maxCardinality = booleanArg(args, context, 1);
  if (isSpreadsheetErrorValue(maxCardinality)) return maxCardinality;
  const edges = matchingEdges(list.edges);
  const mate = maxWeightMatching(list.nodes.length, edges, maxCardinality);
  const pairs = edges.filter(({ from, to }) => mate[from] === to && mate[to] === from);
  if (pairs.length === 0) return [[""]];
  return fittedRows(pairs.length, EDGE_COLUMNS, (row) => {
    const { from, to, weight } = pairs[row] ?? { from: 0, to: 0, weight: 0 };
    return [list.nodes[from] ?? "", list.nodes[to] ?? "", weight];
  });
};

/** A cost cell: a number, or Infinity for any infinity word infiniteWord reads, which forbids the pair. */
function costOf(cell: CellValue): Read<number> {
  if (isSpreadsheetErrorValue(cell)) return cell;
  if (typeof cell === "number") return cell;
  return typeof cell === "string" && infiniteWord(cell) !== undefined ? Infinity : VALUE_ERROR;
}

const costMatrix = (table: CellArray): Read<number[][]> => allRead(table.map((row) => allRead(row.map(costOf))));

// ASSIGNMENT(costs, [maximize])
const assignmentHandler: FunctionHandler = (args, context) => {
  const costs = costMatrix(cellGrid(args, context, 0));
  if (isSpreadsheetErrorValue(costs)) return costs;
  if ((costs[0]?.length ?? 0) === 0) return VALUE_ERROR;
  const maximize = booleanArg(args, context, 1);
  if (isSpreadsheetErrorValue(maximize)) return maximize;
  const columns = linearSumAssignment(costs, maximize);
  if (columns === undefined) return NA_ERROR;
  return [...columns.map((column): CellValue[] => [column === undefined ? "" : column + 1]), [assignmentCost(costs, columns)]];
};

const EDGES = "edges is a two-column (source, target) or three-column (source, target, capacity or weight) table";

[
  {
    name: "GRAPH.MAXFLOW",
    handler: maxFlowHandler,
    minArgs: 3,
    maxArgs: 4,
    description: `Returns the maximum flow from source to sink over directed edges whose third column is the capacity (every capacity 1 with two columns; parallel edges add their capacities), as networkx's maximum_flow (part "value", the default); part "flows" spills source, target and flow of each edge carrying flow; #NUM! for a negative capacity or source = sink; ${EDGES} (not an Excel function)`,
    examples: ['GRAPH.MAXFLOW(A2:C40, "plant", "store")', 'GRAPH.MAXFLOW(A2:C40, "plant", "store", "flows")'],
  },
  {
    name: "GRAPH.MINCUT",
    handler: minCutHandler,
    minArgs: 3,
    maxArgs: 4,
    description: `Returns the edges of the minimum cut separating source from sink as source, target and capacity, as networkx's minimum_cut (edges and capacities read as GRAPH.MAXFLOW reads them; part "edges", the default); part "value" answers the cut's capacity, "side" spills the nodes on the source's side; ${EDGES} (not an Excel function)`,
    examples: ['GRAPH.MINCUT(A2:C40, "plant", "store")', 'GRAPH.MINCUT(A2:C40, "plant", "store", "value")'],
  },
  {
    name: "GRAPH.MATCHING",
    handler: matchingHandler,
    minArgs: 1,
    maxArgs: 2,
    description: `Returns a maximum weight matching (edges undirected, weight the third column, every weight 1 with two columns), as networkx's max_weight_matching: each matched pair and its weight, one per row; max_cardinality TRUE takes the heaviest among the matchings of most pairs; ${EDGES} (not an Excel function)`,
    examples: ["GRAPH.MATCHING(A2:C40)", "GRAPH.MATCHING(A2:C40, TRUE)"],
  },
  {
    name: "ASSIGNMENT",
    handler: assignmentHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      "Returns the least-cost assignment of rows to distinct columns of a cost matrix (the greatest with maximize TRUE), as scipy's linear_sum_assignment: spills each row's column number (blank for a row left out when rows outnumber columns), then the total cost; a cell \"inf\" forbids its pair; #N/A when no assignment is feasible (not an Excel function)",
    examples: ["ASSIGNMENT(B2:F6)", "ASSIGNMENT(B2:F6, TRUE)"],
  },
].forEach((definition) =>
  functionRegistry.register({ ...definition, category: definition.name === "ASSIGNMENT" ? "Mathematical" : "Lookup & Reference", spills: true }),
);
