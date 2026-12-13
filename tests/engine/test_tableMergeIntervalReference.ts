// MERGE.INTERVAL against pandas itself, over the pairs of tables tests/tools/generate_merge_interval_reference.py
// drew: each closed form, inner and left joins, overlapping intervals, blank bounds and values, clashing
// names, and the tables refused (#VALUE!). Every header and cell exactly, a blank where pandas has None.

import { pandasReference } from "./pandasReference.ts";
import { describeTwoTableReference, isTwoTableCase, type TwoTableCase } from "./twoTableReference.ts";

interface IntervalCase extends TwoTableCase {
  rest: string;
}

const isIntervalCase = (value: unknown): value is IntervalCase => isTwoTableCase(value) && "rest" in value && typeof value.rest === "string";

describeTwoTableReference(
  "MERGE.INTERVAL against pandas",
  "MERGE.INTERVAL",
  pandasReference("table-merge-interval-reference.json", isIntervalCase),
  (each) => each.rest,
);
