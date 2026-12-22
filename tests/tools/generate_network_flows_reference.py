# /// script
# requires-python = ">=3.12,!=3.14.1"
# dependencies = ["networkx==3.7", "scipy==1.18.1", "numpy"]
# ///
"""Reference answers for GRAPH.MAXFLOW, GRAPH.MINCUT, GRAPH.MATCHING and ASSIGNMENT, from networkx and scipy
themselves, over edge tables and cost matrices drawn from a fixed seed.

- flows: a directed edge table (source, target and, mostly, a capacity; two columns read every capacity as 1),
  parallel edges' capacities added and self-loops left out, as the GRAPH functions read it. maximum_flow_value
  and minimum_cut's source side (networkx's partition: every node that cannot reach the sink in the residual
  network). Capacities are whole or half units, so every flow is exact.
- matching: an undirected edge table, parallel edges kept once with the heaviest weight, self-loops left out;
  max_weight_matching with and without maxcardinality, recorded as the matching's total weight and pair count
  (the pairs chosen need not be unique).
- assignment: a cost matrix of whole and half units, some cells "inf" (a forbidden pair), and maximize;
  linear_sum_assignment's total cost (forbidden cells passed as inf, or -inf when maximising), or null when
  scipy finds the matrix infeasible.

Each case carries its kind. Writes tests/engine/fixtures/network-flows-reference.json, which tests/engine/test_networkFlowsReference.ts
compares the engine against.
Regenerate with:  uv run tests/tools/generate_network_flows_reference.py && yarn format
"""

import json
import random
from pathlib import Path

import networkx as nx
import numpy as np
from scipy.optimize import linear_sum_assignment

SEED = 20261222
CASES = 120
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "network-flows-reference.json"
TEXT = "abcdefghijklmnopqrstuvwxyz"
VALUES = [0, 1, 2, 3, 4, 0.5, 1.5, 2.5, 7]


def label_of(text, node):
    return TEXT[node % 26] + (str(node // 26) if node >= 26 else "") if text else node * 3 % 101


def edge_rows(rng, nodes, edges, weighted, text):
    rows = []
    for _ in range(edges):
        u, v = rng.randrange(nodes), rng.randrange(nodes)
        row = [label_of(text, u), label_of(text, v)]
        if weighted:
            row.append(rng.choice(VALUES))
        rows.append(row)
    if rng.random() < 0.3:
        rows.append(list(rows[0]))
    return rows


def flow_graph(rows):
    G = nx.DiGraph()
    for row in rows:
        G.add_nodes_from(row[:2])
        u, v, cap = row[0], row[1], row[2] if len(row) > 2 else 1
        if u == v:
            continue
        G.add_edge(u, v, capacity=(G[u][v]["capacity"] if G.has_edge(u, v) else 0) + cap)
    return G


def flow_case(rng):
    nodes = rng.choice([3, 5, 8, 12, 20])
    rows = edge_rows(rng, nodes, rng.randint(nodes, nodes * 3), rng.random() < 0.8, rng.random() < 0.3)
    G = flow_graph(rows)
    labels = list(G.nodes)
    source = rng.choice(labels)
    reached = sorted(nx.descendants(G, source), key=labels.index)
    sink = rng.choice(reached if reached and rng.random() < 0.85 else [n for n in labels if n != source] or labels)
    value, (reachable, _rest) = nx.minimum_cut(G, source, sink)
    return {
        "kind": "flow",
        "edges": rows,
        "source": source,
        "sink": sink,
        "value": nx.maximum_flow_value(G, source, sink),
        "cut_value": value,
        "source_side": [node for node in labels if node in reachable],
    }


def matching_case(rng):
    nodes = rng.choice([2, 4, 7, 10, 16, 24])
    rows = edge_rows(rng, nodes, rng.randint(1, nodes * 2), rng.random() < 0.8, rng.random() < 0.3)
    G = nx.Graph()
    for row in rows:
        G.add_nodes_from(row[:2])
        u, v, w = row[0], row[1], row[2] if len(row) > 2 else 1
        if u != v:
            G.add_edge(u, v, weight=max(G[u][v]["weight"], w) if G.has_edge(u, v) else w)
    answers = {}
    for key, cardinality in (("plain", False), ("max_cardinality", True)):
        found = nx.max_weight_matching(G, maxcardinality=cardinality)
        answers[key] = {"weight": sum(G[u][v]["weight"] for u, v in found), "pairs": len(found)}
    return {"kind": "matching", "edges": rows, **answers}


def assignment_case(rng):
    rows, columns = rng.randint(1, 8), rng.randint(1, 8)
    forbid = rng.choice([0, 0, 0.1, 0.3, 0.6])
    maximize = rng.random() < 0.4
    cells = [["inf" if rng.random() < forbid else rng.choice(VALUES + [-2, -0.5, 10]) for _ in range(columns)] for _ in range(rows)]
    blocked = -np.inf if maximize else np.inf
    matrix = np.array([[blocked if cell == "inf" else cell for cell in row] for row in cells], dtype=float)
    try:
        at_row, at_column = linear_sum_assignment(matrix, maximize=maximize)
        cost = float(matrix[at_row, at_column].sum())
    except ValueError:
        cost = None
    return {"kind": "assignment", "costs": cells, "maximize": maximize, "cost": cost}


def main():
    rng = random.Random(SEED)
    cases = [make(rng) for make in (flow_case, matching_case, assignment_case) for _ in range(CASES)]
    OUT.write_text(json.dumps({"seed": SEED, "networkx": "3.7", "scipy": "1.18.1", "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
