/**
 * Every simple cycle of a graph, as networkx 3.7's simple_cycles lists them (self-loops as cycles of one
 * node; directed, a cycle of two nodes too; undirected, three nodes or more, each cycle once), written in
 * one canonical form: from its earliest node, undirected in the direction whose second node is earlier, and
 * sorted by length, then node by node. The count can grow exponentially, so the search stops past a number
 * of cycles or of steps and answers undefined. Pure.
 */

import type { Neighbour } from "./edge-list";

export const MAX_CYCLES = 10_000;
export const MAX_STEPS = 2_000_000;

interface Search {
  adjacency: readonly (readonly Neighbour[])[];
  directed: boolean;
  cycles: number[][];
  steps: number;
}

/** Whether the search has gone past its bounds. */
const overrun = (search: Search): boolean => search.cycles.length > MAX_CYCLES || search.steps > MAX_STEPS;

/** Whether reaching the start again from `path` closes a cycle networkx lists, in its canonical direction. */
function closes(path: readonly number[], directed: boolean): boolean {
  if (directed) return path.length >= 2;
  return path.length >= 3 && (path[1] ?? 0) < (path.at(-1) ?? 0);
}

/** One step from the path's last node: its next neighbour closes a cycle, extends the path, or is passed;
 *  with none left, the path steps back. */
function step(search: Search, path: number[], next: number[], onPath: Set<number>): void {
  const [start = 0] = path;
  const last = path.at(-1) ?? 0;
  const at = next.at(-1) ?? 0;
  const neighbour = search.adjacency[last]?.[at];
  if (!neighbour) {
    onPath.delete(last);
    path.pop();
    next.pop();
    return;
  }
  next[next.length - 1] = at + 1;
  search.steps += 1;
  const { to } = neighbour;
  if (to === start && closes(path, search.directed)) search.cycles.push([...path]);
  if (to <= start || onPath.has(to)) return;
  path.push(to);
  next.push(0);
  onPath.add(to);
}

/** Every cycle whose earliest node is `start`, found on an explicit stack so a long path cannot overflow. */
function cyclesFrom(search: Search, start: number): void {
  const path = [start];
  const next = [0];
  const onPath = new Set([start]);
  while (path.length > 0 && !overrun(search)) step(search, path, next, onPath);
}

const byLengthThenNodes = (left: readonly number[], right: readonly number[]): number =>
  left.length - right.length || (left.find((node, at) => node !== right[at]) ?? 0) - (right.find((node, at) => node !== left[at]) ?? 0);

/** The cycles in canonical form, or undefined past MAX_CYCLES cycles or MAX_STEPS steps. */
export function simpleCycles(adjacency: readonly (readonly Neighbour[])[], directed: boolean): number[][] | undefined {
  const search: Search = { adjacency, directed, cycles: [], steps: 0 };
  adjacency.forEach((neighbours, start) => {
    if (neighbours.some(({ to }) => to === start)) search.cycles.push([start]);
    if (!overrun(search)) cyclesFrom(search, start);
  });
  return overrun(search) ? undefined : search.cycles.toSorted(byLengthThenNodes);
}
