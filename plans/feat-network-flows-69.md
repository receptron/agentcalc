# feat: network flows and assignment (#69)

## Goal

`GRAPH.MAXFLOW`, `GRAPH.MINCUT`, `ASSIGNMENT` and `GRAPH.MATCHING`, answering what networkx 3.7 and scipy 1.18.1
answer, so staffing, capacity and pairing problems need no hand-written incidence matrix for `LINPROG`.

## Signatures and spills

- `GRAPH.MAXFLOW(edges, source, sink, [part])`: edges read as the other GRAPH functions read them (edge-list.ts),
  directed, the third column the capacity (two columns: every capacity 1). Parallel edges add their capacities;
  self-loops carry nothing. part `"value"` (default) answers the flow value; `"flows"` spills source, target and
  flow of each edge carrying flow, in order of first appearance.
- `GRAPH.MINCUT(edges, source, sink, [part])`: the cut networkx's `minimum_cut` answers (the sink side is the
  nodes that still reach the sink in the residual network). part `"edges"` (default) spills source, target and
  capacity of each edge crossing from the source side; `"value"` the cut's capacity; `"side"` the source side's
  nodes in a column.
- `ASSIGNMENT(costs, [maximize])`: scipy's `linear_sum_assignment`, rectangular included. Spills each row's
  column (1-based; blank for a row left unassigned when there are more rows than columns), then the total.
  `"inf"` (any infinity word) forbids a pair; no feasible assignment is `#N/A`.
- `GRAPH.MATCHING(edges, [max_cardinality])`: networkx's `max_weight_matching` (edges undirected, weight the
  third column, two columns weight 1). Spills each matched pair and its weight, as `GRAPH.MST` spills edges.

Errors: a negative capacity is `#NUM!`; source equal to sink is `#NUM!`; a source or sink not in the graph is
`#N/A`; a cost cell that is neither a number nor an infinity word is `#VALUE!`; a part not in the list is `#VALUE!`.

## Rules, each a pure function in its own file

- `max-flow-math.ts`: Dinic's algorithm on a residual network, blocking flows found by an explicit stack (no
  recursion depth), and the sink side by a reverse search over residual arcs.
- `assignment-math.ts`: the shortest augmenting path Hungarian method with potentials, rows no more than columns
  (a tall matrix is transposed), infinity read as a forbidden pair.
- `matching-math.ts`: Edmonds' blossom algorithm with the primal-dual weights, ported from networkx's
  `max_weight_matching` step for step, over numbered nodes.
- `graph-flows.ts`: argument reading and registration.

## Ground truth

`tests/tools/generate_network_flows_reference.py` (networkx 3.7, scipy 1.18.1): random graphs and matrices with
whole and half-unit values. Flow values, cut values, assignment costs and matching weights are unique; the edges
chosen may not be, so tests check the value against the reference and the answer's own validity (capacities,
conservation, a cut that separates, distinct rows and columns, a matching with no shared node).

## Limits

- Capacities, costs and weights that are not exact in binary may leave rounding residues: a cut side or a
  matching may then differ from networkx's while its value agrees to rounding.
- No work budget. Dinic's method is O(V²E), the Hungarian method O(n²m) for n rows no more than m columns, the
  blossom algorithm O(V³) with recursion as deep as blossoms nest; a large graph or matrix can take long or, for
  deeply nested blossoms, exhaust the stack. These are left as limits under the owner's no-edge-cases policy.
