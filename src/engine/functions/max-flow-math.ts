/**
 * Maximum flow by Dinic's algorithm over numbered nodes and capacity arcs, and the minimum cut networkx's
 * minimum_cut answers: the sink side is every node that still reaches the sink through arcs with room left.
 * Pure.
 */

export interface Arc {
  from: number;
  to: number;
  capacity: number;
}

export interface MaxFlow {
  value: number;
  /** The flow on each arc, in the arcs' order. */
  flows: number[];
  /** Whether each node lies on the source's side of the minimum cut. */
  sourceSide: boolean[];
}

/** Arc i is residual edge 2i and its reverse 2i + 1; `out` lists each node's residual edges. */
interface Residual {
  head: number[];
  room: number[];
  out: number[][];
}

const UNREACHED = -1;

function residualOf(nodeCount: number, arcs: readonly Arc[]): Residual {
  const network: Residual = { head: [], room: [], out: Array.from({ length: nodeCount }, () => []) };
  arcs.forEach(({ from, to, capacity }) => {
    network.out[from]?.push(network.head.length);
    network.head.push(to);
    network.room.push(capacity);
    network.out[to]?.push(network.head.length);
    network.head.push(from);
    network.room.push(0);
  });
  return network;
}

/** Each node's arc count from the source over edges with room, UNREACHED where none leads. */
function levelsFrom(network: Residual, source: number): number[] {
  const level = network.out.map(() => UNREACHED);
  level[source] = 0;
  const queue = [source];
  for (let at = 0; at < queue.length; at += 1) {
    const node = queue[at] ?? 0;
    (network.out[node] ?? []).forEach((edge) => {
      const next = network.head[edge] ?? 0;
      if ((network.room[edge] ?? 0) > 0 && level[next] === UNREACHED) {
        level[next] = (level[node] ?? 0) + 1;
        queue.push(next);
      }
    });
  }
  return level;
}

interface Phase {
  network: Residual;
  level: number[];
  /** Each node's next residual edge to try. */
  cursor: number[];
  sink: number;
}

/** The next edge from `node` to a node one level on with room, the cursor moved past dead ones. */
function admissibleEdge(phase: Phase, node: number): number | undefined {
  const edges = phase.network.out[node] ?? [];
  while ((phase.cursor[node] ?? 0) < edges.length) {
    const edge = edges[phase.cursor[node] ?? 0] ?? 0;
    const next = phase.network.head[edge] ?? 0;
    if ((phase.network.room[edge] ?? 0) > 0 && phase.level[next] === (phase.level[node] ?? 0) + 1) return edge;
    phase.cursor[node] = (phase.cursor[node] ?? 0) + 1;
  }
  return undefined;
}

/** Pushes the path's bottleneck along it and answers the amount pushed. */
function pushAlong(network: Residual, path: readonly number[]): number {
  const amount = path.reduce((least, edge) => Math.min(least, network.room[edge] ?? 0), Infinity);
  path.forEach((edge) => {
    network.room[edge] = (network.room[edge] ?? 0) - amount;
    network.room[edge ^ 1] = (network.room[edge ^ 1] ?? 0) + amount;
  });
  return amount;
}

/** Steps back from a dead end: the node is closed to this phase and the edge into it skipped. */
function retreat(phase: Phase, path: number[], node: number): number {
  phase.level[node] = UNREACHED;
  const edge = path.pop() ?? 0;
  const back = phase.network.head[edge ^ 1] ?? 0;
  phase.cursor[back] = (phase.cursor[back] ?? 0) + 1;
  return back;
}

/** A blocking flow of the level graph, found by depth-first walks on an explicit path. */
function blockingFlow(phase: Phase, source: number): void {
  const path: number[] = [];
  let node = source;
  for (;;) {
    if (node === phase.sink) {
      pushAlong(phase.network, path);
      path.length = 0;
      node = source;
      continue;
    }
    const edge = admissibleEdge(phase, node);
    if (edge !== undefined) {
      path.push(edge);
      node = phase.network.head[edge] ?? 0;
    } else if (node === source) return;
    else node = retreat(phase, path, node);
  }
}

/** Whether each node can still reach the sink over residual edges with room. */
function reachesSink(network: Residual, sink: number): boolean[] {
  const reaches = network.out.map(() => false);
  reaches[sink] = true;
  const queue = [sink];
  for (let at = 0; at < queue.length; at += 1) {
    (network.out[queue[at] ?? 0] ?? []).forEach((edge) => {
      const before = network.head[edge] ?? 0;
      if (!reaches[before] && (network.room[edge ^ 1] ?? 0) > 0) {
        reaches[before] = true;
        queue.push(before);
      }
    });
  }
  return reaches;
}

/** The maximum flow from source to sink (different nodes) over arcs with capacities of 0 or more. */
export function maxFlow(nodeCount: number, arcs: readonly Arc[], source: number, sink: number): MaxFlow {
  const network = residualOf(nodeCount, arcs);
  for (;;) {
    const level = levelsFrom(network, source);
    if (level[sink] === UNREACHED) break;
    blockingFlow({ network, level, cursor: network.out.map(() => 0), sink }, source);
  }
  const flows = arcs.map((_arc, at) => network.room[2 * at + 1] ?? 0);
  const value = arcs.reduce((total, arc, at) => total + (arc.from === source ? (flows[at] ?? 0) : 0) - (arc.to === source ? (flows[at] ?? 0) : 0), 0);
  return { value, flows, sourceSide: reachesSink(network, sink).map((reaches) => !reaches) };
}
