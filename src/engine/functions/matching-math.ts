/**
 * A maximum weight matching of an undirected graph by Edmonds' blossom algorithm with the primal-dual weights,
 * ported step for step from networkx 3.7's max_weight_matching (Van Rantwijk's form) over numbered nodes.
 * With `maxCardinality`, the heaviest among the matchings of most edges. Pure.
 */

export interface WeightedEdge {
  from: number;
  to: number;
  weight: number;
}

type Pair = [number, number];

interface Blossom {
  childs: Item[];
  edges: Pair[];
  bestEdges: Pair[] | undefined;
}

type Item = number | Blossom;

const [S_LABEL, T_LABEL, SCANNED] = [1, 2, 5];
const BREADCRUMB = 4;
const NO_NODE = -1;

interface State {
  neighbours: Map<number, number>[];
  maxCardinality: boolean;
  mate: Map<number, number>;
  label: Map<Item, number>;
  labelEdge: Map<Item, Pair | undefined>;
  inBlossom: Item[];
  parent: Map<Item, Blossom | undefined>;
  base: Map<Item, number>;
  bestEdge: Map<Item, Pair | undefined>;
  dual: number[];
  blossomDual: Map<Blossom, number>;
  allowed: Set<string>;
  queue: number[];
}

const isBlossom = (item: Item | undefined): item is Blossom => typeof item === "object";
const wrapped = (length: number, index: number): number => ((index % length) + length) % length;
const childAt = (blossom: Blossom, index: number): Item => blossom.childs[wrapped(blossom.childs.length, index)] ?? NO_NODE;
const edgeAt = (blossom: Blossom, index: number): Pair => blossom.edges[wrapped(blossom.edges.length, index)] ?? [NO_NODE, NO_NODE];
const turned = ([v, w]: Pair): Pair => [w, v];
/** The blossom's edge stepping from child j in direction `step`, as networkx reads it. */
const stepEdge = (blossom: Blossom, j: number, step: number): Pair => (step === 1 ? edgeAt(blossom, j) : turned(edgeAt(blossom, j - 1)));
const pairKey = (v: number, w: number): string => `${v},${w}`;
const allow = (state: State, v: number, w: number): void => {
  state.allowed.add(pairKey(v, w));
  state.allowed.add(pairKey(w, v));
};
const inOf = (state: State, v: number): Item => state.inBlossom[v] ?? v;
const baseOf = (state: State, item: Item): number => state.base.get(item) ?? NO_NODE;
const mateOf = (state: State, v: number): number => state.mate.get(v) ?? NO_NODE;
const edgeOf = (state: State, item: Item): Pair => state.labelEdge.get(item) ?? [NO_NODE, NO_NODE];
const slack = (state: State, [v, w]: Pair): number => (state.dual[v] ?? 0) + (state.dual[w] ?? 0) - 2 * (state.neighbours[v]?.get(w) ?? 0);

/** The nodes inside a blossom. */
function leaves(blossom: Blossom): number[] {
  const found: number[] = [];
  const stack: Item[] = [...blossom.childs];
  while (stack.length > 0) {
    const item = stack.pop() ?? NO_NODE;
    if (isBlossom(item)) stack.push(...item.childs);
    else found.push(item);
  }
  return found;
}

function assignLabel(state: State, w: number, label: number, v: number): void {
  const b = inOf(state, w);
  const edge: Pair | undefined = v === NO_NODE ? undefined : [v, w];
  [w, b].forEach((item) => {
    state.label.set(item, label);
    state.labelEdge.set(item, edge);
    state.bestEdge.set(item, undefined);
  });
  if (label === S_LABEL) state.queue.push(...(isBlossom(b) ? leaves(b) : [b]));
  else if (label === T_LABEL) assignLabel(state, mateOf(state, baseOf(state, b)), S_LABEL, baseOf(state, b));
}

/** Traces back from v and w to find a new blossom's base, or NO_NODE when the trace finds an augmenting path. */
function scanBlossom(state: State, start: number, other: number): number {
  const path: Item[] = [];
  let [v, w] = [start, other];
  let base = NO_NODE;
  while (v !== NO_NODE) {
    const b = inOf(state, v);
    if (((state.label.get(b) ?? 0) & BREADCRUMB) !== 0) {
      base = baseOf(state, b);
      break;
    }
    path.push(b);
    state.label.set(b, SCANNED);
    v = state.labelEdge.get(b) === undefined ? NO_NODE : edgeOf(state, inOf(state, edgeOf(state, b)[0]))[0];
    if (w !== NO_NODE) [v, w] = [w, v];
  }
  path.forEach((b) => state.label.set(b, S_LABEL));
  return base;
}

/** The sub-blossoms from `from` back to `stop` along the label edges, each given the parent `blossom`. */
function chainTo(state: State, blossom: Blossom, from: number, stop: Item): [Item[], Pair[]] {
  const [childs, edges]: [Item[], Pair[]] = [[], []];
  let b = inOf(state, from);
  while (b !== stop) {
    state.parent.set(b, blossom);
    childs.push(b);
    edges.push(edgeOf(state, b));
    b = inOf(state, edgeOf(state, b)[0]);
  }
  return [childs, edges];
}

/** The edges from a sub-blossom's nodes to their neighbours. */
function edgesOut(state: State, item: Item): Pair[] {
  if (isBlossom(item) && item.bestEdges !== undefined) {
    const kept = item.bestEdges;
    item.bestEdges = undefined;
    return kept;
  }
  const nodes = isBlossom(item) ? leaves(item) : [item];
  return nodes.flatMap((v) => [...(state.neighbours[v]?.keys() ?? [])].filter((w) => w !== v).map((w): Pair => [v, w]));
}

/** Records the least-slack edge from a new blossom to each S-blossom next to it. */
function keepBestEdges(state: State, blossom: Blossom): void {
  const bestTo = new Map<Item, Pair>();
  blossom.childs.forEach((child) => {
    edgesOut(state, child).forEach((edge) => {
      const [i, j] = inOf(state, edge[1]) === blossom ? [edge[1], edge[0]] : edge;
      const bj = inOf(state, j);
      const held = bestTo.get(bj);
      if (bj !== blossom && state.label.get(bj) === S_LABEL && (held === undefined || slack(state, [i, j]) < slack(state, held))) bestTo.set(bj, edge);
    });
    state.bestEdge.set(child, undefined);
  });
  blossom.bestEdges = [...bestTo.values()];
  const best = blossom.bestEdges.reduce<Pair | undefined>(
    (least, edge) => (least === undefined || slack(state, edge) < slack(state, least) ? edge : least),
    undefined,
  );
  state.bestEdge.set(blossom, best);
}

/** Shrinks the odd cycle through the edge (v, w) and the base into a new S-blossom. */
function addBlossom(state: State, base: number, v: number, w: number): void {
  const bb = inOf(state, base);
  const blossom: Blossom = { childs: [], edges: [], bestEdges: undefined };
  state.base.set(blossom, base);
  state.parent.set(blossom, undefined);
  state.parent.set(bb, blossom);
  const [vChilds, vEdges] = chainTo(state, blossom, v, bb);
  const [wChilds, wEdges] = chainTo(state, blossom, w, bb);
  blossom.childs = [bb, ...vChilds.reverse(), ...wChilds];
  blossom.edges = [...vEdges.reverse(), [v, w], ...wEdges.map(([x, y]): Pair => [y, x])];
  state.label.set(blossom, S_LABEL);
  state.labelEdge.set(blossom, state.labelEdge.get(bb));
  state.blossomDual.set(blossom, 0);
  leaves(blossom).forEach((leaf) => {
    if (state.label.get(inOf(state, leaf)) === T_LABEL) state.queue.push(leaf);
    state.inBlossom[leaf] = blossom;
  });
  keepBestEdges(state, blossom);
}

/** Relabels the sub-blossoms of an expanded T-blossom along the even path from its entry to its base. */
function relabelExpanded(state: State, blossom: Blossom): void {
  const entry = inOf(state, edgeOf(state, blossom)[1]);
  let j = blossom.childs.indexOf(entry);
  const step = (j & 1) === 0 ? -1 : 1;
  if (step === 1) j -= blossom.childs.length;
  let [v, w] = edgeOf(state, blossom);
  while (j !== 0) {
    const [p, q] = stepEdge(blossom, j, step);
    state.label.delete(w);
    state.label.delete(q);
    assignLabel(state, w, T_LABEL, v);
    allow(state, p, q);
    j += step;
    [v, w] = stepEdge(blossom, j, step);
    allow(state, v, w);
    j += step;
  }
  const bw = childAt(blossom, j);
  [w, bw].forEach((item) => {
    state.label.set(item, T_LABEL);
    state.labelEdge.set(item, [v, w]);
  });
  state.bestEdge.set(bw, undefined);
  relabelRest(state, blossom, j + step, step, entry);
}

/** Relabels the sub-blossoms off the even path that a T-labelled node inside them reached. */
function relabelRest(state: State, blossom: Blossom, from: number, step: number, entry: Item): void {
  for (let j = from; childAt(blossom, j) !== entry; j += step) {
    const bv = childAt(blossom, j);
    if (state.label.get(bv) === S_LABEL) continue;
    const v = isBlossom(bv) ? leaves(bv).find((leaf) => state.label.has(leaf)) : bv;
    if (v === undefined || !state.label.has(v)) continue;
    state.label.delete(v);
    state.label.delete(mateOf(state, baseOf(state, bv)));
    assignLabel(state, v, T_LABEL, edgeOf(state, v)[0]);
  }
}

/** Expands a blossom into its sub-blossoms; at a stage's end, recursively those whose dual is 0. */
function expandBlossom(state: State, blossom: Blossom, endStage: boolean): void {
  blossom.childs.forEach((child) => {
    state.parent.set(child, undefined);
    if (!isBlossom(child)) state.inBlossom[child] = child;
    else if (endStage && state.blossomDual.get(child) === 0) expandBlossom(state, child, endStage);
    else
      leaves(child).forEach((leaf) => {
        state.inBlossom[leaf] = child;
      });
  });
  if (!endStage && state.label.get(blossom) === T_LABEL) relabelExpanded(state, blossom);
  [state.label, state.labelEdge, state.bestEdge, state.parent, state.base].forEach((map) => map.delete(blossom));
  state.blossomDual.delete(blossom);
}

/** Swaps matched and unmatched edges along the even path from v to the blossom's base, making v the base. */
function augmentBlossom(state: State, blossom: Blossom, v: number): void {
  let t: Item = v;
  while (state.parent.get(t) !== blossom) t = state.parent.get(t) ?? blossom;
  if (isBlossom(t)) augmentBlossom(state, t, v);
  const i = blossom.childs.indexOf(t);
  const step = (i & 1) === 0 ? -1 : 1;
  for (let j = step === 1 ? i - blossom.childs.length : i; j !== 0;) {
    j += step;
    const [w, x] = stepEdge(blossom, j, step);
    const first = childAt(blossom, j);
    if (isBlossom(first)) augmentBlossom(state, first, w);
    j += step;
    const second = childAt(blossom, j);
    if (isBlossom(second)) augmentBlossom(state, second, x);
    state.mate.set(w, x);
    state.mate.set(x, w);
  }
  blossom.childs = [...blossom.childs.slice(i), ...blossom.childs.slice(0, i)];
  blossom.edges = [...blossom.edges.slice(i), ...blossom.edges.slice(0, i)];
  state.base.set(blossom, baseOf(state, blossom.childs[0] ?? v));
}

/** Augments the matching along the path through the edge (v, w) between two S-blossoms' roots. */
function augmentMatching(state: State, v: number, w: number): void {
  const ends: Pair[] = [
    [v, w],
    [w, v],
  ];
  ends.forEach(([from, to]) => {
    let [s, j] = [from, to];
    for (;;) {
      const bs = inOf(state, s);
      if (isBlossom(bs)) augmentBlossom(state, bs, s);
      state.mate.set(s, j);
      if (state.labelEdge.get(bs) === undefined) return;
      const bt = inOf(state, edgeOf(state, bs)[0]);
      [s, j] = edgeOf(state, bt);
      if (isBlossom(bt)) augmentBlossom(state, bt, j);
      state.mate.set(j, s);
    }
  });
}

/** Follows the tight edge (v, w) from an S-node: labels, shrinks a blossom, or augments (answering true). */
function useTightEdge(state: State, v: number, w: number): boolean {
  const bw = inOf(state, w);
  const label = state.label.get(bw);
  if (label === undefined) assignLabel(state, w, T_LABEL, v);
  else if (label === S_LABEL) {
    const base = scanBlossom(state, v, w);
    if (base === NO_NODE) {
      augmentMatching(state, v, w);
      return true;
    }
    addBlossom(state, base, v, w);
  } else if (!state.label.has(w)) {
    state.label.set(w, T_LABEL);
    state.labelEdge.set(w, [v, w]);
  }
  return false;
}

/** Keeps (v, w) as the least-slack edge to a free node or between S-blossoms, where it beats the one held. */
function keepIfBest(state: State, v: number, w: number, edgeSlack: number): void {
  const bw = inOf(state, w);
  const owner = state.label.get(bw) === S_LABEL ? inOf(state, v) : state.label.has(w) ? undefined : w;
  if (owner === undefined) return;
  const held = state.bestEdge.get(owner);
  if (held === undefined || edgeSlack < slack(state, held)) state.bestEdge.set(owner, [v, w]);
}

/** Scans the S-node v's edges; true when an augmentation was made. */
function scanNode(state: State, v: number): boolean {
  for (const w of state.neighbours[v]?.keys() ?? []) {
    if (w === v || inOf(state, v) === inOf(state, w)) continue;
    const key = pairKey(v, w);
    const edgeSlack = state.allowed.has(key) ? 0 : slack(state, [v, w]);
    if (!state.allowed.has(key) && edgeSlack <= 0) allow(state, v, w);
    if (!state.allowed.has(key)) keepIfBest(state, v, w, edgeSlack);
    else if (useTightEdge(state, v, w)) return true;
  }
  return false;
}

interface DualStep {
  kind: number;
  delta: number;
  edge?: Pair;
  blossom?: Blossom;
}

const least = (values: readonly number[]): number => values.reduce((smallest, value) => Math.min(smallest, value), Infinity);
const [NONE, FREE_NODE, TO_FREE, BETWEEN_S, T_BLOSSOM] = [-1, 1, 2, 3, 4];

/** The smallest dual change that keeps every slack non-negative, and what it makes tight. */
function dualStep(state: State): DualStep {
  let step: DualStep = state.maxCardinality ? { kind: NONE, delta: 0 } : { kind: FREE_NODE, delta: least(state.dual) };
  const better = (delta: number): boolean => step.kind === NONE || delta < step.delta;
  state.dual.forEach((_dual, v) => {
    const edge = state.bestEdge.get(v);
    if (!state.label.has(inOf(state, v)) && edge !== undefined && better(slack(state, edge))) step = { kind: TO_FREE, delta: slack(state, edge), edge };
  });
  state.parent.forEach((parent, b) => {
    const edge = state.bestEdge.get(b);
    if (parent === undefined && state.label.get(b) === S_LABEL && edge !== undefined && better(slack(state, edge) / 2))
      step = { kind: BETWEEN_S, delta: slack(state, edge) / 2, edge };
  });
  state.blossomDual.forEach((dual, blossom) => {
    if (state.parent.get(blossom) === undefined && state.label.get(blossom) === T_LABEL && better(dual)) step = { kind: T_BLOSSOM, delta: dual, blossom };
  });
  return step.kind === NONE ? { kind: FREE_NODE, delta: Math.max(0, least(state.dual)) } : step;
}

function moveDuals(state: State, delta: number): void {
  state.dual.forEach((dual, v) => {
    const label = state.label.get(inOf(state, v));
    if (label === S_LABEL) state.dual[v] = dual - delta;
    else if (label === T_LABEL) state.dual[v] = dual + delta;
  });
  state.blossomDual.forEach((dual, blossom) => {
    if (state.parent.get(blossom) !== undefined) return;
    const label = state.label.get(blossom);
    if (label === S_LABEL) state.blossomDual.set(blossom, dual + delta);
    else if (label === T_LABEL) state.blossomDual.set(blossom, dual - delta);
  });
}

/** Applies one dual step; true when the stage is over (no augmenting path left). */
function applyDualStep(state: State, step: DualStep): boolean {
  moveDuals(state, step.delta);
  if (step.kind === FREE_NODE) return true;
  if (step.edge !== undefined) {
    const [v, w] = step.edge;
    allow(state, v, w);
    state.queue.push(v);
  } else if (step.blossom !== undefined) expandBlossom(state, step.blossom, false);
  return false;
}

function startStage(state: State): void {
  [state.label, state.labelEdge, state.bestEdge].forEach((map) => map.clear());
  state.blossomDual.forEach((_dual, blossom) => {
    blossom.bestEdges = undefined;
  });
  state.allowed.clear();
  state.queue.length = 0;
  state.dual.forEach((_dual, v) => {
    if (!state.mate.has(v) && !state.label.has(inOf(state, v))) assignLabel(state, v, S_LABEL, NO_NODE);
  });
}

/** One stage: grows the alternating forest until it augments (true) or the duals show none is left. */
function runStage(state: State): boolean {
  startStage(state);
  for (;;) {
    while (state.queue.length > 0) {
      if (scanNode(state, state.queue.pop() ?? NO_NODE)) return true;
    }
    if (applyDualStep(state, dualStep(state))) return false;
  }
}

function expandEndedBlossoms(state: State): void {
  [...state.blossomDual.keys()].forEach((blossom) => {
    if (state.blossomDual.get(blossom) === 0 && state.parent.get(blossom) === undefined && state.label.get(blossom) === S_LABEL)
      expandBlossom(state, blossom, true);
  });
}

function initialState(nodeCount: number, edges: readonly WeightedEdge[], maxCardinality: boolean): State {
  const neighbours = Array.from({ length: nodeCount }, () => new Map<number, number>());
  edges.forEach(({ from, to, weight }) => {
    neighbours[from]?.set(to, weight);
    neighbours[to]?.set(from, weight);
  });
  const nodes = neighbours.map((_unused, v) => v);
  const maxWeight = edges.reduce((most, { from, to, weight }) => (from !== to && weight > most ? weight : most), 0);
  return {
    neighbours,
    maxCardinality,
    mate: new Map(),
    label: new Map(),
    labelEdge: new Map(),
    inBlossom: [...nodes],
    parent: new Map(nodes.map((v) => [v, undefined])),
    base: new Map(nodes.map((v) => [v, v])),
    bestEdge: new Map(),
    dual: nodes.map(() => maxWeight),
    blossomDual: new Map(),
    allowed: new Set(),
    queue: [],
  };
}

/** Each node's mate, NO_NODE (-1) for a node left unmatched; edges distinct, one per pair. */
export function maxWeightMatching(nodeCount: number, edges: readonly WeightedEdge[], maxCardinality: boolean): number[] {
  const state = initialState(nodeCount, edges, maxCardinality);
  while (runStage(state)) expandEndedBlossoms(state);
  return state.dual.map((_dual, v) => mateOf(state, v));
}
