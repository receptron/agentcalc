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
import { pythonSum } from "./python-sum-math";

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

const TYPE_ORDER: Record<string, number> = { number: 0, boolean: 1, string: 2 };

/** Text as Python compares it: code point by code point, not by UTF-16 code unit. */
function compareText(left: string, right: string): number {
  const [a, b] = [Array.from(left, (char) => char.codePointAt(0) ?? 0), Array.from(right, (char) => char.codePointAt(0) ?? 0)];
  const at = a.findIndex((point, index) => point !== b[index]);
  if (at === -1) return a.length - b.length;
  return at < b.length ? (a[at] ?? 0) - (b[at] ?? 0) : 1;
}

/** A label as Python compares it with numbers (True is 1), or undefined for text. */
const numeric = (label: CellValue): number | undefined => (typeof label === "boolean" ? Number(label) : typeof label === "number" ? label : undefined);

/** Labels as Python compares them: numbers and logicals by value, text by code point, text after both.
 *  Python cannot order a number against text, nor tell TRUE from 1; numbers come first in both cases. */
export function compareLabels(left: CellValue, right: CellValue): number {
  const [a, b] = [numeric(left), numeric(right)];
  if (a !== undefined && b !== undefined && a !== b) return a - b;
  const byType = (TYPE_ORDER[typeof left] ?? 3) - (TYPE_ORDER[typeof right] ?? 3);
  if (byType !== 0 || a !== undefined) return byType;
  return compareText(String(left), String(right));
}

/** Each node's weighted degree as networkx's degree view sums it: its edges in order, then a self-loop again. */
function degrees(nodeCount: number, edges: readonly Edge[]): number[] {
  const incident = Array.from({ length: nodeCount }, (): number[] => []);
  const loops = Array.from({ length: nodeCount }, () => 0);
  edges.forEach(({ from, to, weight }) => {
    incident[from]?.push(weight);
    if (from === to) loops[from] = weight;
    else incident[to]?.push(weight);
  });
  return incident.map((weights, node) => pythonSum(weights) + (loops[node] ?? 0));
}

/** networkx's G.size(weight): the degrees summed, halved. */
const total = (degree: readonly number[]): number => pythonSum(degree) / 2;

/** The starting state: every node alone, ΔQ = w/m − γ(aᵤaᵥ + aᵤaᵥ) for each edge between two nodes. */
function startingState(nodeCount: number, edges: readonly Edge[], resolution: number): Greedy {
  const degree = degrees(nodeCount, edges);
  const q0 = 1 / total(degree);
  const share = degree.map((value) => value * q0 * 0.5);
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

/** Each node's place among the labels in Python's order, so the merge scan compares numbers, not labels. */
export function labelRanks(labels: readonly CellValue[]): number[] {
  const rank = Array.from({ length: labels.length }, () => 0);
  labels
    .map((label, node) => ({ label, node }))
    .toSorted((left, right) => compareLabels(left.label, right.label))
    .forEach(({ node }, place) => (rank[node] = place));
  return rank;
}

/** Whether `candidate` comes before `best` in networkx's heap order. */
function precedes(candidate: Merge, best: Merge | undefined, rank: readonly number[]): boolean {
  if (!best) return true;
  if (candidate.gain !== best.gain) return candidate.gain > best.gain;
  const byFrom = (rank[candidate.from] ?? 0) - (rank[best.from] ?? 0);
  return byFrom !== 0 ? byFrom < 0 : (rank[candidate.into] ?? 0) < (rank[best.into] ?? 0);
}

/** The pair networkx merges next, or undefined when no two communities touch. */
function bestMerge({ gains }: Greedy, rank: readonly number[]): Merge | undefined {
  const state: { best: Merge | undefined } = { best: undefined };
  gains.forEach((row, from) =>
    row.forEach((gain, into) => {
      const candidate = { gain, from, into };
      if (precedes(candidate, state.best, rank)) state.best = candidate;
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

/** Why the weights cannot be scored: they sum to 0 (networkx divides by the total), or the total or its
 *  reciprocal is not finite, so every gain would be NaN; undefined when they can. */
export function weightRefusal(nodeCount: number, edges: readonly Edge[]): "zero" | "extreme" | undefined {
  const weight = total(degrees(nodeCount, edges));
  if (weight === 0) return "zero";
  return Number.isFinite(weight) && Number.isFinite(1 / weight) ? undefined : "extreme";
}

/** Each node's community, numbered from 1 in order of the communities' first nodes, or undefined when the
 *  weights cannot be scored (weightRefusal). `edges` are the collapsed undirected edges. */
export function greedyCommunities(labels: readonly CellValue[], edges: readonly Edge[], resolution: number): number[] | undefined {
  if (weightRefusal(labels.length, edges) !== undefined) return undefined;
  const state = startingState(labels.length, edges, resolution);
  const rank = labelRanks(labels);
  for (let merge = bestMerge(state, rank); merge && merge.gain >= 0; merge = bestMerge(state, rank)) applyMerge(state, merge);
  return communityNumbers(labels.length, [...state.members.values()]);
}

/** Each node's community number, communities numbered from 1 by their earliest node. */
export function communityNumbers(nodeCount: number, groups: readonly (readonly number[])[]): number[] {
  const earliest = (group: readonly number[]): number => group.reduce((least, node) => Math.min(least, node), Infinity);
  const ordered = groups.map((group) => ({ group, first: earliest(group) })).toSorted((left, right) => left.first - right.first);
  const numbers = Array.from({ length: nodeCount }, () => 0);
  ordered.forEach(({ group }, at) => group.forEach((node) => (numbers[node] = at + 1)));
  return numbers;
}

/** Whether networkx's modularity fails on these weights: squaring the degree sum overflows (OverflowError),
 *  or leaves a number whose reciprocal is not finite (ZeroDivisionError at 0, an infinite modularity just above it). */
export function modularityRefused(nodeCount: number, edges: readonly Edge[]): boolean {
  const squared = pythonSum(degrees(nodeCount, edges)) ** 2;
  return !Number.isFinite(squared) || !Number.isFinite(1 / squared);
}

/** networkx's modularity of a partition: Σ L_c/m − γ(d_c/2m)², L_c the weight inside c and d_c its degree. */
export function modularity(nodeCount: number, edges: readonly Edge[], community: readonly number[], resolution: number): number {
  const degree = degrees(nodeCount, edges);
  const degreeSum = pythonSum(degree);
  const m = degreeSum / 2;
  const norm = 1 / (degreeSum * degreeSum);
  const inside = groupedInOrder(
    edges.filter(({ from, to }) => community[from] !== undefined && community[from] === community[to]),
    ({ from }) => community[from] ?? 0,
  );
  const degreeOf = groupedInOrder(
    degree.map((value, node) => ({ value, node })).filter(({ node }) => community[node] !== undefined),
    ({ node }) => community[node] ?? 0,
  );
  const contribution = (label: number): number => {
    const communityDegree = pythonSum((degreeOf.get(label) ?? []).map(({ value }) => value));
    return pythonSum((inside.get(label) ?? []).map(({ weight }) => weight)) / m - resolution * communityDegree * communityDegree * norm;
  };
  return pythonSum([...new Set(community)].map(contribution));
}

/** The items grouped by key in one pass, each group keeping the items' order. */
function groupedInOrder<T>(items: readonly T[], keyOf: (item: T) => number): Map<number, T[]> {
  const groups = new Map<number, T[]>();
  items.forEach((item) => {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  });
  return groups;
}
