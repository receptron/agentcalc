// MERGE's cross join, indicator and validate against pandas itself, over the pairs of tables
// tests/tools/generate_table_merge_options_reference.py drew: keys repeated on one side, both or
// neither, blanks, 1 beside "1", indicator names pandas refuses, and every validate spelling. Every
// header and cell exactly, a blank where pandas has None, #VALUE! where pandas raises.

import { pandasReference } from "./pandasReference.ts";
import { describeTwoTableReference, isTwoTableCase, type TwoTableCase } from "./twoTableReference.ts";

interface MergeOptionsCase extends TwoTableCase {
  args: string;
}

const isMergeOptionsCase = (value: unknown): value is MergeOptionsCase => isTwoTableCase(value) && "args" in value && typeof value.args === "string";

describeTwoTableReference(
  "MERGE's cross join, indicator and validate against pandas",
  "MERGE",
  pandasReference("table-merge-options-reference.json", isMergeOptionsCase),
  (each) => each.args,
);
