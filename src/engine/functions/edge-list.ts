/**
 * An edge table (source, target and an optional weight) read into numbered nodes and edges, and the graph's
 * adjacency. Nodes are told apart exactly (1 and "1" differ) and numbered in order of first appearance,
 * as networkx numbers the nodes of a graph built edge by edge. Pure.
 */

import { isSpreadsheetErrorValue, NA_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { allRead, type Read } from "./table-args";
import { exactIdentity } from "./table-reshape-math";

export interface Edge {
  from: number;
  to: number;
  weight: number;
}

export interface EdgeList {
  nodes: CellValue[];
  edges: Edge[];
  weighted: boolean;
}

/** A node's neighbour and the weight of the edge to it. */
export interface Neighbour {
  to: number;
  weight: number;
}

const UNWEIGHTED = 1;
const WEIGHTED_WIDTH = 3;
const isBlank = (cell: CellValue): boolean => cell === "";

/** One row's source, target and weight cells, or #VALUE! for a row blank in some cells only or a weight that is no number. */
function rowOf(row: readonly CellValue[], weighted: boolean): Read<[CellValue, CellValue, number]> {
  const [source = "", target = "", weight = UNWEIGHTED] = row;
  if (isBlank(source) || isBlank(target) || (weighted && typeof weight !== "number")) return VALUE_ERROR;
  return [source, target, typeof weight === "number" ? weight : UNWEIGHTED];
}

/** The edge table's rows, wholly blank rows left out: the first error cell, #VALUE! for a width other than 2 or 3. */
function edgeRows(table: CellArray): Read<[CellValue, CellValue, number][]> {
  const width = table[0]?.length ?? 0;
  if (width !== 2 && width !== WEIGHTED_WIDTH) return VALUE_ERROR;
  const failed = table.flat().find((cell) => isSpreadsheetErrorValue(cell));
  if (failed !== undefined && isSpreadsheetErrorValue(failed)) return failed;
  return allRead(table.filter((row) => !row.every(isBlank)).map((row) => rowOf(row, width === WEIGHTED_WIDTH)));
}

/** The edge list of a table; #N/A when it holds no edge. */
export function edgeListOf(table: CellArray): Read<EdgeList> {
  const rows = edgeRows(table);
  if (isSpreadsheetErrorValue(rows)) return rows;
  if (rows.length === 0) return NA_ERROR;
  const numbers = new Map<string, number>();
  const nodes: CellValue[] = [];
  const numberOf = (cell: CellValue): number => {
    const identity = exactIdentity(cell);
    if (!numbers.has(identity)) {
      numbers.set(identity, numbers.size);
      nodes.push(cell);
    }
    return numbers.get(identity) ?? 0;
  };
  const edges = rows.map(([source, target, weight]) => ({ from: numberOf(source), to: numberOf(target), weight }));
  return { nodes, edges, weighted: (table[0]?.length ?? 0) === WEIGHTED_WIDTH };
}

/** The node numbered for `cell`, or undefined when it is not in the graph. */
export const nodeNumber = (list: EdgeList, cell: CellValue): number | undefined => {
  const at = list.nodes.findIndex((node) => exactIdentity(node) === exactIdentity(cell));
  return at < 0 ? undefined : at;
};

/** The edges with parallel ones collapsed to the lightest, in order of first appearance (undirected: either way round). */
export function collapsedEdges(edges: readonly Edge[], directed: boolean): Edge[] {
  const kept = new Map<string, Edge>();
  edges.forEach((edge) => {
    const key = directed ? `${edge.from},${edge.to}` : `${Math.min(edge.from, edge.to)},${Math.max(edge.from, edge.to)}`;
    const held = kept.get(key);
    kept.set(key, held && held.weight <= edge.weight ? held : { ...edge, from: held?.from ?? edge.from, to: held?.to ?? edge.to });
  });
  return [...kept.values()];
}

/** Each node's neighbours, parallel edges collapsed to the lightest; undirected, each edge both ways (a self-loop once). */
export function adjacencyOf(list: EdgeList, directed: boolean): Neighbour[][] {
  const neighbours: Neighbour[][] = list.nodes.map(() => []);
  collapsedEdges(list.edges, directed).forEach(({ from, to, weight }) => {
    neighbours[from]?.push({ to, weight });
    if (!directed && from !== to) neighbours[to]?.push({ to: from, weight });
  });
  return neighbours;
}

/** The edge list with every edge turned round. */
export const reversed = (list: EdgeList): EdgeList => ({ ...list, edges: list.edges.map((edge) => ({ ...edge, from: edge.to, to: edge.from })) });

/** Whether any weight is below 0. */
export const hasNegativeWeight = (list: EdgeList): boolean => list.edges.some((edge) => edge.weight < 0);
