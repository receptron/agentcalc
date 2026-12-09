// MERGE against pandas itself, over the pairs of tables tests/tools/generate_table_merge_reference.py drew:
// one to three keys, keys repeated and missing, 1 beside "1", blank keys, suffixes, and the merges pandas
// refuses (#VALUE!). Every header and cell exactly, a blank where pandas has None.

import { pandasReference } from "./pandasReference.ts";
import { describeTwoTableReference, isTwoTableCase, type TwoTableCase } from "./twoTableReference.ts";

interface MergeCase extends TwoTableCase {
  keys: string;
  rest: string;
}

const isMergeCase = (value: unknown): value is MergeCase =>
  isTwoTableCase(value) && "keys" in value && typeof value.keys === "string" && "rest" in value && typeof value.rest === "string";

describeTwoTableReference("MERGE against pandas", "MERGE", pandasReference("table-merge-reference.json", isMergeCase), (each) =>
  each.rest === "" ? each.keys : `${each.keys},${each.rest}`,
);
