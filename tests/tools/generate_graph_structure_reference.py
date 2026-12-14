# /// script
# requires-python = ">=3.12,!=3.14.1"
# dependencies = ["networkx==3.7"]
# ///
"""Reference answers for GRAPH.COMMUNITIES, GRAPH.CLUSTERING, GRAPH.CYCLES and GRAPH.BRIDGES, from networkx
itself, over edge tables drawn from a fixed seed.

Each case is an edge table (source, target and, sometimes, a weight). The graph is built as the GRAPH
functions read the table: nodes numbered in order of first appearance (networkx keeps insertion order),
parallel edges collapsed to the lightest weight, self-loops kept. Node labels are all whole numbers or all
text, as Python compares them. Some graphs are sparse trees with a few extra edges, so bridges and cut nodes
occur; some are dense, so communities tie.

- communities: greedy_modularity_communities(G, weight="weight" when weighted, resolution), renumbered from 1
  by each community's first node, and modularity(G, communities, weight, resolution).
- clustering: clustering(G), triangles(G), average_clustering(G) and transitivity(G) on the undirected graph,
  weights ignored.
- cycles: simple_cycles on the undirected graph and on the directed one, each cycle rotated to start at its
  earliest node (undirected: turned so its second node is the earlier of its neighbours there), sorted by
  length then node by node; left out (null) past CYCLE_EDGES edges, where the count explodes.
- bridges: bridges(G) as (earlier, later) pairs in node order, and articulation_points(G) in node order.

Writes tests/engine/fixtures/graph-structure-reference.json, which
tests/engine/test_graphStructureReference.ts compares the engine against.
Regenerate with:  uv run tests/tools/generate_graph_structure_reference.py && yarn format
"""

import json
import random
from pathlib import Path

import networkx as nx

SEED = 20261214
CASES = 150
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "graph-structure-reference.json"
TEXT = "abcdefghijklmnopqrstuvwxyz"
CYCLE_EDGES = 22


def label_of(rng, text, node):
    return TEXT[node % 26] + (str(node // 26) if node >= 26 else "") if text else node * 3 % 101


def edge_table(rng):
    nodes = rng.choice([3, 5, 8, 12, 20, 30])
    kind = rng.choice(["tree", "sparse", "dense", "clusters"])
    pairs = []
    if kind in ("tree", "sparse"):
        pairs = [(rng.randrange(0, v), v) for v in range(1, nodes)]
        extra = 0 if kind == "tree" else rng.randint(1, nodes // 2 + 1)
        pairs += [(rng.randrange(nodes), rng.randrange(nodes)) for _ in range(extra)]
    elif kind == "dense":
        pairs = [(u, v) for u in range(nodes) for v in range(u + 1, nodes) if rng.random() < 0.4]
    else:
        size = max(2, nodes // 3)
        pairs = [(u, v) for u in range(nodes) for v in range(u + 1, nodes) if rng.random() < (0.7 if u // size == v // size else 0.05)]
    pairs = pairs or [(0, 1)]
    rng.shuffle(pairs)
    pairs = [(v, u) if rng.random() < 0.5 else (u, v) for u, v in pairs]
    if rng.random() < 0.2:
        pairs.append((pairs[0][0], pairs[0][0]))
    if rng.random() < 0.2:
        pairs.append(pairs[-1])
    text = rng.random() < 0.3
    weighted = rng.random() < 0.4
    rows = []
    for u, v in pairs:
        row = [label_of(rng, text, u), label_of(rng, text, v)]
        if weighted:
            row.append(rng.choice([1, 2, 3, 0.5, 1.5, 0.1, 0.3, 0.7]))
        rows.append(row)
    return rows, weighted


def graph_of(rows, directed):
    G = nx.DiGraph() if directed else nx.Graph()
    for row in rows:
        u, v = row[0], row[1]
        w = row[2] if len(row) > 2 else 1
        for node in (u, v):
            if node not in G:
                G.add_node(node)
        if G.has_edge(u, v):
            G[u][v]["weight"] = min(G[u][v]["weight"], w)
        else:
            G.add_edge(u, v, weight=w)
    return G


def canonical_cycle(cycle, index, directed):
    at = min(range(len(cycle)), key=lambda i: index[cycle[i]])
    turned = cycle[at:] + cycle[:at]
    if not directed and len(turned) > 2 and index[turned[1]] > index[turned[-1]]:
        turned = [turned[0]] + turned[1:][::-1]
    return turned


def cycles(G, index, directed):
    if G.number_of_edges() > CYCLE_EDGES:
        return None
    found = [canonical_cycle(list(c), index, directed) for c in nx.simple_cycles(G)]
    found.sort(key=lambda c: (len(c), [index[n] for n in c]))
    return found


def case(rng):
    rows, weighted = edge_table(rng)
    G = graph_of(rows, False)
    index = {node: at for at, node in enumerate(G.nodes)}
    resolution = rng.choice([1, 1, 1, 0.5, 2])
    weight = "weight" if weighted else None
    found = nx.community.greedy_modularity_communities(G, weight=weight, resolution=resolution)
    ordered = sorted(found, key=lambda c: min(index[n] for n in c))
    number = {n: at + 1 for at, c in enumerate(ordered) for n in c}
    D = graph_of(rows, True)
    return {
        "edges": rows,
        "resolution": resolution,
        "communities": [number[n] for n in G.nodes],
        "modularity": nx.community.modularity(G, ordered, weight=weight, resolution=resolution),
        "clustering": [nx.clustering(G)[n] for n in G.nodes],
        "triangles": [nx.triangles(G)[n] for n in G.nodes],
        "average": nx.average_clustering(G),
        "transitivity": nx.transitivity(G),
        "cycles": cycles(G, index, False),
        "directed_cycles": cycles(D, index, True),
        "bridges": sorted(([u, v] if index[u] < index[v] else [v, u] for u, v in nx.bridges(G)), key=lambda p: (index[p[0]], index[p[1]])),
        "articulation": sorted(nx.articulation_points(G), key=lambda n: index[n]),
    }


def main():
    rng = random.Random(SEED)
    cases = [case(rng) for _ in range(CASES)]
    OUT.write_text(json.dumps({"seed": SEED, "networkx": "3.7", "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
