/**
 * GRAPH.COMMUNITIES, GRAPH.CLUSTERING, GRAPH.CYCLES and GRAPH.BRIDGES: not Excel functions; networkx 3.7's
 * greedy_modularity_communities and modularity, clustering / triangles / average_clustering /
 * transitivity, simple_cycles, and bridges / articulation_points, over an edge table read as the other
 * GRAPH functions read it (edge-list.ts). The rules live in graph-communities-math.ts,
 * graph-clustering-math.ts, graph-cycles-math.ts and graph-bridges-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { adjacencyOf, collapsedEdges, edgeListOf, hasNegativeWeight, type EdgeList } from "./edge-list";
import { cutsOf } from "./graph-bridges-math";
import { averageClustering, clustering, transitivity, triangles } from "./graph-clustering-math";
import { greedyCommunities, modularity, modularityOverflows, weightRefusal } from "./graph-communities-math";
import { simpleCycles } from "./graph-cycles-math";
import { fittedRows, nodeTable, nodeTableFits } from "./graph-node-table";
import { booleanArg, cellGrid, optionalNumberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const COMMUNITY_PARTS = ["communities", "modularity"] as const;
const CLUSTERING_PARTS = ["coefficient", "triangles", "average", "transitivity"] as const;
const BRIDGE_PARTS = ["bridges", "articulation"] as const;
const [BRIDGE_COLUMNS, ARTICULATION_COLUMNS] = [2, 1];

const edgesArg = (args: string[], context: FunctionContext): Read<EdgeList> => edgeListOf(cellGrid(args, context, 0));

// GRAPH.COMMUNITIES(edges, [resolution], [part])
const communitiesHandler: FunctionHandler = (args, context) => {
  const list = edgesArg(args, context);
  if (isSpreadsheetErrorValue(list)) return list;
  const resolution = optionalNumberArg(args, context, 1, 1);
  if (isSpreadsheetErrorValue(resolution)) return resolution;
  const part = wordArg(args, context, 2, COMMUNITY_PARTS, "communities");
  if (isSpreadsheetErrorValue(part)) return part;
  if (hasNegativeWeight(list)) return NUM_ERROR;
  const edges = collapsedEdges(list.edges, false);
  const refusal = weightRefusal(list.nodes.length, edges);
  if (refusal !== undefined) return refusal === "zero" ? DIV_ZERO_ERROR : NUM_ERROR;
  if (part === "communities" && !nodeTableFits(list.nodes.length)) return NUM_ERROR;
  if (part === "modularity" && modularityOverflows(list.nodes.length, edges)) return NUM_ERROR;
  const numbers = greedyCommunities(list.nodes, edges, resolution);
  if (numbers === undefined) return DIV_ZERO_ERROR;
  return part === "communities" ? nodeTable(list.nodes, numbers) : modularity(list.nodes.length, edges, numbers, resolution);
};

// GRAPH.CLUSTERING(edges, [part])
const clusteringHandler: FunctionHandler = (args, context) => {
  const list = edgesArg(args, context);
  if (isSpreadsheetErrorValue(list)) return list;
  const part = wordArg(args, context, 1, CLUSTERING_PARTS, "coefficient");
  if (isSpreadsheetErrorValue(part)) return part;
  const adjacency = adjacencyOf(list, false);
  if (part === "average") return averageClustering(adjacency);
  if (part === "transitivity") return transitivity(adjacency);
  if (!nodeTableFits(list.nodes.length)) return NUM_ERROR;
  return nodeTable(list.nodes, part === "coefficient" ? clustering(adjacency) : triangles(adjacency));
};

// GRAPH.CYCLES(edges, [directed])
const cyclesHandler: FunctionHandler = (args, context) => {
  const list = edgesArg(args, context);
  if (isSpreadsheetErrorValue(list)) return list;
  const directed = booleanArg(args, context, 1);
  if (isSpreadsheetErrorValue(directed)) return directed;
  const cycles = simpleCycles(adjacencyOf(list, directed), directed);
  if (cycles === undefined) return NUM_ERROR;
  if (cycles.length === 0) return [[""]];
  const width = cycles.reduce((widest, cycle) => Math.max(widest, cycle.length), 0);
  return fittedRows(cycles.length, width, (row) => {
    const cycle = cycles[row] ?? [];
    return Array.from({ length: width }, (_cell, at): CellValue => (at < cycle.length ? (list.nodes[cycle[at] ?? 0] ?? "") : ""));
  });
};

// GRAPH.BRIDGES(edges, [part])
const bridgesHandler: FunctionHandler = (args, context) => {
  const list = edgesArg(args, context);
  if (isSpreadsheetErrorValue(list)) return list;
  const part = wordArg(args, context, 1, BRIDGE_PARTS, "bridges");
  if (isSpreadsheetErrorValue(part)) return part;
  const cuts = cutsOf(adjacencyOf(list, false));
  const name = (node: number): CellValue => list.nodes[node] ?? "";
  const count = part === "bridges" ? cuts.bridges.length : cuts.articulation.length;
  if (count === 0) return [[""]];
  if (part === "articulation") return fittedRows(count, ARTICULATION_COLUMNS, (at) => [name(cuts.articulation[at] ?? 0)]);
  return fittedRows(count, BRIDGE_COLUMNS, (at) => (cuts.bridges[at] ?? []).map(name));
};

const EDGES = "edges is a two-column (source, target) or three-column (source, target, weight) table";

[
  {
    name: "GRAPH.COMMUNITIES",
    handler: communitiesHandler,
    minArgs: 1,
    maxArgs: 3,
    description: `Returns each node and its community by Clauset-Newman-Moore greedy modularity maximisation, as networkx's greedy_modularity_communities (edges undirected, weighted by a third column), communities numbered from 1 by their first node; resolution 1 by default; part "modularity" answers the partition's modularity; ${EDGES} (not an Excel function)`,
    examples: ["GRAPH.COMMUNITIES(A2:B500)", 'GRAPH.COMMUNITIES(A2:C500, 1, "modularity")'],
  },
  {
    name: "GRAPH.CLUSTERING",
    handler: clusteringHandler,
    minArgs: 1,
    maxArgs: 2,
    description: `Returns each node and its clustering coefficient (edges undirected, weights ignored), as networkx's clustering; part "triangles" each node's triangles, "average" the mean coefficient, "transitivity" the share of closed triples; ${EDGES} (not an Excel function)`,
    examples: ["GRAPH.CLUSTERING(A2:B500)", 'GRAPH.CLUSTERING(A2:B500, "transitivity")'],
  },
  {
    name: "GRAPH.CYCLES",
    handler: cyclesHandler,
    minArgs: 1,
    maxArgs: 2,
    description: `Returns every simple cycle, one per row from its earliest node, shortest first, as networkx's simple_cycles (directed FALSE by default); #NUM! past 10000 cycles; ${EDGES} (not an Excel function)`,
    examples: ["GRAPH.CYCLES(A2:B100, TRUE)"],
  },
  {
    name: "GRAPH.BRIDGES",
    handler: bridgesHandler,
    minArgs: 1,
    maxArgs: 2,
    description: `Returns the bridges, the edges whose removal disconnects the graph (edges undirected), as networkx's bridges; part "articulation" the nodes whose removal does, as articulation_points; ${EDGES} (not an Excel function)`,
    examples: ["GRAPH.BRIDGES(A2:B100)", 'GRAPH.BRIDGES(A2:B100, "articulation")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Lookup & Reference", spills: true }));
