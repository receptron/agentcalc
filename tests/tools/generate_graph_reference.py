# /// script
# dependencies = ["networkx==3.7", "scipy==1.18.1", "numpy==2.5.2"]
# ///
"""Writes tests/engine/fixtures/graph-reference.json: networkx 3.7's answers for the GRAPH.* functions.

Run: uv run tests/tools/generate_graph_reference.py

Each case is an edge table (source, target, [weight]) and networkx's answers over it. Parallel edges
are collapsed to the lightest, as the engine does; where several paths, orders or trees are equally
right, the fixture holds what the test compares: totals and partitions rather than sequences.
"""

import json
import math
from pathlib import Path

import networkx as nx
import numpy as np

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "graph-reference.json"
RANDOM_SEED = 1598
MEASURES = ["degree", "betweenness", "closeness", "pagerank"]


def build(rows, directed):
    graph = nx.DiGraph() if directed else nx.Graph()
    weighted = len(rows[0]) == 3
    for row in rows:
        source, target = row[0], row[1]
        weight = row[2] if weighted else 1
        if graph.has_edge(source, target):
            weight = min(weight, graph[source][target]["weight"])
        graph.add_edge(source, target, weight=weight)
    return graph, weighted


def centralities(rows, directed):
    graph, weighted = build(rows, directed)
    distance = "weight" if weighted else None
    found = {
        "degree": nx.degree_centrality(graph),
        "betweenness": nx.betweenness_centrality(graph, weight=distance),
        "closeness": nx.closeness_centrality(graph, distance=distance),
        "pagerank": nx.pagerank(graph),
    }
    return {measure: [[node, found[measure][node]] for node in graph] for measure in MEASURES}


def distances(rows, source, directed):
    graph, _ = build(rows, directed)
    lengths = nx.single_source_dijkstra_path_length(graph, source)
    return [[node, lengths[node]] for node in graph if node in lengths]


def path_total(rows, source, target, directed):
    graph, _ = build(rows, directed)
    try:
        return nx.shortest_path_length(graph, source, target, weight="weight")
    except nx.NetworkXNoPath:
        return "#N/A"


def structure(rows):
    undirected, _ = build(rows, False)
    directed, _ = build(rows, True)
    tree = nx.minimum_spanning_tree(undirected)
    try:
        order = list(nx.topological_sort(directed))
    except nx.NetworkXUnfeasible:
        order = "#NUM!"
    return {
        "components": [sorted(map(list(undirected).index, part)) for part in nx.connected_components(undirected)],
        "mstWeight": tree.size(weight="weight"),
        "mstEdges": tree.number_of_edges(),
        "toposort": order if order == "#NUM!" else "valid",
    }


def case(name, rows, source, target):
    has_negative = len(rows[0]) == 3 and any(row[2] < 0 for row in rows)
    entry = {"name": name, "edges": rows, "source": source, "target": target, **structure(rows)}
    for directed in (False, True):
        key = "directed" if directed else "undirected"
        if has_negative:
            entry[key] = None
            continue
        entry[key] = {
            "pathTotal": path_total(rows, source, target, directed),
            "distances": distances(rows, source, directed),
            "centrality": centralities(rows, directed),
        }
    return entry


def random_rows(rng, nodes, edges, weighted, integer):
    rows = []
    for _ in range(edges):
        source, target = (f"n{int(rng.integers(nodes))}" for _ in range(2))
        if not weighted:
            rows.append([source, target])
        else:
            weight = int(rng.integers(1, 6)) if integer else round(float(rng.uniform(0.1, 9.9)), 3)
            rows.append([source, target, weight])
    return rows


def hand_cases():
    routes = [["A", "B", 7], ["A", "C", 9], ["A", "F", 14], ["B", "C", 10], ["B", "D", 15], ["C", "D", 11], ["C", "F", 2], ["D", "E", 6], ["E", "F", 9]]
    tasks = [["design", "build"], ["design", "docs"], ["build", "test"], ["docs", "release"], ["test", "release"]]
    return [
        case("routes", routes, "A", "E"),
        case("tasks", tasks, "design", "release"),
        case("cycle", [["a", "b"], ["b", "c"], ["c", "a"], ["c", "d"]], "a", "d"),
        case("self-loop", [["a", "a", 1], ["a", "b", 2], ["b", "c", 3]], "a", "c"),
        case("parallel edges keep the lightest", [["a", "b", 5], ["b", "a", 2], ["a", "b", 3], ["b", "c", 1]], "a", "c"),
        case("disconnected", [["a", "b", 1], ["c", "d", 2], ["d", "e", 1]], "a", "e"),
        case("1 and '1' are different nodes", [[1, "1", 1], ["1", 2, 1], [2, 1, 4]], 1, 2),
        case("zero weights", [["a", "b", 0], ["b", "c", 0], ["a", "c", 1], ["c", "d", 2]], "a", "d"),
        case("zero weights reached settled", [["s", "b", 0], ["s", "a", 0], ["a", "b", 0], ["b", "t", 1]], "s", "t"),
        case("negative weight", [["a", "b", -1], ["b", "c", 2], ["a", "c", 3]], "a", "c"),
        case("star", [["hub", leaf] for leaf in "pqrstu"], "p", "u"),
    ]


def random_cases():
    rng = np.random.default_rng(RANDOM_SEED)
    shapes = [(6, 9, True, True), (8, 14, True, False), (10, 18, False, False), (12, 20, True, True), (9, 12, True, False), (15, 30, True, True)]
    cases = []
    for at, (nodes, edges, weighted, integer) in enumerate(shapes):
        rows = random_rows(rng, nodes, edges, weighted, integer)
        cases.append(case(f"random {at}", rows, rows[0][0], rows[-1][1]))
    return cases


def check(cases):
    for entry in cases:
        for key in ("undirected", "directed"):
            if entry[key] is not None:
                assert math.isclose(sum(score for _, score in entry[key]["centrality"]["pagerank"]), 1, rel_tol=1e-9)


cases = hand_cases() + random_cases()
check(cases)
OUT.write_text(json.dumps({"networkx": nx.__version__, "cases": cases}, indent=1) + "\n")
print(f"wrote {len(cases)} cases to {OUT}")
