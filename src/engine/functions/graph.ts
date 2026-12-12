/**
 * GRAPH.PATH, GRAPH.DISTANCES, GRAPH.CENTRALITY, GRAPH.COMPONENTS, GRAPH.TOPOSORT and GRAPH.MST: not Excel
 * functions; graph algorithms over an edge table (source, target, [weight]) as networkx 3.7 answers them.
 * The rules live in edge-list.ts and the graph-*-math.ts files.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { adjacencyOf, collapsedEdges, edgeListOf, hasNegativeWeight, nodeNumber, reversed, type EdgeList, type Neighbour } from "./edge-list";
import { betweennessCentrality, closenessCentrality, degreeCentrality, pagerank } from "./graph-centrality-math";
import { pathTo, shortestPaths } from "./graph-paths-math";
import { componentNumbers, spanningForest, topologicalOrder } from "./graph-structure-math";
import { booleanArg, cellGrid, valueOrError, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const MEASURES = ["betweenness", "degree", "closeness", "pagerank"] as const;

const edgesArg = (args: string[], context: FunctionContext): Read<EdgeList> => edgeListOf(cellGrid(args, context, 0));

/** The node named by the argument at `index`: its error, or #N/A when it is not in the graph. */
function nodeArg(args: string[], context: FunctionContext, index: number, list: EdgeList): Read<number> {
  const cell = valueOrError(requiredArg(context, args, index), context);
  if (isSpreadsheetErrorValue(cell)) return cell;
  return nodeNumber(list, cell) ?? NA_ERROR;
}

/** The adjacency with weights read as distances: #NUM! for a negative weight. */
const distanceAdjacency = (list: EdgeList, directed: boolean): Read<Neighbour[][]> => (hasNegativeWeight(list) ? NUM_ERROR : adjacencyOf(list, directed));

interface Search {
  list: EdgeList;
  adjacency: Neighbour[][];
  source: number;
}

/** The edge list, the distance adjacency and the source node of GRAPH.PATH and GRAPH.DISTANCES. */
function searchArgs(args: string[], context: FunctionContext, directedAt: number): Read<Search> {
  const list = edgesArg(args, context);
  if (isSpreadsheetErrorValue(list)) return list;
  const source = nodeArg(args, context, 1, list);
  if (isSpreadsheetErrorValue(source)) return source;
  const directed = booleanArg(args, context, directedAt);
  if (isSpreadsheetErrorValue(directed)) return directed;
  const adjacency = distanceAdjacency(list, directed);
  return isSpreadsheetErrorValue(adjacency) ? adjacency : { list, adjacency, source };
}

// GRAPH.PATH(edges, source, target, [directed]): the nodes from source to target in a column, then the total weight.
const pathHandler: FunctionHandler = (args, context) => {
  const search = searchArgs(args, context, 3);
  if (isSpreadsheetErrorValue(search)) return search;
  const target = nodeArg(args, context, 2, search.list);
  if (isSpreadsheetErrorValue(target)) return target;
  const paths = shortestPaths(search.adjacency, search.source);
  const path = pathTo(paths, target);
  if (path === undefined) return NA_ERROR;
  return [...path.map((node) => [search.list.nodes[node] ?? ""]), [paths.distance[target] ?? 0]];
};

// GRAPH.DISTANCES(edges, source, [directed]): node and distance for each node reached, nearest first.
const distancesHandler: FunctionHandler = (args, context) => {
  const search = searchArgs(args, context, 2);
  if (isSpreadsheetErrorValue(search)) return search;
  const { distance } = shortestPaths(search.adjacency, search.source);
  const reached = distance.flatMap((value, node) => (value === undefined ? [] : [{ node, value }]));
  return reached.toSorted((left, right) => left.value - right.value || left.node - right.node).map(({ node, value }) => [search.list.nodes[node] ?? "", value]);
};

/** The scores of `measure`; #NUM! for a negative weight where weights are read as distances or link weights. */
function centralityOf(list: EdgeList, measure: (typeof MEASURES)[number], directed: boolean): Read<number[]> {
  if (measure === "degree") return degreeCentrality(adjacencyOf(list, directed), directed);
  if (hasNegativeWeight(list)) return NUM_ERROR;
  if (measure === "betweenness") return betweennessCentrality(adjacencyOf(list, directed));
  if (measure === "pagerank") return pagerank(adjacencyOf(list, directed));
  const towards = adjacencyOf(directed ? reversed(list) : list, directed);
  return closenessCentrality(towards.map((_neighbours, node) => shortestPaths(towards, node).distance));
}

// GRAPH.CENTRALITY(edges, [measure], [directed]): node and score for every node, in order of first appearance.
const centralityHandler: FunctionHandler = (args, context) => {
  const list = edgesArg(args, context);
  if (isSpreadsheetErrorValue(list)) return list;
  const measure = wordArg(args, context, 1, MEASURES, "betweenness");
  if (isSpreadsheetErrorValue(measure)) return measure;
  const directed = booleanArg(args, context, 2);
  if (isSpreadsheetErrorValue(directed)) return directed;
  const scores = centralityOf(list, measure, directed);
  return isSpreadsheetErrorValue(scores) ? scores : list.nodes.map((node, at) => [node, scores[at] ?? 0]);
};

/** Each node beside one value per node. */
const beside = (nodes: readonly CellValue[], values: readonly number[]): CellValue[][] => nodes.map((node, at) => [node, values[at] ?? 0]);

// GRAPH.COMPONENTS(edges): node and component number (edges read undirected), components numbered by first appearance.
const componentsHandler: FunctionHandler = (args, context) => {
  const list = edgesArg(args, context);
  return isSpreadsheetErrorValue(list) ? list : beside(list.nodes, componentNumbers(adjacencyOf(list, false)));
};

// GRAPH.TOPOSORT(edges): the nodes in a topological order of the directed edges; #NUM! for a cycle.
const toposortHandler: FunctionHandler = (args, context) => {
  const list = edgesArg(args, context);
  if (isSpreadsheetErrorValue(list)) return list;
  const order = topologicalOrder(adjacencyOf(list, true));
  return order === undefined ? NUM_ERROR : order.map((node) => [list.nodes[node] ?? ""]);
};

// GRAPH.MST(edges): source, target and weight of each edge of the minimum spanning forest, lightest first.
const mstHandler: FunctionHandler = (args, context) => {
  const list = edgesArg(args, context);
  if (isSpreadsheetErrorValue(list)) return list;
  const kept = spanningForest(list.nodes.length, collapsedEdges(list.edges, false));
  if (kept.length === 0) return NA_ERROR;
  return kept.map(({ from, to, weight }) => [list.nodes[from] ?? "", list.nodes[to] ?? "", weight]);
};

const EDGES = "edges is a two-column (source, target) or three-column (source, target, weight) table";

[
  {
    name: "GRAPH.PATH",
    handler: pathHandler,
    minArgs: 3,
    maxArgs: 4,
    description: `Returns the shortest path from source to target (Dijkstra; directed FALSE by default): the nodes in a column, then the total weight; ${EDGES}; #N/A when target cannot be reached (not an Excel function)`,
    examples: ['GRAPH.PATH(A2:C20, "A", "F")', 'GRAPH.PATH(A2:C20, "A", "F", TRUE)'],
  },
  {
    name: "GRAPH.DISTANCES",
    handler: distancesHandler,
    minArgs: 2,
    maxArgs: 3,
    description: `Returns each node reachable from source and its shortest distance, nearest first, in two columns; ${EDGES} (not an Excel function)`,
    examples: ['GRAPH.DISTANCES(A2:C20, "A")'],
  },
  {
    name: "GRAPH.CENTRALITY",
    handler: centralityHandler,
    minArgs: 1,
    maxArgs: 3,
    description: `Returns each node and its centrality as networkx computes it: measure "betweenness" (the default, normalised), "degree", "closeness" or "pagerank"; ${EDGES} (not an Excel function)`,
    examples: ["GRAPH.CENTRALITY(A2:B20)", 'GRAPH.CENTRALITY(A2:C20, "pagerank", TRUE)'],
  },
  {
    name: "GRAPH.COMPONENTS",
    handler: componentsHandler,
    minArgs: 1,
    maxArgs: 1,
    description: `Returns each node and the number of its connected component (edges read undirected), numbered by first appearance; ${EDGES} (not an Excel function)`,
    examples: ["GRAPH.COMPONENTS(A2:B20)"],
  },
  {
    name: "GRAPH.TOPOSORT",
    handler: toposortHandler,
    minArgs: 1,
    maxArgs: 1,
    description: `Returns the nodes in a topological order of the directed edges, in a column; #NUM! when the edges hold a cycle; ${EDGES} (not an Excel function)`,
    examples: ["GRAPH.TOPOSORT(A2:B20)"],
  },
  {
    name: "GRAPH.MST",
    handler: mstHandler,
    minArgs: 1,
    maxArgs: 1,
    description: `Returns the edges of the minimum spanning tree (a forest when the graph is disconnected; Kruskal) as source, target and weight, lightest first; ${EDGES} (not an Excel function)`,
    examples: ["GRAPH.MST(A2:C20)"],
  },
].forEach((definition) => functionRegistry.register({ spills: true, ...definition, category: "Lookup & Reference" }));
