/**
 * Clauset-Newman-Moore greedy modularity communities, as networkx 3.7's greedy_modularity_communities
 * (undirected, weighted, with a resolution), and the modularity of a partition, as its modularity().
 *
 * networkx keeps the gains ΔQ of merging each pair of adjacent communities in heaps keyed (−ΔQ, (u, v)),
 * so it merges the pair of greatest gain, ties going to the smallest u and then v as their labels compare;
 * u's community joins v's. It stops when the best gain is below 0. The gains here are updated with the same
 * floating-point operations in the same order, so the same pair wins every exact tie. Pure.
 */

import type { CellValue } from "../types";
import type { Edge } from "./edge-list";

/** A pair's gain, and its two communities (each named by a node). */
interface Merge {
  gain: number;
  from: number;
  into: number;
}

/** The working state: each community's ΔQ to its neighbours, its share of the degree, and its members. */
interface Greedy {
  gains: Map<number, Map<number, number>>;
  share: number[];
  members: Map<number, number[]>;
  resolution: number;
}

const TYPE_ORDER: Record<string, number> = { number: 0, string: 1, boolean: 2 };

/** Labels as Python compares them: numbers by value, text by code unit; numbers before text before logicals. */
export function compareLabels(left: CellValue, right: CellValue): number {
  const byType = (TYPE_ORDER[typeof left] ?? 3) - (TYPE_ORDER[typeof right] ?? 3);
  if (byType !== 0) return byType;
  if (typeof left === "number" && typeof right === "number") return left - right;
  const [a, b] = [String(left), String(right)];
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Each node's weighted degree, a self-loop counting twice. */
function degrees(nodeCount: number, edges: readonly Edge[]): number[] {
  const degree = Array.from({ length: nodeCount }, () => 0);
  edges.forEach(({ from, to, weight }) => {
    degree[from] = (degree[from] ?? 0) + weight;
    degree[to] = (degree[to] ?? 0) + weight;
  });
  return degree;
}

const total = (edges: readonly Edge[]): number => edges.reduce((sum, { weight }) => sum + weight, 0);

/** The starting state: every node alone, ΔQ = w/m − γ(aᵤaᵥ + aᵤaᵥ) for each edge between two nodes. */
function startingState(nodeCount: number, edges: readonly Edge[], resolution: number): Greedy {
  const q0 = 1 / total(edges);
  const share = degrees(nodeCount, edges).map((degree) => degree * q0 * 0.5);
  const gains = new Map<number, Map<number, number>>(Array.from({ length: nodeCount }, (_unused, node) => [node, new Map()]));
  edges
    .filter(({ from, to }) => from !== to)
    .forEach(({ from, to, weight }) => {
      [from, to].forEach((row, side) => {
        const col = side === 0 ? to : from;
        const [a, b] = [share[row] ?? 0, share[col] ?? 0];
        gains.get(row)?.set(col, q0 * weight - resolution * (a * b + a * b));
      });
    });
  const members = new Map<number, number[]>(Array.from({ length: nodeCount }, (_unused, node) => [node, [node]]));
  return { gains, share, members, resolution };
}

/** Whether `candidate` comes before `best` in networkx's heap order. */
function precedes(candidate: Merge, best: Merge | undefined, labels: readonly CellValue[]): boolean {
  if (!best) return true;
  if (candidate.gain !== best.gain) return candidate.gain > best.gain;
  const byFrom = compareLabels(labels[candidate.from] ?? "", labels[best.from] ?? "");
  return byFrom !== 0 ? byFrom < 0 : compareLabels(labels[candidate.into] ?? "", labels[best.into] ?? "") < 0;
}

/** The pair networkx merges next, or undefined when no two communities touch. */
function bestMerge({ gains }: Greedy, labels: readonly CellValue[]): Merge | undefined {
  const state: { best: Merge | undefined } = { best: undefined };
  gains.forEach((row, from) =>
    row.forEach((gain, into) => {
      const candidate = { gain, from, into };
      if (precedes(candidate, state.best, labels)) state.best = candidate;
    }),
  );
  return state.best;
}

/** The new ΔQ between the merged community v and a neighbour w, as networkx writes it. */
function mergedGain(state: Greedy, { from: u, into: v }: Merge, w: number): number {
  const [rowU, rowV] = [state.gains.get(u), state.gains.get(v)];
  const [fromU, fromV] = [rowU?.get(w), rowV?.get(w)];
  const share = (node: number): number => state.share[node] ?? 0;
  if (fromU !== undefined && fromV !== undefined) return fromV + fromU;
  if (fromV !== undefined) return fromV - state.resolution * (share(u) * share(w) + share(w) * share(u));
  return (fromU ?? 0) - state.resolution * (share(v) * share(w) + share(w) * share(v));
}

/** Joins u's community into v's. */
function applyMerge(state: Greedy, merge: Merge): void {
  const { from: u, into: v } = merge;
  const neighbours = new Set([...(state.gains.get(u)?.keys() ?? []), ...(state.gains.get(v)?.keys() ?? [])]);
  [u, v].forEach((node) => neighbours.delete(node));
  const updated = [...neighbours].map((w): [number, number] => [w, mergedGain(state, merge, w)]);
  updated.forEach(([w, gain]) => {
    state.gains.get(v)?.set(w, gain);
    state.gains.get(w)?.set(v, gain);
  });
  state.gains.get(v)?.delete(u);
  state.gains.get(u)?.forEach((_gain, w) => state.gains.get(w)?.delete(u));
  state.gains.delete(u);
  state.members.set(v, [...(state.members.get(v) ?? []), ...(state.members.get(u) ?? [])]);
  state.members.delete(u);
  state.share[v] = (state.share[v] ?? 0) + (state.share[u] ?? 0);
  state.share[u] = 0;
}

/** Each node's community, numbered from 1 in order of the communities' first nodes, or undefined when the
 *  weights sum to 0 (networkx divides by the total). `edges` are the collapsed undirected edges. */
export function greedyCommunities(labels: readonly CellValue[], edges: readonly Edge[], resolution: number): number[] | undefined {
  if (total(edges) === 0) return undefined;
  const state = startingState(labels.length, edges, resolution);
  for (let merge = bestMerge(state, labels); merge && merge.gain >= 0; merge = bestMerge(state, labels)) applyMerge(state, merge);
  return communityNumbers(labels.length, [...state.members.values()]);
}

/** Each node's community number, communities numbered from 1 by their earliest node. */
function communityNumbers(nodeCount: number, groups: readonly (readonly number[])[]): number[] {
  const ordered = groups.toSorted((left, right) => Math.min(...left) - Math.min(...right));
  const numbers = Array.from({ length: nodeCount }, () => 0);
  ordered.forEach((group, at) => group.forEach((node) => (numbers[node] = at + 1)));
  return numbers;
}

/** networkx's modularity of a partition: Σ L_c/m − γ(d_c/2m)², L_c the weight inside c and d_c its degree. */
export function modularity(nodeCount: number, edges: readonly Edge[], community: readonly number[], resolution: number): number {
  const degree = degrees(nodeCount, edges);
  const degreeSum = degree.reduce((sum, value) => sum + value, 0);
  const m = degreeSum / 2;
  const inside = new Map<number, number>();
  const communityDegree = new Map<number, number>();
  edges.forEach(({ from, to, weight }) => {
    const label = community[from] ?? 0;
    if (label === community[to]) inside.set(label, (inside.get(label) ?? 0) + weight);
  });
  degree.forEach((value, node) => communityDegree.set(community[node] ?? 0, (communityDegree.get(community[node] ?? 0) ?? 0) + value));
  const norm = 1 / (degreeSum * degreeSum);
  return [...communityDegree.entries()].reduce((sum, [label, value]) => sum + (inside.get(label) ?? 0) / m - resolution * value * value * norm, 0);
}
